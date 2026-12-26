import mongoose from 'mongoose';
import { NotificationService } from '../services/notification.service.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import {
  calculateCheckIn,
  calculateAttendanceRecord,
  evaluateCheckInWindow,
  attendanceDateForPunch,
} from '../services/attendanceCalculations.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { validateGeofence } from '../utils/geo.helper.js';
import { PERMISSIONS } from '../config/permissions.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { isRemoteAttendanceCurrentlyAllowed } from './employee.controller.js';
import { calendarDateKey } from '../utils/attendanceReportWindow.js';
import { DateTime } from 'luxon';
import { companyTimeZone, companyTodayIso } from '../utils/companyCalendar.js';
import { flagPastOpenPunches, holidaySetForRange, isOpenPastPunch } from '../services/attendanceDisplay.service.js';
import { assertPayrollMonthUnlocked } from '../services/payrollLock.service.js';
import { generatePresignedDownloadUrl } from '../utils/s3.js';
import { hasS3Credentials } from '../utils/s3.js';
import { guardEmployeeCanPunch } from '../services/employmentGate.service.js';
import { assertNotOnFullDayLeave } from '../services/leaveAttendance.service.js';
import { isHrOrAdmin, resolveActorEmployee, coveredEmployeeIds } from '../services/teamScope.service.js';

const punchCoordinate = (primary, alias) => {
  if (primary !== undefined && primary !== null && primary !== '') return primary;
  if (alias !== undefined && alias !== null && alias !== '') return alias;
  return undefined;
};

const resolvePunchLocation = ({ employee, company, lat, lng, requireGps }) => {
  const remoteAllowed = isRemoteAttendanceCurrentlyAllowed(employee);
  let locationData = { latitude: null, longitude: null, distanceMeters: null };
  let locationMode = 'ON_SITE';

  if (lat === undefined && lng === undefined) {
    if (remoteAllowed) {
      locationMode = String(employee.workMode || '').toUpperCase() === 'REMOTE'
        ? 'WORK_FROM_HOME'
        : 'REMOTE_ALLOWED';
      return { locationData, locationMode, remoteAllowed };
    }
    throw new ApiError(400, 'GPS location is required for on-site attendance.');
  }

  const geoValidation = validateGeofence(lat, lng, company, employee);
  locationData = {
    latitude: lat !== undefined && lat !== null ? Number(lat) : null,
    longitude: lng !== undefined && lng !== null ? Number(lng) : null,
    distanceMeters: geoValidation.distanceMeters,
  };

  if (geoValidation.isValid) {
    locationMode = 'ON_SITE';
    return { locationData, locationMode, remoteAllowed };
  }

  if (remoteAllowed) {
    locationMode = String(employee.workMode || '').toUpperCase() === 'REMOTE'
      ? 'WORK_FROM_HOME'
      : 'REMOTE_ALLOWED';
    return { locationData, locationMode, remoteAllowed };
  }

  throw new ApiError(
    403,
    geoValidation.reason
      || `Outside office geofence${geoValidation.distanceMeters != null ? `: ${geoValidation.distanceMeters}m away` : ''}.`
  );
};

const minutesToHours = (minutes = 0) => Number((Number(minutes || 0) / 60).toFixed(2));

const companyLocalParts = (date, timezone) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
};

const normalizeAttendanceStatus = (status) => {
  const value = String(status || '').toUpperCase();
  if (value === 'ON_LEAVE' || value === 'COMP_OFF') return 'LEAVE';
  if (value === 'MISSING_CHECKOUT') return 'ABSENT';
  return value || 'ABSENT';
};


const leaveCoversDate = (leave, dateKey) => {
  if (!leave?.startDate || !leave?.endDate) return false;
  const dayStart = new Date(`${dateKey}T00:00:00.000Z`).getTime();
  const dayEnd = new Date(`${dateKey}T23:59:59.999Z`).getTime();
  return new Date(leave.startDate).getTime() <= dayEnd && new Date(leave.endDate).getTime() >= dayStart;
};

const leaveDayWeight = (leave) => (leave?.dayType && leave.dayType !== 'FULL' ? 0.5 : 1);

/**
 * Helper to resolve Employee for current user/request
 * Supports both self-punch (Employee, HR, Manager) and Admin proxy punch
 */
const resolveEmployee = async (req, companyId) => {
  let employeeId = req.body.employeeId;

  // 1. Agar request body mein explicit employeeId di gayi hai (HR kisi aur ki punch kar raha hai)
  if (employeeId) {
    const employee = await Employee.findOne({ _id: employeeId, companyId });
    if (!employee) {
      throw new ApiError(404, 'Employee not found in your company.');
    }
    const isSelf = String(employee.userId || '') === String(req.user._id)
      || String(employee.email || '').toLowerCase() === String(req.user.email || '').toLowerCase();
    const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
    const canPunchOthers = permissions.includes('*')
      || permissions.includes(PERMISSIONS.ATTENDANCE.UPDATE)
      || permissions.includes(PERMISSIONS.ATTENDANCE.MARK_FOR_OTHERS)
      || ['HR', 'COMPANY_ADMIN', 'SUPER_ADMIN', 'ADMIN'].includes(String(req.user?.role || '').toUpperCase());
    if (!isSelf && !canPunchOthers) {
      throw new ApiError(403, 'You can only punch attendance for yourself.');
    }
    return employee;
  }

  // 2. Self-Punch (Chahe user ka role EMPLOYEE ho, HR ho, MANAGER ho ya ADMIN):
  // User ke linked Employee record ko find karein
  const employee = await Employee.findOne({
    companyId,
    $or: [
      { userId: req.user._id },
      { email: req.user.email ? req.user.email.toLowerCase() : '' }
    ],
  });

  if (!employee) {
    throw new ApiError(
      404,
      `Your account (${req.user.email}) is not linked to an active Employee profile in this company.`
    );
  }

  return employee;
};

/**
 * @desc    Manual Employee Check-In
 * @route   POST /api/v1/attendance/check-in
 */
export const checkIn = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId);
  const attendanceConfig = {
    timezone: company?.defaultTimezone || company?.timezone || 'Asia/Karachi',
    ...(company?.settings?.attendance || {}),
    gracePeriodMinutes: company?.settings?.attendance?.gracePeriodMinutes ?? company?.settings?.gracePeriodMinutes,
  };

  const employee = await resolveEmployee(req, companyId);
  // Live punches use the server clock so a client cannot backfill a forgotten day.
  const checkInTime = new Date();
  const lat = punchCoordinate(req.body.lat, req.body.latitude);
  const lng = punchCoordinate(req.body.lng, req.body.longitude);
  const checkInMethod = req.body.checkInMethod || (lat !== undefined ? 'GPS' : 'MANUAL');
  const requireGps = checkInMethod === 'GPS' || lat !== undefined;
  const { locationData, locationMode } = resolvePunchLocation({
    employee,
    company,
    lat,
    lng,
    requireGps,
  });

  const initialMetrics = calculateCheckIn({
    checkInTime,
    config: attendanceConfig,
  });
  let schedule = await resolveEmployeeScheduleForDate(employee._id, initialMetrics.dateStr, companyId);
  let shiftConfig = {
    ...attendanceConfig,
    shiftStart: schedule?.startTime || attendanceConfig.shiftStart,
    shiftEnd: schedule?.endTime || attendanceConfig.shiftEnd,
    gracePeriodMinutes: schedule?.graceMinutes ?? attendanceConfig.gracePeriodMinutes,
    isFlexibleTiming: Boolean(schedule?.isFlexibleTiming || attendanceConfig.isFlexibleTiming),
  };
  const dateStr = attendanceDateForPunch({ punchTime: checkInTime, config: shiftConfig }) || initialMetrics.dateStr;
  if (dateStr !== initialMetrics.dateStr) {
    schedule = await resolveEmployeeScheduleForDate(employee._id, dateStr, companyId);
    shiftConfig = {
      ...attendanceConfig,
      shiftStart: schedule?.startTime || attendanceConfig.shiftStart,
      shiftEnd: schedule?.endTime || attendanceConfig.shiftEnd,
      gracePeriodMinutes: schedule?.graceMinutes ?? attendanceConfig.gracePeriodMinutes,
      isFlexibleTiming: Boolean(schedule?.isFlexibleTiming || attendanceConfig.isFlexibleTiming),
    };
  }
  const scheduledMetrics = calculateCheckIn({
    checkInTime,
    config: shiftConfig,
  });
  // Server clock is the authority. A client timestamp cannot open check-in early.
  const windowNow = evaluateCheckInWindow({ checkInTime, config: shiftConfig });
  if (!windowNow.allowed) {
    throw new ApiError(400, windowNow.message);
  }
  await guardEmployeeCanPunch(employee, dateStr, company);
  await assertNotOnFullDayLeave(companyId, employee._id, dateStr);
  await assertPayrollMonthUnlocked(companyId, dateStr);
  const lateMinutes = scheduledMetrics.lateMinutes;
  const status = schedule?.isDayOff ? 'WEEKLY_OFF' : scheduledMetrics.status;

  const existingRecord = await AttendanceRecord.findOne({
    companyId,
    employeeId: employee._id,
    date: dateStr,
  });

  if (existingRecord) {
    if (existingRecord.status === 'ON_LEAVE') {
      throw new ApiError(400, `You are on approved leave on ${dateStr}. Check-in is closed for that day.`);
    }
    const punchedAt = existingRecord.checkInTime ? existingRecord.checkInTime.toISOString() : 'an earlier punch';
    throw new ApiError(
      409,
      `Already checked in for today (${dateStr}) at ${punchedAt}. Duplicate check-in rejected.`
    );
  }

  const attendance = await AttendanceRecord.create({
    companyId,
    employeeId: employee._id,
    date: dateStr,
    checkInTime,
    checkInMethod,
    checkInLocation: locationData,
    locationMode,
    status,
    lateMinutes,
    notes: req.body.notes || '',
  });

  return res.status(201).json(
    new ApiResponse(
      201,
      attendance,
      locationMode === 'ON_SITE'
        ? 'Check-in recorded successfully.'
        : `Check-in recorded successfully (${locationMode === 'WORK_FROM_HOME' ? 'Work From Home' : 'Remote Allowed'}).`
    )
  );
});

/**
 * @desc    Manual Employee Check-Out
 * @route   POST /api/v1/attendance/check-out
 */
export const checkOut = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId);
  const attendanceConfig = {
    timezone: company?.defaultTimezone || company?.timezone || 'Asia/Karachi',
    ...(company?.settings?.attendance || {}),
    gracePeriodMinutes: company?.settings?.attendance?.gracePeriodMinutes ?? company?.settings?.gracePeriodMinutes,
  };

  const employee = await resolveEmployee(req, companyId);
  const checkOutTime = new Date();
  const lat = punchCoordinate(req.body.lat, req.body.latitude);
  const lng = punchCoordinate(req.body.lng, req.body.longitude);
  const checkOutMethod = req.body.checkOutMethod || (lat !== undefined ? 'GPS' : 'MANUAL');
  const requireGps = checkOutMethod === 'GPS' || lat !== undefined;
  const { locationData, locationMode } = resolvePunchLocation({
    employee,
    company,
    lat,
    lng,
    requireGps,
  });

  const { dateStr } = calculateCheckIn({
    checkInTime: checkOutTime,
    config: attendanceConfig,
  });

  let attendance = await AttendanceRecord.findOne({
    companyId,
    employeeId: employee._id,
    date: dateStr,
  });

  if (!attendance || attendance.checkOutTime) {
    const previous = DateTime.fromISO(dateStr, { zone: 'utc' }).minus({ days: 1 }).toFormat('yyyy-MM-dd');
    const openPrevious = await AttendanceRecord.findOne({
      companyId,
      employeeId: employee._id,
      date: previous,
      checkOutTime: null,
    });
    if (openPrevious) attendance = openPrevious;
  }

  if (!attendance) {
    throw new ApiError(400, `No check-in record found for today (${dateStr}).`);
  }
  await guardEmployeeCanPunch(employee, attendance.date, company);
  await assertNotOnFullDayLeave(companyId, employee._id, attendance.date);
  await assertPayrollMonthUnlocked(companyId, attendance.date);
  if (attendance.status === 'ON_LEAVE') {
    throw new ApiError(400, `You are on approved leave on ${attendance.date}. Check-out is closed for that day.`);
  }

  const schedule = await resolveEmployeeScheduleForDate(employee._id, attendance.date, companyId);

  if (attendance.checkOutTime) {
    throw new ApiError(409, `Already checked out for today at ${attendance.checkOutTime.toISOString()}.`);
  }

  if (checkOutTime <= attendance.checkInTime) {
    throw new ApiError(400, 'Check-out time cannot be earlier than check-in time.');
  }

  // 🚀 Use Shared Calculation Service
  const metrics = calculateAttendanceRecord({
    checkInTime: attendance.checkInTime,
    checkOutTime,
    config: {
      ...attendanceConfig,
      shiftStart: schedule?.startTime || attendanceConfig.shiftStart,
      shiftEnd: schedule?.endTime || attendanceConfig.shiftEnd,
      gracePeriodMinutes: schedule?.graceMinutes ?? attendanceConfig.gracePeriodMinutes,
      standardShiftMinutes: schedule?.isFlexibleTiming
        ? schedule.requiredWorkMinutes
        : attendanceConfig.standardShiftMinutes,
      halfDayThresholdMinutes: schedule?.isFlexibleTiming
        ? Math.floor(schedule.requiredWorkMinutes / 2)
        : attendanceConfig.halfDayThresholdMinutes,
      isFlexibleTiming: schedule?.isFlexibleTiming,
    },
  });

  attendance.checkOutTime = checkOutTime;
  attendance.checkOutMethod = checkOutMethod;
  attendance.checkOutLocation = locationData;
  attendance.totalWorkingMinutes = metrics.totalWorkingMinutes;
  attendance.earlyLeaveMinutes = metrics.earlyLeaveMinutes;
  attendance.overtimeMinutes = metrics.overtimeMinutes;
  attendance.overtimeStatus = Number(metrics.overtimeMinutes || 0) > 0 ? 'PENDING' : 'NONE';
  attendance.status = schedule?.isDayOff ? 'WEEKLY_OFF' : metrics.status;
  // Prefer the more "remote" tag if either punch used authorized remote access.
  if (locationMode !== 'ON_SITE' || !attendance.locationMode) {
    attendance.locationMode = locationMode;
  }

  await attendance.save();

  // 🚀 TICKET-017: Real-time Early Checkout Alert to Direct Manager
  if (attendance.earlyLeaveMinutes > 0) {
    await NotificationService.checkAndTriggerEarlyCheckoutAlert({
      companyId: attendance.companyId,
      employeeId: attendance.employeeId,
      earlyLeaveMinutes: attendance.earlyLeaveMinutes,
      checkOutTime: attendance.checkOutTime,
    });
  }

  return res.status(200).json(
    new ApiResponse(200, attendance, 'Check-out recorded successfully.')
  );

});
/**
 * @desc    Self-service monthly attendance history for the logged-in employee
 * @route   GET /api/v1/attendance/my?month=&year=
 */
export const getMyAttendance = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) {
    throw new ApiError(400, 'Company context is missing.');
  }

  const employee = await Employee.findOne({
    companyId,
    $or: [
      { userId: req.user?._id },
      ...(req.user?.employeeId ? [{ _id: req.user.employeeId }] : []),
      ...(req.user?.email ? [{ email: String(req.user.email).toLowerCase() }] : []),
    ],
  })
    .select('_id firstName lastName employeeId shiftId weeklyOffDaysOverride dateOfJoining joiningDate lastWorkingDate')
    .lean();

  if (!employee) {
    throw new ApiError(404, 'Your account is not linked to an employee profile.');
  }

  const company = await Company.findById(companyId);
  const timezone = company?.defaultTimezone || company?.timezone || 'Asia/Karachi';
  const nowLocal = companyLocalParts(new Date(), timezone);
  const todayKey = `${nowLocal.year}-${String(nowLocal.month).padStart(2, '0')}-${String(nowLocal.day).padStart(2, '0')}`;
  await flagPastOpenPunches(companyId, todayKey);

  const month = req.query.month !== undefined ? Number(req.query.month) : nowLocal.month;
  const year = req.query.year !== undefined ? Number(req.query.year) : nowLocal.year;

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new ApiError(400, 'month must be an integer between 1 and 12.');
  }
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ApiError(400, 'year must be a valid 4-digit year.');
  }

  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  const monthStart = new Date(`${startDate}T00:00:00.000Z`);
  const monthEnd = new Date(`${endDate}T23:59:59.999Z`);

  const [records, leaves, rosters, defaultShift] = await Promise.all([
    AttendanceRecord.find({
      companyId,
      employeeId: employee._id,
      date: { $gte: startDate, $lte: endDate },
    }).lean(),
    LeaveRequest.find({
      companyId,
      employeeId: employee._id,
      status: 'APPROVED',
      startDate: { $lte: monthEnd },
      endDate: { $gte: monthStart },
    })
      .populate('leaveTypeId', 'name code isPaid')
      .lean(),
    ShiftRoster.find({
      companyId,
      employeeId: employee._id,
      date: { $gte: startDate, $lte: endDate },
    })
      .select('date isDayOff')
      .lean(),
    employee.shiftId
      ? ShiftTemplate.findOne({ _id: employee.shiftId, companyId, isActive: true })
        .select('weeklyOffDays')
        .lean()
      : Promise.resolve(null),
  ]);

  const holidaySet = await holidaySetForRange(company, startDate, endDate);
  const attendanceByDate = new Map(records.map((record) => [record.date, record]));
  const rosterByDate = new Map(rosters.map((roster) => [roster.date, roster]));
  const employeeOffDays = Array.isArray(employee.weeklyOffDaysOverride) && employee.weeklyOffDaysOverride.length > 0
    ? employee.weeklyOffDaysOverride
    : null;
  const shiftOffDays = Array.isArray(defaultShift?.weeklyOffDays) ? defaultShift.weeklyOffDays : [];

  const isWeeklyOffDay = (dateKey) => {
    const roster = rosterByDate.get(dateKey);
    if (roster) return Boolean(roster.isDayOff);
    const weekday = new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
    return (employeeOffDays ?? shiftOffDays).includes(weekday);
  };

  const days = [];

  for (let day = 1; day <= lastDay; day += 1) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const record = attendanceByDate.get(date);
    const leave = leaves.find((item) => leaveCoversDate(item, date));
    const weeklyOff = isWeeklyOffDay(date);
    const isFuture = year > nowLocal.year
      || (year === nowLocal.year && month > nowLocal.month)
      || (year === nowLocal.year && month === nowLocal.month && day > nowLocal.day);
    const isToday = year === nowLocal.year && month === nowLocal.month && day === nowLocal.day;

    const joinKey = calendarDateKey(employee.dateOfJoining || employee.joiningDate);
    const exitKey = calendarDateKey(employee.lastWorkingDate);
    if (joinKey && date < joinKey) continue;
    if (exitKey && date > exitKey) continue;

    const holiday = holidaySet.has(date);
    let status;
    if (leave && (!leave.dayType || leave.dayType === 'FULL')) status = 'LEAVE';
    else if (record) {
      status = normalizeAttendanceStatus(record.status);
      if (isOpenPastPunch(record, date, todayKey) && !['LEAVE', 'WEEKLY_OFF', 'HOLIDAY'].includes(status)) {
        status = 'ABSENT';
      }
    } else if (weeklyOff) status = 'WEEKLY_OFF';
    else if (holiday) status = 'HOLIDAY';
    else if (leave) status = isFuture ? 'UPCOMING' : 'HALF_DAY_LEAVE';
    else if (isFuture) status = 'UPCOMING';
    else if (isToday) status = 'NOT_MARKED';
    else status = 'ABSENT';

    const workedMinutes = Number(record?.totalWorkingMinutes || 0);
    days.push({
      _id: record?._id || `${date}`,
      date,
      status,
      checkInTime: record?.checkInTime || null,
      checkOutTime: record?.checkOutTime || null,
      lateMinutes: Number(record?.lateMinutes || 0),
      earlyLeaveMinutes: Number(record?.earlyLeaveMinutes || 0),
      overtimeMinutes: Number(record?.overtimeMinutes || 0),
      workedMinutes,
      workedHours: minutesToHours(workedMinutes),
      isLate: Number(record?.lateMinutes || 0) > 0 || status === 'LATE',
      isHalfDay: status === 'HALF_DAY' || status === 'HALF_DAY_LEAVE',
      dayType: leave?.dayType || (status === 'LEAVE' ? 'FULL' : null),
      locationMode: record?.locationMode || (['LEAVE', 'HALF_DAY_LEAVE', 'WEEKLY_OFF', 'HOLIDAY', 'UPCOMING', 'ABSENT', 'NOT_MARKED'].includes(status) ? null : 'ON_SITE'),
      source: record ? 'SELF_PUNCH' : (leave ? 'LEAVE' : weeklyOff ? 'WEEKLY_OFF' : holiday ? 'HOLIDAY' : null),
      leaveType: leave?.leaveTypeId
        ? {
            name: leave.leaveTypeId.name,
            code: leave.leaveTypeId.code,
            isPaid: Boolean(leave.leaveTypeId.isPaid),
          }
        : null,
    });
  }

  const presentOnTimeDays = days.filter((day) => day.status === 'PRESENT').length;
  const lateDays = days.filter((day) => day.status === 'LATE' || day.lateMinutes > 0).length;
  const halfDays = days.filter((day) => day.status === 'HALF_DAY').length;
  const absentDays = days.filter((day) => day.status === 'ABSENT').length;
  const weeklyOffDays = days.filter((day) => day.status === 'WEEKLY_OFF').length;
  const leaveDayRows = days.filter((day) => day.status === 'LEAVE');
  const paidLeaveDays = leaveDayRows.reduce((total, day) => {
    if (day.leaveType?.isPaid === false) return total;
    return total + leaveDayWeight(leaves.find((item) => leaveCoversDate(item, day.date)));
  }, 0);
  const unpaidLeaveDays = leaveDayRows.reduce((total, day) => {
    if (day.leaveType?.isPaid !== false) return total;
    return total + leaveDayWeight(leaves.find((item) => leaveCoversDate(item, day.date)));
  }, 0);
  const totalLateMinutes = days.reduce((total, day) => total + Number(day.lateMinutes || 0), 0);
  const totalWorkedMinutes = days.reduce((total, day) => total + Number(day.workedMinutes || 0), 0);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        month,
        year,
        timezone,
        employee: {
          _id: employee._id,
          employeeId: employee.employeeId,
          name: `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
        },
        summary: {
          totalWorkingDays: days.filter((day) => !['WEEKLY_OFF', 'HOLIDAY', 'UPCOMING', 'NOT_MARKED'].includes(day.status)).length,
          holidayDays: days.filter((day) => day.status === 'HOLIDAY').length,
          presentOnTimeDays,
          lateDays,
          totalLateMinutes,
          halfDays,
          absentDays,
          paidLeaveDays,
          unpaidLeaveDays,
          leaveDays: paidLeaveDays + unpaidLeaveDays,
          weeklyOffDays,
          totalWorkedHours: minutesToHours(totalWorkedMinutes),
          totalWorkedMinutes,
        },
        records: [...days].sort((a, b) => (a.date < b.date ? 1 : -1)),
      },
      'Monthly attendance retrieved successfully.'
    )
  );
});

/**
 * @desc    Get Attendance Records for Employee / HR Review
 * @route   GET /api/v1/attendance
 */
export const getAttendanceRecords = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;

  if (!companyId) {
    throw new ApiError(400, 'Company context is missing.');
  }

  const { employeeId, date, requiresReview, month, mine } = req.query;

  // Company ID matching (handles both ObjectId & string format)
  const isObjectId = mongoose.Types.ObjectId.isValid(companyId);
  const filter = {
    companyId: isObjectId
      ? { $in: [companyId, new mongoose.Types.ObjectId(companyId)] }
      : companyId,
  };

  const userPermissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const canReadCompanyAttendance = isHrOrAdmin(req.user)
    || req.user?.role === 'SUPER_ADMIN'
    || userPermissions.includes('*');
  const canReadTeamAttendance = userPermissions.includes(PERMISSIONS.ATTENDANCE.READ)
    || userPermissions.includes(PERMISSIONS.ATTENDANCE.VIEW_TEAM);

  if (mine === '1' || mine === 'true' || (!canReadCompanyAttendance && !canReadTeamAttendance)) {
    const employee = await Employee.findOne({
      companyId: filter.companyId,
      $or: [{ userId: req.user._id }, { email: req.user.email?.toLowerCase() }],
    });
    if (!employee) {
      throw new ApiError(404, 'Your account is not linked to an employee profile.');
    }
    filter.employeeId = employee._id;
  } else if (!canReadCompanyAttendance) {
    const actor = await resolveActorEmployee(req);
    const teamIds = actor ? await coveredEmployeeIds(req.companyId || req.user.companyId, actor._id) : [];
    if (employeeId && !teamIds.includes(String(employeeId)) && String(actor?._id) !== String(employeeId)) {
      throw new ApiError(403, 'You can view attendance only for your own team.');
    }
    filter.employeeId = employeeId || { $in: [...teamIds, actor?._id].filter(Boolean) };
  } else if (employeeId) {
    filter.employeeId = employeeId;
  }

  if (date) filter.date = date;
  if (requiresReview !== undefined) filter.requiresReview = requiresReview === 'true';
  if (month) filter.date = { $regex: `^${month}` };

  const ledgerCompany = await Company.findById(Array.isArray(companyId) ? companyId : companyId).select('timezone defaultTimezone').lean();
  await flagPastOpenPunches(filter.companyId, companyTodayIso(ledgerCompany));

  // strictPopulate: false crash hone se rokta hai
  const records = await AttendanceRecord.find(filter)
    .populate({
      path: 'employeeId',
      select: 'firstName lastName employeeId department designation email',
      strictPopulate: false,
    })
    .sort({ createdAt: -1, checkInTime: -1 });

  const readableRecords = await Promise.all(records.map(async (record) => {
    const plain = record.toObject();
    const signPhoto = async (url, key) => {
      if (!key || !url || String(url).startsWith('/uploads/') || !hasS3Credentials) return url;
      try {
        return await generatePresignedDownloadUrl(key, 3600);
      } catch {
        return url;
      }
    };
    plain.checkInPhotoUrl = await signPhoto(plain.checkInPhotoUrl, plain.checkInPhotoKey);
    plain.checkOutPhotoUrl = await signPhoto(plain.checkOutPhotoUrl, plain.checkOutPhotoKey);
    return plain;
  }));

  const includeMissing = ['1', 'true'].includes(String(req.query.includeMissing || ''));
  const responseRows = includeMissing && /^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))
    ? await appendUnmarkedAttendanceRows({
      companyId: filter.companyId,
      date: String(date),
      employeeId: filter.employeeId,
      records: readableRecords,
    })
    : readableRecords;

  return res.status(200).json(
    new ApiResponse(200, responseRows, 'Attendance records retrieved successfully.')
  );
});

async function appendUnmarkedAttendanceRows({ companyId, date, employeeId, records }) {
  const company = await Company.findById(Array.isArray(companyId?.$in) ? companyId.$in[0] : companyId);
  const today = companyTodayIso(company);
  if (date > today) return records;
  const holidays = await holidaySetForRange(company, date, date);

  const employeeFilter = { companyId };
  if (employeeId) employeeFilter._id = employeeId;
  const employees = await Employee.find(employeeFilter)
    .select('firstName lastName employeeId department designation email shiftId dateOfJoining joiningDate lastWorkingDate employmentStatus')
    .lean();

  const marked = new Set(records.map((record) => String(record.employeeId?._id || record.employeeId)));
  const missingEmployees = employees.filter((employee) => {
    if (marked.has(String(employee._id))) return false;
    const joinKey = calendarDateKey(employee.dateOfJoining || employee.joiningDate);
    const exitKey = calendarDateKey(employee.lastWorkingDate);
    if (joinKey && date < joinKey) return false;
    if (exitKey && date > exitKey) return false;
    if (['TERMINATED', 'RESIGNED'].includes(employee.employmentStatus) && !exitKey) return false;
    return true;
  });
  if (missingEmployees.length === 0) return records;

  const missingIds = missingEmployees.map((employee) => employee._id);
  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const dayEnd = new Date(`${date}T23:59:59.999Z`);
  const [leaves, rosters, shifts] = await Promise.all([
    LeaveRequest.find({
      companyId,
      employeeId: { $in: missingIds },
      status: 'APPROVED',
      startDate: { $lte: dayEnd },
      endDate: { $gte: dayStart },
    }).select('employeeId dayType').lean(),
    ShiftRoster.find({ companyId, employeeId: { $in: missingIds }, date }).select('employeeId isDayOff').lean(),
    ShiftTemplate.find({
      companyId,
      _id: { $in: missingEmployees.map((employee) => employee.shiftId).filter(Boolean) },
    }).select('weeklyOffDays').lean(),
  ]);

  const leaveByEmployee = new Map(leaves.map((leave) => [String(leave.employeeId), leave]));
  const rosterByEmployee = new Map(rosters.map((roster) => [String(roster.employeeId), roster]));
  const shiftById = new Map(shifts.map((shift) => [String(shift._id), shift]));
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();

  const unmarked = missingEmployees.map((employee) => {
    const leave = leaveByEmployee.get(String(employee._id));
    const roster = rosterByEmployee.get(String(employee._id));
    const shiftOffDays = Array.isArray(shiftById.get(String(employee.shiftId))?.weeklyOffDays)
      ? shiftById.get(String(employee.shiftId)).weeklyOffDays
      : [];
    const weeklyOff = roster ? Boolean(roster.isDayOff) : shiftOffDays.includes(weekday);
    let status = 'ABSENT';
    if (leave && (!leave.dayType || leave.dayType === 'FULL')) status = 'ON_LEAVE';
    else if (weeklyOff) status = 'WEEKLY_OFF';
    else if (holidays.has(date)) status = 'HOLIDAY';
    else if (leave) status = 'HALF_DAY_LEAVE';
    else if (date === today) status = 'NOT_MARKED';

    return {
      _id: `unmarked-${employee._id}-${date}`,
      date,
      employeeId: employee,
      checkInTime: null,
      checkOutTime: null,
      status,
      dayType: leave?.dayType || null,
      synthetic: true,
      source: 'NO_PUNCH',
      checkInMethod: null,
    };
  });

  return [...records, ...unmarked];
}

/**
 * @desc    Review/Flag Missing Checkouts (For End-of-Day HR Review)
 * @route   POST /api/v1/attendance/flag-missing-checkouts
 */
export const flagMissingCheckouts = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId);
  const timezone = companyTimeZone(company);

  const { date } = req.body;
  const today = DateTime.now().setZone(timezone).toFormat('yyyy-MM-dd');
  const targetDate = date || today;
  const dateFilter = date ? date : { $lt: today };

  const result = await AttendanceRecord.updateMany(
    {
      companyId,
      date: dateFilter,
      checkOutTime: null,
      checkInTime: { $ne: null },
      status: { $nin: ['ON_LEAVE', 'WEEKLY_OFF', 'MISSING_CHECKOUT'] },
    },
    {
      $set: {
        status: 'MISSING_CHECKOUT',
        requiresReview: true,
        reviewReason: 'Missing check-out at end of day.',
      },
    }
  );

  return res.status(200).json(
    new ApiResponse(
      200,
      { modifiedCount: result.modifiedCount, targetDate },
      `Flagged ${result.modifiedCount} records for HR review.`
    )
  );
});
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
import { companyTimeZone } from '../utils/companyCalendar.js';
import { generatePresignedDownloadUrl } from '../utils/s3.js';
import { hasS3Credentials } from '../utils/s3.js';
import { guardEmployeeCanPunch } from '../services/employmentGate.service.js';
import { assertNotOnFullDayLeave } from '../services/leaveAttendance.service.js';
import { isHrOrAdmin, resolveActorEmployee, coveredEmployeeIds } from '../services/teamScope.service.js';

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
  const checkInTime = req.body.checkInTime ? new Date(req.body.checkInTime) : new Date();
  const checkInMethod = req.body.checkInMethod || (req.body.lat !== undefined ? 'GPS' : 'MANUAL');
  const requireGps = checkInMethod === 'GPS' || req.body.lat !== undefined;
  const { locationData, locationMode } = resolvePunchLocation({
    employee,
    company,
    lat: req.body.lat,
    lng: req.body.lng,
    requireGps,
  });

  const initialMetrics = calculateCheckIn({
    checkInTime,
    config: attendanceConfig,
  });
  const schedule = await resolveEmployeeScheduleForDate(employee._id, initialMetrics.dateStr, companyId);
  const shiftConfig = {
    ...attendanceConfig,
    shiftStart: schedule?.startTime || attendanceConfig.shiftStart,
    shiftEnd: schedule?.endTime || attendanceConfig.shiftEnd,
    gracePeriodMinutes: schedule?.graceMinutes ?? attendanceConfig.gracePeriodMinutes,
    isFlexibleTiming: Boolean(schedule?.isFlexibleTiming || attendanceConfig.isFlexibleTiming),
  };
  const scheduledMetrics = calculateCheckIn({
    checkInTime,
    config: shiftConfig,
  });
  // Server clock is the authority. A client timestamp cannot open check-in early.
  const windowNow = evaluateCheckInWindow({ checkInTime: new Date(), config: shiftConfig });
  const windowPunch = evaluateCheckInWindow({ checkInTime, config: shiftConfig });
  if (!windowNow.allowed || !windowPunch.allowed) {
    throw new ApiError(400, windowNow.message || windowPunch.message);
  }
  const dateStr = scheduledMetrics.dateStr;
  await guardEmployeeCanPunch(employee, dateStr, company);
  await assertNotOnFullDayLeave(companyId, employee._id, dateStr);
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
  const checkOutTime = req.body.checkOutTime ? new Date(req.body.checkOutTime) : new Date();
  const checkOutDate = calculateCheckIn({ checkInTime: checkOutTime, config: attendanceConfig }).dateStr;
  await guardEmployeeCanPunch(employee, checkOutDate, company);
  const checkOutMethod = req.body.checkOutMethod || (req.body.lat !== undefined ? 'GPS' : 'MANUAL');
  const requireGps = checkOutMethod === 'GPS' || req.body.lat !== undefined;
  const { locationData, locationMode } = resolvePunchLocation({
    employee,
    company,
    lat: req.body.lat,
    lng: req.body.lng,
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

  const company = await Company.findById(companyId).select('timezone defaultTimezone').lean();
  const timezone = company?.defaultTimezone || company?.timezone || 'Asia/Karachi';
  const nowLocal = companyLocalParts(new Date(), timezone);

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

  const hasMonthActivity = records.length > 0 || leaves.length > 0;
  const days = [];

  for (let day = 1; day <= lastDay; day += 1) {
    if (!hasMonthActivity) break;

    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const record = attendanceByDate.get(date);
    const leave = leaves.find((item) => leaveCoversDate(item, date));
    const weeklyOff = isWeeklyOffDay(date);
    const isFuture = year > nowLocal.year
      || (year === nowLocal.year && month > nowLocal.month)
      || (year === nowLocal.year && month === nowLocal.month && day > nowLocal.day);

    const joinKey = calendarDateKey(employee.dateOfJoining || employee.joiningDate);
    const exitKey = calendarDateKey(employee.lastWorkingDate);
    if (joinKey && date < joinKey) continue;
    if (exitKey && date > exitKey) continue;

    let status;
    if (leave && (!leave.dayType || leave.dayType === 'FULL')) status = 'LEAVE';
    else if (record) status = normalizeAttendanceStatus(record.status);
    else if (weeklyOff) status = 'WEEKLY_OFF';
    else if (leave) status = 'LEAVE';
    else if (isFuture) status = 'UPCOMING';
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
      isHalfDay: status === 'HALF_DAY',
      locationMode: record?.locationMode || (status === 'LEAVE' || status === 'WEEKLY_OFF' || status === 'UPCOMING' || status === 'ABSENT' ? null : 'ON_SITE'),
      source: record ? 'SELF_PUNCH' : (leave ? 'LEAVE' : weeklyOff ? 'WEEKLY_OFF' : null),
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
          totalWorkingDays: days.filter((day) => !['WEEKLY_OFF', 'UPCOMING'].includes(day.status)).length,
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

  return res.status(200).json(
    new ApiResponse(200, readableRecords, 'Attendance records retrieved successfully.')
  );
});

/**
 * @desc    Review/Flag Missing Checkouts (For End-of-Day HR Review)
 * @route   POST /api/v1/attendance/flag-missing-checkouts
 */
export const flagMissingCheckouts = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId);
  const timezone = companyTimeZone(company);

  const { date } = req.body;
  const targetDate = date || DateTime.now().setZone(timezone).minus({ days: 1 }).toFormat('yyyy-MM-dd');

  // Update records with missing checkouts
  const result = await AttendanceRecord.updateMany(
    {
      companyId,
      date: targetDate,
      checkOutTime: null,
      checkInTime: { $ne: null },
      status: { $nin: ['ON_LEAVE', 'WEEKLY_OFF'] },
      requiresReview: false,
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
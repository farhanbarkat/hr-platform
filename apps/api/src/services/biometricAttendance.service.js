import { DateTime } from 'luxon';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Company } from '../models/company.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { attendanceDateForPunch, calculateAttendanceRecord, calculateCheckIn, evaluateCheckInWindow } from './attendanceCalculations.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { uploadCertificateFile } from './storage.service.js';
import { NotificationService } from './notification.service.js';
import { companyTimeZone } from '../utils/companyCalendar.js';
import { guardEmployeeCanPunch } from './employmentGate.service.js';
import { assertNotOnFullDayLeave } from './leaveAttendance.service.js';

const attendanceConfigFor = (company) => ({
  timezone: companyTimeZone(company),
  ...(company?.settings?.attendance || {}),
  gracePeriodMinutes: company?.settings?.attendance?.gracePeriodMinutes ?? company?.settings?.gracePeriodMinutes,
});

const canPunch = (employee) => !['TERMINATED', 'RESIGNED'].includes(String(employee?.employmentStatus || '').toUpperCase());

async function storePunchPhoto({ companyId, employeeId, dateStr, side, buffer, contentType }) {
  if (!buffer?.length) return { url: null, key: null };
  const extension = contentType === 'image/bmp' ? 'bmp' : 'jpg';
  const key = `companies/${companyId}/attendance/${employeeId}/${dateStr}-${side}-${Date.now()}.${extension}`;
  const uploaded = await uploadCertificateFile(buffer, key, contentType || 'image/jpeg');
  return { url: uploaded.s3Url, key: uploaded.s3Key };
}

async function findOpenPunch(companyId, employeeId, dateStr) {
  const today = await AttendanceRecord.findOne({ companyId, employeeId, date: dateStr });
  if (today && !today.checkOutTime) return today;
  const previous = DateTime.fromISO(dateStr, { zone: 'utc' }).minus({ days: 1 }).toFormat('yyyy-MM-dd');
  const openPrevious = await AttendanceRecord.findOne({
    companyId,
    employeeId,
    date: previous,
    checkOutTime: null,
  });
  return openPrevious || null;
}

export async function hasOpenBiometricPunch(companyId, employeeId, punchedAt, company) {
  const config = attendanceConfigFor(company);
  const { dateStr } = calculateCheckIn({ checkInTime: punchedAt, config });
  const open = await findOpenPunch(companyId, employeeId, dateStr);
  return Boolean(open);
}

export async function recordBiometricCheckIn({
  company,
  employee,
  punchedAt = new Date(),
  photoBuffer = null,
  photoContentType = 'image/jpeg',
  deviceId = null,
  source = 'KIOSK',
  operatorUserId = null,
  matchScore = null,
  skipIfDuplicate = false,
}) {
  if (!canPunch(employee)) {
    throw new ApiError(400, 'This employee is no longer active for attendance.');
  }

  const companyId = company._id;
  const attendanceConfig = attendanceConfigFor(company);
  const scheduleDate = calculateCheckIn({ checkInTime: punchedAt, config: attendanceConfig });
  let schedule = await resolveEmployeeScheduleForDate(employee._id, scheduleDate.dateStr, companyId);
  let shiftConfig = {
    ...attendanceConfig,
    shiftStart: schedule?.startTime || attendanceConfig.shiftStart,
    shiftEnd: schedule?.endTime || attendanceConfig.shiftEnd,
    gracePeriodMinutes: schedule?.graceMinutes ?? attendanceConfig.gracePeriodMinutes,
    isFlexibleTiming: Boolean(schedule?.isFlexibleTiming || attendanceConfig.isFlexibleTiming),
  };
  const overnightDate = attendanceDateForPunch({ punchTime: punchedAt, config: shiftConfig });
  if (overnightDate && overnightDate !== scheduleDate.dateStr) {
    schedule = await resolveEmployeeScheduleForDate(employee._id, overnightDate, companyId);
    shiftConfig = {
      ...attendanceConfig,
      shiftStart: schedule?.startTime || attendanceConfig.shiftStart,
      shiftEnd: schedule?.endTime || attendanceConfig.shiftEnd,
      gracePeriodMinutes: schedule?.graceMinutes ?? attendanceConfig.gracePeriodMinutes,
      isFlexibleTiming: Boolean(schedule?.isFlexibleTiming || attendanceConfig.isFlexibleTiming),
    };
  }
  const scheduledMetrics = calculateCheckIn({
    checkInTime: punchedAt,
    config: shiftConfig,
  });
  const window = evaluateCheckInWindow({ checkInTime: punchedAt, config: shiftConfig });
  if (!window.allowed) {
    throw new ApiError(400, window.message);
  }
  const dateStr = attendanceDateForPunch({ punchTime: punchedAt, config: shiftConfig }) || scheduledMetrics.dateStr;
  await guardEmployeeCanPunch(employee, dateStr, company);
  await assertNotOnFullDayLeave(companyId, employee._id, dateStr);
  const { assertPayrollMonthUnlocked } = await import('./payrollLock.service.js');
  await assertPayrollMonthUnlocked(companyId, dateStr);
  const existing = await AttendanceRecord.findOne({ companyId, employeeId: employee._id, date: dateStr });
  if (existing) {
    if (skipIfDuplicate) return { record: existing, skipped: true, action: 'IN' };
    throw new ApiError(409, `Already checked in for ${dateStr}.`);
  }

  const photo = await storePunchPhoto({
    companyId,
    employeeId: employee._id,
    dateStr,
    side: 'in',
    buffer: photoBuffer,
    contentType: photoContentType,
  });

  const record = await AttendanceRecord.create({
    companyId,
    employeeId: employee._id,
    date: dateStr,
    checkInTime: punchedAt,
    checkInMethod: 'BIOMETRIC',
    checkInLocation: { latitude: null, longitude: null, distanceMeters: null },
    locationMode: 'ON_SITE',
    status: schedule?.isDayOff ? 'WEEKLY_OFF' : scheduledMetrics.status,
    lateMinutes: scheduledMetrics.lateMinutes,
    checkInPhotoUrl: photo.url,
    checkInPhotoKey: photo.key,
    checkInDeviceId: deviceId,
    checkInSource: source,
    markedByUserId: operatorUserId,
    biometricMatchScore: matchScore,
  });

  return { record, skipped: false, action: 'IN' };
}

export async function recordBiometricCheckOut({
  company,
  employee,
  punchedAt = new Date(),
  photoBuffer = null,
  photoContentType = 'image/jpeg',
  deviceId = null,
  source = 'KIOSK',
  operatorUserId = null,
  matchScore = null,
  skipIfDuplicate = false,
}) {
  if (!canPunch(employee)) {
    throw new ApiError(400, 'This employee is no longer active for attendance.');
  }

  const companyId = company._id;
  const attendanceConfig = attendanceConfigFor(company);
  const { dateStr } = calculateCheckIn({ checkInTime: punchedAt, config: attendanceConfig });
  let attendance = await AttendanceRecord.findOne({ companyId, employeeId: employee._id, date: dateStr });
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
    if (skipIfDuplicate) return { record: null, skipped: true, action: 'OUT' };
    throw new ApiError(400, `No check-in record found for ${dateStr}.`);
  }
  if (attendance.checkOutTime) {
    if (skipIfDuplicate) return { record: attendance, skipped: true, action: 'OUT' };
    throw new ApiError(409, `Already checked out at ${attendance.checkOutTime.toISOString()}.`);
  }
  await guardEmployeeCanPunch(employee, attendance.date, company);
  await assertNotOnFullDayLeave(companyId, employee._id, attendance.date);
  const { assertPayrollMonthUnlocked } = await import('./payrollLock.service.js');
  await assertPayrollMonthUnlocked(companyId, attendance.date);
  if (attendance.status === 'ON_LEAVE') {
    throw new ApiError(400, `This employee is on approved leave on ${attendance.date}. Check-out is closed for that day.`);
  }
  if (punchedAt <= attendance.checkInTime) {
    if (skipIfDuplicate) return { record: attendance, skipped: true, action: 'OUT' };
    throw new ApiError(400, 'Check-out time cannot be earlier than check-in time.');
  }

  const schedule = await resolveEmployeeScheduleForDate(employee._id, attendance.date, companyId);
  const metrics = calculateAttendanceRecord({
    checkInTime: attendance.checkInTime,
    checkOutTime: punchedAt,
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

  const photo = await storePunchPhoto({
    companyId,
    employeeId: employee._id,
    dateStr: attendance.date,
    side: 'out',
    buffer: photoBuffer,
    contentType: photoContentType,
  });

  attendance.checkOutTime = punchedAt;
  attendance.checkOutMethod = 'BIOMETRIC';
  attendance.checkOutLocation = { latitude: null, longitude: null, distanceMeters: null };
  attendance.totalWorkingMinutes = metrics.totalWorkingMinutes;
  attendance.earlyLeaveMinutes = metrics.earlyLeaveMinutes;
  attendance.overtimeMinutes = metrics.overtimeMinutes;
  attendance.overtimeStatus = Number(metrics.overtimeMinutes || 0) > 0 ? 'PENDING' : 'NONE';
  attendance.status = schedule?.isDayOff ? 'WEEKLY_OFF' : metrics.status;
  attendance.locationMode = 'ON_SITE';
  attendance.checkOutPhotoUrl = photo.url;
  attendance.checkOutPhotoKey = photo.key;
  attendance.checkOutDeviceId = deviceId;
  attendance.checkOutSource = source;
  attendance.markedByUserId = operatorUserId || attendance.markedByUserId;
  if (matchScore != null) attendance.biometricMatchScore = matchScore;
  await attendance.save();
  if (attendance.overtimeStatus === 'PENDING') {
    const { emitApprovalChange } = await import('../sockets/realtime.js');
    emitApprovalChange(attendance.companyId, { category: 'ATTENDANCE', title: 'Overtime waiting' });
  }

  if (attendance.earlyLeaveMinutes > 0) {
    await NotificationService.checkAndTriggerEarlyCheckoutAlert({
      companyId: attendance.companyId,
      employeeId: attendance.employeeId,
      earlyLeaveMinutes: attendance.earlyLeaveMinutes,
      checkOutTime: attendance.checkOutTime,
    });
  }

  return { record: attendance, skipped: false, action: 'OUT' };
}

export async function recordBiometricPunch(options) {
  const direction = String(options.direction || 'AUTO').toUpperCase();
  if (direction === 'IN') return recordBiometricCheckIn(options);
  if (direction === 'OUT') return recordBiometricCheckOut(options);

  const open = await hasOpenBiometricPunch(
    options.company._id,
    options.employee._id,
    options.punchedAt || new Date(),
    options.company
  );
  return open ? recordBiometricCheckOut(options) : recordBiometricCheckIn(options);
}

export async function findEmployeeByDevicePin(companyId, pin) {
  const code = String(pin || '').trim();
  if (!code) return null;
  const exact = await Employee.findOne({ companyId, employeeId: code });
  if (exact) return exact;
  const stripped = code.replace(/^0+/, '') || '0';
  if (stripped === code) return null;
  const candidates = await Employee.find({
    companyId,
    employeeId: { $in: [stripped, code] },
  }).limit(2);
  return candidates.length === 1 ? candidates[0] : null;
}

export async function attachDevicePhoto({ companyId, employee, photoBuffer, capturedAt = new Date() }) {
  if (!employee || !photoBuffer?.length) return null;
  const company = await Company.findById(companyId);
  const config = attendanceConfigFor(company || {});
  const { dateStr } = calculateCheckIn({ checkInTime: capturedAt, config });
  let attendance = await AttendanceRecord.findOne({ companyId, employeeId: employee._id, date: dateStr });
  if (!attendance) {
    const previous = DateTime.fromISO(dateStr, { zone: 'utc' }).minus({ days: 1 }).toFormat('yyyy-MM-dd');
    attendance = await AttendanceRecord.findOne({
      companyId,
      employeeId: employee._id,
      date: previous,
      checkOutTime: null,
    });
  }
  if (!attendance) return null;

  const side = attendance.checkOutTime && !attendance.checkOutPhotoUrl ? 'out' : 'in';
  if (side === 'in' && attendance.checkInPhotoUrl) {
    if (attendance.checkOutTime && !attendance.checkOutPhotoUrl) {
      // fall through to checkout photo
    } else {
      return attendance;
    }
  }
  const useOut = Boolean(attendance.checkOutTime && !attendance.checkOutPhotoUrl && (side === 'out' || attendance.checkInPhotoUrl));
  const photo = await storePunchPhoto({
    companyId,
    employeeId: employee._id,
    dateStr: attendance.date,
    side: useOut ? 'out' : 'in',
    buffer: photoBuffer,
    contentType: 'image/jpeg',
  });
  if (useOut) {
    attendance.checkOutPhotoUrl = photo.url;
    attendance.checkOutPhotoKey = photo.key;
  } else if (!attendance.checkInPhotoUrl) {
    attendance.checkInPhotoUrl = photo.url;
    attendance.checkInPhotoKey = photo.key;
  }
  await attendance.save();
  return attendance;
}

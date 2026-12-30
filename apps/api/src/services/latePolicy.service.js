import { AttendanceRecord } from '../models/attendance.model.js';
import { Employee } from '../models/employee.model.js';
import { LateWarning } from '../models/lateWarning.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { NotificationService } from './notification.service.js';
import { ensureCompanyPolicy } from './companyPolicy.service.js';
import { ApiError } from '../utils/ApiError.js';
import { assertPayrollMonthUnlocked } from './payrollLock.service.js';

const monthBounds = (dateStr) => {
  const [year, month] = String(dateStr).split('-');
  const start = `${year}-${month}-01`;
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return { year: Number(year), month: Number(month), start, end: `${year}-${month}-${String(last).padStart(2, '0')}` };
};

export async function maybeIssueLateWarning({ companyId, employeeId, attendance }) {
  if (!attendance || !(Number(attendance.lateMinutes) > 0) || attendance.lateWaived) return null;
  const policy = await ensureCompanyPolicy(companyId);
  const latePolicy = policy.latePolicy || {};
  const { year, month, start, end } = monthBounds(attendance.date);
  const lateCount = await AttendanceRecord.countDocuments({
    companyId,
    employeeId,
    date: { $gte: start, $lte: end },
    lateMinutes: { $gt: 0 },
    lateWaived: { $ne: true },
  });
  const threshold = Number(latePolicy.warningAfterLates ?? 3);
  const shouldWarn = lateCount === threshold || (lateCount > threshold && latePolicy.sendWarningOnEachLate);
  if (!shouldWarn) return null;

  const existing = await LateWarning.findOne({ companyId, attendanceId: attendance._id });
  if (existing) return existing;

  const employee = await Employee.findOne({ _id: employeeId, companyId }).select('userId firstName lastName');
  const message = `${employee?.firstName || 'Employee'} has ${lateCount} late arrival(s) in ${year}-${String(month).padStart(2, '0')}.`;
  const warning = await LateWarning.create({
    companyId,
    employeeId,
    attendanceId: attendance._id,
    year,
    month,
    lateCount,
    lateMinutes: attendance.lateMinutes,
    message,
  });

  if (employee?.userId) {
    await NotificationService.sendNotification({
      companyId,
      recipientId: employee.userId,
      title: 'Late arrival warning',
      message,
      type: 'WARNING',
      category: 'ATTENDANCE',
      data: { attendanceId: attendance._id, lateCount },
    });
  }
  return warning;
}

export async function waiveLateAttendance({ companyId, attendanceId, reason, actor }) {
  const why = String(reason || '').trim();
  if (why.length < 3) throw new ApiError(400, 'A waive reason of at least 3 characters is required.');
  const record = await AttendanceRecord.findOne({ _id: attendanceId, companyId });
  if (!record) throw new ApiError(404, 'Attendance record not found.');
  if (!(Number(record.lateMinutes) > 0)) throw new ApiError(400, 'This attendance record has no late minutes to waive.');
  await assertPayrollMonthUnlocked(companyId, record.date);

  record.lateWaived = true;
  record.lateWaiveReason = why;
  record.lateWaivedBy = actor?._id || actor?.id;
  record.lateWaivedAt = new Date();
  await record.save();

  await AuditLog.create({
    companyId,
    performedBy: actor?._id || actor?.id,
    action: 'ATTENDANCE_LATE_WAIVED',
    targetResource: 'AttendanceRecord',
    targetId: record._id,
    details: { reason: why, date: record.date, lateMinutes: record.lateMinutes, employeeId: record.employeeId },
  });
  return record;
}

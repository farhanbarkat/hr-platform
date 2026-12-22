import { Employee } from '../models/employee.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';

const isValidDateString = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '');

export async function resolveEmployeeScheduleForDate(employeeId, dateString, companyId) {
  if (!isValidDateString(dateString)) throw new Error('dateString must use YYYY-MM-DD format.');

  const [employee, roster] = await Promise.all([
    Employee.findOne({ _id: employeeId, companyId }).select('shiftId').lean(),
    ShiftRoster.findOne({ companyId, employeeId, date: dateString })
      .populate('shiftId', 'name startTime endTime gracePeriodOverride weeklyOffDays isFlexibleTiming requiredWorkMinutes')
      .lean(),
  ]);
  if (!employee) return null;

  let shift = roster?.shiftId || null;
  if (!shift && !roster) {
    const targetDate = new Date(`${dateString}T00:00:00.000Z`);
    const assignment = await ShiftAssignment.findOne({
      companyId,
      employeeId,
      status: 'ACTIVE',
      startDate: { $lte: targetDate },
      $or: [{ endDate: null }, { endDate: { $gte: targetDate } }],
    }).populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride weeklyOffDays isFlexibleTiming requiredWorkMinutes').lean();
    shift = assignment?.shiftTemplateId || null;
  }
  if (!shift && !roster && employee.shiftId) {
    shift = await ShiftTemplate.findOne({ _id: employee.shiftId, companyId, isActive: true }).lean();
  }

  const weekday = new Date(`${dateString}T00:00:00.000Z`).getUTCDay();
  const isDayOff = roster
    ? Boolean(roster.isDayOff)
    : Boolean(shift?.weeklyOffDays?.includes(weekday));

  return {
    source: roster ? 'ROSTER' : 'DEFAULT_SHIFT',
    isDayOff,
    isFlexibleTiming: Boolean(shift?.isFlexibleTiming),
    startTime: roster?.customStartTime || shift?.startTime || null,
    endTime: roster?.customEndTime || shift?.endTime || null,
    graceMinutes: shift?.gracePeriodOverride ?? null,
    shiftName: shift?.name || (isDayOff ? 'Day Off' : 'Unassigned'),
    requiredWorkMinutes: shift?.requiredWorkMinutes || 480,
    notes: roster?.notes || '',
  };
}

export async function getEmployeeMonthlyScheduledDays(employeeId, year, month, companyId) {
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let workingDays = 0;
  let dayOffDays = 0;
  for (let day = 1; day <= totalDays; day += 1) {
    const dateString = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const schedule = await resolveEmployeeScheduleForDate(employeeId, dateString, companyId);
    if (schedule?.isDayOff) dayOffDays += 1;
    else workingDays += 1;
  }
  return { totalDays, workingDays, dayOffDays };
}

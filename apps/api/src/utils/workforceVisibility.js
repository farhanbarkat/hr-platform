import { calendarDateKey } from './attendanceReportWindow.js';
import { isExitedEmployment } from './shiftDates.js';

export function loginIsOff(employee) {
  const status = String(employee?.userId?.status || employee?.loginStatus || '').toLowerCase();
  return status === 'disabled';
}

export function hasLeftWorkforce(employee) {
  if (!employee || typeof employee !== 'object') return false;
  return isExitedEmployment(employee.employmentStatus) || loginIsOff(employee);
}

/**
 * Daily attendance desk: keep historical days a person actually worked,
 * and drop them from today onward once exit has turned login off.
 */
export function includeOnDailyAttendance(employee, date, today) {
  if (!employee || typeof employee !== 'object') return false;
  const joinKey = calendarDateKey(employee.dateOfJoining || employee.joiningDate);
  const exitKey = calendarDateKey(employee.lastWorkingDate);
  if (joinKey && date < joinKey) return false;
  if (exitKey && date > exitKey) return false;
  if (!hasLeftWorkforce(employee)) return true;
  return Boolean(date && today && date < today);
}

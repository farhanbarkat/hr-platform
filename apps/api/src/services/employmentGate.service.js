import { ApiError } from '../utils/ApiError.js';
import { calendarDateKey } from '../utils/attendanceReportWindow.js';
import { companyTodayIso } from '../utils/companyCalendar.js';

const LEFT = new Set(['TERMINATED', 'RESIGNED']);

export function lastWorkingDateKey(employee) {
  return calendarDateKey(employee?.lastWorkingDate);
}

export function joiningDateKey(employee) {
  return calendarDateKey(employee?.dateOfJoining || employee?.joiningDate);
}

export function assertEmployeeCanPunch(employee, dateStr) {
  if (!employee) throw new ApiError(404, 'Employee record not found.');
  if (LEFT.has(String(employee.employmentStatus || '').toUpperCase())) {
    throw new ApiError(400, 'This employee is no longer active for attendance.');
  }
  const joinKey = joiningDateKey(employee);
  if (joinKey && dateStr && dateStr < joinKey) {
    throw new ApiError(400, `Attendance is closed before the joining date (${joinKey}).`);
  }
  const exitKey = lastWorkingDateKey(employee);
  if (exitKey && dateStr && dateStr > exitKey) {
    throw new ApiError(400, `Attendance is closed after the last working day (${exitKey}).`);
  }
}

export function assertEmployeeCanRequest(employee, todayKey) {
  if (!employee) throw new ApiError(404, 'Employee record not found.');
  if (LEFT.has(String(employee.employmentStatus || '').toUpperCase())) {
    throw new ApiError(400, 'This employee can no longer submit HR requests.');
  }
  if (employee.finalSettlementPayslipId) {
    throw new ApiError(400, 'Requests are closed after the final settlement has been issued.');
  }
  const exitKey = lastWorkingDateKey(employee);
  if (exitKey && todayKey && todayKey > exitKey) {
    throw new ApiError(400, `Requests are closed after the last working day (${exitKey}).`);
  }
}

export async function guardEmployeeCanPunch(employee, dateStr, company) {
  const { freezeOpenRequestsIfPastLastWorkingDay } = await import('./exitFreeze.service.js');
  await freezeOpenRequestsIfPastLastWorkingDay(employee, company);
  assertEmployeeCanPunch(employee, dateStr);
}

export async function guardEmployeeCanRequest(employee, company) {
  const { freezeOpenRequestsIfPastLastWorkingDay } = await import('./exitFreeze.service.js');
  await freezeOpenRequestsIfPastLastWorkingDay(employee, company);
  assertEmployeeCanRequest(employee, companyTodayIso(company));
}

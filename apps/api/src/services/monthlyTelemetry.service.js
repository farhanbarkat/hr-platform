import { AttendanceRecord } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { Task } from '../models/task.model.js';
import { LoanRepayment } from '../models/loanRepayment.model.js';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { hydrateDefaultShifts, loadScheduleContext, resolveScheduleFromContext } from '../utils/shiftResolver.js';
import { resolveReportDay } from '../utils/attendanceReportWindow.js';
import { isOpenPastPunch, overnightShiftStillOpen } from './attendanceDisplay.service.js';

const toNumber = (value) => (value == null ? 0 : Number(value.toString()));

export const monthBounds = (month, year) => {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    lastDay,
    startDate: `${year}-${String(month).padStart(2, '0')}-01`,
    endDate: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    start: new Date(year, month - 1, 1),
    end: new Date(year, month - 1, lastDay, 23, 59, 59, 999),
  };
};

export const formatEmployee = (employee) => ({
  _id: employee._id,
  employeeId: employee.employeeId,
  name: `${employee.firstName} ${employee.lastName}`.trim(),
  firstName: employee.firstName,
  lastName: employee.lastName,
  departmentId: employee.departmentId?._id || employee.departmentId || null,
  department: employee.departmentId?.name || 'Unassigned',
  designation: employee.designation,
  dateOfJoining: employee.dateOfJoining || employee.joiningDate || null,
});

const groupByEmployee = (rows, key = 'employeeId') => {
  const map = new Map();
  for (const row of rows) {
    const id = String(row[key]?._id || row[key] || '');
    if (!id) continue;
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(row);
  }
  return map;
};

const leaveOnDate = (leaves, date) => leaves.find((item) =>
  item.startDate <= new Date(`${date}T23:59:59.999`) &&
  item.endDate >= new Date(`${date}T00:00:00.000`) &&
  item.status === 'APPROVED'
);

export function buildEmployeeReport({
  employee,
  bounds,
  todayKey,
  holidays,
  scheduleContext,
  attendance = [],
  leaves = [],
  tasks = [],
  repayments = [],
  claims = [],
  includeDetails = false,
  timezone = 'Asia/Karachi',
}) {
  const attendanceByDate = new Map(attendance.map((record) => [record.date, record]));
  const approvedLeaves = leaves.filter((leave) => leave.status === 'APPROVED');
  let leaveDaysInMonth = 0;

  const dailyTimeline = [];
  let scheduledWorkingDays = 0;
  let weeklyOffDays = 0;
  for (let day = 1; day <= bounds.lastDay; day += 1) {
    const date = `${bounds.startDate.slice(0, 7)}-${String(day).padStart(2, '0')}`;
    const schedule = resolveScheduleFromContext(scheduleContext, employee, date);
    const record = attendanceByDate.get(date);
    const leave = leaveOnDate(leaves, date);
    const fullLeave = Boolean(leave && (!leave.dayType || leave.dayType === 'FULL'));
    const resolved = resolveReportDay({
      date,
      joiningDate: employee.dateOfJoining || employee.joiningDate,
      lastWorkingDate: employee.lastWorkingDate,
      todayKey,
      recordStatus: record?.status || null,
      isWeeklyOff: Boolean(schedule?.isDayOff),
      hasHoliday: holidays.has(date),
      hasLeave: fullLeave || Boolean(leave && !record),
      openPastPunch: isOpenPastPunch(record, date, todayKey, { timezone }),
      overnightStillOpen: overnightShiftStillOpen(record, date, todayKey, new Date(), timezone),
      lateMinutes: record?.lateMinutes || 0,
    });
    if (resolved.include && leave && leave.dayType && leave.dayType !== 'FULL' && !record && resolved.status === 'ON_LEAVE') {
      resolved.status = 'HALF_DAY_LEAVE';
    }
    if (!resolved.include) continue;
    const status = resolved.status;
    if (status === 'ON_LEAVE') leaveDaysInMonth += leave?.dayType && leave.dayType !== 'FULL' ? 0.5 : 1;
    else if (status === 'HALF_DAY_LEAVE') leaveDaysInMonth += 0.5;
    if (status === 'WEEKLY_OFF') weeklyOffDays += 1;
    else if (status !== 'HOLIDAY') scheduledWorkingDays += 1;
    if (!includeDetails) {
      dailyTimeline.push({
        status,
        workedMinutes: record?.totalWorkingMinutes || 0,
        lateMinutes: record?.lateMinutes || 0,
        overtimeMinutes: record?.overtimeMinutes || 0,
      });
      continue;
    }
    dailyTimeline.push({
      date,
      day: new Date(`${date}T00:00:00.000Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      scheduledShift: record?.scheduledStart && record?.scheduledEnd
        ? `${schedule?.shiftName || 'Shift'} ${record.scheduledStart}-${record.scheduledEnd}`
        : (schedule?.startTime && schedule?.endTime
          ? `${schedule.shiftName || 'Unassigned'} ${schedule.startTime}-${schedule.endTime}`
          : (schedule?.shiftName || 'Unassigned')),
      punchIn: record?.checkInTime || null,
      punchOut: record?.checkOutTime || null,
      workedMinutes: record?.totalWorkingMinutes || 0,
      lateMinutes: record?.lateMinutes || 0,
      earlyLeaveMinutes: record?.earlyLeaveMinutes || 0,
      overtimeMinutes: record?.overtimeMinutes || 0,
      status,
    });
  }

  const presentDays = dailyTimeline.filter((day) => ['PRESENT', 'LATE'].includes(day.status)).length;
  const halfDays = dailyTimeline.filter((day) => day.status === 'HALF_DAY').length;
  const lateDays = dailyTimeline.filter((day) => day.status === 'LATE' || day.lateMinutes > 0);
  const totalWorkedMinutes = dailyTimeline.reduce((total, day) => total + day.workedMinutes, 0);
  const overtimeMinutes = dailyTimeline.reduce((total, day) => total + day.overtimeMinutes, 0);
  const completedTasks = tasks.filter((task) => task.status === 'COMPLETED').length;
  const totalExpenses = claims.filter((claim) => claim.status === 'APPROVED')
    .reduce((total, claim) => total + toNumber(claim.amount), 0);
  const totalLoanDeduction = repayments.reduce((total, repayment) => total + toNumber(repayment.amount), 0);

  return {
    employee: formatEmployee(employee),
    metrics: {
      scheduledWorkingDays,
      presentDays,
      absentDays: dailyTimeline.filter((day) => day.status === 'ABSENT').length,
      halfDays,
      lateCount: lateDays.length,
      totalLateMinutes: dailyTimeline.reduce((total, day) => total + day.lateMinutes, 0),
      approvedLeaveDays: leaveDaysInMonth,
      weeklyOffDays,
      totalWorkedHours: Number((totalWorkedMinutes / 60).toFixed(2)),
      overtimeHours: Number((overtimeMinutes / 60).toFixed(2)),
      tasksAssigned: tasks.length,
      tasksCompleted: completedTasks,
      monthlyLoanDeduction: Number(totalLoanDeduction.toFixed(2)),
      approvedExpensesTotal: Number(totalExpenses.toFixed(2)),
    },
    dailyTimeline: includeDetails ? dailyTimeline : [],
    leaves: includeDetails ? leaves : [],
    tasks: includeDetails ? tasks : [],
    repayments: includeDetails ? repayments : [],
    claims: includeDetails ? claims : [],
  };
}

export async function loadMonthlyTelemetryReports({
  companyId,
  employees,
  bounds,
  todayKey,
  holidays,
  includeDetails = false,
  timezone = 'Asia/Karachi',
}) {
  const employeeIds = employees.map((employee) => employee._id);
  if (!employeeIds.length) return [];

  const dateQuery = { $gte: bounds.startDate, $lte: bounds.endDate };
  const dateRangeQuery = {
    startDate: { $lte: bounds.end },
    endDate: { $gte: bounds.start },
  };
  const activityRange = { $gte: bounds.start, $lte: bounds.end };

  const [attendance, leaves, tasks, repayments, claims, scheduleContext] = await Promise.all([
    AttendanceRecord.find({ companyId, employeeId: { $in: employeeIds }, date: dateQuery }).lean(),
    LeaveRequest.find({ companyId, employeeId: { $in: employeeIds }, ...dateRangeQuery }).sort({ startDate: 1 }).lean(),
    Task.find({
      companyId,
      assignedTo: { $in: employeeIds },
      $or: [{ deadline: activityRange }, { updatedAt: activityRange }, { createdAt: activityRange }],
    }).sort({ deadline: 1 }).lean(),
    includeDetails
      ? LoanRepayment.find({
        companyId,
        employeeId: { $in: employeeIds },
        repaymentDate: { $gte: bounds.start, $lte: bounds.end },
        status: 'APPLIED',
      }).lean()
      : Promise.resolve([]),
    includeDetails
      ? ExpenseClaim.find({
        companyId,
        employeeId: { $in: employeeIds },
        $or: [{ createdAt: activityRange }, { actionDate: activityRange }],
      }).sort({ createdAt: -1 }).lean()
      : Promise.resolve([]),
    loadScheduleContext(companyId, employeeIds, bounds.startDate, bounds.endDate),
  ]);

  await hydrateDefaultShifts(companyId, employees, scheduleContext);

  const attendanceByEmployee = groupByEmployee(attendance);
  const leavesByEmployee = groupByEmployee(leaves);
  const tasksByEmployee = groupByEmployee(tasks, 'assignedTo');
  const repaymentsByEmployee = groupByEmployee(repayments);
  const claimsByEmployee = groupByEmployee(claims);

  return employees.map((employee) => {
    const key = String(employee._id);
    return buildEmployeeReport({
      employee,
      bounds,
      todayKey,
      holidays,
      scheduleContext,
      attendance: attendanceByEmployee.get(key) || [],
      leaves: leavesByEmployee.get(key) || [],
      tasks: tasksByEmployee.get(key) || [],
      repayments: repaymentsByEmployee.get(key) || [],
      claims: claimsByEmployee.get(key) || [],
      includeDetails,
      timezone,
    });
  });
}

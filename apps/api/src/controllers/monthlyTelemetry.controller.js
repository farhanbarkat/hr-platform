import mongoose from 'mongoose';
import { Employee } from '../models/employee.model.js';
import { Department } from '../models/department.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { Task } from '../models/task.model.js';
import { LoanRepayment } from '../models/loanRepayment.model.js';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { excludeCompanyOwners } from '../utils/workforceScope.js';
import { resolveReportDay, todayDateKey } from '../utils/attendanceReportWindow.js';
import { Company } from '../models/company.model.js';
import { companyTimeZone, companyTodayIso } from '../utils/companyCalendar.js';
import { flagPastOpenPunches, holidaySetForRange, isOpenPastPunch } from '../services/attendanceDisplay.service.js';

const activeStatuses = ['ACTIVE', 'PROBATION', 'ON_LEAVE'];
const toNumber = (value) => (value == null ? 0 : Number(value.toString()));

const monthBounds = (month, year) => {
  const lastDay = new Date(year, month, 0).getDate();
  return {
    lastDay,
    startDate: `${year}-${String(month).padStart(2, '0')}-01`,
    endDate: `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    start: new Date(year, month - 1, 1),
    end: new Date(year, month - 1, lastDay, 23, 59, 59, 999),
  };
};

const getScope = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  if (role === 'MANAGER') {
    return {
      $or: [
        { reportingManagerId: req.user.employeeId },
        { managerId: req.user.employeeId },
      ],
    };
  }
  if (role === 'EMPLOYEE') return { _id: req.user.employeeId };
  return {};
};

const formatEmployee = (employee) => ({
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

const getEmployeeData = async ({ employee, companyId, bounds, todayKey, holidays }) => {
  const employeeId = employee._id;
  const dateQuery = { $gte: bounds.startDate, $lte: bounds.endDate };
  const dateRangeQuery = {
    startDate: { $lte: bounds.end },
    endDate: { $gte: bounds.start },
  };
  const activityRange = { $gte: bounds.start, $lte: bounds.end };

  const [attendance, leaves, tasks, repayments, claims] = await Promise.all([
    AttendanceRecord.find({ companyId, employeeId, date: dateQuery }).lean(),
    LeaveRequest.find({ companyId, employeeId, ...dateRangeQuery }).sort({ startDate: 1 }).lean(),
    Task.find({
      companyId,
      assignedTo: employeeId,
      $or: [{ deadline: activityRange }, { updatedAt: activityRange }, { createdAt: activityRange }],
    }).sort({ deadline: 1 }).lean(),
    LoanRepayment.find({
      companyId,
      employeeId,
      repaymentDate: { $gte: bounds.start, $lte: bounds.end },
      status: 'APPLIED',
    }).lean(),
    ExpenseClaim.find({
      companyId,
      employeeId,
      $or: [{ createdAt: activityRange }, { actionDate: activityRange }],
    }).sort({ createdAt: -1 }).lean(),
  ]);

  const attendanceByDate = new Map(attendance.map((record) => [record.date, record]));
  const approvedLeaves = leaves.filter((leave) => leave.status === 'APPROVED');
  const leaveDaysInMonth = approvedLeaves.reduce((total, leave) => {
    const start = Math.max(leave.startDate.getTime(), bounds.start.getTime());
    const end = Math.min(leave.endDate.getTime(), bounds.end.getTime());
    return total + Math.max(0, Math.round((end - start) / 86400000) + 1) * (leave.dayType === 'FULL' ? 1 : 0.5);
  }, 0);

  const dailyTimeline = [];
  let scheduledWorkingDays = 0;
  let weeklyOffDays = 0;
  for (let day = 1; day <= bounds.lastDay; day += 1) {
    const date = `${bounds.startDate.slice(0, 7)}-${String(day).padStart(2, '0')}`;
    const schedule = await resolveEmployeeScheduleForDate(employeeId, date, companyId);
    const record = attendanceByDate.get(date);
    const leave = leaves.find((item) =>
      item.startDate <= new Date(`${date}T23:59:59.999`) &&
      item.endDate >= new Date(`${date}T00:00:00.000`) &&
      item.status === 'APPROVED'
    );
    const isWeeklyOff = Boolean(schedule?.isDayOff);
    const fullLeave = Boolean(leave && (!leave.dayType || leave.dayType === 'FULL'));
    const resolved = resolveReportDay({
      date,
      joiningDate: employee.dateOfJoining || employee.joiningDate,
      lastWorkingDate: employee.lastWorkingDate,
      todayKey,
      recordStatus: record?.status || null,
      isWeeklyOff,
      hasHoliday: holidays.has(date),
      hasLeave: fullLeave || Boolean(leave && !record),
      openPastPunch: isOpenPastPunch(record, date, todayKey),
    });
    if (resolved.include && leave && leave.dayType && leave.dayType !== 'FULL' && !record && resolved.status === 'ON_LEAVE') {
      resolved.status = 'HALF_DAY_LEAVE';
    }
    if (!resolved.include) continue;
    const status = resolved.status;
    if (status === 'WEEKLY_OFF') weeklyOffDays += 1;
    else if (status !== 'HOLIDAY') scheduledWorkingDays += 1;
    dailyTimeline.push({
      date,
      day: new Date(`${date}T00:00:00.000Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      scheduledShift: schedule?.shiftName || 'Unassigned',
      punchIn: record?.checkInTime || null,
      punchOut: record?.checkOutTime || null,
      workedMinutes: record?.totalWorkingMinutes || 0,
      lateMinutes: record?.lateMinutes || 0,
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
    dailyTimeline,
    leaves,
    tasks,
    repayments,
    claims,
  };
};

export const getMonthlyTelemetry = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const month = Number(req.query.month);
  const year = Number(req.query.year);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !/^\d{4}$/.test(String(req.query.year))) {
    throw new ApiError(400, 'month (1-12) and year (YYYY) are required.');
  }
  if (!mongoose.Types.ObjectId.isValid(companyId)) throw new ApiError(400, 'Company context is missing.');

  const bounds = monthBounds(month, year);
  const company = await Company.findById(companyId);
  const todayKey = todayDateKey(new Date(), companyTimeZone(company));
  await flagPastOpenPunches(companyId, companyTodayIso(company));
  const holidays = await holidaySetForRange(company, bounds.startDate, bounds.endDate);
  const scope = getScope(req);
  if (req.user?.role === 'MANAGER' && !req.user?.employeeId) {
    throw new ApiError(403, 'Manager account is not linked to an employee profile.');
  }
  if (req.user?.role === 'EMPLOYEE' && !scope._id) {
    throw new ApiError(403, 'Employee account is not linked to an employee profile.');
  }

  const employeeFilter = {
    companyId,
    employmentStatus: { $in: activeStatuses },
    ...scope,
  };
  if (req.query.departmentId) {
    if (!mongoose.Types.ObjectId.isValid(req.query.departmentId)) throw new ApiError(400, 'Invalid departmentId.');
    employeeFilter.departmentId = req.query.departmentId;
  }
  if (req.query.employeeId) {
    if (!mongoose.Types.ObjectId.isValid(req.query.employeeId)) throw new ApiError(400, 'Invalid employeeId.');
    employeeFilter._id = req.query.employeeId;
  }

  await excludeCompanyOwners(employeeFilter, companyId);
  const employees = await Employee.find(employeeFilter)
    .populate('departmentId', 'name')
    .sort({ firstName: 1, lastName: 1 })
    .lean();
  if (req.query.employeeId && !employees.length) throw new ApiError(404, 'Employee not found or outside your reporting scope.');

  const reports = await Promise.all(employees.map((employee) => getEmployeeData({ employee, companyId, bounds, todayKey, holidays })));
  if (req.query.employeeId) {
    const report = reports[0];
    return res.status(200).json(new ApiResponse(200, {
      mode: 'SPECIFIC',
      month,
      year,
      employee: report.employee,
      kpis: report.metrics,
      dailyTimeline: report.dailyTimeline,
      leaves: report.leaves,
      tasks: report.tasks,
      financials: { loanRepayments: report.repayments, expenseClaims: report.claims },
    }, 'Monthly employee telemetry retrieved successfully.'));
  }

  return res.status(200).json(new ApiResponse(200, {
    mode: 'ALL',
    month,
    year,
    totalEmployees: reports.length,
    summaryList: reports.map((report) => ({ ...report.employee, ...report.metrics })),
  }, 'Monthly workforce telemetry retrieved successfully.'));
});

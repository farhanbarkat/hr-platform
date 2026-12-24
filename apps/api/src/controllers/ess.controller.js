import mongoose from 'mongoose';
import { Employee } from '../models/employee.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import { Payslip } from '../models/payslip.model.js';
import { Task } from '../models/task.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { DateTime } from 'luxon';
import { ensureEmployeeLeaveBalances } from '../services/leaveBalance.service.js';
import { plainMoney } from '../utils/money.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { calendarDateKey } from '../utils/attendanceReportWindow.js';
import { flagPastOpenPunches, holidaySetForRange, isOpenPastPunch } from '../services/attendanceDisplay.service.js';

/**
 * Aggregated ESS Dashboard Endpoint
 * Single round-trip for optimal performance on throttled/mobile connections
 * GET /api/v1/ess/dashboard
 */
export const getEssDashboard = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;

  // 1. Resolve employee securely from authenticated user identity
  const employee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  })
    .select('firstName lastName email employeeCode designation departmentId shiftId weeklyOffDaysOverride dateOfJoining joiningDate lastWorkingDate companyId')
    .populate('departmentId', 'name')
    .lean();

  if (!employee) {
    throw new ApiError(404, 'Employee record not found for the logged-in user.');
  }

  const employeeId = employee._id;

  const company = await Company.findById(companyId);
  const { freezeOpenRequestsIfPastLastWorkingDay } = await import('../services/exitFreeze.service.js');
  await freezeOpenRequestsIfPastLastWorkingDay({ ...employee, companyId }, company);
  const timezone = company?.defaultTimezone || company?.timezone || 'Asia/Karachi';
  const now = DateTime.now().setZone(timezone);
  const startOfMonth = now.startOf('month').toFormat('yyyy-MM-dd');
  const endOfMonth = now.endOf('month').toFormat('yyyy-MM-dd');
  await flagPastOpenPunches(companyId, now.toFormat('yyyy-MM-dd'));
  const holidays = await holidaySetForRange(company, startOfMonth, endOfMonth);

  // New hires and newly added leave types get their quota before we read it.
  await ensureEmployeeLeaveBalances(companyId, employeeId, now.year);

  // 2. Execute parallel server-side queries
  const [
    monthlyAttendance,
    leaveBalances,
    recentLeaves,
    recentPayslips,
    activeTasks,
  ] = await Promise.all([
    // A. Current Month Attendance Records
    AttendanceRecord.find({
      employeeId,
      companyId,
      date: { $gte: startOfMonth, $lte: endOfMonth },
    })
      .select('date status checkInTime checkOutTime totalWorkingMinutes lateMinutes')
      .sort({ date: -1 })
      .lean(),

    // B. Leave Quota Balances
    LeaveBalance.find({
      employeeId,
      companyId,
      year: now.year,
    })
      .select('leaveTypeId allotted used pending remaining')
      .populate('leaveTypeId', 'name code isPaid isActive')
      .lean(),

    // C. Recent Leave Requests (Last 5)
    LeaveRequest.find({
      employeeId,
      companyId,
    })
      .select('leaveTypeId startDate endDate totalDays status reason createdAt rejectionReason')
      .populate('leaveTypeId', 'name code isPaid')
      .sort({ createdAt: -1 })
      .limit(5)
      .lean(),

    // D. Latest Available Payslips (Last 6 months)
    Payslip.find({
      employeeId,
      companyId,
      // Only released payslips; drafts (CALCULATED) are still under HR review.
      status: { $in: ['PUBLISHED', 'APPROVED', 'PAID'] },
    })
      .select('payPeriodMonth payPeriodYear period payslipType netPay earnings expenseReimbursement totalDeductions deductions status generatedAt')
      .sort({ 'period.year': -1, 'period.month': -1, payPeriodYear: -1, payPeriodMonth: -1 })
      .limit(6)
      .lean(),

    // E. Assigned Active Tasks (TODO & IN_PROGRESS)
    Task.find({
      assignedTo: employeeId,
      companyId,
      status: { $in: ['TODO', 'IN_PROGRESS'] },
    })
      .select('title description priority deadline status createdAt')
      .sort({ deadline: 1 })
      .limit(10)
      .lean(),
  ]);

  const approvedLeaves = await LeaveRequest.find({
    employeeId,
    companyId,
    status: 'APPROVED',
    startDate: { $lte: new Date(`${endOfMonth}T23:59:59.999Z`) },
    endDate: { $gte: new Date(`${startOfMonth}T00:00:00.000Z`) },
  }).select('startDate endDate dayType').lean();

  const leaveOn = (dateKey) => approvedLeaves.find((leave) => {
    const start = new Date(leave.startDate).toISOString().slice(0, 10);
    const end = new Date(leave.endDate).toISOString().slice(0, 10);
    return dateKey >= start && dateKey <= end;
  });

  const [rosters, defaultShift] = await Promise.all([
    ShiftRoster.find({
      companyId,
      employeeId,
      date: { $gte: startOfMonth, $lte: endOfMonth },
    }).select('date isDayOff').lean(),
    employee.shiftId
      ? ShiftTemplate.findOne({ _id: employee.shiftId, companyId, isActive: true }).select('weeklyOffDays').lean()
      : Promise.resolve(null),
  ]);
  const rosterByDate = new Map(rosters.map((roster) => [roster.date, roster]));
  const offDays = Array.isArray(employee.weeklyOffDaysOverride) && employee.weeklyOffDaysOverride.length
    ? employee.weeklyOffDaysOverride
    : (Array.isArray(defaultShift?.weeklyOffDays) ? defaultShift.weeklyOffDays : []);
  const joinKey = calendarDateKey(employee.dateOfJoining || employee.joiningDate);
  const exitKey = calendarDateKey(employee.lastWorkingDate);

  const todayKey = now.toFormat('yyyy-MM-dd');
  const attendanceByDate = new Map(monthlyAttendance.map((row) => [String(row.date).slice(0, 10), row]));
  let presentDays = 0;
  let absentDays = 0;
  let leaveDays = 0;
  let lateDays = 0;
  let halfDays = 0;
  for (let day = DateTime.fromISO(startOfMonth, { zone: timezone }); day <= now && day.toFormat('yyyy-MM') === now.toFormat('yyyy-MM'); day = day.plus({ days: 1 })) {
    const key = day.toFormat('yyyy-MM-dd');
    if (key > todayKey) break;
    if (joinKey && key < joinKey) continue;
    if (exitKey && key > exitKey) continue;
    const leave = leaveOn(key);
    if (leave && (!leave.dayType || leave.dayType === 'FULL')) {
      leaveDays += 1;
      continue;
    }
    const roster = rosterByDate.get(key);
    const weeklyOff = roster ? Boolean(roster.isDayOff) : offDays.includes(new Date(`${key}T00:00:00.000Z`).getUTCDay());
    if (weeklyOff || holidays.has(key)) continue;
    const record = attendanceByDate.get(key);
    if (leave) leaveDays += 0.5;
    if (!record) {
      if (key < todayKey) absentDays += leave ? 0.5 : 1;
      continue;
    }
    const openPast = isOpenPastPunch(record, key, todayKey);
    if (['PRESENT', 'LATE'].includes(record.status) && !openPast) presentDays += 1;
    if (record.status === 'HALF_DAY' && !openPast) halfDays += 1;
    if (record.status === 'ABSENT' || record.status === 'MISSING_CHECKOUT' || openPast) {
      absentDays += leave ? 0.5 : 1;
    }
    if (record.lateMinutes > 0 && !openPast) lateDays += 1;
  }

  const attendanceSummary = {
    totalLoggedDays: monthlyAttendance.length,
    presentDays,
    absentDays,
    leaveDays,
    lateDays,
    halfDays,
    currentMonthRecords: monthlyAttendance.slice(0, 7),
  };

  // Annotate overdue flags on tasks
  const tasksWithOverdue = activeTasks.map((t) => ({
    ...t,
    isOverdue: t.deadline && new Date() > new Date(t.deadline),
  }));

  // 4. Return compact aggregated response
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        profile: {
          employeeId: employee._id,
          employeeCode: employee.employeeCode,
          name: `${employee.firstName} ${employee.lastName}`,
          email: employee.email,
          designation: employee.designation,
          department: employee.departmentId?.name || 'Unassigned',
        },
        attendance: attendanceSummary,
        leaves: {
          balances: leaveBalances,
          recentRequests: recentLeaves,
        },
        payslips: plainMoney(recentPayslips),
        tasks: {
          activeCount: tasksWithOverdue.length,
          overdueCount: tasksWithOverdue.filter((t) => t.isOverdue).length,
          items: tasksWithOverdue,
        },
      },
      'ESS Dashboard data aggregated successfully.'
    )
  );
});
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
    .select('firstName lastName email employeeCode designation departmentId shiftId joiningDate')
    .populate('departmentId', 'name')
    .lean();

  if (!employee) {
    throw new ApiError(404, 'Employee record not found for the logged-in user.');
  }

  const employeeId = employee._id;

  const company = await Company.findById(companyId).select('defaultTimezone timezone');
  const timezone = company?.defaultTimezone || company?.timezone || 'Asia/Karachi';
  const now = DateTime.now().setZone(timezone);
  const startOfMonth = now.startOf('month').toFormat('yyyy-MM-dd');
  const endOfMonth = now.endOf('month').toFormat('yyyy-MM-dd');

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

  // 3. Compute lightweight summary metrics
  const attendanceSummary = {
    totalLoggedDays: monthlyAttendance.length,
    presentDays: monthlyAttendance.filter((a) =>
      ['PRESENT', 'LATE', 'HALF_DAY'].includes(a.status)
    ).length,
    absentDays: monthlyAttendance.filter((a) => a.status === 'ABSENT').length,
    lateDays: monthlyAttendance.filter((a) => a.lateMinutes > 0).length,
    halfDays: monthlyAttendance.filter((a) => a.status === 'HALF_DAY').length,
    currentMonthRecords: monthlyAttendance.slice(0, 7), // Last 7 records for quick chart/feed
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
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import { ExpenseClaim } from '../models/expenseClaim.model.js';
import { Loan } from '../models/loan.model.js';
import { AttendanceCorrection } from '../models/attendanceCorrection.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { ShiftSwapRequest } from '../models/shiftSwapRequest.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { companyTodayIso } from '../utils/companyCalendar.js';
import { lastWorkingDateKey } from './employmentGate.service.js';

async function releasePendingLeave(request) {
  if (!request.quotaReserved) return;
  const year = new Date(request.startDate).getUTCFullYear();
  await LeaveBalance.updateOne(
    { companyId: request.companyId, employeeId: request.employeeId, leaveTypeId: request.leaveTypeId, year },
    [{ $set: { pending: { $max: [0, { $subtract: ['$pending', request.totalDays] }] } } }]
  );
}

export async function freezePendingRequestsForExit(companyId, employeeId, reason = 'Cancelled because the exit process closed open requests.') {
  const pendingLeaves = await LeaveRequest.find({
    companyId,
    employeeId,
    status: { $in: ['PENDING_MANAGER', 'PENDING_HR'] },
  });
  for (const request of pendingLeaves) {
    await releasePendingLeave(request);
    request.status = 'CANCELLED';
    request.quotaReserved = false;
    request.rejectionReason = reason;
    await request.save();
  }

  await ExpenseClaim.updateMany(
    { companyId, employeeId, status: { $in: ['PENDING', 'PENDING_MANAGER', 'PENDING_HR'] } },
    {
      $set: {
        status: 'REJECTED',
        rejectionReason: reason,
        actionDate: new Date(),
      },
    }
  );

  await Loan.updateMany(
    { companyId, employeeId, status: { $in: ['APPLIED', 'PENDING', 'PENDING_MANAGER', 'PENDING_HR'] } },
    {
      $set: {
        status: 'CANCELLED',
        rejectionReason: reason,
      },
    }
  );

  await AttendanceCorrection.updateMany(
    { companyId, employeeId, status: 'PENDING' },
    {
      $set: {
        status: 'REJECTED',
        reviewNote: reason,
        reviewedAt: new Date(),
      },
    }
  );

  await AttendanceRecord.updateMany(
    { companyId, employeeId, overtimeStatus: 'PENDING', overtimeMinutes: { $gt: 0 } },
    { $set: { overtimeStatus: 'REJECTED' } }
  );

  await ShiftSwapRequest.updateMany(
    {
      companyId,
      status: { $in: ['PENDING_PEER_ACCEPTANCE', 'PENDING_MANAGER_APPROVAL'] },
      $or: [{ requesterId: employeeId }, { targetEmployeeId: employeeId }],
    },
    { $set: { status: 'CANCELLED' } }
  );
}

export async function freezeOpenRequestsIfPastLastWorkingDay(employee, company) {
  if (!employee?._id || !employee?.companyId) return false;
  const today = companyTodayIso(company);
  const exitKey = lastWorkingDateKey(employee);
  if (!exitKey || !today || today <= exitKey) return false;
  await freezePendingRequestsForExit(
    employee.companyId,
    employee._id,
    'Cancelled because the last working day has passed.'
  );
  return true;
}

export async function freezeCompanyPastLastWorkingDay(companyId) {
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  const today = companyTodayIso(company);
  const employees = await Employee.find({
    companyId,
    lastWorkingDate: { $ne: null },
  }).select('_id companyId lastWorkingDate').lean();

  for (const employee of employees) {
    const exitKey = lastWorkingDateKey(employee);
    if (exitKey && today > exitKey) {
      await freezePendingRequestsForExit(
        companyId,
        employee._id,
        'Cancelled because the last working day has passed.'
      );
    }
  }
}

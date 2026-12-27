import mongoose from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { Employee } from '../models/employee.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { LeaveStatusHistory } from '../models/leaveStatusHistory.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { LeaveBalance } from '../models/leaveBalance.model.js';
import {
  submitLeaveRequest,
  approveByManager,
  approveByHr,
  rejectLeaveRequest,
  cancelLeaveRequest,
  cancelApprovedLeave,
} from '../services/leaveWorkflow.service.js';
import {
  applyAllotmentChange,
  ensureEmployeeLeaveBalances,
  initializeCompanyLeaveBalances,
  provisionLeaveTypeForCompany,
  seedDefaultLeaveTypes,
} from '../services/leaveBalance.service.js';
import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';
import { companyTodayIso } from '../utils/companyCalendar.js';

const companyLeaveYear = async (companyId, requestedYear) => {
  if (requestedYear) return Number(requestedYear);
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  return Number(companyTodayIso(company).slice(0, 4));
};
import { ensureEmployeeForUser } from '../services/teamMember.service.js';
import { sendEmail } from '../utils/sendEmail.js';
import { emitApprovalChange } from '../sockets/realtime.js';
import { leaveDecisionEmail, leaveSubmittedEmail } from '../utils/emailTemplates.js';

const employeeDisplayName = (emp) =>
  `${emp?.firstName || ''} ${emp?.lastName || ''}`.trim() || emp?.name || 'An employee';

const leaveEmailDetails = async (request) => {
  const [employee, leaveType] = await Promise.all([
    Employee.findOne({ _id: request.employeeId, companyId: request.companyId }).lean(),
    LeaveType.findById(request.leaveTypeId).select('name').lean(),
  ]);
  return {
    employee,
    leaveDetails: {
      leaveType: leaveType?.name,
      startDate: request.startDate,
      endDate: request.endDate,
      totalDays: request.totalDays,
    },
  };
};

// Tell the next approver a leave request is waiting (manager stage, else HR).
// Email problems are logged and never fail the request.
const notifyLeaveApprovers = async (request) => {
  try {
    const { employee, leaveDetails } = await leaveEmailDetails(request);
    const employeeName = employeeDisplayName(employee);
    let approvers = [];
    let stage = 'HR';

    if (request.status === 'PENDING_MANAGER') {
      const managerId = employee?.managerId || employee?.reportingManagerId || employee?.reportsTo;
      const manager = managerId
        ? await Employee.findOne({ _id: managerId, companyId: request.companyId }).lean()
        : null;
      if (manager?.email) {
        approvers = [{ email: manager.email, name: manager.firstName || manager.name }];
        stage = 'MANAGER';
      }
      const { companyToday, findActiveDelegation } = await import('../services/approvalDelegation.service.js');
      const today = await companyToday(request.companyId);
      const delegation = managerId ? await findActiveDelegation(request.companyId, managerId, today) : null;
      if (delegation) {
        const delegate = await Employee.findOne({ _id: delegation.delegateEmployeeId, companyId: request.companyId }).lean();
        if (delegate?.email && !approvers.some((person) => person.email === delegate.email)) {
          approvers.push({ email: delegate.email, name: delegate.firstName || delegate.name });
          stage = 'MANAGER';
        }
      }
    }

    if (approvers.length === 0 && ['PENDING_MANAGER', 'PENDING_HR'].includes(request.status)) {
      let hrUsers = await User.find({ companyId: request.companyId, role: 'HR', status: 'active' })
        .select('email firstName').lean();
      if (hrUsers.length === 0) {
        hrUsers = await User.find({ companyId: request.companyId, role: 'COMPANY_ADMIN', status: 'active' })
          .select('email firstName').lean();
      }
      approvers = hrUsers.map((u) => ({ email: u.email, name: u.firstName }));
    }

    for (const approver of approvers) {
      await sendEmail({
        to: approver.email,
        ...leaveSubmittedEmail({
          approverName: approver.name,
          employeeName,
          reason: request.reason,
          stage,
          ...leaveDetails,
        }),
      });
    }
  } catch (error) {
    console.error('[Leave] Failed to send approver notification email:', error.message);
  }
};

// Tell the employee their leave was approved or rejected.
const notifyLeaveDecision = async (request, note) => {
  try {
    const { employee, leaveDetails } = await leaveEmailDetails(request);
    if (!employee?.email) return;
    await sendEmail({
      to: employee.email,
      ...leaveDecisionEmail({
        firstName: employee.firstName || employee.name,
        status: request.status,
        note: note || (request.status === 'REJECTED' ? request.rejectionReason : ''),
        ...leaveDetails,
      }),
    });
  } catch (error) {
    console.error('[Leave] Failed to send leave decision email:', error.message);
  }
};


export const getEmployeeForUser = async (user) => {
  const companyId = user.companyId;
  if (!companyId) {
    throw new ApiError(400, 'Company context is required to resolve an employee.');
  }

  if (user.employeeId) {
    const emp = await Employee.findOne({ _id: user.employeeId, companyId });
    if (emp) return emp;
  }

  let employee = await Employee.findOne({ userId: user._id, companyId });
  if (employee) return employee;

  // Staff and Company Admins get a properly linked Employee record on demand
  // (the old upsert created records missing required fields).
  if (['COMPANY_ADMIN', 'HR', 'MANAGER', 'HELPDESK', 'EMPLOYEE'].includes(user.role)) {
    const fullUser = await User.findOne({ _id: user._id, companyId });
    if (fullUser) {
      employee = await ensureEmployeeForUser(fullUser);
      if (employee) return employee;
    }
  }

  throw new ApiError(404, 'Your login is not linked to an employee profile. Ask HR to complete that link.');
};

// 1. Apply Leave
export const applyLeave = asyncHandler(async (req, res) => {
  const { leaveTypeId, startDate, endDate, dayType, reason } = req.body;

  if (!leaveTypeId || !startDate || !endDate) {
    throw new ApiError(400, 'Choose a leave type, a start date, and an end date.');
  }

  const employee = await getEmployeeForUser(req.user);

  const request = await submitLeaveRequest({
    companyId: req.user.companyId,
    employeeId: employee._id,
    leaveTypeId,
    startDate,
    endDate,
    dayType: dayType || 'FULL',
    reason,
  });

  await notifyLeaveApprovers(request);
  emitApprovalChange(req.user.companyId, { category: 'LEAVE', title: 'Leave request submitted' });

  return res
    .status(201)
    .json(new ApiResponse(201, request, 'Leave request submitted. Your manager will review it first.'));
});
export const applyLeaveRequest = applyLeave;

// 2. Manager Approve (Stage 1)
export const managerApprove = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { notes } = req.body;

  const employee = await getEmployeeForUser(req.user);

  const request = await approveByManager({
    requestId: id,
    approverEmployeeId: employee._id,
    managerNotes: notes,
    companyId: req.user.companyId,
  });

  await notifyLeaveApprovers(request);
  emitApprovalChange(req.user.companyId, { category: 'LEAVE', title: 'Leave request updated' });

  return res
    .status(200)
    .json(new ApiResponse(200, request, 'Leave request approved by manager (Stage 1).'));
});
export const managerApproveRequest = managerApprove;

// 3. HR Approve (Stage 2)
export const hrApprove = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { notes, approveAsUnpaid } = req.body;

  const employee = await getEmployeeForUser(req.user);

  const request = await approveByHr({
    requestId: id,
    approverEmployeeId: employee._id,
    hrNotes: notes,
    companyId: req.user.companyId,
    approveAsUnpaid: !!approveAsUnpaid,
  });

  if (request?.status === 'APPROVED') {
    const { markApprovedLeaveAttendance } = await import('../services/leaveAttendance.service.js');
    await markApprovedLeaveAttendance(request);
    await notifyLeaveDecision(request, notes);
    const { escalateUnavailableManagerLeaves } = await import('../services/approvalDelegation.service.js');
    await escalateUnavailableManagerLeaves(req.user.companyId);
  }
  emitApprovalChange(req.user.companyId, { category: 'LEAVE', title: 'Leave request updated' });

  return res
    .status(200)
    .json(new ApiResponse(200, request, request.isUnpaidOverride ? 'Leave approved as unpaid (quota not deducted).' : 'Leave approved and deducted from the quota.'));
});
export const hrApproveRequest = hrApprove;

// 4. Reject Leave
export const rejectLeave = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  const employee = await getEmployeeForUser(req.user);

  const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  const request = await rejectLeaveRequest({
    requestId: id,
    approverEmployeeId: employee._id,
    rejectionReason: reason,
    companyId: req.user.companyId,
    asHr: permissions.includes('*') || permissions.includes('leave.approve_hr'),
  });

  await notifyLeaveDecision(request, reason);
  emitApprovalChange(req.user.companyId, { category: 'LEAVE', title: 'Leave request updated' });

  return res
    .status(200)
    .json(new ApiResponse(200, request, 'Leave request rejected successfully.'));
});
export const rejectLeaveRequest_alias = rejectLeave;
export { rejectLeave as rejectLeaveRequestHandler };

// 5. Get My Requests (ESS)
export const getMyLeaveRequests = asyncHandler(async (req, res) => {
  const { year, status } = req.query;
  const employee = await getEmployeeForUser(req.user);

  let filter = {
    companyId: req.user.companyId,
    employeeId: employee._id,
  };

  if (status) filter.status = status;
  if (year) {
    const startOfYear = new Date(`${year}-01-01`);
    const endOfYear = new Date(`${year}-12-31`);
    filter.startDate = { $gte: startOfYear, $lte: endOfYear };
  }

  const requests = await LeaveRequest.find(filter)
    .populate('leaveTypeId', 'name code isPaid')
    .sort({ createdAt: -1 });

  return res
    .status(200)
    .json(new ApiResponse(200, requests, 'Your leave requests retrieved successfully.'));
});

// 6. Get Pending Approvals (Zero-Dependency & 100% Crash-Proof)
export const getPendingApprovals = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;

  // companyId MUST exist — never make tenant scoping optional
  if (!companyId) {
    throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');
  }

  const { escalateUnavailableManagerLeaves, companyToday, delegatorIdsForDelegate } = await import('../services/approvalDelegation.service.js');
  const { freezeCompanyPastLastWorkingDay } = await import('../services/exitFreeze.service.js');
  await freezeCompanyPastLastWorkingDay(companyId);
  await escalateUnavailableManagerLeaves(companyId);

  // Confirm these match EXACTLY what's saved in LeaveRequest.status (check your model's enum)
  const filter = {
    companyId,
    status: { $in: ['PENDING_MANAGER', 'PENDING_HR'] },
  };

  // Department-scoping for Manager role (per TICKET-005C) — a Manager should only
  // see their own department's pending requests, not the whole company
  const userPermissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
  let departmentId = req.user?.departmentId;

  if (!departmentId && req.user?.employeeId) {
    const viewerEmployee = await Employee.findOne({
      _id: req.user.employeeId,
      companyId,
    }).select('departmentId');
    departmentId = viewerEmployee?.departmentId;
  }

  const seesCompanyQueue = userPermissions.includes('*')
    || userPermissions.includes('leave.approve_hr')
    || ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'].includes(String(req.user?.role || '').toUpperCase());

  // Managers see PENDING_MANAGER items assigned to them (or their dept as fallback
  // for legacy rows without assignedManagerId).
  if (!seesCompanyQueue && userPermissions.includes('leave.approve_manager')) {
    const viewerEmployee = req.user?.employeeId
      ? await Employee.findOne({ _id: req.user.employeeId, companyId }).select('_id departmentId')
      : null;
    const viewerId = viewerEmployee?._id || req.user?.employeeId;
    if (viewerId) {
      const reportIds = await Employee.find({
        companyId,
        $or: [{ managerId: viewerId }, { reportingManagerId: viewerId }],
      }).distinct('_id');
      const today = await companyToday(companyId);
      const coveredManagerIds = await delegatorIdsForDelegate(companyId, viewerId, today);
      filter.$or = [
        { status: 'PENDING_MANAGER', assignedManagerId: viewerId },
        { status: 'PENDING_MANAGER', assignedManagerId: null, employeeId: { $in: reportIds } },
        ...(coveredManagerIds.length
          ? [{ status: 'PENDING_MANAGER', assignedManagerId: { $in: coveredManagerIds } }]
          : []),
      ];
    } else if (departmentId) {
      const deptEmployeeIds = await Employee.find({
        companyId,
        departmentId,
      }).distinct('_id');
      filter.employeeId = { $in: deptEmployeeIds };
    }
  } else if (!seesCompanyQueue) {
    const viewerEmployee = req.user?.employeeId
      ? await Employee.findOne({ _id: req.user.employeeId, companyId }).select('_id')
      : await Employee.findOne({ userId: req.user._id, companyId }).select('_id');
    const today = await companyToday(companyId);
    const coveredManagerIds = viewerEmployee
      ? await delegatorIdsForDelegate(companyId, viewerEmployee._id, today)
      : [];
    if (!coveredManagerIds.length) {
      return res.status(200).json(new ApiResponse(200, [], 'Pending approvals retrieved successfully.'));
    }
    filter.status = 'PENDING_MANAGER';
    filter.assignedManagerId = { $in: coveredManagerIds };
  }

  const pendingRequests = await LeaveRequest.find(filter)
    .populate('employeeId', 'firstName lastName employeeCode departmentId')
    .populate('leaveTypeId', 'name code isPaid')
    .sort({ createdAt: 1 })
    .lean();

  return res.status(200).json(
    new ApiResponse(200, pendingRequests, 'Pending approvals retrieved successfully.')
  );
  // No try/catch here — asyncHandler already forwards real errors to your
  // error.middleware.js, which should return proper 4xx/5xx with the actual message
});

export const rejectRequest = rejectLeave;

// Employee withdraws their own pending request; reserved days return to the quota.
export const cancelMyLeaveRequest = asyncHandler(async (req, res) => {
  const employee = await getEmployeeForUser(req.user);
  const existing = await LeaveRequest.findOne({ _id: req.params.id, companyId: req.user.companyId });
  if (existing?.status === 'APPROVED') {
    const permissions = Array.isArray(req.user?.permissions) ? req.user.permissions : [];
    const asHr = permissions.includes('*')
      || permissions.includes('leave.approve_hr')
      || ['COMPANY_ADMIN', 'ADMIN', 'HR', 'SUPER_ADMIN'].includes(String(req.user.role || '').toUpperCase());
    const request = await cancelApprovedLeave({
      requestId: req.params.id,
      companyId: req.user.companyId,
      actorEmployeeId: employee._id,
      asHr,
    });
    return res.status(200).json(new ApiResponse(200, request, 'Approved leave cancelled.'));
  }
  const request = await cancelLeaveRequest({
    requestId: req.params.id,
    employeeId: employee._id,
    companyId: req.user.companyId,
  });
  return res.status(200).json(new ApiResponse(200, request, 'Leave request cancelled.'));
});
/**
 * 7. Get complete status audit timeline for a specific leave request
 */
export const getLeaveRequestTimeline = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const companyId = req.companyId || req.user?.companyId;

  const leaveRequest = await LeaveRequest.findOne({ _id: id, companyId })
    .populate('leaveTypeId', 'name code')
    .populate('employeeId', 'firstName lastName email designation employmentStatus');

  if (!leaveRequest) {
    throw new ApiError(404, 'Leave request not found.');
  }

  // If role is EMPLOYEE, restrict access to own request
  if (req.user.role === 'EMPLOYEE') {
    const employee = await Employee.findOne({
      $or: [{ userId: req.user._id }, { email: req.user.email }],
      companyId,
    });

    if (
      !employee ||
      leaveRequest.employeeId._id.toString() !== employee._id.toString()
    ) {
      throw new ApiError(
        403,
        'Access denied: You can only view your own leave history.'
      );
    }
  }

  const timeline = await LeaveStatusHistory.find({
    leaveRequestId: id,
    companyId,
  })
    .populate('actedBy', 'name email role')
    .sort({ timestamp: 1 });

  return res.status(200).json(
    new ApiResponse(
      200,
      { leaveRequest, timeline },
      'Leave request timeline retrieved.'
    )
  );
});

/**
 * 8. ESS: Get employee's full leave history with embedded timeline
 */
export const getMyLeaveHistory = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;

  const employee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  if (!employee) {
    throw new ApiError(404, 'Employee profile not found.');
  }

  const requests = await LeaveRequest.find({
    employeeId: employee._id,
    companyId,
  })
    .populate('leaveTypeId', 'name code')
    .sort({ createdAt: -1 });

  const requestIds = requests.map((r) => r._id);

  const histories = await LeaveStatusHistory.find({
    leaveRequestId: { $in: requestIds },
  })
    .populate('actedBy', 'name email role')
    .sort({ timestamp: 1 });

  const historyMap = {};

  histories.forEach((h) => {
    const key = h.leaveRequestId.toString();

    if (!historyMap[key]) {
      historyMap[key] = [];
    }

    historyMap[key].push(h);
  });

  const enrichedRequests = requests.map((r) => ({
    ...r.toObject(),
    timeline: historyMap[r._id.toString()] || [],
  }));

  return res.status(200).json(
    new ApiResponse(
      200,
      enrichedRequests,
      'Full leave history retrieved.'
    )
  );
});

/**
 * 9. PRD Success Metric: Average Leave Approval Turnaround Time
 */
export const getLeaveApprovalTurnaroundAnalytics = asyncHandler(
  async (req, res) => {
    const companyId = req.companyId || req.user?.companyId;

    const resolved = await LeaveStatusHistory.aggregate([
      {
        $match: {
          companyId: new mongoose.Types.ObjectId(companyId.toString()),
        },
      },
      {
        $sort: {
          timestamp: 1,
        },
      },
      {
        $group: {
          _id: '$leaveRequestId',

          firstEntry: {
            $first: '$$ROOT',
          },

          finalEntry: {
            $last: {
              $cond: [
                {
                  $in: [
                    '$toStatus',
                    ['APPROVED', 'REJECTED', 'CANCELLED'],
                  ],
                },
                '$$ROOT',
                null,
              ],
            },
          },
        },
      },
      {
        $match: {
          finalEntry: {
            $ne: null,
          },
        },
      },
      {
        $project: {
          leaveRequestId: '$_id',

          submittedAt: '$firstEntry.timestamp',

          resolvedAt: '$finalEntry.timestamp',

          durationHours: {
            $divide: [
              {
                $subtract: [
                  '$finalEntry.timestamp',
                  '$firstEntry.timestamp',
                ],
              },
              1000 * 60 * 60,
            ],
          },

          finalStatus: '$finalEntry.toStatus',
        },
      },
    ]);

    const count = resolved.length;

    const totalHours = resolved.reduce(
      (acc, curr) => acc + curr.durationHours,
      0
    );

    const avgHours =
      count > 0
        ? (totalHours / count).toFixed(2)
        : 0;

    const avgDays =
      count > 0
        ? (avgHours / 24).toFixed(2)
        : 0;

    return res.status(200).json(
      new ApiResponse(
        200,
        {
          totalResolvedRequests: count,
          averageTurnaroundHours: Number(avgHours),
          averageTurnaroundDays: Number(avgDays),
          breakdown: resolved,
        },
        'Turnaround metrics calculated successfully.'
      )
    );
  }
);

// Leave type and balance operations live here with the workflow operations so
// leave.routes.js has one controller source of truth.
export const getLeaveTypes = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');

  await seedDefaultLeaveTypes(companyId);
  const leaveTypes = await LeaveType.find({ companyId }).sort({ createdAt: 1 });
  return res.status(200).json(new ApiResponse(200, leaveTypes, 'Leave types retrieved successfully.'));
});

const parseAllotment = (value) => {
  const n = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(n) || n < 0 || n > 365) {
    throw new ApiError(400, 'Yearly quota must be a number of days between 0 and 365.', [
      { field: 'defaultAllotment', message: 'Enter 0–365 days.' },
    ]);
  }
  return Math.round(n * 2) / 2; // whole or half days
};

const codeFromName = (name) =>
  String(name).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 20) || 'LEAVE';

export const createLeaveType = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');
  const { name, code, defaultAllotment, isPaid, carryForwardMax, description } = req.body;

  if (!name || !String(name).trim()) {
    throw new ApiError(400, 'Leave type name is required.', [{ field: 'name', message: 'Enter a name.' }]);
  }
  const allotment = parseAllotment(defaultAllotment);

  const normalizedCode = (code ? String(code) : codeFromName(name)).toUpperCase().trim();
  const existingType = await LeaveType.findOne({ companyId, code: normalizedCode });
  if (existingType) {
    throw new ApiError(409, `A leave type with code '${normalizedCode}' already exists.`, [
      { field: 'code', message: 'Use a different code.' },
    ]);
  }

  const leaveType = await LeaveType.create({
    companyId,
    name: String(name).trim(),
    code: normalizedCode,
    defaultAllotment: allotment,
    isPaid: isPaid ?? true,
    carryForwardMax: carryForwardMax ? Number(carryForwardMax) : 0,
    description: description || '',
    isDefault: false,
  });

  // Every current employee gets this quota straight away.
  const provisioned = await provisionLeaveTypeForCompany(leaveType);

  return res
    .status(201)
    .json(new ApiResponse(201, { ...leaveType.toObject(), provisioned }, `Leave type created and given to ${provisioned} employee(s).`));
});

export const updateLeaveType = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');

  const leaveType = await LeaveType.findOne({ _id: req.params.id, companyId });
  if (!leaveType) throw new ApiError(404, 'Leave type not found.');

  const { name, defaultAllotment, isPaid, isActive, description, carryForwardMax } = req.body;
  const previousAllotment = leaveType.defaultAllotment;
  const wasActive = leaveType.isActive !== false;

  if (name !== undefined) {
    if (!String(name).trim()) throw new ApiError(400, 'Leave type name is required.', [{ field: 'name', message: 'Enter a name.' }]);
    leaveType.name = String(name).trim();
  }
  if (defaultAllotment !== undefined) leaveType.defaultAllotment = parseAllotment(defaultAllotment);
  if (isPaid !== undefined) leaveType.isPaid = !!isPaid;
  if (isActive !== undefined) leaveType.isActive = !!isActive;
  if (description !== undefined) leaveType.description = String(description);
  if (carryForwardMax !== undefined) leaveType.carryForwardMax = Math.max(0, Number(carryForwardMax) || 0);

  await leaveType.save();

  const adjustedBalances = await applyAllotmentChange(leaveType, previousAllotment);
  if (!wasActive && leaveType.isActive) await provisionLeaveTypeForCompany(leaveType);

  return res
    .status(200)
    .json(new ApiResponse(200, { ...leaveType.toObject(), adjustedBalances }, 'Leave type updated.'));
});

export const initializeYearlyBalances = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');
  const targetYear = await companyLeaveYear(companyId, req.body.year);
  const stats = await initializeCompanyLeaveBalances(companyId, targetYear);
  return res.status(200).json(new ApiResponse(200, stats, `Leave balances initialized for year ${targetYear} successfully.`));
});

export const getMyLeaveBalances = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');
  const currentYear = await companyLeaveYear(companyId, req.query.year);
  const userId = req.user?._id || req.user?.id;
  let employee = await Employee.findOne({ companyId, $or: [{ userId }, { _id: req.user?.employeeId }] });
  if (!employee) employee = await getEmployeeForUser(req.user);

  await ensureEmployeeLeaveBalances(companyId, employee._id, currentYear);
  const balances = await LeaveBalance.find({ companyId, employeeId: employee._id, year: currentYear })
    .populate('leaveTypeId', 'name code isPaid defaultAllotment isActive')
    .sort({ createdAt: 1 });
  return res.status(200).json(new ApiResponse(200, balances, 'Your leave balances retrieved successfully.'));
});

export const getEmployeeBalancesByAdmin = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  if (!companyId) throw new ApiError(400, 'Your account is not linked to a company workspace. Sign in again.');
  const targetYear = await companyLeaveYear(companyId, req.query.year);
  const employee = await Employee.findOne({ _id: req.params.employeeId, companyId }).select('_id');
  if (!employee) throw new ApiError(404, 'Employee not found.');
  await ensureEmployeeLeaveBalances(companyId, employee._id, targetYear);
  const balances = await LeaveBalance.find({ companyId, employeeId: employee._id, year: targetYear })
    .populate('leaveTypeId', 'name code isPaid defaultAllotment isActive')
    .sort({ createdAt: 1 });
  return res.status(200).json(new ApiResponse(200, balances, 'Employee leave balances retrieved successfully.'));
});
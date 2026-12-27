import { ShiftSwapRequest } from '../models/shiftSwapRequest.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import { Company } from '../models/company.model.js';
import { guardEmployeeCanRequest } from '../services/employmentGate.service.js';
import { canApproveForEmployee, isHrOrAdmin, resolveActorEmployee, visibleEmployeeFilter } from '../services/teamScope.service.js';
import { hasActiveDelegationAsDelegate } from '../services/approvalDelegation.service.js';
import { notifyEmployee, notifyManagerAndDelegate } from '../services/approvalNotify.service.js';
import { calendarDateKey } from '../utils/attendanceReportWindow.js';
import { freezeCompanyPastLastWorkingDay } from '../services/exitFreeze.service.js';
import { companyTodayIso } from '../utils/companyCalendar.js';
import { parseIsoDate } from '../utils/shiftDates.js';
import { repairExitedShiftDuties } from '../services/shiftLifecycle.service.js';

/**
 * 0. Get Peers and Logged-In User Active Shifts
 * GET /api/v1/shift-swaps/peers
 */
export const getEligiblePeersAndMyShifts = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;

  // Resolve current employee
  const currentEmployee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  if (!currentEmployee) {
    throw new ApiError(404, 'Employee profile not found for logged in user.');
  }

  await repairExitedShiftDuties(companyId);
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  const todayIso = companyTodayIso(company);
  const today = parseIsoDate(todayIso);

  const myAssignments = await ShiftAssignment.find({
    companyId,
    employeeId: currentEmployee._id,
    status: 'ACTIVE',
    startDate: { $lte: today },
    $or: [{ endDate: null }, { endDate: { $gte: today } }],
  })
    .populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride')
    .lean();

  // Eligible colleagues in same company
  const peers = await Employee.find({
    companyId,
    _id: { $ne: currentEmployee._id },
    employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
  })
    .select('firstName lastName designation department employeeCode')
    .lean();

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        myEmployeeId: currentEmployee._id,
        myAssignments,
        peers,
      },
      'Eligible peers and active shifts retrieved successfully.'
    )
  );
});

/**
 * 1. Propose Shift Swap Request
 * POST /api/v1/shift-swaps
 */
export const proposeShiftSwap = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { targetEmployeeId, requesterShiftAssignmentId, targetShiftAssignmentId, swapDate, reason } = req.body;

  if (!targetEmployeeId || !requesterShiftAssignmentId || !swapDate) {
    throw new ApiError(400, 'Target employee, shift assignment, and swap date are required.');
  }

  const requesterEmployee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  if (!requesterEmployee) {
    throw new ApiError(404, 'Requester employee profile not found.');
  }
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  await guardEmployeeCanRequest(requesterEmployee, company);

  if (requesterEmployee._id.toString() === targetEmployeeId) {
    throw new ApiError(400, 'You cannot propose a shift swap with yourself.');
  }

  const swapDateKey = calendarDateKey(swapDate) || String(swapDate).slice(0, 10);
  let parsedSwapDate;
  try {
    parsedSwapDate = parseIsoDate(swapDateKey, 'swapDate');
  } catch {
    throw new ApiError(400, 'swapDate must use YYYY-MM-DD format.');
  }
  const startOfDay = parsedSwapDate;
  const endOfDay = new Date(`${swapDateKey}T23:59:59.999Z`);

  const coveringAssignment = (employeeId, assignmentId = null) => ShiftAssignment.findOne({
    ...(assignmentId ? { _id: assignmentId } : {}),
    companyId,
    employeeId,
    status: 'ACTIVE',
    startDate: { $lte: parsedSwapDate },
    $or: [{ endDate: null }, { endDate: { $gte: parsedSwapDate } }],
  });

  const reqAssignment = await coveringAssignment(requesterEmployee._id, requesterShiftAssignmentId);

  if (!reqAssignment) {
    throw new ApiError(400, 'This person does not have a shift assignment for the selected day.');
  }

  const targetEmployee = await Employee.findOne({
    _id: targetEmployeeId,
    companyId,
    employmentStatus: { $nin: ['TERMINATED', 'RESIGNED'] },
  });
  if (!targetEmployee) {
    throw new ApiError(404, 'Target employee was not found or has left the company.');
  }

  let targetAssignment = null;
  if (targetShiftAssignmentId && targetShiftAssignmentId !== requesterShiftAssignmentId) {
    targetAssignment = await coveringAssignment(targetEmployeeId, targetShiftAssignmentId);
  }

  if (!targetAssignment) {
    targetAssignment = await coveringAssignment(targetEmployeeId);
  }

  if (!targetAssignment) {
    throw new ApiError(400, 'The selected colleague has no active shift assignment for this date.');
  }

  const finalTargetAssignmentId = targetAssignment._id;

  // Duplicate active pending request check
  const existingPending = await ShiftSwapRequest.findOne({
    companyId,
    requesterId: requesterEmployee._id,
    swapDate: { $gte: startOfDay,$lte: endOfDay },
    status: { $in: ['PENDING_PEER_ACCEPTANCE', 'PENDING_MANAGER_APPROVAL'] },
  });

  if (existingPending) {
    throw new ApiError(409, 'You already have an active pending shift swap request for this date.');
  }

  const swapRequest = await ShiftSwapRequest.create({
    companyId,
    requesterId: requesterEmployee._id,
    targetEmployeeId,
    requesterShiftAssignmentId,
    targetShiftAssignmentId: finalTargetAssignmentId,
    swapDate: parsedSwapDate,
    reason: reason || '',
    status: 'PENDING_PEER_ACCEPTANCE',
  });

  const populated = await ShiftSwapRequest.findById(swapRequest._id)
    .populate('requesterId', 'firstName lastName email employeeCode designation')
    .populate('targetEmployeeId', 'firstName lastName email employeeCode designation')
    .populate({
      path: 'requesterShiftAssignmentId',
      populate: { path: 'shiftTemplateId', select: 'name startTime endTime' },
    })
    .populate({
      path: 'targetShiftAssignmentId',
      populate: { path: 'shiftTemplateId', select: 'name startTime endTime' },
    });

  return res.status(201).json(
    new ApiResponse(201, populated, 'Shift swap request proposed. Awaiting colleague acceptance.')
  );
});

/**
 * 2. Colleague Response
 */
export const respondToPeerSwapRequest = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { id } = req.params;
  const { action, comments } = req.body;

  if (!['ACCEPT', 'REJECT'].includes(action)) {
    throw new ApiError(400, 'Action must be either ACCEPT or REJECT.');
  }

  const currentEmployee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  if (!currentEmployee) {
    throw new ApiError(404, 'Employee profile not found.');
  }

  const swapRequest = await ShiftSwapRequest.findOne({
    _id: id,
    companyId,
    targetEmployeeId: currentEmployee._id,
  });

  if (!swapRequest) {
    throw new ApiError(404, 'Shift swap request not found or not assigned to you.');
  }

  await freezeCompanyPastLastWorkingDay(companyId);
  const openSwap = await ShiftSwapRequest.findOne({ _id: id, companyId, targetEmployeeId: currentEmployee._id });
  if (!openSwap || openSwap.status !== 'PENDING_PEER_ACCEPTANCE') {
    throw new ApiError(400, 'This shift swap is no longer waiting for a response.');
  }
  swapRequest.status = openSwap.status;

  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  const todayIso = companyTodayIso(company);
  const swapDateKey = calendarDateKey(swapRequest.swapDate);
  if (swapDateKey && swapDateKey < todayIso) {
    swapRequest.status = 'EXPIRED';
    await swapRequest.save();
    throw new ApiError(400, 'This shift swap expired because the swap date has already passed. Ask your colleague to propose a new date.');
  }

  swapRequest.status = action === 'ACCEPT' ? 'PENDING_MANAGER_APPROVAL' : 'PEER_REJECTED';
  swapRequest.peerActionAt = new Date();
  swapRequest.peerComments = comments || '';
  await swapRequest.save();
  if (action === 'ACCEPT') {
    const requester = await Employee.findOne({ _id: swapRequest.requesterId, companyId });
    await notifyManagerAndDelegate(companyId, requester, 'Shift swap waiting', 'A shift swap is waiting for manager approval.');
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      swapRequest,
      action === 'ACCEPT'
        ? 'Swap accepted by colleague. Forwarded for manager/incharge approval.'
        : 'Swap request declined.'
    )
  );
});

/**
 * 3. Manager Approval
 */
export const reviewSwapRequestByManager = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { id } = req.params;
  const { action, comments } = req.body;

  if (!['APPROVE', 'REJECT'].includes(action)) {
    throw new ApiError(400, 'Action must be either APPROVE or REJECT.');
  }

  await freezeCompanyPastLastWorkingDay(companyId);
  const swapRequest = await ShiftSwapRequest.findOne({
    _id: id,
    companyId,
  });

  if (!swapRequest) {
    throw new ApiError(404, 'Shift swap request not found.');
  }

  if (swapRequest.status !== 'PENDING_MANAGER_APPROVAL') {
    throw new ApiError(
      400,
      `Cannot process approval. Swap request must be accepted by the peer first (Current status: ${swapRequest.status}).`
    );
  }

  const requester = await Employee.findOne({ _id: swapRequest.requesterId, companyId });
  const actor = await resolveActorEmployee(req);
  if (!isHrOrAdmin(req.user)) {
    const assignment = await ShiftAssignment.findOne({
      _id: swapRequest.requesterShiftAssignmentId,
      companyId,
    }).select('inchargeId');
    const isIncharge = actor && assignment?.inchargeId && String(assignment.inchargeId) === String(actor._id);
    const allowed = isIncharge || await canApproveForEmployee(companyId, actor, requester);
    if (!allowed) {
      throw new ApiError(403, 'Only the shift incharge, the employee manager, their covering delegate, or HR can approve this shift swap.');
    }
  }
  if (actor && String(actor._id) === String(swapRequest.requesterId)) {
    throw new ApiError(403, 'Self-approval is blocked. You cannot approve your own shift swap.');
  }

  if (action === 'REJECT') {
    swapRequest.status = 'MANAGER_REJECTED';
    swapRequest.approvedBy = req.user._id;
    swapRequest.approvalActionAt = new Date();
    swapRequest.managerComments = comments || '';
    await swapRequest.save();

    return res.status(200).json(
      new ApiResponse(200, swapRequest, 'Shift swap request rejected by manager.')
    );
  }

  // Swap only the requested date. Standing shift assignments stay in place.
  const swapDateKey = calendarDateKey(swapRequest.swapDate);
  const reqAssignment = await ShiftAssignment.findOne({
    _id: swapRequest.requesterShiftAssignmentId,
    companyId,
  });
  const targetAssignment = await ShiftAssignment.findOne({
    _id: swapRequest.targetShiftAssignmentId,
    companyId,
  });

  if (!reqAssignment || !targetAssignment || !swapDateKey) {
    throw new ApiError(400, 'Both employees need an active shift assignment before this swap can be approved.');
  }
  if (String(reqAssignment._id) === String(targetAssignment._id)) {
    throw new ApiError(400, 'This swap is missing a colleague shift assignment.');
  }

  const { resolveEmployeeScheduleForDate } = await import('../utils/shiftResolver.js');
  const requesterDay = await resolveEmployeeScheduleForDate(reqAssignment.employeeId, swapDateKey, companyId);
  const targetDay = await resolveEmployeeScheduleForDate(targetAssignment.employeeId, swapDateKey, companyId);
  const writeRosterDay = async (employeeId, schedule) => {
    await ShiftRoster.findOneAndUpdate(
      { companyId, employeeId, date: swapDateKey },
      {
        $set: {
          shiftId: schedule?.isDayOff ? null : (schedule?.shiftId || null),
          isDayOff: Boolean(schedule?.isDayOff),
          assignedBy: req.user._id,
          notes: 'Shift swap',
        },
      },
      { upsert: true, new: true }
    );
  };
  await writeRosterDay(reqAssignment.employeeId, targetDay);
  await writeRosterDay(targetAssignment.employeeId, requesterDay);

  swapRequest.status = 'APPROVED';
  swapRequest.approvedBy = req.user._id;
  swapRequest.approvalActionAt = new Date();
  swapRequest.managerComments = comments || '';
  await swapRequest.save();

  return res.status(200).json(
    new ApiResponse(200, swapRequest, 'Shift swap approved successfully. Roster updated.')
  );
});

/**
 * 4. List Requests
 */
export const getShiftSwapRequests = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const { status, type } = req.query;

  const currentEmployee = await Employee.findOne({
    $or: [{ userId: req.user._id }, { email: req.user.email }],
    companyId,
  });

  const query = { companyId };
  if (status) query.status = status;

  const covering = currentEmployee
    ? await hasActiveDelegationAsDelegate(companyId, currentEmployee._id)
    : false;
  const isManagement = isHrOrAdmin(req.user)
    || String(req.user.role || '').toUpperCase() === 'MANAGER'
    || covering;

  if (!isManagement || type === 'sent') {
    query.requesterId = currentEmployee?._id;
  } else if (type === 'received') {
    query.targetEmployeeId = currentEmployee?._id;
  } else if (!isHrOrAdmin(req.user)) {
    const scope = await visibleEmployeeFilter(req);
    query.requesterId = scope?.employeeId || { $in: [] };  }

  const swapRequests = await ShiftSwapRequest.find(query)
    .populate('requesterId', 'firstName lastName email employeeCode designation')
    .populate('targetEmployeeId', 'firstName lastName email employeeCode designation')
    .populate({
      path: 'requesterShiftAssignmentId',
      populate: { path: 'shiftTemplateId', select: 'name startTime endTime gracePeriodOverride' },
    })
    .populate({
      path: 'targetShiftAssignmentId',
      populate: { path: 'shiftTemplateId', select: 'name startTime endTime gracePeriodOverride' },
    })
    .populate('approvedBy', 'name email')
    .sort({ createdAt: -1 })
    .lean();

  return res.status(200).json(
    new ApiResponse(200, swapRequests, 'Shift swap requests retrieved successfully.')
  );
});
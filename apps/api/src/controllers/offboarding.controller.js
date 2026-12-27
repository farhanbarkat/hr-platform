import crypto from 'crypto';
import mongoose from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { Offboarding } from '../models/offboarding.model.js';
import { ClearanceChecklistItem } from '../models/clearanceChecklist.model.js';
import { Employee } from '../models/employee.model.js';
import { User } from '../models/user.model.js';
import { generateFinalSettlement, emailFinalSettlementPayslip } from '../services/finalSettlement.service.js';
import { Payslip } from '../models/payslip.model.js';
import { plainMoney } from '../utils/money.js';
import { LetterTemplateService } from '../services/letterTemplate.service.js';
import { NotificationService } from '../services/notification.service.js';
import { freezePendingRequestsForExit, freezeOpenRequestsIfPastLastWorkingDay } from '../services/exitFreeze.service.js';
import { closeShiftDutiesForExit } from '../services/shiftLifecycle.service.js';
import { releaseTeamAndDelegationDuties } from '../services/exitDuty.service.js';
import { Company } from '../models/company.model.js';
import { companyTodayDate } from '../utils/companyCalendar.js';
import { EmployeeAsset } from '../models/employeeAsset.model.js';

const DEFAULT_CHECKLIST_ITEMS = [
  { itemType: 'assetReturn', title: 'Company assets', description: 'Return every asset issued from the asset register.' },
  { itemType: 'itAccessRevoked', title: 'IT & Cloud Access Revocation', description: 'Revoke AWS, GitHub, G-Suite, and VPN credentials.' },
  { itemType: 'financeClearance', title: 'Finance & Expense Clearances', description: 'Verify all pending petty cash and expense claims.' },
  { itemType: 'hrClearance', title: 'HR Exit Interview & ID Badge', description: 'Complete exit survey and surrender office physical ID.' },
];

const ASSET_TYPE_LABELS = {
  LAPTOP: 'Laptop',
  PHONE: 'Phone',
  MONITOR: 'Monitor',
  TOKEN: 'Security token',
  ID_CARD: 'ID card',
  OTHER: 'Asset',
};

const describeAsset = (asset) => {
  const type = ASSET_TYPE_LABELS[asset.assetType] || asset.assetType || 'Asset';
  const serial = asset.serialNumber ? `, serial ${asset.serialNumber}` : '';
  const state = asset.status === 'RETURNED' ? 'returned' : 'still assigned';
  return `${asset.name} (${type}${serial}) — ${state}`;
};

const loadEmployeeAssets = (companyId, employeeId) =>
  employeeId
    ? EmployeeAsset.find({ companyId, employeeId }).sort({ assignedAt: 1, createdAt: 1 }).lean()
    : Promise.resolve([]);

const assetChecklistCopy = (assets) => {
  if (!assets.length) {
    return {
      title: 'Company assets',
      description: 'No company assets are assigned to this employee.',
    };
  }
  const assigned = assets.filter((asset) => asset.status === 'ASSIGNED');
  return {
    title: assigned.length ? 'Company assets still assigned' : 'Company assets returned',
    description: assets.map(describeAsset).join(' · '),
  };
};

const buildChecklistPayload = async (companyId, offboardingId, employeeId) => {
  const assets = await loadEmployeeAssets(companyId, employeeId);
  const copy = assetChecklistCopy(assets);
  return DEFAULT_CHECKLIST_ITEMS.map((item) => ({
    ...item,
    ...(item.itemType === 'assetReturn' ? copy : {}),
    companyId,
    offboardingId,
    status: 'pending',
  }));
};

const EXIT_ADMIN_ROLES = ['COMPANY_ADMIN', 'HR', 'SUPER_ADMIN', 'ADMIN'];
const canManageExits = (user) => {
  const permissions = Array.isArray(user?.permissions) ? user.permissions : [];
  return EXIT_ADMIN_ROLES.includes(String(user?.role || '').toUpperCase()) ||
    permissions.includes('*');
};

const utcDay = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

const ownEmployeeFor = (req) => Employee.findOne({
  companyId: req.companyId,
  $or: [{ userId: req.user._id }, ...(req.user.employeeId ? [{ _id: req.user.employeeId }] : [])],
});

/**
 * 1. Start an exit.
 *  - Self-service (any staff role): no employeeId, or your own -> resignation
 *    in 'submitted' (pending HR acknowledgement).
 *  - Company Admin / HR on behalf of someone: exitType RESIGNATION or
 *    TERMINATION, acknowledged immediately with the clearance checklist.
 */
export const initiateOffboarding = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { employeeId, reason, lastWorkingDate, noticePeriodDays, exitInterviewNotes, exitType } = req.body;

  const ownEmployee = await ownEmployeeFor(req);
  const role = String(req.user.role || '').toUpperCase();
  const isSelf = !employeeId ||
    (ownEmployee && String(ownEmployee._id) === String(employeeId));

  let employee;
  if (isSelf) {
    employee = ownEmployee;
    if (!employee) throw new ApiError(404, 'No employee profile is linked to your account.');
    if (role === 'COMPANY_ADMIN') {
      throw new ApiError(400, 'The Company Admin account cannot resign through self-service.');
    }
  } else {
    // Starting an exit for someone else is an HR action (MANAGER cannot).
    if (!canManageExits(req.user)) {
      throw new ApiError(403, 'Only Company Admin or HR can start an exit for another employee.');
    }
    if (!mongoose.Types.ObjectId.isValid(employeeId)) throw new ApiError(400, 'This employee could not be opened. Refresh the page and try again.');
    employee = await Employee.findOne({ _id: employeeId, companyId }).populate('userId', 'role');
    if (!employee) throw new ApiError(404, 'Employee record not found in this organization.');
    if (employee.userId?.role === 'COMPANY_ADMIN') {
      throw new ApiError(400, 'The Company Admin cannot be offboarded from here.');
    }
  }

  if (['RESIGNED', 'TERMINATED'].includes(employee.employmentStatus)) {
    throw new ApiError(400, `This employee has already left (${employee.employmentStatus}).`);
  }

  const activeOffboarding = await Offboarding.findOne({
    companyId,
    employeeId: employee._id,
    status: { $nin: ['exited', 'rejected'] },
  });
  if (activeOffboarding) {
    throw new ApiError(409, `An exit is already in progress for this employee (status: ${activeOffboarding.status}).`);
  }

  const calculatedNotice = Math.max(0, Number(noticePeriodDays) || 30);
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  const today = companyTodayDate(company);
  let lwd;
  if (lastWorkingDate) {
    lwd = utcDay(lastWorkingDate);
    if (!lwd) throw new ApiError(400, 'Last working date is not a valid date.', [{ field: 'lastWorkingDate', message: 'Pick a valid date.' }]);
  } else {
    lwd = new Date(today.getTime() + calculatedNotice * 86400000);
  }
  const joining = utcDay(employee.joiningDate || employee.dateOfJoining);
  if (joining && lwd < joining) {
    throw new ApiError(400, 'Last working date cannot be before the joining date.', [{ field: 'lastWorkingDate', message: 'Must be on or after the joining date.' }]);
  }
  if (isSelf && lwd < today) {
    throw new ApiError(400, 'Your proposed last working date cannot be in the past.', [{ field: 'lastWorkingDate', message: 'Pick today or a later date.' }]);
  }

  const isTermination = !isSelf && String(exitType || 'TERMINATION').toUpperCase() === 'TERMINATION';
  const trimmedReason = String(reason || '').trim();
  if (isSelf && !trimmedReason) {
    throw new ApiError(400, 'Please give a reason for your resignation.', [{ field: 'reason', message: 'Required.' }]);
  }

  const offboarding = await Offboarding.create({
    companyId,
    employeeId: employee._id,
    initiatedType: isTermination ? 'hr-termination' : 'self-resignation',
    initiatedBy: req.user._id,
    resignationDate: new Date(),
    lastWorkingDate: lwd,
    noticePeriodDays: calculatedNotice,
    reason: trimmedReason || (isTermination ? 'Organizational Termination' : 'Voluntary Resignation'),
    status: isSelf ? 'submitted' : 'acknowledged',
    exitInterviewNotes: exitInterviewNotes || '',
    acknowledgedBy: isSelf ? null : req.user._id,
    acknowledgedAt: isSelf ? null : new Date(),
  });

  if (!isSelf) {
    const checklistPayload = await buildChecklistPayload(companyId, offboarding._id, employee._id);
    await ClearanceChecklistItem.insertMany(checklistPayload);
    offboarding.status = 'clearanceInProgress';
    await offboarding.save();
    await Employee.updateOne(
      { _id: employee._id, companyId },
      { $set: { lastWorkingDate: lwd } }
    );
  }

  return res.status(201).json(
    new ApiResponse(
      201,
      offboarding,
      isSelf
        ? 'Resignation submitted. HR will review it and confirm your last working day.'
        : 'Exit started and clearance checklist created.'
    )
  );
});

/** ESS: the signed-in employee's own exit (latest), if any. */
export const getMyOffboarding = asyncHandler(async (req, res) => {
  const employee = await ownEmployeeFor(req);
  if (!employee) return res.status(200).json(new ApiResponse(200, { offboarding: null }, 'No employee profile.'));
  const offboarding = await Offboarding.findOne({ companyId: req.companyId, employeeId: employee._id })
    .sort({ createdAt: -1 })
    .select('-secureAccessToken -secureTokenExpiresAt');
  return res.status(200).json(new ApiResponse(200, { offboarding: plainMoney(offboarding) }, 'Your exit status.'));
});

/** ESS: withdraw your own resignation while HR has not acknowledged it yet. */
export const withdrawMyResignation = asyncHandler(async (req, res) => {
  const employee = await ownEmployeeFor(req);
  if (!employee) throw new ApiError(404, 'No employee profile is linked to your account.');
  const offboarding = await Offboarding.findOne({ _id: req.params.id, companyId: req.companyId, employeeId: employee._id });
  if (!offboarding) throw new ApiError(404, 'Resignation not found.');
  if (offboarding.status !== 'submitted') {
    throw new ApiError(400, 'HR has already acknowledged this resignation. Please contact HR to withdraw it.');
  }
  offboarding.status = 'rejected';
  offboarding.withdrawnAt = new Date();
  offboarding.exitInterviewNotes = [offboarding.exitInterviewNotes, 'Withdrawn by employee.'].filter(Boolean).join(' ');
  await offboarding.save();
  return res.status(200).json(new ApiResponse(200, offboarding, 'Resignation withdrawn.'));
});

/**
 * 2. HR Acknowledge Resignation & Spawn Clearance Checklist
 */
export const acknowledgeResignation = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { id } = req.params;
  const { confirmedLastWorkingDate, remarks } = req.body;

  const offboarding = await Offboarding.findOne({ _id: id, companyId }).populate('employeeId');
  if (!offboarding) {
    throw new ApiError(404, 'Offboarding record not found.');
  }

  if (offboarding.status !== 'submitted') {
    throw new ApiError(400, `Cannot acknowledge offboarding in '${offboarding.status}' status.`);
  }

  if (confirmedLastWorkingDate) {
    const confirmed = utcDay(confirmedLastWorkingDate);
    if (!confirmed) throw new ApiError(400, 'Last working date is not a valid date.');
    const joining = utcDay(offboarding.employeeId?.joiningDate || offboarding.employeeId?.dateOfJoining);
    if (joining && confirmed < joining) {
      throw new ApiError(400, 'Last working date cannot be before the joining date.');
    }
    offboarding.lastWorkingDate = confirmed;
  }

  offboarding.status = 'clearanceInProgress';
  offboarding.acknowledgedBy = req.user._id;
  offboarding.acknowledgedAt = new Date();

  // Generate Resignation Acceptance Letter - Fixed: Throws error on failure to prevent fake success
  try {
    const emp = offboarding.employeeId;
    const letter = await LetterTemplateService.generateLetterPdf({
      templateType: 'resignationAcceptance',
      companyId,
      employeeId: emp._id,
      generatedBy: req.user._id,
      dataContext: {
        employeeName: `${emp.firstName || ''} ${emp.lastName || ''}`.trim(),
        resignationDate: offboarding.resignationDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
        lastWorkingDate: offboarding.lastWorkingDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
      },
    });
    offboarding.resignationAcceptanceUrl = letter.fileUrl;
  } catch (err) {
    throw new ApiError(500, `Failed to generate resignation acceptance letter: ${err.message}`);
  }

  await offboarding.save();
  await Employee.updateOne(
    { _id: offboarding.employeeId._id, companyId },
    { $set: { lastWorkingDate: offboarding.lastWorkingDate } }
  );
  const companyForFreeze = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  await freezeOpenRequestsIfPastLastWorkingDay(
    { _id: offboarding.employeeId._id, companyId, lastWorkingDate: offboarding.lastWorkingDate },
    companyForFreeze
  );

  const existingItems = await ClearanceChecklistItem.find({
    companyId,
    offboardingId: offboarding._id,
  });
  if (existingItems.length === 0) {
    const employeeId = offboarding.employeeId?._id || offboarding.employeeId;
    const checklistPayload = await buildChecklistPayload(companyId, offboarding._id, employeeId);
    await ClearanceChecklistItem.insertMany(checklistPayload);
  }

  return res.status(200).json(
    new ApiResponse(200, offboarding, 'Resignation acknowledged, acceptance letter issued, and clearance initiated.')
  );
});

/**
 * 3. Update Checklist Item Status
 */
export const updateChecklistItem = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { id } = req.params;
  const { status, remarks } = req.body;

  if (!['completed', 'waived', 'pending'].includes(status)) {
    throw new ApiError(400, 'Choose completed, waived, or pending for this clearance item.');
  }

  const item = await ClearanceChecklistItem.findOne({ _id: id, companyId });
  if (!item) {
    throw new ApiError(404, 'Clearance checklist item not found.');
  }

  if (item.itemType === 'assetReturn' && status === 'completed') {
    const openAssets = await EmployeeAsset.countDocuments({
      companyId,
      employeeId: (await Offboarding.findById(item.offboardingId).select('employeeId'))?.employeeId,
      status: 'ASSIGNED',
    });
    if (openAssets > 0) {
      throw new ApiError(400, 'Return every assigned asset before marking asset handover complete.');
    }
  }

  item.status = status;
  item.completedBy = req.user._id;
  item.completedAt = status !== 'pending' ? new Date() : null;
  if (remarks) item.remarks = remarks;
  await item.save();

  const pendingCount = await ClearanceChecklistItem.countDocuments({
    offboardingId: item.offboardingId,
    companyId,
    status: 'pending',
  });

  if (pendingCount === 0) {
    await Offboarding.findByIdAndUpdate(item.offboardingId, { status: 'cleared' });
  }

  return res.status(200).json(
    new ApiResponse(200, item, 'Checklist item updated successfully.')
  );
});

/**
 * 4. Full & Final settlement: one-employee pro-rata payslip (1st of the
 * month -> last working date), emailed to the employee. The monthly payroll
 * run then skips them, so they are never paid twice.
 */
export const processFinalSettlement = asyncHandler(async (req, res) => {
  const { encashLeaves = false, customDeductions = 0, otherDeductions, remarks = '' } = req.body || {};
  const result = await generateFinalSettlement({
    companyId: req.companyId,
    offboardingId: req.params.id,
    actorUserId: req.user._id,
    encashLeaves: encashLeaves === true || encashLeaves === 'true',
    otherDeductions: otherDeductions ?? customDeductions,
    remarks,
  });

  const message = result.needsReview
    ? 'Final settlement payslip created but deductions exceed earnings: it is marked NEEDS REVIEW and was not emailed.'
    : `Final settlement payslip generated${result.emailSent ? ' and emailed to the employee' : ' (email could not be sent)'}.`;
  return res.status(200).json(new ApiResponse(200, plainMoney({
    offboarding: result.offboarding,
    payslip: result.payslip,
    emailSent: result.emailSent,
  }), message));
});

/**
 * 5. Finalize Exit, Generate Letters, Deactivate Login & Create Secure Link
 */
export const completeExit = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { id } = req.params;

  let offboarding = await Offboarding.findOne({ _id: id, companyId }).populate({
    path: 'employeeId',
    populate: { path: 'departmentId', select: 'name' },
  });
  if (!offboarding) {
    throw new ApiError(404, 'Offboarding record not found.');
  }

  if (!offboarding.finalSettlementPayslipId) {
    await generateFinalSettlement({
      companyId,
      offboardingId: offboarding._id,
      actorUserId: req.user._id,
    });
    offboarding = await Offboarding.findOne({ _id: id, companyId }).populate({
      path: 'employeeId',
      populate: { path: 'departmentId', select: 'name' },
    });
  }

  const settlementPayslip = await Payslip.findOne({
    _id: offboarding.finalSettlementPayslipId,
    companyId,
  }).select('status').lean();
  if (!settlementPayslip) {
    throw new ApiError(400, 'Final payroll is required before the exit can be completed.');
  }
  if (settlementPayslip.status === 'NEEDS_REVIEW') {
    throw new ApiError(400, 'Final payroll needs review before the exit can be completed.');
  }

  if (!['settled', 'cleared'].includes(offboarding.status)) {
    throw new ApiError(400, `Cannot complete exit while status is '${offboarding.status}'. Clearance and final payroll are required.`);
  }

  const openAssets = await EmployeeAsset.countDocuments({
    companyId,
    employeeId: offboarding.employeeId._id,
    status: 'ASSIGNED',
  });
  if (openAssets > 0) {
    throw new ApiError(400, 'Return every assigned asset before completing the exit.');
  }
  await freezePendingRequestsForExit(companyId, offboarding.employeeId._id);

  const employee = offboarding.employeeId;

  const dateOptions = { year: 'numeric', month: 'long', day: 'numeric' };
  const joiningSource = employee.joiningDate || employee.dateOfJoining;
  const joiningDateStr = joiningSource
    ? new Date(joiningSource).toLocaleDateString('en-US', dateOptions)
    : '';
  const lwdStr = new Date(offboarding.lastWorkingDate).toLocaleDateString('en-US', dateOptions);
  const departmentName = employee.departmentId?.name || '';

  try {
    const relieving = await LetterTemplateService.generateLetterPdf({
      templateType: 'relievingLetter',
      companyId,
      employeeId: employee._id,
      generatedBy: req.user._id,
      dataContext: {
        employeeName: `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
        employeeCode: employee.employeeId || '',
        designation: employee.designation || '',
        department: departmentName,
        joiningDate: joiningDateStr,
        lastWorkingDate: lwdStr,
      },
    });
    offboarding.relievingLetterUrl = relieving.fileUrl;
  } catch (err) {
    throw new ApiError(500, `Failed to generate relieving letter: ${err.message}`);
  }

  try {
    const experience = await LetterTemplateService.generateLetterPdf({
      templateType: 'experienceLetter',
      companyId,
      employeeId: employee._id,
      generatedBy: req.user._id,
      dataContext: {
        employeeName: `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
        employeeCode: employee.employeeId || '',
        designation: employee.designation || '',
        department: departmentName,
        joiningDate: joiningDateStr,
        lastWorkingDate: lwdStr,
      },
    });
    offboarding.experienceLetterUrl = experience.fileUrl;
  } catch (err) {
    throw new ApiError(500, `Failed to generate experience letter: ${err.message}`);
  }

  const secureToken = crypto.randomBytes(32).toString('hex');
  const tokenExpiry = new Date();
  tokenExpiry.setDate(tokenExpiry.getDate() + 90);

  offboarding.secureAccessToken = secureToken;
  offboarding.secureTokenExpiresAt = tokenExpiry;
  offboarding.status = 'exited';
  await offboarding.save();

  // Use valid enum values: the old 'exited'/'inactive' values were not
  // recognised by login, so exited employees could still sign in.
  const exitStatus = offboarding.initiatedType === 'self-resignation' ? 'RESIGNED' : 'TERMINATED';
  const lastWorkingDate = offboarding.lastWorkingDate || new Date();
  await Employee.findOneAndUpdate({ _id: employee._id, companyId }, {
    employmentStatus: exitStatus,
    lastWorkingDate,
  });
  await closeShiftDutiesForExit({
    companyId,
    employeeId: employee._id,
    lastWorkingDate,
  });
  await releaseTeamAndDelegationDuties(companyId, employee._id);

  if (employee.userId) {
    await User.findOneAndUpdate({ _id: employee.userId, companyId }, {
      $set: { status: 'disabled', refreshTokens: [] },
    });
    try {
      const { invalidateLiveUserCache } = await import('../middlewares/auth.middleware.js');
      invalidateLiveUserCache(employee.userId);
    } catch {
      // Cache invalidation is best-effort.
    }
  }

  const emailSent = await emailFinalSettlementPayslip({
    companyId,
    employeeId: employee._id,
    payslipId: offboarding.finalSettlementPayslipId,
    lastWorkingDate: offboarding.lastWorkingDate,
  });

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        offboarding,
        emailSent,
        downloadPortalUrl: `/api/v1/offboarding/secure-access/${secureToken}`,
      },
      emailSent
        ? 'Employee exit completed. Final payroll is on the payroll page and was emailed to the employee.'
        : 'Employee exit completed. Final payroll is on the payroll page, but the email could not be sent.'
    )
  );
});

/**
 * 6. Secure Access Link for Exited Employees
 */
export const getExitedEmployeeLetters = asyncHandler(async (req, res) => {
  const { token } = req.params;

  const offboarding = await Offboarding.findOne({
    secureAccessToken: token,
    secureTokenExpiresAt: { $gt: new Date() },
  }).populate('employeeId', 'firstName lastName designation employeeId');

  if (!offboarding) {
    throw new ApiError(403, 'Secure access link is invalid or expired.');
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        employee: offboarding.employeeId,
        resignationAcceptanceUrl: offboarding.resignationAcceptanceUrl,
        relievingLetterUrl: offboarding.relievingLetterUrl,
        experienceLetterUrl: offboarding.experienceLetterUrl,
        settlementDetails: offboarding.settlementDetails,
      },
      'Exit documentation access granted.'
    )
  );
});

/**
 * 7. Query Offboarding Records
 */
export const getCompanyOffboardings = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  if (!canManageExits(req.user)) {
    throw new ApiError(403, 'Only Company Admin or HR can open the company exit list.');
  }
  const { status, employeeId } = req.query;

  const query = { companyId };
  if (status) query.status = status;
  if (employeeId) query.employeeId = employeeId;

  const offboardings = await Offboarding.find(query)
    .populate('employeeId', 'firstName lastName employeeId designation email employmentStatus')
    .populate('initiatedBy', 'email role')
    .populate('acknowledgedBy', 'email role')
    .populate('finalSettlementPayslipId', 'netPay status period payableDays totalBasisDays earnings deductions settlement attendanceSummary payslipType')
    .select('-secureAccessToken -secureTokenExpiresAt')
    .sort({ createdAt: -1 });

  return res.status(200).json(
    new ApiResponse(200, { offboardings: plainMoney(offboardings) }, 'Offboarding records retrieved.')
  );
});

/**
 * 8. Get Clearance Checklist Details
 */
export const getOffboardingChecklist = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  if (!canManageExits(req.user)) {
    throw new ApiError(403, 'Only Company Admin or HR can open an exit checklist.');
  }
  const { id } = req.params;

  const offboarding = await Offboarding.findOne({ _id: id, companyId }).select('employeeId status finalSettlementPayslipId');
  if (!offboarding) throw new ApiError(404, 'Offboarding record not found.');

  const assets = await loadEmployeeAssets(companyId, offboarding.employeeId);
  const copy = assetChecklistCopy(assets);
  const assignedCount = assets.filter((asset) => asset.status === 'ASSIGNED').length;

  const items = await ClearanceChecklistItem.find({ offboardingId: id, companyId })
    .populate('completedBy', 'email role')
    .sort({ createdAt: 1 });

  const assetItem = items.find((item) => item.itemType === 'assetReturn');
  if (assetItem) {
    const reopen = assignedCount > 0 && assetItem.status === 'completed';
    assetItem.title = copy.title;
    assetItem.description = copy.description;
    if (reopen) {
      assetItem.status = 'pending';
      assetItem.completedAt = null;
      assetItem.completedBy = null;
    }
    await ClearanceChecklistItem.updateOne(
      { _id: assetItem._id, companyId },
      {
        $set: {
          title: copy.title,
          description: copy.description,
          ...(reopen ? { status: 'pending', completedAt: null, completedBy: null } : {}),
        },
      }
    );
    if (reopen && ['cleared', 'settled'].includes(offboarding.status) && !offboarding.finalSettlementPayslipId) {
      offboarding.status = 'clearanceInProgress';
      await offboarding.save();
    }
  }

  return res.status(200).json(
    new ApiResponse(200, { checklist: items, assets }, 'Clearance checklist items retrieved.')
  );
});
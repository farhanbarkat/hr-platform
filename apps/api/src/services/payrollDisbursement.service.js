import mongoose from 'mongoose';
import ExcelJS from 'exceljs';
import { PayrollRun } from '../models/payrollRun.model.js';
import { Payslip } from '../models/payslip.model.js';
import { Employee } from '../models/employee.model.js';
import { Company } from '../models/company.model.js';
import { Department } from '../models/department.model.js';
import { AuditLog } from '../models/auditLog.model.js';
import { ApiError } from '../utils/ApiError.js';
import { toMoney, toDecimal128, roundMoney } from '../utils/money.js';
import { releasePayslipSideEffects } from './payrollOrchestration.service.js';
import { DeferredArrears } from '../models/deferredArrears.model.js';
import { sendEmail } from '../utils/sendEmail.js';
import { salaryCreditedEmail } from '../utils/emailTemplates.js';

const UNPAID_SLIP_STATUSES = ['APPROVED', 'RETURNED'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const maskAccount = (value) => {
  const digits = String(value || '').replace(/\s+/g, '');
  if (!digits) return '';
  const last4 = digits.slice(-4);
  return `****${last4}`;
};

export const accountLast4 = (value) => {
  const digits = String(value || '').replace(/\s+/g, '');
  return digits ? digits.slice(-4) : '';
};

const normalizeName = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const accountTitleMatchesName = (accountTitle, firstName, lastName) => {
  const title = normalizeName(accountTitle);
  if (!title) return true;
  const full = normalizeName(`${firstName || ''} ${lastName || ''}`);
  const reversed = normalizeName(`${lastName || ''} ${firstName || ''}`);
  if (!full) return true;
  return title === full || title === reversed || title.includes(full) || full.includes(title);
};

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const buildPayoutSnapshotFromEmployee = (employee, departmentName = '') => {
  const method = String(employee.paymentMethod || 'BANK').toUpperCase();
  const bank = employee.bankDetails || {};
  const account = bank.accountNumber || bank.iban || '';
  return {
    paymentMethod: ['BANK', 'CASH', 'CHEQUE'].includes(method) ? method : 'BANK',
    bankName: bank.bankName || '',
    accountTitle: bank.accountTitle || '',
    accountNumber: bank.accountNumber || '',
    iban: bank.iban || '',
    accountLast4: accountLast4(account),
    departmentName: departmentName || '',
    employeeCode: employee.employeeId || '',
    employeeName: `${employee.firstName || ''} ${employee.lastName || ''}`.trim(),
    cnic: employee.cnic || '',
    snapshottedAt: new Date(),
  };
};

export async function snapshotPayslipsForRun(companyId, run, actorId) {
  const slips = await Payslip.find({
    companyId,
    payrollRunId: run._id,
    payslipType: { $ne: 'FINAL_SETTLEMENT' },
  }).select('_id employeeId');

  const employees = await Employee.find({
    companyId,
    _id: { $in: slips.map((s) => s.employeeId) },
  })
    .select('firstName lastName employeeId cnic paymentMethod bankDetails departmentId')
    .lean();
  const empMap = new Map(employees.map((e) => [String(e._id), e]));
  const deptIds = [...new Set(employees.map((e) => e.departmentId).filter(Boolean).map(String))];
  const depts = deptIds.length
    ? await Department.find({ companyId, _id: { $in: deptIds } }).select('name').lean()
    : [];
  const deptMap = new Map(depts.map((d) => [String(d._id), d.name || '']));

  for (const slip of slips) {
    const emp = empMap.get(String(slip.employeeId));
    if (!emp) continue;
    const snapshot = buildPayoutSnapshotFromEmployee(
      emp,
      deptMap.get(String(emp.departmentId || '')) || ''
    );
    await Payslip.updateOne(
      { _id: slip._id, companyId },
      { $set: { payoutSnapshot: snapshot } },
      { bypassImmutability: true }
    );
  }

  await AuditLog.create({
    companyId,
    performedBy: actorId,
    action: 'PAYROLL_PAYOUT_SNAPSHOTTED',
    targetResource: 'PayrollRun',
    targetId: run._id,
    details: { period: run.period, slipCount: slips.length },
  });
}

export async function getDisbursementRows(companyId, runId) {
  const run = await PayrollRun.findOne({ _id: runId, companyId }).lean();
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (!['APPROVED', 'PAID'].includes(run.status)) {
    throw new ApiError(400, 'Disbursement is only available after Approve & Lock.');
  }

  const slips = await Payslip.find({
    companyId,
    payrollRunId: runId,
    payslipType: { $ne: 'FINAL_SETTLEMENT' },
  })
    .populate({
      path: 'employeeId',
      select: 'firstName lastName employeeId cnic paymentMethod bankDetails departmentId bankChangeRequest',
      populate: { path: 'departmentId', select: 'name' },
    })
    .lean();

  const rows = slips.map((slip) => {
    const emp = slip.employeeId || {};
    const snap = slip.payoutSnapshot || {};
    const method = snap.paymentMethod || emp.paymentMethod || 'BANK';
    const accountNumber = snap.accountNumber || emp.bankDetails?.accountNumber || '';
    const iban = snap.iban || emp.bankDetails?.iban || '';
    const accountTitle = snap.accountTitle || emp.bankDetails?.accountTitle || '';
    const bankChangedAt = emp.bankDetails?.lastChangedAt
      ? new Date(emp.bankDetails.lastChangedAt).getTime()
      : 0;
    const lockRef = run.lockedAt ? new Date(run.lockedAt).getTime() : Date.now();
    const recentBankChange =
      method !== 'CASH' && bankChangedAt > 0 && lockRef - bankChangedAt <= SEVEN_DAYS_MS;
    const titleMismatch =
      method !== 'CASH' &&
      !accountTitleMatchesName(accountTitle, emp.firstName, emp.lastName);
    const missingBank =
      method !== 'CASH' &&
      !(snap.bankName || emp.bankDetails?.bankName) &&
      !accountNumber &&
      !iban;

    return {
      payslipId: slip._id,
      status: slip.status,
      netPay: toMoney(slip.netPay),
      returnReason: slip.returnReason || null,
      paidDate: slip.paidDate || null,
      bankReference: slip.bankReference || '',
      employeeId: emp._id,
      employeeCode: snap.employeeCode || emp.employeeId || '',
      employeeName: snap.employeeName || `${emp.firstName || ''} ${emp.lastName || ''}`.trim(),
      cnic: snap.cnic || emp.cnic || '',
      departmentName: snap.departmentName || emp.departmentId?.name || '',
      paymentMethod: method,
      bankName: snap.bankName || emp.bankDetails?.bankName || '',
      accountTitle,
      accountNumberMasked: maskAccount(accountNumber || iban),
      accountLast4: snap.accountLast4 || accountLast4(accountNumber || iban),
      ibanMasked: maskAccount(iban),
      warnings: {
        recentBankChange,
        titleMismatch,
        missingBank,
        pendingBankChange: emp.bankChangeRequest?.status === 'PENDING',
        returned: slip.status === 'RETURNED',
      },
    };
  });

  const unpaid = rows.filter((r) => UNPAID_SLIP_STATUSES.includes(r.status));
  const paid = rows.filter((r) => r.status === 'PAID');
  const byMethod = { BANK: 0, CASH: 0, CHEQUE: 0 };
  for (const row of rows) {
    const key = byMethod[row.paymentMethod] !== undefined ? row.paymentMethod : 'BANK';
    byMethod[key] += Number(row.netPay) || 0;
  }

  return {
    run: {
      _id: run._id,
      status: run.status,
      period: run.period,
      lockedAt: run.lockedAt,
      totalNet: toMoney(run.totalNet),
    },
    rows,
    totals: {
      all: rows.reduce((s, r) => s + (Number(r.netPay) || 0), 0),
      unpaid: unpaid.reduce((s, r) => s + (Number(r.netPay) || 0), 0),
      paid: paid.reduce((s, r) => s + (Number(r.netPay) || 0), 0),
      byMethod,
      unpaidCount: unpaid.length,
      paidCount: paid.length,
      returnedCount: rows.filter((r) => r.status === 'RETURNED').length,
    },
  };
}

/** Format long numeric IDs as Excel text so digits are not lost. */
export function applyExcelTextCell(cell, value) {
  const text = value === null || value === undefined ? '' : String(value);
  cell.value = text;
  cell.numFmt = '@';
  return cell;
}

export function buildDisbursementWorkbook({
  companyName,
  run,
  rows,
  generatedBy,
  generatedAt = new Date(),
  methods = ['BANK', 'CASH', 'CHEQUE'],
}) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'OpsDeck';
  const periodLabel = `${MONTH_SHORT[(run.period?.month || 1) - 1]}${run.period?.year || ''}`;

  const sheetTitle = (method) =>
    method.charAt(0) + method.slice(1).toLowerCase(); // Bank / Cash / Cheque

  for (const method of methods) {
    const sheet = workbook.addWorksheet(sheetTitle(method));
    const subset = rows.filter((r) => (r.paymentMethod || 'BANK') === method);
    sheet.addRow([`Company: ${companyName || ''}`]);
    sheet.addRow([`Period: ${periodLabel}`]);
    sheet.addRow([`Run ID: ${String(run._id || '')}`]);
    sheet.addRow([
      `Generated by: ${generatedBy || ''} at ${generatedAt.toISOString()}`,
    ]);
    sheet.addRow([]);
    const header = sheet.addRow([
      'Employee Code',
      'Name',
      'CNIC',
      'Department',
      'Bank Name',
      'Account Title',
      'Account Number',
      'IBAN',
      'Net Salary',
      'Payment Method',
      'Status',
    ]);
    header.font = { bold: true };

    let total = 0;
    for (const row of subset) {
      const excelRow = sheet.addRow([
        row.employeeCode || '',
        row.employeeName || '',
        '', // CNIC as text below
        row.departmentName || '',
        row.bankName || '',
        row.accountTitle || '',
        '', // account
        '', // iban
        Number(row.netPay) || 0,
        row.paymentMethod || method,
        row.status || '',
      ]);
      applyExcelTextCell(excelRow.getCell(3), row.cnic || '');
      applyExcelTextCell(excelRow.getCell(7), row.accountNumber || '');
      applyExcelTextCell(excelRow.getCell(8), row.iban || '');
      total += Number(row.netPay) || 0;
    }

    const totalRow = sheet.addRow(['', '', '', '', '', '', '', 'TOTAL', total, '', '']);
    totalRow.font = { bold: true };
    sheet.getColumn(9).numFmt = '#,##0.00';
  }

  return { workbook, periodLabel };
}

export async function exportDisbursementExcel(companyId, runId, actor, { method } = {}) {
  const company = await Company.findById(companyId).select('name').lean();
  const run = await PayrollRun.findOne({ _id: runId, companyId });
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (!['APPROVED', 'PAID'].includes(run.status)) {
    throw new ApiError(400, 'Export is only available after Approve & Lock.');
  }

  const slips = await Payslip.find({
    companyId,
    payrollRunId: runId,
    payslipType: { $ne: 'FINAL_SETTLEMENT' },
  }).lean();

  let rows = slips.map((slip) => {
    const snap = slip.payoutSnapshot || {};
    return {
      employeeCode: snap.employeeCode || '',
      employeeName: snap.employeeName || '',
      cnic: snap.cnic || '',
      departmentName: snap.departmentName || '',
      bankName: snap.bankName || '',
      accountTitle: snap.accountTitle || '',
      accountNumber: snap.accountNumber || '',
      iban: snap.iban || '',
      netPay: toMoney(slip.netPay),
      paymentMethod: snap.paymentMethod || 'BANK',
      status: slip.status,
    };
  });

  const methodFilter = method ? String(method).toUpperCase() : null;
  if (methodFilter) {
    if (!['BANK', 'CASH', 'CHEQUE'].includes(methodFilter)) {
      throw new ApiError(400, 'method must be BANK, CASH, or CHEQUE.');
    }
    rows = rows.filter((r) => r.paymentMethod === methodFilter);
  }

  const generatedBy =
    `${actor?.firstName || ''} ${actor?.lastName || ''}`.trim() ||
    actor?.email ||
    String(actor?._id || actor?.id || '');
  const generatedAt = new Date();
  const { workbook, periodLabel } = buildDisbursementWorkbook({
    companyName: company?.name,
    run,
    rows: methodFilter
      ? rows.map((r) => ({ ...r, paymentMethod: methodFilter }))
      : rows,
    generatedBy,
    generatedAt,
    methods: methodFilter ? [methodFilter] : ['BANK', 'CASH', 'CHEQUE'],
  });

  await AuditLog.create({
    companyId,
    performedBy: actor._id || actor.id,
    action: 'PAYROLL_DISBURSEMENT_EXPORT',
    targetResource: 'PayrollRun',
    targetId: run._id,
    details: {
      period: run.period,
      method: methodFilter || 'ALL',
      counts: {
        BANK: rows.filter((r) => r.paymentMethod === 'BANK').length,
        CASH: rows.filter((r) => r.paymentMethod === 'CASH').length,
        CHEQUE: rows.filter((r) => r.paymentMethod === 'CHEQUE').length,
      },
      generatedAt,
    },
  });

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  const suffix = methodFilter
    ? methodFilter.charAt(0) + methodFilter.slice(1).toLowerCase()
    : 'Disbursement';
  const fileName = `OpsDeck_Payroll_${periodLabel}_${suffix}.xlsx`;
  return { buffer, fileName, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
}

export async function markPayslipsPaid(companyId, runId, actor, { paidDate, bankReference, payslipIds } = {}) {
  if (!paidDate) throw new ApiError(400, 'paidDate is required.');
  const paidAt = new Date(paidDate);
  if (Number.isNaN(paidAt.getTime())) throw new ApiError(400, 'paidDate is invalid.');
  const ref = String(bankReference || '').trim();

  const run = await PayrollRun.findOne({ _id: runId, companyId });
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (!['APPROVED', 'PAID'].includes(run.status)) {
    throw new ApiError(400, 'Mark as Paid requires an approved (locked) run.');
  }

  const filter = {
    companyId,
    payrollRunId: runId,
    payslipType: { $ne: 'FINAL_SETTLEMENT' },
    status: { $in: UNPAID_SLIP_STATUSES },
  };
  if (Array.isArray(payslipIds) && payslipIds.length) {
    filter._id = { $in: payslipIds };
  }

  const session = await mongoose.startSession();
  let marked = [];
  let alreadyPaidSkipped = 0;
  try {
    session.startTransaction();

    if (Array.isArray(payslipIds) && payslipIds.length) {
      const already = await Payslip.countDocuments({
        companyId,
        payrollRunId: runId,
        _id: { $in: payslipIds },
        status: 'PAID',
      }).session(session);
      alreadyPaidSkipped = already;
    }

    const targets = await Payslip.find(filter).session(session);
    if (!targets.length && alreadyPaidSkipped === 0) {
      throw new ApiError(400, 'No unpaid payslips matched the selection.');
    }

    const actorId = actor._id || actor.id;
    for (const slip of targets) {
      await Payslip.updateOne(
        { _id: slip._id, companyId, status: { $in: UNPAID_SLIP_STATUSES } },
        {
          $set: {
            status: 'PAID',
            paidDate: paidAt,
            bankReference: ref,
            markedPaidBy: actorId,
            markedPaidAt: new Date(),
            returnReason: null,
          },
        },
        { session, bypassImmutability: true }
      );
      marked.push(slip);
    }

    const remainingUnpaid = await Payslip.countDocuments({
      companyId,
      payrollRunId: runId,
      payslipType: { $ne: 'FINAL_SETTLEMENT' },
      status: { $in: UNPAID_SLIP_STATUSES },
    }).session(session);

    if (remainingUnpaid === 0) {
      run.status = 'PAID';
      await run.save({ session });
    }

    await AuditLog.create(
      [
        {
          companyId,
          performedBy: actorId,
          action: 'PAYROLL_MARK_PAID',
          targetResource: 'PayrollRun',
          targetId: run._id,
          details: {
            paidDate: paidAt,
            bankReference: ref,
            markedCount: marked.length,
            alreadyPaidSkipped,
            payslipIds: marked.map((s) => String(s._id)),
            runStatus: run.status,
          },
        },
      ],
      { session }
    );

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  // Notify outside the transaction (idempotent: only newly marked).
  if (marked.length) {
    void notifySalaryCredited(companyId, run, marked);
  }

  return {
    run: run.toObject ? run.toObject() : run,
    markedCount: marked.length,
    alreadyPaidSkipped,
    runStatus: run.status,
  };
}

async function notifySalaryCredited(companyId, run, slips) {
  try {
    const company = await Company.findById(companyId).select('name currency').lean();
    const employees = await Employee.find({
      companyId,
      _id: { $in: slips.map((s) => s.employeeId) },
    })
      .select('email firstName')
      .lean();
    const byId = new Map(employees.map((e) => [String(e._id), e]));
    for (const slip of slips) {
      const emp = byId.get(String(slip.employeeId));
      if (!emp?.email) continue;
      await sendEmail({
        to: emp.email,
        ...salaryCreditedEmail({
          firstName: emp.firstName,
          companyName: company?.name,
          period: slip.period || run.period,
          netPay: toMoney(slip.netPay),
          currency: company?.currency,
          paidDate: slip.paidDate,
          bankReference: slip.bankReference,
        }),
      });
    }
  } catch (error) {
    console.error(`[Payroll] Salary credited notify failed for run ${run._id}:`, error.message);
  }
}

export async function markPayslipReturned(companyId, runId, actor, { payslipId, reason } = {}) {
  const why = String(reason || '').trim();
  if (!payslipId) throw new ApiError(400, 'payslipId is required.');
  if (why.length < 3) throw new ApiError(400, 'A return reason is required.');

  const run = await PayrollRun.findOne({ _id: runId, companyId });
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (run.status === 'PAID') {
    throw new ApiError(400, 'Cannot return a slip on a fully PAID run. Use arrears for corrections.');
  }
  if (run.status !== 'APPROVED') {
    throw new ApiError(400, 'Return is only available on an approved (locked) run.');
  }

  const slip = await Payslip.findOne({ _id: payslipId, companyId, payrollRunId: runId });
  if (!slip) throw new ApiError(404, 'Payslip not found.');
  if (slip.status === 'PAID') {
    throw new ApiError(400, 'PAID payslips cannot be marked returned.');
  }
  if (!UNPAID_SLIP_STATUSES.includes(slip.status) && slip.status !== 'RETURNED') {
    throw new ApiError(400, `Cannot return a payslip in '${slip.status}' status.`);
  }

  const actorId = actor._id || actor.id;
  await Payslip.updateOne(
    { _id: slip._id, companyId },
    {
      $set: {
        status: 'RETURNED',
        returnReason: why,
        returnedAt: new Date(),
        returnedBy: actorId,
        paidDate: null,
        bankReference: '',
        markedPaidBy: null,
        markedPaidAt: null,
      },
    },
    { bypassImmutability: true }
  );

  if (run.status === 'PAID') {
    run.status = 'APPROVED';
    await run.save();
  }

  await AuditLog.create({
    companyId,
    performedBy: actorId,
    action: 'PAYROLL_PAYSLIP_RETURNED',
    targetResource: 'Payslip',
    targetId: slip._id,
    details: { reason: why, payrollRunId: runId },
  });

  return { payslipId: slip._id, status: 'RETURNED', reason: why };
}

export async function updateUnpaidPayoutSnapshot(companyId, runId, actor, { payslipId, snapshot, reason } = {}) {
  const why = String(reason || '').trim();
  if (!payslipId) throw new ApiError(400, 'payslipId is required.');
  if (why.length < 3) throw new ApiError(400, 'A reason is required to update payout snapshot.');
  if (!snapshot || typeof snapshot !== 'object') {
    throw new ApiError(400, 'snapshot payload is required.');
  }

  const run = await PayrollRun.findOne({ _id: runId, companyId });
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (run.status !== 'APPROVED') {
    throw new ApiError(400, 'Payout snapshot updates are only allowed on APPROVED runs.');
  }

  const slip = await Payslip.findOne({ _id: payslipId, companyId, payrollRunId: runId });
  if (!slip) throw new ApiError(404, 'Payslip not found.');
  if (slip.status === 'PAID') {
    throw new ApiError(400, 'PAID payslip payout snapshot cannot change.');
  }
  if (!UNPAID_SLIP_STATUSES.includes(slip.status)) {
    throw new ApiError(400, `Cannot update snapshot for status '${slip.status}'.`);
  }

  const before = { ...(slip.payoutSnapshot?.toObject?.() || slip.payoutSnapshot || {}) };
  const method = String(snapshot.paymentMethod || before.paymentMethod || 'BANK').toUpperCase();
  const accountNumber = snapshot.accountNumber ?? before.accountNumber ?? '';
  const iban = snapshot.iban ?? before.iban ?? '';
  const next = {
    ...before,
    paymentMethod: ['BANK', 'CASH', 'CHEQUE'].includes(method) ? method : 'BANK',
    bankName: snapshot.bankName ?? before.bankName ?? '',
    accountTitle: snapshot.accountTitle ?? before.accountTitle ?? '',
    accountNumber,
    iban,
    accountLast4: accountLast4(accountNumber || iban),
    departmentName: snapshot.departmentName ?? before.departmentName ?? '',
    employeeCode: before.employeeCode || '',
    employeeName: before.employeeName || '',
    cnic: snapshot.cnic ?? before.cnic ?? '',
    snapshottedAt: new Date(),
  };

  await Payslip.updateOne(
    { _id: slip._id, companyId },
    { $set: { payoutSnapshot: next } },
    { bypassImmutability: true }
  );

  await AuditLog.create({
    companyId,
    performedBy: actor._id || actor.id,
    action: 'PAYROLL_PAYOUT_SNAPSHOT_UPDATED',
    targetResource: 'Payslip',
    targetId: slip._id,
    details: { reason: why, before, after: next, payrollRunId: runId },
  });

  return { payslipId: slip._id, payoutSnapshot: next };
}

export async function reversePayrollRun(companyId, runId, actor, { reason } = {}) {
  const why = String(reason || '').trim();
  if (why.length < 3) throw new ApiError(400, 'A reverse reason is required.');

  const run = await PayrollRun.findOne({ _id: runId, companyId });
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (run.status === 'PAID') {
    throw new ApiError(400, 'PAID runs cannot be reversed. Use arrears on a later open month.');
  }
  if (run.status !== 'APPROVED') {
    throw new ApiError(400, `Only APPROVED runs can be reversed (current: ${run.status}).`);
  }

  const paidCount = await Payslip.countDocuments({
    companyId,
    payrollRunId: runId,
    status: 'PAID',
  });
  if (paidCount > 0) {
    throw new ApiError(
      400,
      `${paidCount} payslip(s) are already PAID. Reverse is blocked; settle returns or use arrears.`
    );
  }

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    const slips = await Payslip.find({
      companyId,
      payrollRunId: runId,
      payslipType: { $ne: 'FINAL_SETTLEMENT' },
    })
      .select('_id')
      .session(session);
    const slipIds = slips.map((s) => s._id);
    const laterSettled = await DeferredArrears.exists({
      companyId,
      sourcePayslipId: { $in: slipIds },
      status: 'SETTLED',
    }).session(session);
    if (laterSettled) {
      throw new ApiError(400, 'Reverse is blocked because a later payroll run already settled deferred arrears from this month.');
    }
    await releasePayslipSideEffects(companyId, slipIds, session);

    await Payslip.updateMany(
      { companyId, payrollRunId: runId, payslipType: { $ne: 'FINAL_SETTLEMENT' } },
      {
        $set: {
          status: 'DRAFT',
          returnReason: null,
          returnedAt: null,
          returnedBy: null,
          paidDate: null,
          bankReference: '',
          markedPaidBy: null,
          markedPaidAt: null,
          payoutSnapshot: {},
        },
      },
      { session, bypassImmutability: true }
    );

    run.status = 'DRAFT';
    run.lockedAt = null;
    run.approvedBy = null;
    run.validationErrors = [];
    await run.save({ session });

    await AuditLog.create(
      [
        {
          companyId,
          performedBy: actor._id || actor.id,
          action: 'PAYROLL_RUN_REVERSED',
          targetResource: 'PayrollRun',
          targetId: run._id,
          details: { reason: why, period: run.period, slipCount: slipIds.length },
        },
      ],
      { session }
    );

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  return { runId: run._id, status: 'DRAFT', reason: why };
}

export async function setPayslipArrears(companyId, runId, actor, payload = {}) {
  const {
    payslipId,
    amount,
    relatedYear,
    relatedMonth,
    note,
  } = payload;
  if (!payslipId) throw new ApiError(400, 'payslipId is required.');
  if (amount === undefined || amount === null || Number.isNaN(Number(amount))) {
    throw new ApiError(400, 'arrears amount is required (positive or negative).');
  }
  const noteText = String(note || '').trim();
  if (noteText.length < 3) throw new ApiError(400, 'An arrears note is required.');

  const run = await PayrollRun.findOne({ _id: runId, companyId });
  if (!run) throw new ApiError(404, 'Payroll run not found.');
  if (!['DRAFT', 'CALCULATED'].includes(run.status)) {
    throw new ApiError(400, 'Arrears can only be set on an open (DRAFT/CALCULATED) run.');
  }

  const slip = await Payslip.findOne({ _id: payslipId, companyId, payrollRunId: runId });
  if (!slip) throw new ApiError(404, 'Payslip not found.');
  if (!['DRAFT', 'CALCULATED', 'NEEDS_REVIEW'].includes(slip.status)) {
    throw new ApiError(400, 'Arrears can only be applied to open payslips.');
  }

  const arrearsAmount = roundMoney(Number(amount));
  const gross = toMoney(slip.earnings?.grossPay);
  const expense = Number(slip.expenseReimbursement || 0);
  const deductions = toMoney(slip.deductions?.totalDeductions);
  // Previous arrears were already outside net; recompute from base + new arrears.
  const netPay = roundMoney(gross + expense + arrearsAmount - deductions);

  await Payslip.updateOne(
    { _id: slip._id, companyId },
    {
      $set: {
        arrears: {
          amount: toDecimal128(arrearsAmount),
          relatedYear: relatedYear ? Number(relatedYear) : null,
          relatedMonth: relatedMonth ? Number(relatedMonth) : null,
          note: noteText,
        },
        netPay: toDecimal128(netPay),
        status: netPay < 0 ? 'NEEDS_REVIEW' : slip.status === 'NEEDS_REVIEW' && netPay >= 0 ? 'CALCULATED' : slip.status,
        reviewReason: netPay < 0 ? 'Net pay is negative after arrears/recovery.' : slip.reviewReason,
      },
    },
    { bypassImmutability: true }
  );

  await AuditLog.create({
    companyId,
    performedBy: actor._id || actor.id,
    action: 'PAYROLL_ARREARS_SET',
    targetResource: 'Payslip',
    targetId: slip._id,
    details: {
      amount: arrearsAmount,
      relatedYear,
      relatedMonth,
      note: noteText,
      netPay,
      payrollRunId: runId,
    },
  });

  return { payslipId: slip._id, arrearsAmount, netPay };
}

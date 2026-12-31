import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import { plainMoney } from '../utils/money.js';

const payslipSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Company',
      required: [true, 'Company ID is required'],
      index: true,
    },
    // REGULAR payslips belong to a monthly payroll run. FINAL_SETTLEMENT
    // (F&F) payslips are generated for one leaving employee, outside any run.
    payslipType: {
      type: String,
      enum: ['REGULAR', 'FINAL_SETTLEMENT'],
      default: 'REGULAR',
      index: true,
    },
    payrollRunId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PayrollRun',
      default: null,
      required: [
        function requiresRun() { return this.payslipType !== 'FINAL_SETTLEMENT'; },
        'Payroll Run ID is required',
      ],
      index: true,
    },
    offboardingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Offboarding',
      default: null,
    },
    // F&F extras (0 on regular payslips)
    settlement: {
      leaveEncashmentDays: { type: Number, default: 0 },
      leaveEncashmentAmount: { type: Number, default: 0 },
      loanRecovered: { type: Number, default: 0 },
      loanStillOutstanding: { type: Number, default: 0 },
      otherDeductions: { type: Number, default: 0 },
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: [true, 'Employee ID is required'],
      index: true,
    },
    period: {
      year: { type: Number, required: true },
      month: { type: Number, required: true },
    },
    calculationBasis: {
      type: String,
      enum: ['CALENDAR_DAYS', 'WORKING_DAYS'],
      default: 'CALENDAR_DAYS',
    },
    totalBasisDays: { type: Number, default: 0 },
    payableDays: { type: Number, default: 0 },
    perDayRate: {
      type: mongoose.Schema.Types.Decimal128,
      default: mongoose.Types.Decimal128.fromString('0.00'),
    },
    arrearsPay: {
      type: mongoose.Schema.Types.Decimal128,
      default: mongoose.Types.Decimal128.fromString('0.00'),
    },
    deferredDays: { type: Number, default: 0 },
    deferredAmount: {
      type: mongoose.Schema.Types.Decimal128,
      default: mongoose.Types.Decimal128.fromString('0.00'),
    },
    settlementKind: {
      type: String,
      enum: ['REGULAR', 'DEFERRED_ARREARS'],
      default: 'REGULAR',
    },
    recoveredLoanAndAdvance: {
      type: mongoose.Schema.Types.Decimal128,
      default: mongoose.Types.Decimal128.fromString('0.00'),
    },
    unrecoveredDeductions: {
      type: mongoose.Schema.Types.Decimal128,
      default: mongoose.Types.Decimal128.fromString('0.00'),
    },
    carriedForwardBalance: {
      type: mongoose.Schema.Types.Decimal128,
      default: mongoose.Types.Decimal128.fromString('0.00'),
    },
    settledArrearsIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'DeferredArrears' }],
    leaveDeductDays: { type: Number, default: 0 },
    leaveDeductCode: { type: String, default: '' },
    leaveDeductApplied: { type: Boolean, default: false },
    policySnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    calculationBreakdown: { type: mongoose.Schema.Types.Mixed, default: null },
    earnings: {
      basicSalary: {
        type: mongoose.Schema.Types.Decimal128,
        required: true,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      allowances: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      overtimePay: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      grossPay: {
        type: mongoose.Schema.Types.Decimal128,
        required: true,
      },
    },
    expenseReimbursement: {
      type: Number,
      default: 0,
    },
    reimbursedClaimIds: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExpenseClaim',
    }],
    deductions: {
      lateDeductions: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      unpaidLeaveDeductions: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      absenceDeductions: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      taxPlaceholder: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      loanEmiPlaceholder: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      totalDeductions: {
        type: mongoose.Schema.Types.Decimal128,
        required: true,
      },
    },
    netPay: {
      type: mongoose.Schema.Types.Decimal128,
      required: true,
    },
    // Positive = underpayment catch-up; negative = overpayment recovery (deduction).
    arrears: {
      amount: {
        type: mongoose.Schema.Types.Decimal128,
        default: mongoose.Types.Decimal128.fromString('0.00'),
      },
      relatedYear: { type: Number, default: null },
      relatedMonth: { type: Number, default: null },
      note: { type: String, default: '' },
    },
    attendanceSummary: {
      presentDays: { type: Number, default: 0 },
      absentDays: { type: Number, default: 0 },
      lateMinutes: { type: Number, default: 0 },
      overtimeMinutes: { type: Number, default: 0 },
      unpaidLeaveDays: { type: Number, default: 0 },
      absenceDeductionEnabled: { type: Boolean, default: true },
    },
    status: {
      type: String,
      enum: ['DRAFT', 'CALCULATED', 'NEEDS_REVIEW', 'APPROVED', 'RETURNED', 'PAID'],
      default: 'DRAFT',
    },
    // Frozen at Approve & Lock (and updatable only while unpaid — never after PAID).
    payoutSnapshot: {
      paymentMethod: {
        type: String,
        enum: ['BANK', 'CASH', 'CHEQUE', null],
        default: null,
      },
      bankName: { type: String, default: '' },
      accountTitle: { type: String, default: '' },
      accountNumber: { type: String, default: '' },
      iban: { type: String, default: '' },
      accountLast4: { type: String, default: '' },
      departmentName: { type: String, default: '' },
      employeeCode: { type: String, default: '' },
      employeeName: { type: String, default: '' },
      cnic: { type: String, default: '' },
      snapshottedAt: { type: Date, default: null },
    },
    paidDate: { type: Date, default: null },
    bankReference: { type: String, default: '' },
    markedPaidBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    markedPaidAt: { type: Date, default: null },
    returnReason: { type: String, default: null },
    returnedAt: { type: Date, default: null },
    returnedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    trace: {
    type: [mongoose.Schema.Types.Mixed],
    default: [],
    },
    reviewReason: {
    type: String,
    default: null,
    },
    // --- NAYE FIELDS FOR TICKET-016 (PDF & Storage) ---
    pdfS3Key: {
      type: String,
      default: null,
    },
    pdfUrl: {
      type: String,
      default: null,
    },
    pdfGeneratedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    // Decimal128 money fields serialize as plain numbers (not { $numberDecimal }).
    toJSON: { transform: (_doc, ret) => plainMoney(ret) },
  }
);

// One payslip per employee per run (regular payslips only).
payslipSchema.index(
  { payrollRunId: 1, employeeId: 1 },
  { unique: true, partialFilterExpression: { payrollRunId: { $type: 'objectId' } } }
);
// At most one final settlement payslip per employee.
payslipSchema.index(
  { companyId: 1, employeeId: 1, payslipType: 1 },
  { unique: true, partialFilterExpression: { payslipType: 'FINAL_SETTLEMENT' } }
);
payslipSchema.index({ companyId: 1, employeeId: 1, 'period.year': 1, 'period.month': 1 });

// --- IMMUTABILITY GUARD (DATABASE LAYER) ---
const allowedPdfFields = ['pdfS3Key', 'pdfUrl', 'pdfGeneratedAt'];
const lockedStatuses = new Set(['APPROVED', 'RETURNED', 'PAID']);
// Disbursement / mark-paid / return flows set these via bypassImmutability.
const disbursementFields = new Set([
  'status',
  'payoutSnapshot',
  'paidDate',
  'bankReference',
  'markedPaidBy',
  'markedPaidAt',
  'returnReason',
  'returnedAt',
  'returnedBy',
  'arrears',
  'netPay',
  'earnings',
  'deductions',
]);

const pathAllowedWhileLocked = (path) =>
  allowedPdfFields.includes(path) ||
  disbursementFields.has(path) ||
  path.startsWith('payoutSnapshot.') ||
  path.startsWith('arrears.');

export function lockedPayslipAllowsPath(path) {
  return pathAllowedWhileLocked(String(path || ''));
}

// Clean Async Hook without next()
payslipSchema.pre('save', async function () {
  if (!this.isNew && this.isModified()) {
    if (this.isModified('status') && !this.isModified('earnings') && !this.isModified('deductions') && !this.isModified('netPay')) {
      return;
    }

    if (lockedStatuses.has(this.status) || this.isModified('status')) {
      const prior = this.$__.priorDoc?.status || this.status;
      if (prior === 'PAID') {
        const modified = this.modifiedPaths();
        const touchingMoneyOrSnapshot = modified.some(
          (p) => p === 'payoutSnapshot' || p.startsWith('payoutSnapshot.') || p === 'netPay' || p.startsWith('earnings') || p.startsWith('deductions') || p.startsWith('arrears')
        );
        if (touchingMoneyOrSnapshot) {
          throw new ApiError(400, 'IMMUTABLE_RECORD: PAID payslip amounts and payout snapshot cannot change.');
        }
      }
      if (lockedStatuses.has(prior) || lockedStatuses.has(this.status)) {
        const modified = this.modifiedPaths();
        const isOnlyAllowed = modified.every((p) => pathAllowedWhileLocked(p) || p === 'updatedAt');
        if (!isOnlyAllowed) {
          throw new ApiError(
            400,
            'IMMUTABLE_RECORD: Cannot modify a locked payslip. Use adjustments, disbursement snapshot update, return, or mark-paid.'
          );
        }
      }
    }
  }
});

payslipSchema.pre(['updateOne', 'findOneAndUpdate', 'updateMany'], async function () {
  const options = this.getOptions();
  if (options && options.bypassImmutability) {
    return;
  }

  const update = this.getUpdate() || {};
  const targetPayload = update.$set || update;
  const updateKeys = Object.keys(targetPayload);

  const isOnlyPdfUpdate = updateKeys.length > 0 && updateKeys.every((k) => allowedPdfFields.includes(k));
  if (isOnlyPdfUpdate) {
    return;
  }

  const docToUpdate = await this.model.findOne(this.getQuery());
  if (docToUpdate && lockedStatuses.has(docToUpdate.status)) {
    if (docToUpdate.status === 'PAID') {
      const touchingSnapshot = updateKeys.some((k) => k === 'payoutSnapshot' || k.startsWith('payoutSnapshot.'));
      if (touchingSnapshot) {
        throw new ApiError(400, 'IMMUTABLE_RECORD: PAID payslip payout snapshot cannot change.');
      }
    }
    const isOnlyDisbursement = updateKeys.every((k) => pathAllowedWhileLocked(k));
    if (!isOnlyDisbursement) {
      throw new ApiError(
        400,
        'IMMUTABLE_RECORD: Cannot modify a locked payslip. Use adjustments, disbursement snapshot update, return, or mark-paid.'
      );
    }
  }
});

export const Payslip = mongoose.model('Payslip', payslipSchema);
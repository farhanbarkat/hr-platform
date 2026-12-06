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
    attendanceSummary: {
      presentDays: { type: Number, default: 0 },
      absentDays: { type: Number, default: 0 },
      lateMinutes: { type: Number, default: 0 },
      overtimeMinutes: { type: Number, default: 0 },
      unpaidLeaveDays: { type: Number, default: 0 },
    },
    status: {
      type: String,
    enum: ['DRAFT', 'CALCULATED', 'NEEDS_REVIEW', 'APPROVED', 'PAID'],
      default: 'DRAFT',
    },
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

// Clean Async Hook without next()
payslipSchema.pre('save', async function () {
  if (!this.isNew && this.isModified()) {
    if (this.isModified('status')) return;

    if (this.status === 'APPROVED' || this.status === 'PAID') {
      const modified = this.modifiedPaths();
      const isOnlyPdf = modified.every((p) => allowedPdfFields.includes(p));
      if (!isOnlyPdf) {
        throw new ApiError(
          400,
          'IMMUTABLE_RECORD: Cannot modify a payslip once it is APPROVED or PAID. Post-approval adjustments must be recorded using PayslipAdjustment.'
        );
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
  if (docToUpdate && (docToUpdate.status === 'APPROVED' || docToUpdate.status === 'PAID')) {
    throw new ApiError(
      400,
      'IMMUTABLE_RECORD: Cannot modify a payslip once it is APPROVED or PAID. Post-approval adjustments must be recorded using PayslipAdjustment.'
    );
  }
});

export const Payslip = mongoose.model('Payslip', payslipSchema);
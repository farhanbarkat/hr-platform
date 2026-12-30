import mongoose, { Schema } from 'mongoose';

const loanSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    employeeId: {
      type: Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
      index: true,
    },
    requestType: {
      type: String,
      enum: ['LOAN', 'SALARY_ADVANCE'],
      default: 'LOAN',
      index: true,
    },
    principal: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    monthlyEmi: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    remainingBalance: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    tenureMonths: {
      type: Number,
      required: true,
      default: 1,
    },
    purpose: {
      type: String,
      trim: true,
      default: '',
    },
    autoDeductInPayroll: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPLIED', 'PENDING_MANAGER', 'PENDING_HR', 'APPROVED', 'ACTIVE', 'PAUSED', 'REJECTED', 'COMPLETED', 'CANCELLED'],
      default: 'PENDING_HR',
      index: true,
    },
    disbursementDate: {
      type: Date,
      default: null,
    },
    expectedPayoffDate: {
      type: Date,
      default: null,
    },
    managerApprovedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: '',
    },
    approvalFlags: [
      {
        code: String,
        message: String,
        severity: {
          type: String,
          enum: ['INFO', 'WARNING', 'CRITICAL'],
          default: 'WARNING',
        },
      },
    ],
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        if (ret.principal) ret.principal = parseFloat(ret.principal.toString());
        if (ret.monthlyEmi) ret.monthlyEmi = parseFloat(ret.monthlyEmi.toString());
        if (ret.remainingBalance) ret.remainingBalance = parseFloat(ret.remainingBalance.toString());
        return ret;
      },
    },
  }
);

loanSchema.index({ companyId: 1, employeeId: 1, status: 1 });
loanSchema.index({ companyId: 1, employeeId: 1, requestType: 1, status: 1 });

// Mongoose 9 no longer passes `next` into document middleware. Calling it
// threw "next is not a function" as soon as an employee applied for an advance.
loanSchema.pre('validate', function setSalaryAdvanceTenure() {
  if (this.requestType === 'SALARY_ADVANCE') this.tenureMonths = 1;
});

export const Loan = mongoose.model('Loan', loanSchema);
import mongoose, { Schema } from 'mongoose';

const leaveBucketSchema = new Schema(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    annualQuota: { type: Number, min: 0, default: 0 },
    isPaid: { type: Boolean, default: true },
    allowCarryForward: { type: Boolean, default: false },
    maxCarryForward: { type: Number, min: 0, default: 0 },
    requiresApproval: { type: Boolean, default: true },
  },
  { _id: false }
);

const companyPolicySchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    version: { type: Number, default: 1, min: 1 },
    effectiveFrom: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true, index: true },
    preset: {
      type: String,
      enum: ['IT_AGENCY', 'RETAIL_CHAIN', 'FACTORY_SHIFT', 'CUSTOM'],
      default: 'CUSTOM',
    },
    attendance: {
      graceMinutes: { type: Number, min: 0, default: 15 },
      halfDayMinHours: { type: Number, min: 0, default: 4 },
      allowRemoteBypass: { type: Boolean, default: true },
    },
    latePolicy: {
      warningAfterLates: { type: Number, min: 0, default: 3 },
      sendWarningOnEachLate: { type: Boolean, default: false },
      // MINUTE keeps the existing proportional late deduction.
      penaltyMode: {
        type: String,
        enum: ['MINUTE', 'NONE', 'DAY_CUT', 'FIXED_AMOUNT', 'LEAVE_DEDUCT'],
        default: 'MINUTE',
      },
      penaltyAfterLates: { type: Number, min: 0, default: 3 },
      everyNthLate: { type: Number, min: 1, default: 3 },
      penaltyUnitDays: { type: Number, min: 0, default: 1 },
      penaltyFixedAmount: { type: Number, min: 0, default: 0 },
      penaltyLeaveCode: { type: String, uppercase: true, trim: true, default: 'CASUAL' },
    },
    overtimePolicy: {
      enabled: { type: Boolean, default: true },
      requiresApproval: { type: Boolean, default: true },
      weekdayMultiplier: { type: Number, min: 0, default: 1.5 },
      weekendMultiplier: { type: Number, min: 0, default: 2 },
      holidayMultiplier: { type: Number, min: 0, default: 2 },
      basis: { type: String, enum: ['BASIC', 'GROSS'], default: 'BASIC' },
      minThresholdMinutes: { type: Number, min: 0, default: 0 },
      allowCompOff: { type: Boolean, default: false },
    },
    leaveBuckets: { type: [leaveBucketSchema], default: [] },
    leavePolicy: {
      insufficientBalanceMode: {
        type: String,
        enum: ['REJECT', 'UNPAID_SPLIT'],
        default: 'REJECT',
      },
    },
    payrollPolicy: {
      cycleDays: { type: Number, min: 1, max: 31, default: 30 },
      prorationBasis: { type: String, enum: ['CALENDAR', 'WORKING_DAYS'], default: 'CALENDAR' },
      newJoinerCutoffDay: { type: Number, min: 1, max: 31, default: 31 },
      deferPostCutoffToNextCycle: { type: Boolean, default: false },
      loanAutoDeduct: { type: Boolean, default: true },
      advanceAutoDeduct: { type: Boolean, default: true },
      negativePayMode: {
        type: String,
        enum: ['FLOOR_ZERO_CARRY_FORWARD', 'SKIP_LOAN_DEDUCTION', 'HOLD_PAYSLIP'],
        default: 'FLOOR_ZERO_CARRY_FORWARD',
      },
      taxMode: { type: String, enum: ['NONE', 'SLAB', 'FLAT_PERCENT'], default: 'SLAB' },
      taxFlatPercent: { type: Number, min: 0, max: 100, default: 0 },
      eobiEnabled: { type: Boolean, default: false },
      eobiAmount: { type: Number, min: 0, default: 0 },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

companyPolicySchema.index({ companyId: 1, isActive: 1 });
companyPolicySchema.index({ companyId: 1, version: 1 }, { unique: true });

export const CompanyPolicy = mongoose.model('CompanyPolicy', companyPolicySchema);

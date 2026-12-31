import mongoose, { Schema } from 'mongoose';

const deferredArrearsSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    sourceYear: { type: Number, required: true },
    sourceMonth: { type: Number, required: true },
    deferredDays: { type: Number, default: 0 },
    deferredAmount: { type: Schema.Types.Decimal128, required: true },
    sourcePayslipId: { type: Schema.Types.ObjectId, ref: 'Payslip', default: null },
    status: { type: String, enum: ['PENDING', 'SETTLED'], default: 'PENDING', index: true },
    settledPayslipId: { type: Schema.Types.ObjectId, ref: 'Payslip', default: null },
    settledPayrollRunId: { type: Schema.Types.ObjectId, ref: 'PayrollRun', default: null },
    settledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

deferredArrearsSchema.index(
  { companyId: 1, employeeId: 1, sourceYear: 1, sourceMonth: 1 },
  { unique: true }
);

// Unique index is created only after startup/backfill deduplicates legacy rows.
if (process.env.NODE_ENV !== 'test') {
  deferredArrearsSchema.set('autoIndex', false);
}

export const DeferredArrears = mongoose.model('DeferredArrears', deferredArrearsSchema);

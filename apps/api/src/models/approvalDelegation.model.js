import mongoose, { Schema } from 'mongoose';

const approvalDelegationSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    delegatorEmployeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    delegateEmployeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    startDate: { type: String, required: true },
    endDate: { type: String, required: true },
    note: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['ACTIVE', 'CANCELLED'], default: 'ACTIVE', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

approvalDelegationSchema.index({ companyId: 1, delegatorEmployeeId: 1, status: 1, startDate: 1, endDate: 1 });
approvalDelegationSchema.index({ companyId: 1, delegateEmployeeId: 1, status: 1 });

export const ApprovalDelegation = mongoose.model('ApprovalDelegation', approvalDelegationSchema);

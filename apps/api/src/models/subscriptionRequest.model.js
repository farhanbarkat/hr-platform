import mongoose, { Schema } from 'mongoose';

const subscriptionRequestSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    currentPlan: { type: String, required: true, trim: true },
    requestedPlan: {
      type: String,
      enum: ['STARTER', 'BUSINESS_PRO', 'ENTERPRISE', 'CUSTOM_ADDON'],
      required: true,
      index: true,
    },
    requestedModules: [{ type: String, trim: true }],
    requestedSeats: { type: Number, min: 1, default: null },
    note: { type: String, trim: true, maxlength: 2000, default: '' },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    adminNote: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  { timestamps: true }
);

subscriptionRequestSchema.index({ companyId: 1, status: 1 });
subscriptionRequestSchema.index(
  { companyId: 1, requestedPlan: 1 },
  { unique: true, partialFilterExpression: { status: 'PENDING' } }
);

export const SubscriptionRequest = mongoose.model('SubscriptionRequest', subscriptionRequestSchema);

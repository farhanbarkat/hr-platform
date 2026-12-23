import mongoose, { Schema } from 'mongoose';

const employeeAssetSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    name: { type: String, required: true, trim: true },
    assetType: {
      type: String,
      enum: ['LAPTOP', 'PHONE', 'MONITOR', 'TOKEN', 'ID_CARD', 'OTHER'],
      default: 'OTHER',
    },
    serialNumber: { type: String, trim: true, default: '' },
    status: { type: String, enum: ['ASSIGNED', 'RETURNED'], default: 'ASSIGNED', index: true },
    assignedAt: { type: Date, default: Date.now },
    returnedAt: { type: Date, default: null },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    returnedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    notes: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

employeeAssetSchema.index({ companyId: 1, employeeId: 1, status: 1 });

export const EmployeeAsset = mongoose.model('EmployeeAsset', employeeAssetSchema);

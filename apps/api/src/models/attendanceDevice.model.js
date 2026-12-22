import mongoose, { Schema } from 'mongoose';

const attendanceDeviceSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    serialNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    commKey: {
      type: String,
      trim: true,
      default: '',
    },
    location: {
      type: String,
      trim: true,
      default: '',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    lastSeenAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

attendanceDeviceSchema.index({ serialNumber: 1 }, { unique: true });
attendanceDeviceSchema.index({ companyId: 1, serialNumber: 1 });

export const AttendanceDevice = mongoose.model('AttendanceDevice', attendanceDeviceSchema);

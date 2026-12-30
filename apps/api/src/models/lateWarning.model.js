import mongoose, { Schema } from 'mongoose';

const lateWarningSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    employeeId: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    attendanceId: { type: Schema.Types.ObjectId, ref: 'AttendanceRecord', required: true },
    year: { type: Number, required: true },
    month: { type: Number, required: true },
    lateCount: { type: Number, required: true },
    lateMinutes: { type: Number, default: 0 },
    message: { type: String, default: '' },
  },
  { timestamps: true }
);

lateWarningSchema.index({ companyId: 1, attendanceId: 1 }, { unique: true });

export const LateWarning = mongoose.model('LateWarning', lateWarningSchema);

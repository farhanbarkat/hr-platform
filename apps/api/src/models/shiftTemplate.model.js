import mongoose, { Schema } from 'mongoose';

const shiftTemplateSchema = new Schema(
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
    startTime: {
      type: String, // Format: "HH:mm" (e.g., "09:00", "18:00")
      required: true,
    },
    endTime: {
      type: String, // Format: "HH:mm" (e.g., "17:00", "02:00")
      required: true,
    },
    gracePeriodOverride: {
      type: Number, // Grace period in minutes for late calculation
      default: null,
    },
    isNightShift: {
      type: Boolean,
      default: false,
    },
    weeklyOffDays: {
      type: [Number],
      default: [0, 6],
    },
    isFlexibleTiming: {
      type: Boolean,
      default: false,
    },
    requiredWorkMinutes: {
      type: Number,
      min: 1,
      default: 480,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    inchargeId: {
      type: Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

shiftTemplateSchema.index({ companyId: 1, name: 1 }, { unique: true });

export const ShiftTemplate = mongoose.model('ShiftTemplate', shiftTemplateSchema);
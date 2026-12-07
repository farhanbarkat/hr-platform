import mongoose, { Schema } from 'mongoose';

const shiftRosterSchema = new Schema(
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
    date: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    shiftId: {
      type: Schema.Types.ObjectId,
      ref: 'ShiftTemplate',
      default: null,
    },
    isDayOff: {
      type: Boolean,
      default: false,
    },
    customStartTime: {
      type: String,
      default: null,
    },
    customEndTime: {
      type: String,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    assignedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  { timestamps: true }
);

shiftRosterSchema.index({ companyId: 1, employeeId: 1, date: 1 }, { unique: true });

export const ShiftRoster = mongoose.model('ShiftRoster', shiftRosterSchema);

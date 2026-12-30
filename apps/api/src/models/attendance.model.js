import mongoose, { Schema } from 'mongoose';

const attendanceRecordSchema = new Schema(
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
      // Format: YYYY-MM-DD (Normalized in Company Timezone)
      required: true,
    },

    checkInTime: {
      type: Date,
      default: null,
    },

    checkOutTime: {
      type: Date,
      default: null,
    },

    checkInMethod: {
      type: String,
      enum: ['MANUAL', 'GPS', 'BIOMETRIC'],
      default: 'MANUAL',
    },

    checkOutMethod: {
      type: String,
      enum: ['MANUAL', 'GPS', 'BIOMETRIC'],
      default: null,
    },

    // 📍 Check-in GPS Location
    checkInLocation: {
      latitude: {
        type: Number,
        default: null,
      },
      longitude: {
        type: Number,
        default: null,
      },
      distanceMeters: {
        type: Number,
        default: null,
      },
    },

    // 📍 Check-out GPS Location
    checkOutLocation: {
      latitude: {
        type: Number,
        default: null,
      },
      longitude: {
        type: Number,
        default: null,
      },
      distanceMeters: {
        type: Number,
        default: null,
      },
    },

    status: {
      type: String,
      enum: [
        'PRESENT',
        'LATE',
        'HALF_DAY',
        'ABSENT',
        'WEEKLY_OFF',
        'ON_LEAVE',
        'MISSING_CHECKOUT',
      ],
      default: 'PRESENT',
    },

    lateMinutes: {
      type: Number,
      default: 0,
    },
    lateWaived: { type: Boolean, default: false, index: true },
    lateWaiveReason: { type: String, trim: true, default: '' },
    lateWaivedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lateWaivedAt: { type: Date, default: null },

    earlyLeaveMinutes: {
      type: Number,
      default: 0,
    },

    overtimeMinutes: {
      type: Number,
      default: 0,
    },

    // NONE until checkout finds overtime. New overtime stays PENDING until a manager or HR approves it.
    // Older records without this field stay payable.
    overtimeStatus: {
      type: String,
      enum: ['NONE', 'PENDING', 'APPROVED', 'REJECTED'],
      default: 'NONE',
      index: true,
    },
    overtimeReviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },

    totalWorkingMinutes: {
      type: Number,
      default: 0,
    },

    requiresReview: {
      type: Boolean,
      default: false,
      index: true,
    },

    reviewReason: {
      type: String,
      default: null,
    },

    notes: {
      type: String,
      trim: true,
      default: '',
    },

    // How the punch location was accepted: office geofence vs authorized remote.
    locationMode: {
      type: String,
      enum: ['ON_SITE', 'REMOTE_ALLOWED', 'WORK_FROM_HOME'],
      default: 'ON_SITE',
      index: true,
    },

    checkInPhotoUrl: { type: String, default: null },
    checkInPhotoKey: { type: String, default: null },
    checkOutPhotoUrl: { type: String, default: null },
    checkOutPhotoKey: { type: String, default: null },
    checkInDeviceId: { type: Schema.Types.ObjectId, ref: 'AttendanceDevice', default: null },
    checkOutDeviceId: { type: Schema.Types.ObjectId, ref: 'AttendanceDevice', default: null },
    checkInSource: { type: String, enum: ['APP', 'KIOSK', 'GATE_DEVICE', null], default: null },
    checkOutSource: { type: String, enum: ['APP', 'KIOSK', 'GATE_DEVICE', null], default: null },
    markedByUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    biometricMatchScore: { type: Number, default: null },

    // Shift clocks used when this day was evaluated. Later shift edits must not rewrite history.
    scheduledStart: { type: String, default: null },
    scheduledEnd: { type: String, default: null },
    scheduledGraceMinutes: { type: Number, default: null },
    scheduledFlexible: { type: Boolean, default: false },
    scheduledRequiredMinutes: { type: Number, default: null },
    scheduledSource: { type: String, default: null },
    shiftTemplateId: { type: Schema.Types.ObjectId, ref: 'ShiftTemplate', default: null },
  },
  {
    timestamps: true,
  }
);

// One attendance record per employee per calendar date
attendanceRecordSchema.index(
  {
    companyId: 1,
    employeeId: 1,
    date: 1,
  },
  {
    unique: true,
  }
);
attendanceRecordSchema.index({ companyId: 1, date: 1 });

export const AttendanceRecord = mongoose.model(
  'AttendanceRecord',
  attendanceRecordSchema
);
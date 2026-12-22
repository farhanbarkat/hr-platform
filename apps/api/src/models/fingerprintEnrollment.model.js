import mongoose, { Schema } from 'mongoose';

const fingerprintEnrollmentSchema = new Schema(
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
    fingerIndex: {
      type: Number,
      min: 0,
      max: 9,
      default: 1,
    },
    templateFormat: {
      type: String,
      enum: ['ISO', 'ANSI', 'SG400'],
      default: 'ISO',
    },
    templateCipher: {
      type: String,
      required: true,
    },
    templateIv: {
      type: String,
      required: true,
    },
    templateTag: {
      type: String,
      required: true,
    },
    enrolledBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

fingerprintEnrollmentSchema.index(
  { companyId: 1, employeeId: 1, fingerIndex: 1 },
  { unique: true }
);

export const FingerprintEnrollment = mongoose.model(
  'FingerprintEnrollment',
  fingerprintEnrollmentSchema
);

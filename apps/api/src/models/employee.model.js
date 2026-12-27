import mongoose, { Schema } from 'mongoose';

const employeeSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      ref: 'Company',
      required: true,
      index: true,
    },
    jobTitle: {
    type: String,
    trim: true,
    default: null, // e.g., "Assistant HR", "Junior HR", "Intern HR", "Floor 1 Manager"
   },
   customRoleId: {
   type: Schema.Types.ObjectId,
   ref: 'CustomRole',
   default: null,
   index: true,
   },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    // Personal Details
    firstName: {
      type: String,
      required: true,
      trim: true,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    // National ID / CNIC. Optional until the employee completes their own
    // profile (invited HR/managers have none yet); unique per company when set.
    cnic: {
      type: String,
      trim: true,
      set: (value) => {
        const clean = value === undefined || value === null ? '' : String(value).trim();
        return clean || undefined;
      },
    },
    dateOfBirth: {
      type: Date,
      default: null,
    },
    phone: {
      type: String,
      trim: true,
    },
    address: {
      street: String,
      city: String,
      state: String,
      country: String,
      postalCode: String,
    },
    emergencyContact: {
      name: String,
      relationship: String,
      phone: String,
    },
    // How this employee is paid in monthly payroll disbursement.
    paymentMethod: {
      type: String,
      enum: ['BANK', 'CASH', 'CHEQUE'],
      default: 'BANK',
      index: true,
    },
    bankDetails: {
      bankName: { type: String, trim: true },
      accountTitle: { type: String, trim: true },
      accountNumber: { type: String, trim: true },
      iban: { type: String, trim: true, uppercase: true },
      // Last time live bankDetails were applied (hire, HR edit, or approved request).
      lastChangedAt: { type: Date, default: null },
    },
    // Employee-submitted bank change waiting for HR approval.
    bankChangeRequest: {
      status: {
        type: String,
        enum: ['NONE', 'PENDING'],
        default: 'NONE',
      },
      proposed: {
        bankName: { type: String, trim: true, default: '' },
        accountTitle: { type: String, trim: true, default: '' },
        accountNumber: { type: String, trim: true, default: '' },
        iban: { type: String, trim: true, uppercase: true, default: '' },
      },
      proposedPaymentMethod: {
        type: String,
        enum: ['BANK', 'CASH', 'CHEQUE', null],
        default: null,
      },
      requestedAt: { type: Date, default: null },
      requestedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
      reviewNote: { type: String, default: '' },
    },
    // false while an invited member still has to fill in their own details.
    // Records created before this field existed are treated as complete.
    isProfileComplete: {
      type: Boolean,
      default: true,
      index: true,
    },
    profileCompletedAt: {
      type: Date,
      default: null,
    },
    // Job Details (HR / Admin Only)
    employeeId: {
      type: String,
      required: true,
      trim: true,
    },
    departmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    default: null,
    index: true,
    },
    designation: {
      type: String,
      required: true,
      trim: true,
    },
    managerId: {
      type: Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
      index: true,
    },
    reportingManagerId: {
      type: Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
      index: true,
    },
    shiftId: {
      type: Schema.Types.ObjectId,
      ref: 'ShiftTemplate',
      default: null,
      index: true,
    },
    // Optional personal weekly offs. Empty means use the assigned shift, then company offs.
    weeklyOffDaysOverride: {
      type: [Number],
      default: undefined,
    },
    dateOfJoining: {
      type: Date,
      required: true,
    },
    joiningDate: {
      type: Date,
      default: null,
    },
    contractEndDate: {
      type: Date,
      default: null,
    },
    lastWorkingDate: {
      type: Date,
      default: null,
    },
    // Not paid through payroll (e.g. company owner, external contractor).
    excludeFromPayroll: {
      type: Boolean,
      default: false,
    },
    // Set when a Full & Final settlement payslip has been issued; the monthly
    // payroll run then skips this employee for that period (no double pay).
    finalSettlementPayslipId: {
      type: Schema.Types.ObjectId,
      ref: 'Payslip',
      default: null,
    },
    finalSettlementPeriod: {
      year: { type: Number, default: null },
      month: { type: Number, default: null },
    },
    employmentStatus: {
      type: String,
      enum: ['ACTIVE', 'PROBATION', 'ON_LEAVE', 'TERMINATED', 'RESIGNED'],
      default: 'PROBATION',
    },

    // Permanent geofence bypass for WFH / field staff.
    allowRemoteAttendance: {
      type: Boolean,
      default: false,
      index: true,
    },
    // Temporary remote access expiry (inclusive end of access window).
    remoteAccessUntil: {
      type: Date,
      default: null,
      index: true,
    },
    workMode: {
      type: String,
      enum: ['ON_SITE', 'HYBRID', 'REMOTE'],
      default: 'ON_SITE',
      index: true,
    },
    // Null means the company's primary worksiteLocation.
    worksiteId: {
      type: Schema.Types.ObjectId,
      default: null,
      index: true,
    },

    basicSalary: {
      type: Number,
      default: 0,
    },
    salaryStructure: {
      basicSalary: {
        type: Number,
        default: 0,
      },
      allowances: {
        type: Number,
        default: 0,
      },
      currency: {
        type: String,
        default: 'PKR',
      },
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

// Compound Unique Indexes scoped by Company
employeeSchema.index({ companyId: 1, email: 1 }, { unique: true });
employeeSchema.index({ companyId: 1, employeeId: 1 }, { unique: true });
employeeSchema.index(
  { companyId: 1, cnic: 1 },
  { unique: true, partialFilterExpression: { cnic: { $type: 'string' } } }
);

export const Employee = mongoose.model('Employee', employeeSchema);
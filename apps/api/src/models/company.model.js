import mongoose from 'mongoose';
import { CUSTOM_PRICE_PER_EMPLOYEE_PKR, MODULE_KEYS, PLAN_CONFIG } from '../constants/modules.js';

const normalizeCompanyEntitlements = (company) => {
  if (!company) return company;

  const previousDefaults = {
    STARTER: [
      { maxEmployees: 25, monthlyPricePkr: 12000 },
      { maxEmployees: 25, monthlyPricePkr: 7000 },
      { maxEmployees: 25, monthlyPricePkr: 6000 },
    ],
    BUSINESS_PRO: [
      { maxEmployees: 150, monthlyPricePkr: 35000 },
      { maxEmployees: 50, monthlyPricePkr: 15000 },
      { maxEmployees: 50, monthlyPricePkr: 10000 },
    ],
    ENTERPRISE: [
      { maxEmployees: 1000, monthlyPricePkr: 85000 },
      { maxEmployees: 200, monthlyPricePkr: 60000 },
      { maxEmployees: 200, monthlyPricePkr: 50000 },
    ],
  };
  const legacyPlan = `${company.plan || ''} ${company.tier || ''}`.trim().toUpperCase();
  const storedPlan = company.subscriptionPlan || 'STARTER';
  const shouldNormalizeBusiness =
    storedPlan === 'GROWTH' ||
    (storedPlan === 'STARTER' &&
      (legacyPlan.includes('BUSINESS') ||
        legacyPlan.includes('PRO') ||
        legacyPlan.includes('GROWTH') ||
        Number(company.maxSeats) === 150 ||
        Number(company.maxEmployees) === 150 ||
        Number(company.maxSeats) === PLAN_CONFIG.BUSINESS_PRO.maxEmployees ||
        Number(company.maxEmployees) === PLAN_CONFIG.BUSINESS_PRO.maxEmployees));

  if (shouldNormalizeBusiness) {
    company.subscriptionPlan = 'BUSINESS_PRO';
    company.maxEmployees = PLAN_CONFIG.BUSINESS_PRO.maxEmployees;
    company.monthlyPricePkr = PLAN_CONFIG.BUSINESS_PRO.monthlyPricePkr;
    company.enabledModules = [...PLAN_CONFIG.BUSINESS_PRO.enabledModules];
  }

  const canonicalPlan = company.subscriptionPlan || 'STARTER';
  company.subscriptionPlan = canonicalPlan;
  const planPreviousDefaults = previousDefaults[canonicalPlan];
  const currentDefault = PLAN_CONFIG[canonicalPlan];
  const storedSeatCounts = [Number(company.maxEmployees), Number(company.maxSeats)];
  if (
    planPreviousDefaults &&
    currentDefault &&
    planPreviousDefaults.some((previousDefault) => (
      storedSeatCounts.includes(previousDefault.maxEmployees) &&
      Number(company.monthlyPricePkr) === previousDefault.monthlyPricePkr
    ))
  ) {
    company.maxEmployees = currentDefault.maxEmployees;
    company.maxSeats = currentDefault.maxEmployees;
    company.monthlyPricePkr = currentDefault.monthlyPricePkr;
  }

  const label = canonicalPlan === 'BUSINESS_PRO'
    ? 'Business Pro'
    : canonicalPlan === 'CUSTOM'
      ? 'Custom'
      : canonicalPlan;

  if (canonicalPlan === 'CUSTOM') {
    const customSeatLimit = Number(company.maxEmployees ?? company.maxSeats);
    if (Number.isInteger(customSeatLimit) && customSeatLimit >= 1 && customSeatLimit <= 10000) {
      company.maxEmployees = customSeatLimit;
      company.monthlyPricePkr = customSeatLimit * CUSTOM_PRICE_PER_EMPLOYEE_PKR;
    }
  }

  company.plan = label;
  company.tier = label;
  if (company.maxEmployees) company.maxSeats = company.maxEmployees;

  if (PLAN_CONFIG[canonicalPlan]) {
    company.enabledModules = [...PLAN_CONFIG[canonicalPlan].enabledModules];
  } else {
    const storedModules = Array.isArray(company.enabledModules) ? company.enabledModules : [];
    company.enabledModules = [...new Set([
      'CORE_HR',
      ...storedModules.filter((key) => MODULE_KEYS.includes(key)),
    ])];
  }

  return company;
};

const companySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9-]+$/,
      index: true,
    },

    currency: {
      type: String,
      required: true,
      default: 'PKR',
      uppercase: true,
    },

    defaultTimezone: {
      type: String,
      required: true,
      default: 'Asia/Karachi',
    },

    country: {
      type: String,
      trim: true,
      uppercase: true,
      default: 'PK',
    },
    logo: {
      type: String,
      trim: true,
      default: '',
    },

    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    // Play Store / QA demo tenants: password login without 2FA challenge.
    isDemoCompany: {
      type: Boolean,
      default: false,
      index: true,
    },
    onboardingCompleted: {
      type: Boolean,
      default: false,
    },
    onboardingSteps: {
      profileConfigured: { type: Boolean, default: false },
      officeConfigured: { type: Boolean, default: false },
      departmentsConfigured: { type: Boolean, default: false },
      payrollConfigured: { type: Boolean, default: false },
      teamInvited: { type: Boolean, default: false },
    },
    // Setup wizard resume point (1-4). `onboardingCompleted` stays the
    // source of truth for "setup complete"; the API also exposes it as
    // `isSetupComplete`.
    setupStep: {
      type: Number,
      min: 1,
      max: 4,
      default: 1,
    },
    officialAddress: {
      type: String,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    designations: {
      type: [String],
      default: [],
    },
    // Company-wide pay components applied when a salary structure is created
    // for a new team member (amounts are % of basic pay).
    payrollDefaults: {
      allowances: {
        type: [
          {
            _id: false,
            name: { type: String, trim: true, required: true },
            percentOfBasic: { type: Number, min: 0, max: 500, required: true },
            isTaxable: { type: Boolean, default: true },
          },
        ],
        default: [],
      },
      defaultSalaryTypeId: { type: mongoose.Schema.Types.ObjectId, ref: 'SalaryType', default: null },
      // Fallback monthly basic pay for employees with no salary structure of
      // their own (0 = no fallback; payroll readiness then blocks on them).
      defaultBasicPay: { type: Number, min: 0, default: 0 },
    },
    currency: {
      type: String,
      uppercase: true,
      trim: true,
      default: 'PKR',
    },
    timezone: {
      type: String,
      trim: true,
      default: 'Asia/Karachi',
    },
    payCycleDay: {
      type: Number,
      min: 1,
      max: 31,
      default: 1,
    },

    status: {
      type: String,
      enum: ['ACTIVE', 'SUSPENDED', 'PENDING'],
      default: 'ACTIVE'
    },
    subscriptionPlan: {
      type: String,
      enum: ['STARTER', 'BUSINESS_PRO', 'ENTERPRISE', 'CUSTOM'],
      default: 'STARTER',
    },
    plan: { type: String, trim: true, default: '' },
    tier: { type: String, trim: true, default: '' },
    maxSeats: { type: Number, min: 1, default: null },
    monthlyPricePkr: { type: Number, min: 0, default: PLAN_CONFIG.STARTER.monthlyPricePkr },
    renewsAt: { type: Date, default: null },
    subscriptionStatus: {
      type: String,
      enum: ['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'],
      default: 'TRIAL',
    },
    trialEndsAt: {
      type: Date,
      default: () => new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
    },
    maxEmployees: {
      type: Number,
      min: 1,
      default: 25,
    },
    enabledModules: {
      type: [String],
      default: () => [...MODULE_KEYS],
    },

    // Company Worksite / Geofence Settings
    worksiteLocation: {
      name: {
        type: String,
        trim: true,
        default: 'Main Office HQ',
      },
      latitude: {
        type: Number,
        min: -90,
        max: 90,
        default: null,
      },
      longitude: {
        type: Number,
        min: -180,
        max: 180,
        default: null,
      },
      address: {
        type: String,
        trim: true,
        default: 'Main Office HQ',
      },
    },

    allowedRadiusMeters: {
      type: Number,
      min: 1,
      default: 150,
    },

    // Additional offices. The primary office stays in worksiteLocation.
    worksites: [
      {
        name: { type: String, trim: true, required: true },
        address: { type: String, trim: true, default: '' },
        latitude: { type: Number, min: -90, max: 90, required: true },
        longitude: { type: Number, min: -180, max: 180, required: true },
        allowedRadiusMeters: { type: Number, min: 1, default: 150 },
      },
    ],

    settings: {
      workingHours: {
        start: {
          type: String,
          default: '09:00',
        },
        end: {
          type: String,
          default: '18:00',
        },
      },

      gracePeriodMinutes: {
        type: Number,
        default: 15,
      },

      workingDaysPerMonth: {
        type: Number,
        min: 1,
        default: 26,
      },

      workingHoursPerDay: {
        type: Number,
        min: 1,
        default: 8,
      },

      weeklyOff: {
        type: [String],
        default: ['SUN', 'SAT'],
      },

      overtimeMultiplier: {
        type: Number,
        min: 0,
        default: 1.5,
      },

      lateRule: {
        type: String,
        default: 'fullMinutesAfterGrace',
      },

      deductAbsentDays: {
        type: Boolean,
        default: true,
      },
      // Existing companies were created with absence deduction off by default.
      // Until HR saves this choice, payroll treats missing punches as unpaid absences.
      absenceDeductionReviewed: {
        type: Boolean,
        default: false,
      },

      prorateNewJoiners: {
        type: Boolean,
        default: true,
      },

      salaryCalculationBasis: {
        type: String,
        enum: ['CALENDAR_DAYS', 'WORKING_DAYS'],
        default: 'CALENDAR_DAYS',
      },

      // When true, EMPLOYEE / MANAGER / HELPDESK must use 2FA (HR/Admin always must).
      requireStaffTwoFactor: {
        type: Boolean,
        default: false,
      },

      weeklyOffDays: {
        type: [Number],
        default: [0, 6],
        set(value) {
          if (Array.isArray(value)) {
            return value
              .flatMap((entry) => {
                if (typeof entry === 'number') return [entry];
                if (entry && typeof entry === 'object') {
                  return Object.values(entry)
                    .map((day) => Number(day))
                    .filter((day) => day >= 0 && day <= 6);
                }
                if (typeof entry === 'string') {
                  const matches = entry.match(/\b[0-6]\b/g);
                  return matches ? matches.map((day) => Number(day)) : [];
                }
                return [];
              })
              .filter((day, index, days) => days.indexOf(day) === index);
          }
          if (typeof value === 'string') {
            const matches = value.match(/\b[0-6]\b/g);
            if (matches) {
              return [...new Set(matches.map((day) => Number(day)))];
            }
          }
          if (value && typeof value === 'object') {
            const days = Object.keys(value).map((key) => Number(value[key])).filter((day) => day >= 0 && day <= 6);
            if (days.length) return [...new Set(days)];
          }
          return [0];
        },
      },

      holidays: {
        type: [Date],
        default: [],
      },

      unpaidLeaveFineType: {
        type: String,
        enum: ['PER_DAY_SALARY', 'FIXED_AMOUNT'],
        default: 'PER_DAY_SALARY',
      },

      unpaidLeaveFixedFine: {
        type: Number,
        min: 0,
        default: 0,
      },

      missingAttendancePolicy: {
        type: String,
        enum: ['warn', 'deduct'],
        default: 'warn',
      },

      payrollDayOfMonth: {
        type: Number,
        min: 1,
        max: 31,
        default: 1,
      },

      deductionDivisor: {
        type: Number,
        min: 1,
        default: 26,
      },

      attendance: {
        shiftStart: {
          type: String,
          default: '09:00',
        },

        shiftEnd: {
          type: String,
          default: '17:00',
        },

        gracePeriodMinutes: {
          type: Number,
          default: 15,
        },

        standardShiftMinutes: {
          type: Number,
          default: 480,
        },

        halfDayThresholdMinutes: {
          type: Number,
          default: 240,
        },

        overtimeMinimumMinutes: {
          type: Number,
          default: 30,
        },

        // --- TICKET-017: CONFIGURABLE DEDUCTION SETTINGS ---
        deductionCalculationMode: {
          type: String,
          enum: ['DYNAMIC_HOURLY', 'FIXED_RATE'],
          default: 'DYNAMIC_HOURLY',
        },

        fixedDeductionRatePerHour: {
          type: mongoose.Schema.Types.Decimal128,
          default: mongoose.Types.Decimal128.fromString('0.00'),
        },

        earlyCheckoutAlertThresholdMinutes: {
          type: Number,
          default: 30,
        },

        redisQueuePrefix: {
          type: String,
          trim: true,
          default: 'hr-platform:attendance',
          maxlength: 100,
        },
      },

      allowUnpaidNegativeBalance: {
        type: Boolean,
        default: false,
      },

      leavePolicyDefaults: {
        annualQuota: {
          type: Number,
          default: 14,
        },

        casualQuota: {
          type: Number,
          default: 10,
        },

        sickQuota: {
          type: Number,
          default: 8,
        },
      },
    },

  },
  {
    timestamps: true,
    strict: true,
  }
);

companySchema.methods.normalizeSaasEntitlements = function normalizeSaasEntitlements() {
  normalizeCompanyEntitlements(this);
};

companySchema.pre('init', function sanitizeWeeklyOffDaysOnInit(doc) {
  const raw = doc?.settings?.weeklyOffDays;
  if (raw !== undefined && (!Array.isArray(raw) || raw.some((v) => typeof v !== 'number'))) {
    const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
    const matches = str.match(/\b[0-6]\b/g);
    doc.settings.weeklyOffDays = matches ? [...new Set(matches.map(Number))] : [0, 6];
  }
});

companySchema.pre('save', function normalizeCompanyEntitlementsBeforeSave() {
  this.normalizeSaasEntitlements();
});

companySchema.statics.normalizeSaasEntitlements = function normalizeSaasEntitlements(company) {
  return normalizeCompanyEntitlements(company);
};

companySchema.index({ _id: 1, slug: 1 });

export const Company = mongoose.model('Company', companySchema);
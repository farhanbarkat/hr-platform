import {
  companyAttendanceFallback,
  companyStandardHoursPerDay,
  configForSchedule,
  configFromStoredShift,
  payrollMinuteRate,
  shiftDurationMinutes,
  shiftSnapshot,
} from './attendanceScheduleConfig.js';
import { calculateAttendanceRecord, calculateCheckIn } from './attendanceCalculations.js';
import { calculatePayrollUnpaidDays } from '../utils/payrollCalculator.js';
import { scheduleFromParts } from '../utils/shiftResolver.js';

const company = {
  defaultTimezone: 'Asia/Karachi',
  settings: {
    workingHours: { start: '09:00', end: '17:00' },
    workingHoursPerDay: 8,
    gracePeriodMinutes: 10,
    attendance: {
      shiftStart: '09:00',
      shiftEnd: '17:00',
      gracePeriodMinutes: 10,
      standardShiftMinutes: 480,
      halfDayThresholdMinutes: 240,
      overtimeMinimumMinutes: 0,
      deductionCalculationMode: 'DYNAMIC_HOURLY',
    },
  },
};

const at = (iso) => iso;

describe('company hours and assigned shift config', () => {
  it('calculates company standard duration from working hours, including overnight', () => {
    expect(shiftDurationMinutes('09:00', '17:00')).toBe(480);
    expect(shiftDurationMinutes('09:00', '18:00')).toBe(540);
    expect(shiftDurationMinutes('22:00', '06:00')).toBe(480);
    expect(companyStandardHoursPerDay({ settings: { workingHours: { start: '09:00', end: '18:00' } } })).toBe(9);
  });

  it('uses company hours only as the fallback when no shift clocks exist', () => {
    const fallback = companyAttendanceFallback(company);
    expect(fallback.shiftStart).toBe('09:00');
    expect(fallback.gracePeriodMinutes).toBe(10);
    const assigned = configForSchedule(company, {
      startTime: '14:00',
      endTime: '22:00',
      graceMinutes: 10,
      source: 'ASSIGNMENT',
      shiftId: 'shift-b',
    });
    expect(assigned.shiftStart).toBe('14:00');
    expect(assigned.shiftEnd).toBe('22:00');
    expect(assigned.standardShiftMinutes).toBe(480);
    expect(assigned.usedCompanyFallback).toBe(false);
  });

  it('keeps historical evaluation on the stored shift snapshot', () => {
    const stored = configFromStoredShift(company, {
      scheduledStart: '14:00',
      scheduledEnd: '22:00',
      scheduledGraceMinutes: 10,
      scheduledSource: 'ASSIGNMENT',
    });
    const laterCompany = {
      ...company,
      settings: {
        ...company.settings,
        workingHours: { start: '08:00', end: '16:00' },
      },
    };
    expect(configFromStoredShift(laterCompany, {
      scheduledStart: '14:00',
      scheduledEnd: '22:00',
      scheduledGraceMinutes: 10,
    }).shiftStart).toBe('14:00');
    expect(stored.shiftEnd).toBe('22:00');
  });
});

describe('attendance scenarios against the assigned shift', () => {
  const day = configForSchedule(company, {
    startTime: '09:00',
    endTime: '17:00',
    graceMinutes: 10,
    source: 'ASSIGNMENT',
    shiftId: 'day',
  });
  const afternoon = configForSchedule(company, {
    startTime: '14:00',
    endTime: '22:00',
    graceMinutes: 10,
    source: 'ASSIGNMENT',
    shiftId: 'afternoon',
  });
  const night = configForSchedule(company, {
    startTime: '22:00',
    endTime: '06:00',
    graceMinutes: 10,
    source: 'ASSIGNMENT',
    shiftId: 'night',
  });

  it('scenario A: on-time day uses actual punches and stores no late minutes', () => {
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T09:00:00.000+05:00'),
      checkOutTime: at('2026-12-21T17:00:00.000+05:00'),
      config: day,
    });
    expect(result.status).toBe('PRESENT');
    expect(result.lateMinutes).toBe(0);
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.totalWorkingMinutes).toBe(480);
  });

  it('scenario B: late arrival is measured from the assigned shift start after grace', () => {
    const checkIn = calculateCheckIn({
      checkInTime: at('2026-12-21T09:20:00.000+05:00'),
      config: day,
    });
    expect(checkIn.status).toBe('LATE');
    expect(checkIn.lateMinutes).toBe(20);
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T09:20:00.000+05:00'),
      checkOutTime: at('2026-12-21T17:00:00.000+05:00'),
      config: day,
    });
    expect(result.lateMinutes).toBe(20);
    expect(result.totalWorkingMinutes).toBe(460);
  });

  it('scenario C: early departure is measured against the assigned shift end', () => {
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T09:00:00.000+05:00'),
      checkOutTime: at('2026-12-21T16:30:00.000+05:00'),
      config: day,
    });
    expect(result.earlyLeaveMinutes).toBe(30);
    expect(result.totalWorkingMinutes).toBe(450);
  });

  it('scenario D: extra hours become overtime against the assigned shift length', () => {
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T09:00:00.000+05:00'),
      checkOutTime: at('2026-12-21T18:00:00.000+05:00'),
      config: day,
    });
    expect(result.totalWorkingMinutes).toBe(540);
    expect(result.overtimeMinutes).toBe(60);
  });

  it('scenario E: an afternoon shift is not judged against company 09:00 hours', () => {
    const checkIn = calculateCheckIn({
      checkInTime: at('2026-12-21T14:00:00.000+05:00'),
      config: afternoon,
    });
    expect(checkIn.status).toBe('PRESENT');
    expect(checkIn.lateMinutes).toBe(0);
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T14:00:00.000+05:00'),
      checkOutTime: at('2026-12-21T22:00:00.000+05:00'),
      config: afternoon,
    });
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.totalWorkingMinutes).toBe(480);
    expect(result.overtimeMinutes).toBe(0);
  });

  it('scenario F: overnight shift duration crosses midnight', () => {
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T22:00:00.000+05:00'),
      checkOutTime: at('2026-12-22T06:00:00.000+05:00'),
      config: night,
    });
    expect(result.totalWorkingMinutes).toBe(480);
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.status).toBe('PRESENT');
  });

  it('scenario G: missing check-out is not a completed working day', () => {
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T09:00:00.000+05:00'),
      checkOutTime: null,
      config: day,
    });
    expect(result.totalWorkingMinutes).toBe(0);
    expect(result.status).toBe('PRESENT');
  });

  it('scenario H: a stored snapshot ignores a later company-hour change', () => {
    const snapshot = shiftSnapshot(
      { source: 'ASSIGNMENT', shiftId: 'afternoon' },
      afternoon
    );
    const later = configFromStoredShift({
      ...company,
      settings: { ...company.settings, workingHours: { start: '10:00', end: '18:00' } },
    }, snapshot);
    const result = calculateAttendanceRecord({
      checkInTime: at('2026-12-21T14:05:00.000+05:00'),
      checkOutTime: at('2026-12-21T22:00:00.000+05:00'),
      config: later,
    });
    expect(later.shiftStart).toBe('14:00');
    expect(result.lateMinutes).toBe(0);
    expect(result.status).toBe('PRESENT');
  });
});

describe('payroll uses stored attendance and configured missing-punch policy', () => {
  it('scenario I: warn policy does not deduct an incomplete missing check-out', () => {
    const result = calculatePayrollUnpaidDays({
      attendanceRecords: [{
        date: '2026-12-21',
        status: 'MISSING_CHECKOUT',
        checkInTime: '2026-12-21T04:00:00.000Z',
        checkOutTime: null,
      }],
      periodStart: '2026-12-21',
      periodEnd: '2026-12-21',
      asOfDate: '2026-12-22',
      companyConfig: {
        settings: {
          deductAbsentDays: true,
          missingAttendancePolicy: 'warn',
          weeklyOffDays: [],
        },
      },
    });
    expect(result.presentDays).toBe(0);
    expect(result.absentDays).toBe(1);
    expect(result.unexcusedAbsentDays).toBe(0);
  });

  it('does not treat an overnight punch as absent before the morning shift ends', () => {
    const result = calculatePayrollUnpaidDays({
      attendanceRecords: [{
        date: '2026-12-28',
        status: 'MISSING_CHECKOUT',
        lateMinutes: 20,
        checkInTime: '2026-12-28T17:20:00.000Z',
        checkOutTime: null,
        scheduledStart: '22:00',
        scheduledEnd: '06:00',
      }],
      periodStart: '2026-12-28',
      periodEnd: '2026-12-28',
      asOfDate: '2026-12-29',
      companyConfig: {
        attendanceNow: new Date('2026-12-29T03:13:00+05:00'),
        timezone: 'Asia/Karachi',
        settings: {
          deductAbsentDays: true,
          missingAttendancePolicy: 'deduct',
          weeklyOffDays: [],
        },
      },
    });
    expect(result.presentDays).toBe(1);
    expect(result.unexcusedAbsentDays).toBe(0);
  });

  it('deduct policy reduces pay for an incomplete missing check-out', () => {
    const result = calculatePayrollUnpaidDays({
      attendanceRecords: [{
        date: '2026-12-21',
        status: 'MISSING_CHECKOUT',
        checkInTime: '2026-12-21T04:00:00.000Z',
        checkOutTime: null,
      }],
      periodStart: '2026-12-21',
      periodEnd: '2026-12-21',
      asOfDate: '2026-12-22',
      companyConfig: {
        settings: {
          deductAbsentDays: true,
          missingAttendancePolicy: 'deduct',
          weeklyOffDays: [],
        },
      },
    });
    expect(result.unexcusedAbsentDays).toBe(1);
  });

  it('uses a fixed hourly deduction rate when the company configured one', () => {
    expect(payrollMinuteRate({
      perDayRate: 800,
      company: {
        settings: {
          workingHours: { start: '09:00', end: '17:00' },
          attendance: { deductionCalculationMode: 'FIXED_RATE', fixedDeductionRatePerHour: 120 },
        },
      },
    })).toBe(2);
  });
});

describe('unassigned employees use company standard hours', () => {
  it('fills fallback clocks and company grace when no shift is assigned', () => {
    const schedule = scheduleFromParts({
      dateString: '2026-12-28',
      roster: null,
      assignment: null,
      defaultShift: null,
      companyWeeklyOffDays: [0, 6],
      companyGraceMinutes: 10,
      companyStartTime: '09:00',
      companyEndTime: '18:00',
    });
    expect(schedule.source).toBe('COMPANY_FALLBACK');
    expect(schedule.startTime).toBe('09:00');
    expect(schedule.endTime).toBe('18:00');
    expect(schedule.graceMinutes).toBe(10);
  });

  it('does not replace an assigned afternoon shift with company hours', () => {
    const schedule = scheduleFromParts({
      dateString: '2026-12-28',
      roster: null,
      assignment: {
        shiftTemplateId: { _id: 'pm', name: 'Afternoon', startTime: '14:00', endTime: '22:00', gracePeriodOverride: null },
      },
      defaultShift: null,
      companyGraceMinutes: 10,
      companyStartTime: '09:00',
      companyEndTime: '18:00',
    });
    expect(schedule.source).toBe('ASSIGNMENT');
    expect(schedule.startTime).toBe('14:00');
    expect(schedule.endTime).toBe('22:00');
    expect(schedule.graceMinutes).toBe(10);
  });
});

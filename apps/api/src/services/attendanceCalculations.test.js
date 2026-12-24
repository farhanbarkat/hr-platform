import {
  attendanceDateForPunch,
  calculateCheckIn,
  calculateAttendanceRecord,
  evaluateCheckInWindow,
} from './attendanceCalculations.js';

describe('TICKET-011: Attendance & Overtime Calculation Service', () => {
  const companyConfig = {
    timezone: 'Asia/Karachi',
    shiftStart: '09:00',
    shiftEnd: '17:00',
    gracePeriodMinutes: 15,
    standardShiftMinutes: 480, // 8 hrs
    halfDayThresholdMinutes: 240, // 4 hrs
    overtimeMinimumMinutes: 0,
  };

  // -------------------------------------------------------------
  // Test Case 1: Check-in EXACTLY at grace period boundary (09:15)
  // -------------------------------------------------------------
  it('should mark as PRESENT and 0 late minutes when arriving exactly on the grace period boundary (09:15)', () => {
    const checkInTime = '2026-08-21T09:15:00.000+05:00';
    const result = calculateCheckIn({ checkInTime, config: companyConfig });

    expect(result.status).toBe('PRESENT');
    expect(result.isLate).toBe(false);
    expect(result.lateMinutes).toBe(0);
    expect(result.dateStr).toBe('2026-08-21');
  });

  // -------------------------------------------------------------
  // Test Case 2: Check-in 1 MINUTE past grace period (09:16)
  // -------------------------------------------------------------
  it('should mark as LATE with 16 late minutes when arriving 1 minute past grace period (09:16)', () => {
    const checkInTime = '2026-08-21T09:16:00.000+05:00';
    const result = calculateCheckIn({ checkInTime, config: companyConfig });

    expect(result.status).toBe('LATE');
    expect(result.isLate).toBe(true);
    expect(result.lateMinutes).toBe(16); // Measured from shift start (09:00 to 09:16)
  });

  // -------------------------------------------------------------
  // Test Case 3: Full-Day Absence (No check-in record)
  // -------------------------------------------------------------
  it('should return ABSENT status and 0 working minutes for full-day absence with no check-in', () => {
    const result = calculateAttendanceRecord({
      checkInTime: null,
      checkOutTime: null,
      config: companyConfig,
    });

    expect(result.status).toBe('ABSENT');
    expect(result.isAbsent).toBe(true);
    expect(result.totalWorkingMinutes).toBe(0);
    expect(result.lateMinutes).toBe(0);
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.overtimeMinutes).toBe(0);
    expect(result.payableHoursRatio).toBe(0);
  });

  // -------------------------------------------------------------
  // Test Case 4: Early Leave Calculation (Leaving at 16:00 vs 17:00)
  // -------------------------------------------------------------
  it('should compute early leave minutes correctly when leaving before shift end', () => {
    const checkInTime = '2026-08-21T09:00:00.000+05:00';
    const checkOutTime = '2026-08-21T16:00:00.000+05:00'; // 1 hr early

    const result = calculateAttendanceRecord({
      checkInTime,
      checkOutTime,
      config: companyConfig,
    });

    expect(result.totalWorkingMinutes).toBe(420); // 7 hrs
    expect(result.earlyLeaveMinutes).toBe(60); // 17:00 - 16:00 = 60 mins
    expect(result.overtimeMinutes).toBe(0);
    expect(result.status).toBe('PRESENT');
  });

  // -------------------------------------------------------------
  // Test Case 5: Overtime Calculation (Working 10 Hours vs 8 Hours)
  // -------------------------------------------------------------
  it('should compute overtime minutes correctly when working past standard shift duration', () => {
    const checkInTime = '2026-08-21T09:00:00.000+05:00';
    const checkOutTime = '2026-08-21T19:00:00.000+05:00'; // 10 hrs

    const result = calculateAttendanceRecord({
      checkInTime,
      checkOutTime,
      config: companyConfig,
    });

    expect(result.totalWorkingMinutes).toBe(600); // 10 hrs
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.overtimeMinutes).toBe(120); // 600 - 480 = 120 mins
  });

  // -------------------------------------------------------------
  // Test Case 6: Custom Company Config Grace Period Override
  // -------------------------------------------------------------
  it('measures night-shift early leave against the next-day shift end', () => {
    const result = calculateAttendanceRecord({
      checkInTime: '2026-08-21T22:00:00.000+05:00',
      checkOutTime: '2026-08-22T05:00:00.000+05:00',
      config: { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00', standardShiftMinutes: 480 },
    });
    expect(result.earlyLeaveMinutes).toBe(60);
    expect(result.totalWorkingMinutes).toBe(420);
  });

  it('should respect custom company grace period config (e.g. 30 minutes grace)', () => {
    const customConfig = { ...companyConfig, gracePeriodMinutes: 30 };
    const checkInTime = '2026-08-21T09:25:00.000+05:00'; // Inside 30 min grace

    const result = calculateCheckIn({ checkInTime, config: customConfig });

    expect(result.status).toBe('PRESENT');
    expect(result.isLate).toBe(false);
    expect(result.lateMinutes).toBe(0);
  });

  it('rejects check-in before the 09:00 shift start', () => {
    const result = evaluateCheckInWindow({
      checkInTime: '2026-08-21T08:59:00.000+05:00',
      config: companyConfig,
    });
    expect(result.allowed).toBe(false);
    expect(result.shiftStart).toBe('09:00');
  });

  it('allows check-in at the 09:00 shift start', () => {
    const result = evaluateCheckInWindow({
      checkInTime: '2026-08-21T09:00:00.000+05:00',
      config: companyConfig,
    });
    expect(result.allowed).toBe(true);
  });

  it('allows an overnight shift to check in after midnight and before shift end', () => {
    const result = evaluateCheckInWindow({
      checkInTime: '2026-08-22T01:15:00.000+05:00',
      config: { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00' },
    });
    expect(result.allowed).toBe(true);
  });

  it('rejects an overnight shift check-in before that night starts', () => {
    const result = evaluateCheckInWindow({
      checkInTime: '2026-08-21T21:30:00.000+05:00',
      config: { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00' },
    });
    expect(result.allowed).toBe(false);
  });

  it('stores an after-midnight overnight punch on the evening the shift started', () => {
    expect(attendanceDateForPunch({
      punchTime: '2026-08-22T01:15:00.000+05:00',
      config: { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00' },
    })).toBe('2026-08-21');
    expect(attendanceDateForPunch({
      punchTime: '2026-08-21T22:10:00.000+05:00',
      config: { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00' },
    })).toBe('2026-08-21');
  });

  it('counts lateness on an overnight shift from the evening start, including after midnight', () => {
    const night = { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00' };
    expect(calculateCheckIn({
      checkInTime: '2026-08-21T22:10:00.000+05:00',
      config: night,
    }).status).toBe('PRESENT');
    const afterMidnight = calculateCheckIn({
      checkInTime: '2026-08-22T01:15:00.000+05:00',
      config: night,
    });
    expect(afterMidnight.status).toBe('LATE');
    expect(afterMidnight.lateMinutes).toBe(195);
  });

  it('ends an after-midnight overnight checkout on the same morning, not the next day', () => {
    const result = calculateAttendanceRecord({
      checkInTime: '2026-08-22T01:15:00.000+05:00',
      checkOutTime: '2026-08-22T06:00:00.000+05:00',
      config: { ...companyConfig, shiftStart: '22:00', shiftEnd: '06:00', standardShiftMinutes: 480 },
    });
    expect(result.earlyLeaveMinutes).toBe(0);
    expect(result.totalWorkingMinutes).toBe(285);
  });
});
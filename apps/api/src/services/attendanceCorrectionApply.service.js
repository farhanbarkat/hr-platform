import { calculateAttendanceRecord, calculateCheckIn } from './attendanceCalculations.js';

/**
 * Turn an approved correction into the attendance row HR and payroll should see.
 * A past day with both punches becomes PRESENT, LATE, or HALF_DAY.
 * A past day that still has no check-out stays MISSING_CHECKOUT, which the app shows as absent.
 */
export function buildCorrectedAttendance({ checkInTime, checkOutTime, date, today, config }) {
  if (!checkInTime) {
    throw new Error('A check-in time is required to approve this correction.');
  }

  if (checkOutTime) {
    const metrics = calculateAttendanceRecord({ checkInTime, checkOutTime, config });
    return {
      checkInTime,
      checkOutTime,
      status: metrics.status,
      lateMinutes: metrics.lateMinutes ?? 0,
      earlyLeaveMinutes: metrics.earlyLeaveMinutes ?? 0,
      overtimeMinutes: metrics.overtimeMinutes ?? 0,
      overtimeStatus: Number(metrics.overtimeMinutes || 0) > 0 ? 'PENDING' : 'NONE',
      totalWorkingMinutes: metrics.totalWorkingMinutes ?? 0,
      requiresReview: false,
      reviewReason: null,
    };
  }

  const checkIn = calculateCheckIn({ checkInTime, config });
  const pastDay = Boolean(date && today && date < today);
  return {
    checkInTime,
    checkOutTime: null,
    status: pastDay ? 'MISSING_CHECKOUT' : (checkIn.status || 'PRESENT'),
    lateMinutes: checkIn.lateMinutes ?? 0,
    earlyLeaveMinutes: 0,
    overtimeMinutes: 0,
    overtimeStatus: 'NONE',
    totalWorkingMinutes: 0,
    requiresReview: pastDay,
    reviewReason: pastDay ? 'Missing check-out at end of day.' : null,
  };
}

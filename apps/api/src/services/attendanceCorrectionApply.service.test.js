import { buildCorrectedAttendance } from './attendanceCorrectionApply.service.js';

const config = {
  timezone: 'Asia/Karachi',
  shiftStart: '09:00',
  shiftEnd: '17:00',
  gracePeriodMinutes: 15,
  standardShiftMinutes: 480,
  halfDayThresholdMinutes: 240,
};

describe('buildCorrectedAttendance', () => {
  it('marks a forgotten past day present after both times are approved', () => {
    const result = buildCorrectedAttendance({
      checkInTime: new Date('2026-12-22T04:05:00.000Z'),
      checkOutTime: new Date('2026-12-22T12:05:00.000Z'),
      date: '2026-12-22',
      today: '2026-12-23',
      config,
    });
    expect(result.status).toBe('PRESENT');
    expect(result.requiresReview).toBe(false);
    expect(result.totalWorkingMinutes).toBe(480);
  });

  it('keeps a past day absent when check-out is still missing', () => {
    const result = buildCorrectedAttendance({
      checkInTime: new Date('2026-12-22T04:05:00.000Z'),
      checkOutTime: null,
      date: '2026-12-22',
      today: '2026-12-23',
      config,
    });
    expect(result.status).toBe('MISSING_CHECKOUT');
    expect(result.requiresReview).toBe(true);
  });
});

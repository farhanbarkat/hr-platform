import { overnightShiftStillOpen, isOpenPastPunch } from './attendanceDisplay.service.js';

describe('overnight open punches', () => {
  const record = {
    checkInTime: new Date('2026-12-28T22:10:00+05:00'),
    checkOutTime: null,
    scheduledStart: '22:00',
    scheduledEnd: '06:00',
  };

  it('keeps yesterday overnight punch open until the morning shift end', () => {
    const now = new Date('2026-12-29T03:13:00+05:00');
    expect(overnightShiftStillOpen(record, '2026-12-28', '2026-12-29', now, 'Asia/Karachi')).toBe(true);
    expect(isOpenPastPunch(record, '2026-12-28', '2026-12-29', { now, timezone: 'Asia/Karachi' })).toBe(false);
  });

  it('treats the overnight punch as incomplete after shift end', () => {
    const now = new Date('2026-12-29T06:01:00+05:00');
    expect(isOpenPastPunch(record, '2026-12-28', '2026-12-29', { now, timezone: 'Asia/Karachi' })).toBe(true);
  });

  it('does not treat a day shift as an overnight open punch', () => {
    const dayRecord = { ...record, scheduledStart: '09:00', scheduledEnd: '17:00' };
    const now = new Date('2026-12-29T03:13:00+05:00');
    expect(overnightShiftStillOpen(dayRecord, '2026-12-28', '2026-12-29', now, 'Asia/Karachi')).toBe(false);
  });
});

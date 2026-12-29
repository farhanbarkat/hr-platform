import { resolveReportDay, todayDateKey } from './attendanceReportWindow.js';

describe('resolveReportDay', () => {
  const base = {
    joiningDate: '2026-12-13',
    lastWorkingDate: null,
    todayKey: '2026-12-21',
    recordStatus: null,
    isWeeklyOff: false,
    hasLeave: false,
  };

  test('hides days before the employee joined', () => {
    expect(resolveReportDay({ ...base, date: '2026-12-01' })).toEqual({
      include: false,
      status: 'NOT_JOINED',
    });
  });

  test('shows employed days up to today', () => {
    expect(resolveReportDay({ ...base, date: '2026-12-13' })).toEqual({
      include: true,
      status: 'ABSENT',
    });
    expect(resolveReportDay({ ...base, date: '2026-12-21', recordStatus: 'PRESENT' })).toEqual({
      include: true,
      status: 'PRESENT',
    });
    expect(resolveReportDay({ ...base, date: '2026-12-21' })).toEqual({
      include: true,
      status: 'NOT_MARKED',
    });
  });

  test('hides future days instead of marking them absent', () => {
    expect(resolveReportDay({ ...base, date: '2026-12-22' })).toEqual({
      include: false,
      status: 'UPCOMING',
    });
  });

  test('keeps weekly off after joining', () => {
    expect(resolveReportDay({ ...base, date: '2026-12-19', isWeeklyOff: true })).toEqual({
      include: true,
      status: 'WEEKLY_OFF',
    });
  });

  test('shows weekly off instead of a leave row on an off day', () => {
    expect(resolveReportDay({
      ...base,
      date: '2026-12-19',
      isWeeklyOff: true,
      recordStatus: 'ON_LEAVE',
      hasLeave: true,
    })).toEqual({
      include: true,
      status: 'WEEKLY_OFF',
    });
  });

  test('shows a holiday instead of absent when there is no punch', () => {
    expect(resolveReportDay({ ...base, date: '2026-12-18', hasHoliday: true })).toEqual({
      include: true,
      status: 'HOLIDAY',
    });
  });

  test('treats a past open punch as absent', () => {
    expect(resolveReportDay({
      ...base,
      date: '2026-12-18',
      recordStatus: 'PRESENT',
      openPastPunch: true,
    })).toEqual({
      include: true,
      status: 'ABSENT',
    });
  });

  test('keeps an overnight punch late while the morning shift is still open', () => {
    expect(resolveReportDay({
      ...base,
      date: '2026-12-28',
      todayKey: '2026-12-29',
      recordStatus: 'MISSING_CHECKOUT',
      overnightStillOpen: true,
      lateMinutes: 20,
    })).toEqual({
      include: true,
      status: 'LATE',
    });
  });
});

describe('todayDateKey', () => {
  test('uses the company timezone instead of UTC', () => {
    expect(todayDateKey(new Date('2026-12-21T20:30:00.000Z'), 'Asia/Karachi')).toBe('2026-12-22');
  });
});

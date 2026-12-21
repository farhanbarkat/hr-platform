import { resolveReportDay } from './attendanceReportWindow.js';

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
});

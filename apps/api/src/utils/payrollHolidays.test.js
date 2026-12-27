import { holidayDateKey } from './payrollHolidays.js';

describe('holidayDateKey', () => {
  test('keeps a UTC-midnight holiday on the stored calendar day west of UTC', () => {
    expect(holidayDateKey(new Date('2026-12-25T00:00:00.000Z'), 'America/New_York')).toBe('2026-12-25');
  });

  test('keeps a UTC-midnight holiday on the stored calendar day in Karachi', () => {
    expect(holidayDateKey(new Date('2026-12-25T00:00:00.000Z'), 'Asia/Karachi')).toBe('2026-12-25');
  });
});

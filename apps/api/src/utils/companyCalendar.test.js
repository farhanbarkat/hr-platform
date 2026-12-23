import { parseCompanyLocalDateTime } from './companyCalendar.js';

describe('parseCompanyLocalDateTime', () => {
  it('keeps a timezone-less correction time on the company clock', () => {
    const parsed = parseCompanyLocalDateTime('2026-12-23T09:00:00', 'Asia/Karachi', '2026-12-23');
    expect(parsed.toISOString()).toBe('2026-12-23T04:00:00.000Z');
  });

  it('reads a bare clock time against the correction date', () => {
    const parsed = parseCompanyLocalDateTime('18:30', 'Asia/Karachi', '2026-12-23');
    expect(parsed.toISOString()).toBe('2026-12-23T13:30:00.000Z');
  });

  it('keeps an explicit offset unchanged', () => {
    const parsed = parseCompanyLocalDateTime('2026-12-23T09:00:00.000Z', 'Asia/Karachi', '2026-12-23');
    expect(parsed.toISOString()).toBe('2026-12-23T09:00:00.000Z');
  });
});

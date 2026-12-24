import { rangesOverlap, isIsoDate, leaveDateKey } from './approvalDelegation.service.js';

describe('approval delegation dates', () => {
  it('accepts ISO dates and rejects other text', () => {
    expect(isIsoDate('2026-12-23')).toBe(true);
    expect(isIsoDate('23-12-2026')).toBe(false);
  });

  it('treats touching date ranges as overlapping', () => {
    expect(rangesOverlap('2026-12-20', '2026-12-23', '2026-12-23', '2026-12-25')).toBe(true);
    expect(rangesOverlap('2026-12-20', '2026-12-22', '2026-12-23', '2026-12-25')).toBe(false);
  });

  it('keeps a leave calendar day when the stored value is UTC midnight', () => {
    expect(leaveDateKey(new Date('2026-12-23T00:00:00.000Z'))).toBe('2026-12-23');
    expect(leaveDateKey('2026-12-23')).toBe('2026-12-23');
  });
});

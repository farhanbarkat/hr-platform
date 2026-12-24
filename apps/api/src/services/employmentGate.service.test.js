import { assertEmployeeCanPunch } from './employmentGate.service.js';

describe('assertEmployeeCanPunch', () => {
  test('blocks a punch before the joining date', () => {
    expect(() => assertEmployeeCanPunch({
      employmentStatus: 'ACTIVE',
      dateOfJoining: '2026-12-21',
    }, '2026-12-20')).toThrow(/joining date/);
  });

  test('allows a punch on the joining date', () => {
    expect(() => assertEmployeeCanPunch({
      employmentStatus: 'ACTIVE',
      dateOfJoining: '2026-12-21',
    }, '2026-12-21')).not.toThrow();
  });
});

import { managerIdOf, isHrOrAdmin } from './teamScope.service.js';
import { assertEmployeeCanPunch, assertEmployeeCanRequest } from './employmentGate.service.js';

describe('team scope and employment gate', () => {
  it('reads the assigned manager from either manager field', () => {
    expect(String(managerIdOf({ managerId: 'm1', reportingManagerId: 'm2' }))).toBe('m1');
    expect(String(managerIdOf({ reportingManagerId: 'm2' }))).toBe('m2');
  });

  it('treats HR and company admin as company-wide reviewers', () => {
    expect(isHrOrAdmin({ role: 'HR' })).toBe(true);
    expect(isHrOrAdmin({ role: 'MANAGER' })).toBe(false);
  });

  it('blocks punches after the last working day', () => {
    expect(() => assertEmployeeCanPunch({
      employmentStatus: 'ACTIVE',
      lastWorkingDate: '2026-12-20',
    }, '2026-12-21')).toThrow(/last working day/);
  });

  it('allows punches on the last working day', () => {
    expect(() => assertEmployeeCanPunch({
      employmentStatus: 'ACTIVE',
      lastWorkingDate: '2026-12-20',
    }, '2026-12-20')).not.toThrow();
  });

  it('blocks new requests after exit settlement', () => {
    expect(() => assertEmployeeCanRequest({
      employmentStatus: 'ACTIVE',
      finalSettlementPayslipId: 'slip1',
    }, '2026-12-21')).toThrow(/final settlement/);
  });

  it('blocks new requests after the last working day', () => {
    expect(() => assertEmployeeCanRequest({
      employmentStatus: 'ACTIVE',
      lastWorkingDate: '2026-12-20',
    }, '2026-12-21')).toThrow(/last working day/);
  });
});

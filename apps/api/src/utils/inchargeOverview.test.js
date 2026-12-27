import { describe, expect, test } from '@jest/globals';
import { groupAssignmentsByIncharge } from './inchargeOverview.js';

describe('groupAssignmentsByIncharge', () => {
  test('groups employees under each incharge and shift', () => {
    const groups = groupAssignmentsByIncharge([
      {
        _id: 'a1',
        status: 'ACTIVE',
        startDate: '2026-12-01',
        employeeId: { _id: 'e1', firstName: 'Ali', lastName: 'Khan', employeeId: 'EMP-1', designation: 'Guard' },
        inchargeId: { _id: 'i1', firstName: 'Ahmed', lastName: 'Raza', designation: 'Lead' },
        shiftTemplateId: { _id: 's1', name: 'Morning', startTime: '09:00', endTime: '18:00' },
      },
      {
        _id: 'a2',
        status: 'ACTIVE',
        startDate: '2026-12-01',
        employeeId: { _id: 'e2', firstName: 'Sara', lastName: 'Noor', employeeId: 'EMP-2', designation: 'Guard' },
        inchargeId: { _id: 'i1', firstName: 'Ahmed', lastName: 'Raza', designation: 'Lead' },
        shiftTemplateId: { _id: 's2', name: 'Night', startTime: '22:00', endTime: '06:00' },
      },
      {
        _id: 'a3',
        status: 'ACTIVE',
        startDate: '2026-12-01',
        employeeId: { _id: 'e3', firstName: 'Bilal', lastName: 'Iqbal', employeeId: 'EMP-3' },
        inchargeId: null,
        shiftTemplateId: { _id: 's1', name: 'Morning', startTime: '09:00', endTime: '18:00' },
      },
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].inchargeName).toBe('Ahmed Raza');
    expect(groups[0].employeeCount).toBe(2);
    expect(groups[0].shifts.map((shift) => shift.name)).toEqual(['Morning', 'Night']);
    expect(groups[1].inchargeName).toBe('Direct admin oversight');
    expect(groups[1].shifts[0].employees[0].name).toBe('Bilal Iqbal');
  });
});

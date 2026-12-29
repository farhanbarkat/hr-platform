import { describe, expect, test } from '@jest/globals';
import {
  applyTeamManagers,
  groupAssignmentsByIncharge,
  groupOverviewByShift,
  attachDesignatedIncharges,
  overviewRowFromResolved,
  synthesizeShiftRows,
} from './inchargeOverview.js';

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

  test('uses the team manager when a shift assignment has no incharge', () => {
    const rows = applyTeamManagers([
      {
        _id: 'a1',
        employeeId: { _id: 'e1', firstName: 'Ali', lastName: 'Khan' },
        inchargeId: null,
        shiftTemplateId: { _id: 's1', name: 'Morning', startTime: '09:00', endTime: '18:00' },
      },
    ], [
      {
        managerId: { _id: 'm1', firstName: 'Ahmed', lastName: 'Raza', designation: 'Lead' },
        members: [{ _id: 'e1', firstName: 'Ali', lastName: 'Khan' }],
      },
    ]);
    const groups = groupAssignmentsByIncharge(rows);
    expect(groups[0].inchargeName).toBe('Ahmed Raza');
    expect(groups[0].employeeCount).toBe(1);
  });

  test('groups morning and evening employees under their shift and incharge', () => {
    const groups = groupAssignmentsByIncharge([
      {
        _id: 'a1',
        employeeId: { _id: 'e1', firstName: 'Ali', lastName: 'Khan' },
        inchargeId: { _id: 'i1', firstName: 'Ahmed', lastName: 'Raza' },
        shiftTemplateId: { _id: 's1', name: 'Morning', startTime: '09:00', endTime: '18:00' },
      },
      {
        _id: 'a2',
        employeeId: { _id: 'e2', firstName: 'Sara', lastName: 'Noor' },
        inchargeId: { _id: 'i2', firstName: 'Fatima', lastName: 'Noor' },
        shiftTemplateId: { _id: 's2', name: 'Evening', startTime: '18:00', endTime: '02:00' },
      },
    ]);
    const shifts = groupOverviewByShift(groups);
    expect(shifts.map((shift) => shift.name)).toEqual(['Evening', 'Morning']);
    expect(shifts.find((shift) => shift.name === 'Morning').incharges[0].employees[0].name).toBe('Ali Khan');
    expect(shifts.find((shift) => shift.name === 'Morning').startTime).toBe('09:00');
  });

  test('keeps department on the shift employee list', () => {
    const groups = groupAssignmentsByIncharge([
      {
        _id: 'a1',
        employeeId: {
          _id: 'e1',
          firstName: 'Ali',
          lastName: 'Khan',
          departmentId: { _id: 'd1', name: 'Sales' },
        },
        inchargeId: { _id: 'i1', firstName: 'Ahmed', lastName: 'Raza' },
        shiftTemplateId: { _id: 's1', name: 'Morning', startTime: '09:00', endTime: '18:00', weeklyOffDays: [0], isNightShift: false },
      },
    ]);
    const employee = groupOverviewByShift(groups)[0].incharges[0].employees[0];
    expect(employee.departmentName).toBe('Sales');
    expect(String(employee.departmentId)).toBe('d1');
  });

  test('puts a roster override employee on the resolved evening shift', () => {
    const row = overviewRowFromResolved({
      employee: { _id: 'e2', firstName: 'Sara', lastName: 'Noor' },
      schedule: { shiftId: 's2', shiftName: 'Evening', startTime: '18:00', endTime: '02:00', isDayOff: false },
      assignment: {
        _id: 'a2',
        inchargeId: { _id: 'i2', firstName: 'Fatima', lastName: 'Noor' },
        shiftTemplateId: { _id: 's1', name: 'Morning' },
      },
      shift: { _id: 's2', name: 'Evening', startTime: '18:00', endTime: '02:00' },
    });
    const shifts = groupOverviewByShift(groupAssignmentsByIncharge([row]));
    expect(shifts[0].name).toBe('Evening');
    expect(shifts[0].incharges[0].employees[0].name).toBe('Sara Noor');
  });

  test('uses the template incharge when the assignment has none', () => {
    const row = overviewRowFromResolved({
      employee: { _id: 'e1', firstName: 'Ali', lastName: 'Khan' },
      schedule: { shiftId: 's1', shiftName: 'Morning', startTime: '09:00', endTime: '18:00', isDayOff: false },
      assignment: { _id: 'a1', inchargeId: null },
      shift: {
        _id: 's1',
        name: 'Morning',
        startTime: '09:00',
        endTime: '18:00',
        inchargeId: { _id: 'i1', firstName: 'Fatima', lastName: 'Noor' },
      },
    });
    const shifts = attachDesignatedIncharges(
      groupOverviewByShift(groupAssignmentsByIncharge([row])),
      [{ _id: 's1', inchargeId: { _id: 'i1', firstName: 'Fatima', lastName: 'Noor' } }],
    );
    expect(shifts[0].cardInchargeName).toBe('Fatima Noor');
    expect(shifts[0].incharges[0].employees[0].name).toBe('Ali Khan');
  });

  test('keeps employees who only have a default shift', () => {
    const rows = synthesizeShiftRows({
      employees: [{ _id: 'e9', firstName: 'Hina', lastName: 'Shah', shiftId: 's1' }],
      assignedEmployeeIds: new Set(),
      shiftsById: new Map([['s1', { _id: 's1', name: 'Morning', startTime: '09:00', endTime: '18:00' }]]),
    });
    expect(rows[0].shiftTemplateId.name).toBe('Morning');
  });
});

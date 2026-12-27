const personName = (person) => `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Employee';

export function groupAssignmentsByIncharge(assignments = []) {
  const groups = new Map();

  for (const assignment of assignments) {
    const employee = assignment.employeeId;
    if (!employee) continue;
    const incharge = assignment.inchargeId || null;
    const inchargeKey = incharge?._id ? String(incharge._id) : 'UNASSIGNED';
    if (!groups.has(inchargeKey)) {
      groups.set(inchargeKey, {
        inchargeId: incharge?._id || null,
        inchargeName: incharge ? personName(incharge) : 'Direct admin oversight',
        designation: incharge?.designation || (incharge ? 'Supervisor' : 'No incharge assigned'),
        employmentStatus: incharge?.employmentStatus || null,
        employeeCount: 0,
        shifts: new Map(),
      });
    }

    const group = groups.get(inchargeKey);
    const shift = assignment.shiftTemplateId || {};
    const shiftKey = shift._id ? String(shift._id) : 'UNASSIGNED_SHIFT';
    if (!group.shifts.has(shiftKey)) {
      group.shifts.set(shiftKey, {
        shiftId: shift._id || null,
        name: shift.name || 'Unassigned shift',
        startTime: shift.startTime || null,
        endTime: shift.endTime || null,
        employees: [],
      });
    }

    group.shifts.get(shiftKey).employees.push({
      assignmentId: assignment._id,
      employeeId: employee._id,
      name: personName(employee),
      employeeCode: employee.employeeId || employee.employeeCode || '',
      designation: employee.designation || 'Staff',
      startDate: assignment.startDate,
      endDate: assignment.endDate || null,
      status: assignment.status,
    });
    group.employeeCount += 1;
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      shifts: [...group.shifts.values()].map((shift) => ({
        ...shift,
        employees: shift.employees.sort((left, right) => left.name.localeCompare(right.name)),
      })).sort((left, right) => left.name.localeCompare(right.name)),
    }))
    .sort((left, right) => {
      if (!left.inchargeId) return 1;
      if (!right.inchargeId) return -1;
      return left.inchargeName.localeCompare(right.inchargeName);
    });
}

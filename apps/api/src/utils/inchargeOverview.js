const personName = (person) => `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Employee';

const idOf = (value) => String(value?._id || value || '');

export function managerByTeamMember(teams = []) {
  const managers = new Map();
  for (const team of teams) {
    const manager = team?.managerId;
    if (!manager?._id && !manager) continue;
    for (const member of team.members || []) {
      const memberId = idOf(member);
      if (!memberId || managers.has(memberId)) continue;
      managers.set(memberId, manager);
    }
  }
  return managers;
}

export function applyTeamManagers(assignments = [], teams = []) {
  const managers = managerByTeamMember(teams);
  return assignments.map((assignment) => {
    if (assignment.inchargeId) return assignment;
    const manager = managers.get(idOf(assignment.employeeId));
    return manager ? { ...assignment, inchargeId: manager, inchargeSource: 'TEAM' } : assignment;
  });
}

export function synthesizeShiftRows({ employees = [], assignedEmployeeIds = new Set(), shiftsById = new Map() }) {
  return employees
    .filter((employee) => employee?._id && !assignedEmployeeIds.has(String(employee._id)))
    .map((employee) => {
      const shiftId = idOf(employee.shiftId);
      const shift = shiftsById.get(shiftId) || (employee.shiftId && typeof employee.shiftId === 'object' ? employee.shiftId : null);
      return {
        _id: `default-${employee._id}`,
        status: 'ACTIVE',
        startDate: employee.dateOfJoining || employee.joiningDate || null,
        endDate: null,
        employeeId: employee,
        inchargeId: null,
        shiftTemplateId: shift || { name: 'No shift assigned' },
      };
    });
}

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
    const shiftKey = shift._id ? String(shift._id) : `NAME:${shift.name || 'UNASSIGNED_SHIFT'}`;
    if (!group.shifts.has(shiftKey)) {
      group.shifts.set(shiftKey, {
        shiftId: shift._id || null,
        name: shift.name || 'Unassigned shift',
        startTime: shift.startTime || null,
        endTime: shift.endTime || null,
        gracePeriodOverride: shift.gracePeriodOverride ?? null,
        weeklyOffDays: Array.isArray(shift.weeklyOffDays) ? shift.weeklyOffDays : [],
        isNightShift: Boolean(shift.isNightShift),
        isFlexibleTiming: Boolean(shift.isFlexibleTiming),
        requiredWorkMinutes: shift.requiredWorkMinutes || null,
        employees: [],
      });
    }

    const department = employee.departmentId && typeof employee.departmentId === 'object'
      ? employee.departmentId
      : null;
    group.shifts.get(shiftKey).employees.push({
      assignmentId: assignment._id,
      employeeId: employee._id,
      name: personName(employee),
      employeeCode: employee.employeeId || employee.employeeCode || '',
      designation: employee.designation || 'Staff',
      departmentId: department?._id || employee.departmentId || null,
      departmentName: department?.name || '',
      startDate: assignment.startDate,
      endDate: assignment.endDate || null,
      status: assignment.status,
    });
    if (!group.shifts.get(shiftKey).gracePeriodOverride && shift.gracePeriodOverride != null) {
      group.shifts.get(shiftKey).gracePeriodOverride = shift.gracePeriodOverride;
    }
    if (!group.shifts.get(shiftKey).weeklyOffDays && Array.isArray(shift.weeklyOffDays)) {
      group.shifts.get(shiftKey).weeklyOffDays = shift.weeklyOffDays;
    }
    if (shift.isNightShift) group.shifts.get(shiftKey).isNightShift = true;
    if (shift.isFlexibleTiming) group.shifts.get(shiftKey).isFlexibleTiming = true;
    if (shift.requiredWorkMinutes) group.shifts.get(shiftKey).requiredWorkMinutes = shift.requiredWorkMinutes;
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

export function overviewRowFromResolved({ employee, schedule, assignment = null, shift = null } = {}) {
  if (!employee?._id || !schedule?.shiftId || schedule.isDayOff) return null;
  return {
    _id: assignment?._id || `resolved-${employee._id}`,
    status: assignment?.status || 'ACTIVE',
    startDate: assignment?.startDate || employee.dateOfJoining || employee.joiningDate || null,
    endDate: assignment?.endDate || null,
    employeeId: employee,
    inchargeId: assignment?.inchargeId || shift?.inchargeId || null,
    shiftTemplateId: shift || {
      _id: schedule.shiftId,
      name: schedule.shiftName,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      gracePeriodOverride: schedule.graceMinutes ?? null,
    },
  };
}

export function groupOverviewByShift(incharges = []) {
  const shifts = new Map();
  for (const group of incharges) {
    for (const shift of group.shifts || []) {
      const key = shift.shiftId ? String(shift.shiftId) : `NAME:${shift.name || 'UNASSIGNED_SHIFT'}`;
      if (!shifts.has(key)) {
        shifts.set(key, {
          shiftId: shift.shiftId || null,
          name: shift.name || 'Unassigned shift',
          startTime: shift.startTime || null,
          endTime: shift.endTime || null,
          gracePeriodOverride: shift.gracePeriodOverride ?? null,
          weeklyOffDays: Array.isArray(shift.weeklyOffDays) ? shift.weeklyOffDays : [],
          isNightShift: Boolean(shift.isNightShift),
          isFlexibleTiming: Boolean(shift.isFlexibleTiming),
          requiredWorkMinutes: shift.requiredWorkMinutes || null,
          employeeCount: 0,
          incharges: [],
          designatedInchargeId: null,
          designatedInchargeName: '',
        });
      }
      const bucket = shifts.get(key);
      bucket.incharges.push({
        inchargeId: group.inchargeId,
        inchargeName: group.inchargeName,
        designation: group.designation,
        employees: shift.employees || [],
      });
      bucket.employeeCount += (shift.employees || []).length;
    }
  }
  return [...shifts.values()].sort((left, right) => left.name.localeCompare(right.name));
}

const inchargeNameOf = (incharge) => {
  if (!incharge || typeof incharge !== 'object') return '';
  return `${incharge.firstName || ''} ${incharge.lastName || ''}`.trim();
};

export function attachDesignatedIncharges(shifts = [], templates = []) {
  const byId = new Map((templates || []).map((template) => [String(template._id), template]));
  return (shifts || []).map((shift) => {
    const template = byId.get(String(shift.shiftId || ''));
    const designated = template?.inchargeId && typeof template.inchargeId === 'object' ? template.inchargeId : null;
    const designatedInchargeId = designated?._id || template?.inchargeId || null;
    const designatedInchargeName = inchargeNameOf(designated);
    const assignedNames = [...new Set((shift.incharges || [])
      .map((group) => group.inchargeName)
      .filter((name) => name && name !== 'Direct admin oversight'))];
    return {
      ...shift,
      designatedInchargeId,
      designatedInchargeName,
      cardInchargeName: designatedInchargeName || assignedNames.join(', ') || 'Not assigned',
    };
  });
}

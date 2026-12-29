import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { Employee } from '../models/employee.model.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import { Company } from '../models/company.model.js';
import mongoose from 'mongoose';
import { companyTodayIso } from '../utils/companyCalendar.js';
import {
  hydrateDefaultShifts,
  loadScheduleContext,
  resolveEmployeeScheduleForDate,
  resolveScheduleFromContext,
} from '../utils/shiftResolver.js';
import {
  ACTIVE_EMPLOYMENT_STATUSES,
  addUtcDays,
  eachIsoDate,
  isExitedEmployment,
  parseIsoDate,
  toIsoDate,
} from '../utils/shiftDates.js';
import {
  assertActiveCompanyEmployee,
  completeExpiredAssignments,
  repairExitedShiftDuties,
} from '../services/shiftLifecycle.service.js';
import { coveredEmployeeIds, isHrOrAdmin, resolveActorEmployee, visibleEmployeeFilter } from '../services/teamScope.service.js';
import { hasLeftWorkforce } from '../utils/workforceVisibility.js';
import {
  applyTeamManagers,
  attachDesignatedIncharges,
  groupAssignmentsByIncharge,
  groupOverviewByShift,
  overviewRowFromResolved,
} from '../utils/inchargeOverview.js';
import { Team } from '../models/team.model.js';
import { emitShiftScheduleChanged } from '../sockets/shiftSocket.js';

const employeePopulate = (fields) => ({
  path: 'employeeId',
  select: `${fields} userId`,
  populate: { path: 'userId', select: 'status' },
});

const parseDate = (value, fieldName) => {
  try {
    return parseIsoDate(value, fieldName);
  } catch (error) {
    throw new ApiError(error.statusCode || 400, error.message);
  }
};

const dateRange = (startDate, endDate) => eachIsoDate(toIsoDate(startDate), toIsoDate(endDate));

const assertDateRange = (startDate, endDate) => {
  const start = parseDate(startDate, 'startDate');
  const end = parseDate(endDate, 'endDate');
  if (end < start) throw new ApiError(400, 'endDate cannot be earlier than startDate.');
  if (dateRange(start, end).length > 366) throw new ApiError(400, 'Roster range cannot exceed 366 days.');
  return { start, end };
};

const validateTime = (value, fieldName) => {
  if (value !== null && value !== undefined && value !== '' && !/^\d{2}:\d{2}$/.test(value)) {
    throw new ApiError(400, `${fieldName} must use HH:mm format.`);
  }
};

const userPermissions = (req) => (Array.isArray(req.user?.permissions) ? req.user.permissions : []);

const hasPermission = (req, permission) => {
  const permissions = userPermissions(req);
  return permissions.includes('*') || permissions.includes(permission);
};

const canManageRoster = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  return isHrOrAdmin(req.user)
    || hasPermission(req, 'calendar.manage')
    || role === 'MANAGER';
};

const validateRosterAccess = (req) => {
  if (!canManageRoster(req)) {
    throw new ApiError(403, 'You cannot change the roster. Ask HR or your manager if a day needs to be updated.');
  }
};

const canViewCompanyRoster = (req) => isHrOrAdmin(req.user);

async function assertRosterEmployeeScope(req, employeeIds) {
  if (canViewCompanyRoster(req)) return;
  const actor = await resolveActorEmployee(req);
  const allowed = new Set(actor ? await coveredEmployeeIds(req.companyId, actor._id) : []);
  if (actor?._id) allowed.add(String(actor._id));
  if (employeeIds.some((id) => !allowed.has(String(id)))) {
    throw new ApiError(403, 'You can change roster days only for people on your team.');
  }
}

async function companyToday(companyId) {
  const company = await Company.findById(companyId).select('defaultTimezone timezone').lean();
  return companyTodayIso(company);
}

async function populateAssignment(id) {
  return ShiftAssignment.findById(id)
    .populate(employeePopulate('firstName lastName employeeId employeeCode designation email employmentStatus'))
    .populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride isNightShift isActive inchargeId')
    .populate('inchargeId', 'firstName lastName employeeId designation employmentStatus');
}

const templateInchargePopulate = {
  path: 'inchargeId',
  select: 'firstName lastName employeeId designation employmentStatus',
};

async function resolveTemplateInchargeId(companyId, inchargeId) {
  if (inchargeId === undefined) return undefined;
  if (!inchargeId) return null;
  await assertActiveCompanyEmployee(companyId, inchargeId, 'Shift incharge');
  return inchargeId;
}

async function closeOverlappingAssignments({ companyId, employeeId, start, end, todayIso }) {
  const overlapQuery = {
    companyId,
    employeeId,
    status: 'ACTIVE',
    $or: [
      { endDate: null, startDate: { $lte: end || new Date('2099-12-31') } },
      {
        startDate: { $lte: end || new Date('2099-12-31') },
        endDate: { $gte: start },
      },
    ],
  };
  const overlapping = await ShiftAssignment.find(overlapQuery);
  const previousEndIso = addUtcDays(toIsoDate(start), -1);
  const previousEnd = parseDate(previousEndIso, 'endDate');

  for (const existing of overlapping) {
    const existingStartIso = toIsoDate(existing.startDate);
    if (existingStartIso && existingStartIso >= toIsoDate(start)) {
      existing.status = 'CANCELLED';
      existing.endDate = existing.startDate;
    } else {
      existing.endDate = previousEnd < existing.startDate ? existing.startDate : previousEnd;
      existing.status = toIsoDate(existing.endDate) < todayIso ? 'COMPLETED' : 'ACTIVE';
    }
    await existing.save();
  }
}

/**
 * 1. Create Shift Template
 */
export const createShiftTemplate = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const {
    name, startTime, endTime, gracePeriodOverride, isNightShift,
    weeklyOffDays, isFlexibleTiming, requiredWorkMinutes, inchargeId,
  } = req.body;

  if (!name || !startTime || !endTime) {
    throw new ApiError(400, 'Shift name, startTime (HH:mm), and endTime (HH:mm) are required.');
  }
  validateTime(startTime, 'startTime');
  validateTime(endTime, 'endTime');

  const existing = await ShiftTemplate.findOne({ companyId, name: name.trim() });
  if (existing) {
    throw new ApiError(409, `Shift template '${name}' already exists.`);
  }

  let resolvedOffDays = Array.isArray(weeklyOffDays) ? weeklyOffDays.map(Number) : null;
  if (!resolvedOffDays) {
    const company = await Company.findById(companyId).select('settings.weeklyOffDays').lean();
    resolvedOffDays = Array.isArray(company?.settings?.weeklyOffDays) ? company.settings.weeklyOffDays.map(Number) : [0, 6];
  }

  const resolvedInchargeId = await resolveTemplateInchargeId(companyId, inchargeId || null);

  const template = await ShiftTemplate.create({
    companyId,
    name: name.trim(),
    startTime,
    endTime,
    gracePeriodOverride: gracePeriodOverride !== undefined ? Number(gracePeriodOverride) : null,
    isNightShift: Boolean(isNightShift),
    weeklyOffDays: resolvedOffDays,
    isFlexibleTiming: Boolean(isFlexibleTiming),
    requiredWorkMinutes: Number(requiredWorkMinutes) || 480,
    inchargeId: resolvedInchargeId,
    createdBy: req.user._id,
  });
  await template.populate(templateInchargePopulate);

  return res.status(201).json(
    new ApiResponse(201, template, 'Shift template created successfully.')
  );
});

/**
 * 2. Get All Shift Templates
 */
export const getShiftTemplates = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const query = { companyId };
  if (String(req.query.includeInactive || '') !== 'true') query.isActive = true;
  const templates = await ShiftTemplate.find(query).populate(templateInchargePopulate).sort({ createdAt: -1 });

  return res.status(200).json(
    new ApiResponse(200, { templates }, 'Shift templates retrieved successfully.')
  );
});

/**
 * 3. Update Shift Template
 */
export const updateShiftTemplate = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { id } = req.params;
  const { name, startTime, endTime, gracePeriodOverride, isNightShift, isActive,
    weeklyOffDays, isFlexibleTiming, requiredWorkMinutes, inchargeId } = req.body;

  if (startTime) validateTime(startTime, 'startTime');
  if (endTime) validateTime(endTime, 'endTime');
  const resolvedInchargeId = await resolveTemplateInchargeId(companyId, inchargeId);

  const template = await ShiftTemplate.findOneAndUpdate(
    { _id: id, companyId },
    {
      $set: {
        ...(name && { name: name.trim() }),
        ...(startTime && { startTime }),
        ...(endTime && { endTime }),
        ...(gracePeriodOverride !== undefined && { gracePeriodOverride }),
        ...(isNightShift !== undefined && { isNightShift }),
        ...(isActive !== undefined && { isActive }),
        ...(weeklyOffDays !== undefined && { weeklyOffDays: weeklyOffDays.map(Number) }),
        ...(isFlexibleTiming !== undefined && { isFlexibleTiming: Boolean(isFlexibleTiming) }),
        ...(requiredWorkMinutes !== undefined && { requiredWorkMinutes: Number(requiredWorkMinutes) }),
        ...(resolvedInchargeId !== undefined && { inchargeId: resolvedInchargeId }),
      },
    },
    { new: true }
  ).populate(templateInchargePopulate);

  if (!template) {
    throw new ApiError(404, 'Shift template not found.');
  }

  return res.status(200).json(
    new ApiResponse(200, template, 'Shift template updated successfully.')
  );
});

/**
 * 4. Assign Shift to Employee (Supports Date Ranges & Overlapping Checks)
 */
export const assignShift = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { employeeId, shiftTemplateId, startDate, endDate, inchargeId } = req.body;

  if (!employeeId || !shiftTemplateId || !startDate) {
    throw new ApiError(400, 'Employee ID, Shift Template ID, and Start Date are required.');
  }

  await repairExitedShiftDuties(companyId);
  const todayIso = await companyToday(companyId);
  await completeExpiredAssignments(companyId, todayIso);
  await assertRosterEmployeeScope(req, [employeeId]);

  const employee = await Employee.findOne({ companyId, _id: employeeId });
  if (!employee) {
    throw new ApiError(404, 'Employee not found in this company.');
  }
  if (isExitedEmployment(employee.employmentStatus)) {
    throw new ApiError(400, 'This employee has left the company and cannot be assigned a shift.');
  }

  const shiftTemplate = await ShiftTemplate.findOne({ _id: shiftTemplateId, companyId, isActive: true });
  if (!shiftTemplate) {
    throw new ApiError(404, 'Shift template not found or inactive.');
  }

  const resolvedInchargeId = inchargeId || shiftTemplate.inchargeId || null;
  if (resolvedInchargeId) {
    await assertActiveCompanyEmployee(companyId, resolvedInchargeId, 'Shift incharge');
  }

  const start = parseDate(startDate, 'startDate');
  const end = endDate ? parseDate(endDate, 'endDate') : null;

  if (end && end < start) {
    throw new ApiError(400, 'End date cannot be earlier than start date.');
  }

  await closeOverlappingAssignments({ companyId, employeeId, start, end, todayIso });

  const assignment = await ShiftAssignment.create({
    companyId,
    employeeId,
    shiftTemplateId,
    startDate: start,
    endDate: end,
    inchargeId: resolvedInchargeId,
    status: end && toIsoDate(end) < todayIso ? 'COMPLETED' : 'ACTIVE',
    assignedBy: req.user._id,
  });

  const startIso = toIsoDate(start);
  const endIso = toIsoDate(end);
  if (startIso <= todayIso && (!endIso || endIso >= todayIso)) {
    employee.shiftId = shiftTemplate._id;
    await employee.save();
  }

  const populated = await populateAssignment(assignment._id);
  emitShiftScheduleChanged(companyId, { employeeId, source: 'ASSIGNMENT' });

  return res.status(201).json(
    new ApiResponse(201, populated, 'Shift assigned successfully.')
  );
});

export const updateShiftAssignment = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { id } = req.params;
  const { inchargeId, endDate, status } = req.body;

  await repairExitedShiftDuties(companyId);
  const todayIso = await companyToday(companyId);

  const assignment = await ShiftAssignment.findOne({ _id: id, companyId });
  if (!assignment) throw new ApiError(404, 'Shift assignment not found.');

  if (inchargeId !== undefined) {
    if (inchargeId) await assertActiveCompanyEmployee(companyId, inchargeId, 'Shift incharge');
    assignment.inchargeId = inchargeId || null;
  }
  if (endDate !== undefined) {
    assignment.endDate = endDate ? parseDate(endDate, 'endDate') : null;
    if (assignment.endDate && assignment.endDate < assignment.startDate) {
      throw new ApiError(400, 'End date cannot be earlier than start date.');
    }
  }
  if (status) {
    if (!['ACTIVE', 'COMPLETED', 'CANCELLED'].includes(status)) {
      throw new ApiError(400, 'Status must be ACTIVE, COMPLETED, or CANCELLED.');
    }
    assignment.status = status;
  } else if (assignment.endDate && toIsoDate(assignment.endDate) < todayIso) {
    assignment.status = 'COMPLETED';
  }

  await assignment.save();
  const populated = await populateAssignment(assignment._id);
  emitShiftScheduleChanged(companyId, { employeeId: assignment.employeeId, source: 'ASSIGNMENT_UPDATE' });
  return res.status(200).json(new ApiResponse(200, populated, 'Shift assignment updated successfully.'));
});

/**
 * 5. Get Shift Assignments (Filter by Date Range, Employee, or Incharge)
 */
export const getShiftAssignments = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { employeeId, inchargeId, status, date } = req.query;

  await repairExitedShiftDuties(companyId);
  const todayIso = await companyToday(companyId);
  await completeExpiredAssignments(companyId, todayIso);

  const query = { companyId };
  if (employeeId) query.employeeId = employeeId;
  if (inchargeId) query.inchargeId = inchargeId;
  if (!status || status === 'ACTIVE') query.status = 'ACTIVE';
  else if (status !== 'ALL') query.status = status;

  if (!canViewCompanyRoster(req) && !hasPermission(req, 'attendance.view_team')) {
    const actor = await resolveActorEmployee(req);
    query.employeeId = actor?._id || new mongoose.Types.ObjectId();
  } else if (!canViewCompanyRoster(req)) {
    const scope = await visibleEmployeeFilter(req);
    if (scope?.employeeId) query.employeeId = scope.employeeId;
  }

  if (date) {
    const targetDate = parseDate(date, 'date');
    query.startDate = { $lte: targetDate };
    query.$or = [{ endDate: null }, { endDate: { $gte: targetDate } }];
  }

  const assignments = await ShiftAssignment.find(query)
    .populate(employeePopulate('firstName lastName employeeId employeeCode designation email employmentStatus'))
    .populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride isNightShift isActive inchargeId')
    .populate('inchargeId', 'firstName lastName employeeId designation employmentStatus')
    .sort({ startDate: -1 });

  const visible = assignments.filter((assignment) => !hasLeftWorkforce(assignment.employeeId));

  return res.status(200).json(
    new ApiResponse(200, { assignments: visible }, 'Shift assignments retrieved successfully.')
  );
});

export const getInchargeOverview = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  await repairExitedShiftDuties(companyId);
  const todayIso = await companyToday(companyId);
  await completeExpiredAssignments(companyId, todayIso);

  const query = {
    companyId,
    status: 'ACTIVE',
    startDate: { $lte: parseDate(todayIso, 'today') },
    $or: [{ endDate: null }, { endDate: { $gte: parseDate(todayIso, 'today') } }],
  };

  if (!canViewCompanyRoster(req) && !hasPermission(req, 'attendance.view_team')) {
    const actor = await resolveActorEmployee(req);
    query.employeeId = actor?._id || new mongoose.Types.ObjectId();
  }

  const employeeQuery = {
    companyId,
    employmentStatus: { $in: ['ACTIVE', 'PROBATION', 'ON_LEAVE'] },
  };
  if (!canViewCompanyRoster(req) && !hasPermission(req, 'attendance.view_team')) {
    const actor = await resolveActorEmployee(req);
    employeeQuery._id = actor?._id || new mongoose.Types.ObjectId();
  } else if (!canViewCompanyRoster(req)) {
    const scope = await visibleEmployeeFilter(req);
    if (scope?.employeeId?.$in) employeeQuery._id = { $in: scope.employeeId.$in };
    else if (scope?.employeeId) employeeQuery._id = scope.employeeId;
  }

  const [assignments, teams, employees, templates] = await Promise.all([
    ShiftAssignment.find(query)
      .populate('inchargeId', 'firstName lastName employeeId designation employmentStatus')
      .sort({ startDate: -1 })
      .lean(),
    Team.find({ companyId, isActive: true })
      .populate('managerId', 'firstName lastName employeeId designation employmentStatus')
      .populate('members', 'firstName lastName employeeId employeeCode designation employmentStatus shiftId')
      .lean(),
    Employee.find(employeeQuery)
      .select('firstName lastName employeeId employeeCode designation employmentStatus shiftId departmentId dateOfJoining joiningDate userId managerId reportingManagerId')
      .populate('userId', 'status')
      .populate('departmentId', 'name')
      .lean(),
    ShiftTemplate.find({ companyId, isActive: true })
      .select('name startTime endTime gracePeriodOverride isNightShift isFlexibleTiming requiredWorkMinutes weeklyOffDays inchargeId')
      .populate(templateInchargePopulate)
      .lean(),
  ]);

  const visibleEmployees = employees.filter((employee) => !hasLeftWorkforce(employee));
  const shiftsById = new Map(templates.map((shift) => [String(shift._id), shift]));
  const assignmentByEmployee = new Map();
  for (const assignment of assignments) {
    const employeeId = String(assignment.employeeId?._id || assignment.employeeId || '');
    if (!employeeId) continue;
    if (!assignmentByEmployee.has(employeeId)) assignmentByEmployee.set(employeeId, assignment);
  }

  const context = await loadScheduleContext(
    companyId,
    visibleEmployees.map((employee) => employee._id),
    todayIso,
    todayIso
  );
  await hydrateDefaultShifts(companyId, visibleEmployees, context);

  const actor = !canViewCompanyRoster(req) ? await resolveActorEmployee(req) : null;
  const resolvedRows = visibleEmployees
    .map((employee) => {
      const schedule = resolveScheduleFromContext(context, employee, todayIso);
      const assignment = assignmentByEmployee.get(String(employee._id)) || null;
      return overviewRowFromResolved({
        employee,
        schedule,
        assignment,
        shift: shiftsById.get(String(schedule?.shiftId || '')) || null,
      });
    })
    .filter(Boolean)
    .filter((row) => {
      if (canViewCompanyRoster(req) || hasPermission(req, 'attendance.view_team')) return true;
      if (!actor?._id) return false;
      return String(row.inchargeId?._id || row.inchargeId || '') === String(actor._id)
        || String(row.employeeId._id) === String(actor._id);
    });

  const visibleTeams = canViewCompanyRoster(req)
    ? teams
    : teams.filter((team) => {
      const actorId = String(actor?._id || query.inchargeId || query.employeeId || '');
      return String(team.managerId?._id || team.managerId) === actorId
        || (team.members || []).some((member) => String(member._id || member) === actorId);
    });

  const rows = applyTeamManagers(resolvedRows, visibleTeams);
  const incharges = groupAssignmentsByIncharge(rows);
  const shifts = groupOverviewByShift(incharges);
  const seenShiftIds = new Set(shifts.map((shift) => String(shift.shiftId || '')));
  for (const template of templates) {
    if (seenShiftIds.has(String(template._id))) continue;
    shifts.push({
      shiftId: template._id,
      name: template.name,
      startTime: template.startTime || null,
      endTime: template.endTime || null,
      gracePeriodOverride: template.gracePeriodOverride ?? null,
      weeklyOffDays: Array.isArray(template.weeklyOffDays) ? template.weeklyOffDays : [],
      isNightShift: Boolean(template.isNightShift),
      isFlexibleTiming: Boolean(template.isFlexibleTiming),
      requiredWorkMinutes: template.requiredWorkMinutes || null,
      employeeCount: 0,
      incharges: [],
    });
  }
  const shiftsWithIncharge = attachDesignatedIncharges(shifts, templates);
  shiftsWithIncharge.sort((left, right) => left.name.localeCompare(right.name));

  return res.status(200).json(
    new ApiResponse(200, {
      incharges,
      shifts: shiftsWithIncharge,
      teams: visibleTeams.map((team) => ({
        _id: team._id,
        name: team.name,
        managerId: team.managerId?._id || null,
        managerName: team.managerId ? `${team.managerId.firstName || ''} ${team.managerId.lastName || ''}`.trim() : 'Manager',
        members: (team.members || [])
          .filter((member) => member && !hasLeftWorkforce(member))
          .map((member) => {
            const assignment = rows.find((row) => String(row.employeeId?._id || row.employeeId) === String(member._id));
            return {
              employeeId: member._id,
              name: `${member.firstName || ''} ${member.lastName || ''}`.trim(),
              employeeCode: member.employeeId || member.employeeCode || '',
              designation: member.designation || 'Staff',
              shiftName: assignment?.shiftTemplateId?.name || 'No shift assigned',
              shiftTime: assignment?.shiftTemplateId?.startTime && assignment?.shiftTemplateId?.endTime
                ? `${assignment.shiftTemplateId.startTime} → ${assignment.shiftTemplateId.endTime}`
                : null,
            };
          }),
      })),
    }, 'Shift incharge overview retrieved successfully.')
  );
});

/**
 * 6. Helper: Resolve Employee Effective Shift for Attendance Calculation (TICKET-011 integration)
 */
export const getEffectiveShiftForDate = async (companyId, employeeId, targetDate = new Date()) => {
  const dateIso = toIsoDate(targetDate) || toIsoDate(new Date());
  const schedule = await resolveEmployeeScheduleForDate(employeeId, dateIso, companyId);
  if (!schedule?.shiftId) return null;
  return ShiftTemplate.findById(schedule.shiftId);
};

export const getRoster = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { startDate, endDate, departmentId } = req.query;
  const range = assertDateRange(startDate, endDate);

  await repairExitedShiftDuties(companyId);
  const todayIso = await companyToday(companyId);
  await completeExpiredAssignments(companyId, todayIso);

  const employeeQuery = {
    companyId,
    employmentStatus: { $in: ACTIVE_EMPLOYMENT_STATUSES },
  };
  if (departmentId) employeeQuery.departmentId = departmentId;

  if (!canViewCompanyRoster(req)) {
    if (hasPermission(req, 'attendance.view_team') || String(req.user?.role || '').toUpperCase() === 'MANAGER') {
      const scope = await visibleEmployeeFilter(req);
      const actor = await resolveActorEmployee(req);
      const ids = new Set((scope?.employeeId?.$in || []).map(String));
      if (actor?._id) ids.add(String(actor._id));
      employeeQuery._id = { $in: [...ids] };
    } else {
      const actor = await resolveActorEmployee(req);
      employeeQuery._id = actor?._id || new mongoose.Types.ObjectId();
    }
  }

  const employees = (await Employee.find(employeeQuery)
    .select('firstName lastName employeeId employeeCode designation departmentId shiftId employmentStatus userId')
    .populate('departmentId', 'name code')
    .populate('userId', 'status')
    .sort({ firstName: 1, lastName: 1 })
    .lean()).filter((employee) => !hasLeftWorkforce(employee));

  const context = await loadScheduleContext(
    companyId,
    employees.map((employee) => employee._id),
    startDate,
    endDate
  );
  await hydrateDefaultShifts(companyId, employees, context);

  const dates = dateRange(range.start, range.end);
  const scheduleEmployees = employees.map((employee) => {
    const schedule = {};
    for (const date of dates) {
      schedule[date] = resolveScheduleFromContext(context, employee, date);
    }
    return { employee, schedule };
  });

  return res.status(200).json(new ApiResponse(200, {
    startDate,
    endDate,
    dates,
    employees: scheduleEmployees,
  }, 'Roster schedules retrieved successfully.'));
});

async function assertRosterEmployees(companyId, employeeIds) {
  const employees = await Employee.find({ companyId, _id: { $in: employeeIds } })
    .select('_id employmentStatus userId')
    .populate('userId', 'status')
    .lean();
  if (employees.length !== employeeIds.length) {
    throw new ApiError(404, 'One or more employees were not found in this company.');
  }
  if (employees.some((employee) => hasLeftWorkforce(employee))) {
    throw new ApiError(400, 'Roster changes cannot include employees who have left the company.');
  }
}

export const bulkAssignRoster = asyncHandler(async (req, res) => {
  validateRosterAccess(req);
  const companyId = req.companyId;
  const { employeeIds, startDate, endDate, daysOfWeek, shiftId, isDayOff, notes = '' } = req.body;
  if (!Array.isArray(employeeIds) || employeeIds.length === 0) throw new ApiError(400, 'At least one employee is required.');
  if (!shiftId && !isDayOff) throw new ApiError(400, 'Provide shiftId or set isDayOff to true.');
  if (!startDate) throw new ApiError(400, 'startDate is required.');

  await repairExitedShiftDuties(companyId);
  const todayIso = await companyToday(companyId);
  await completeExpiredAssignments(companyId, todayIso);

  const start = parseDate(startDate, 'startDate');
  const includePast = req.body.includePast === true || req.body.includePast === 'true';
  const assignStartIso = !includePast && toIsoDate(start) < todayIso ? todayIso : toIsoDate(start);
  const hasEndDate = Boolean(endDate);
  const end = hasEndDate ? parseDate(endDate, 'endDate') : null;
  if (end && toIsoDate(end) < assignStartIso) {
    throw new ApiError(400, 'endDate cannot be earlier than startDate.');
  }
  const assignEndIso = end ? toIsoDate(end) : null;

  const validEmployeeIds = employeeIds.map((id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ApiError(400, 'This employee could not be opened. Refresh the page and try again.');
    return new mongoose.Types.ObjectId(id);
  });
  await assertRosterEmployees(companyId, validEmployeeIds);
  await assertRosterEmployeeScope(req, validEmployeeIds);

  if (!isDayOff) {
    if (!mongoose.Types.ObjectId.isValid(shiftId)) {
      throw new ApiError(404, 'Shift template not found or inactive.');
    }
    const template = await ShiftTemplate.findOne({ _id: shiftId, companyId, isActive: true });
    if (!template) throw new ApiError(404, 'Shift template not found or inactive.');
    const resolvedInchargeId = template.inchargeId || null;
    if (resolvedInchargeId) {
      await assertActiveCompanyEmployee(companyId, resolvedInchargeId, 'Shift incharge');
    }

    const assignmentStart = parseDate(assignStartIso, 'startDate');
    for (const employeeId of validEmployeeIds) {
      const employee = await Employee.findOne({ companyId, _id: employeeId });
      if (!employee) throw new ApiError(404, 'Employee not found in this company.');
      if (isExitedEmployment(employee.employmentStatus)) {
        throw new ApiError(400, 'This employee has left the company and cannot be assigned a shift.');
      }
      await closeOverlappingAssignments({ companyId, employeeId, start: assignmentStart, end, todayIso });
      await ShiftAssignment.create({
        companyId,
        employeeId,
        shiftTemplateId: template._id,
        startDate: assignmentStart,
        endDate: end,
        inchargeId: resolvedInchargeId,
        status: end && toIsoDate(end) < todayIso ? 'COMPLETED' : 'ACTIVE',
        assignedBy: req.user._id,
      });
      if (assignStartIso <= todayIso && (!assignEndIso || assignEndIso >= todayIso)) {
        employee.shiftId = template._id;
        await employee.save();
      }
    }

    await ShiftRoster.deleteMany({
      companyId,
      employeeId: { $in: validEmployeeIds },
      date: assignEndIso ? { $gte: assignStartIso, $lte: assignEndIso } : { $gte: assignStartIso },
    });

    emitShiftScheduleChanged(companyId, { employeeIds: validEmployeeIds, source: 'ROSTER_BULK' });
    return res.status(200).json(new ApiResponse(200, {
      assignedCount: validEmployeeIds.length,
      startDate: assignStartIso,
      endDate: assignEndIso,
      permanent: !assignEndIso,
    }, assignEndIso
      ? `Shift saved from ${assignStartIso} to ${assignEndIso}.`
      : `Shift saved from ${assignStartIso} as a permanent assignment.`));
  }

  const dayOffEndIso = assignEndIso || assignStartIso;
  const allowedDays = daysOfWeek?.length ? new Set(daysOfWeek.map(Number)) : null;
  const operations = [];
  for (const date of dateRange(parseDate(assignStartIso, 'startDate'), parseDate(dayOffEndIso, 'endDate'))) {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    if (allowedDays && !allowedDays.has(weekday)) continue;
    for (const employeeId of validEmployeeIds) {
      operations.push({
        updateOne: {
          filter: { companyId, employeeId, date },
          update: {
            $set: {
              shiftId: null,
              isDayOff: true,
              notes,
              assignedBy: req.user._id,
              customStartTime: null,
              customEndTime: null,
            },
          },
          upsert: true,
        },
      });
    }
  }
  if (operations.length) await ShiftRoster.bulkWrite(operations);
  emitShiftScheduleChanged(companyId, { employeeIds: validEmployeeIds, source: 'ROSTER_BULK' });
  return res.status(200).json(new ApiResponse(200, {
    assignedCount: operations.length,
    startDate: assignStartIso,
    endDate: dayOffEndIso,
  }, `Roster saved from ${assignStartIso} to ${dayOffEndIso}.`));
});

export const overrideRosterDay = asyncHandler(async (req, res) => {
  validateRosterAccess(req);
  const companyId = req.companyId;
  const { employeeId, date, shiftId, isDayOff = false, customStartTime = null, customEndTime = null, notes = '' } = req.body;
  parseDate(date, 'date');
  if (!mongoose.Types.ObjectId.isValid(employeeId)) throw new ApiError(400, 'This employee could not be opened. Refresh the page and try again.');
  await assertRosterEmployees(companyId, [employeeId]);
  await assertRosterEmployeeScope(req, [employeeId]);
  const template = shiftId
    ? await ShiftTemplate.findOne({ _id: shiftId, companyId, isActive: true }).select('startTime endTime')
    : null;
  if (shiftId && !template) throw new ApiError(404, 'Shift template not found or inactive.');
  validateTime(customStartTime, 'customStartTime');
  validateTime(customEndTime, 'customEndTime');
  const clocksMatchTemplate = Boolean(
    template
    && customStartTime
    && customEndTime
    && customStartTime === template.startTime
    && customEndTime === template.endTime
  );
  const entry = await ShiftRoster.findOneAndUpdate(
    { companyId, employeeId, date },
    { $set: {
      shiftId: isDayOff ? null : shiftId || null,
      isDayOff: Boolean(isDayOff),
      customStartTime: isDayOff || clocksMatchTemplate ? null : customStartTime,
      customEndTime: isDayOff || clocksMatchTemplate ? null : customEndTime,
      notes,
      assignedBy: req.user._id,
    } },
    { upsert: true, new: true, runValidators: true }
  );
  emitShiftScheduleChanged(companyId, { employeeId, date, source: 'ROSTER_OVERRIDE' });
  return res.status(200).json(new ApiResponse(200, entry, 'Roster day override saved successfully.'));
});

export const copyPreviousWeekRoster = asyncHandler(async (req, res) => {
  validateRosterAccess(req);
  const companyId = req.companyId;
  const { targetStartDate, employeeIds, period } = req.body;
  const targetStart = parseDate(targetStartDate, 'targetStartDate');
  const isMonth = String(period || '').toUpperCase() === 'MONTH';
  const targetDates = isMonth
    ? eachIsoDate(
      `${targetStart.getUTCFullYear()}-${String(targetStart.getUTCMonth() + 1).padStart(2, '0')}-01`,
      toIsoDate(new Date(Date.UTC(targetStart.getUTCFullYear(), targetStart.getUTCMonth() + 1, 0)))
    )
    : dateRange(targetStart, new Date(targetStart.getTime() + 6 * 86400000));

  let sourceStartIso;
  let sourceEndIso;
  if (isMonth) {
    const previousMonth = new Date(Date.UTC(targetStart.getUTCFullYear(), targetStart.getUTCMonth() - 1, 1));
    sourceStartIso = toIsoDate(previousMonth);
    sourceEndIso = toIsoDate(new Date(Date.UTC(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth() + 1, 0)));
  } else {
    sourceStartIso = addUtcDays(toIsoDate(targetStart), -7);
    sourceEndIso = addUtcDays(toIsoDate(targetStart), -1);
  }

  const query = { companyId, date: { $gte: sourceStartIso, $lte: sourceEndIso } };
  if (employeeIds?.length) {
    query.employeeId = { $in: employeeIds };
    await assertRosterEmployees(companyId, employeeIds);
    await assertRosterEmployeeScope(req, employeeIds);
  } else if (!canViewCompanyRoster(req)) {
    const actor = await resolveActorEmployee(req);
    const ids = actor ? await coveredEmployeeIds(req.companyId, actor._id) : [];
    if (actor?._id) ids.push(actor._id);
    query.employeeId = { $in: ids.length ? ids : [new mongoose.Types.ObjectId()] };
  }
  const previous = await ShiftRoster.find(query).lean();
  const sourceDatesForWeekday = (sourceDate, monthStart) => eachIsoDate(monthStart, sourceEndIso)
    .filter((date) => new Date(`${date}T00:00:00.000Z`).getUTCDay() === new Date(`${sourceDate}T00:00:00.000Z`).getUTCDay());
  const operations = previous.map((entry) => {
    let targetDate;
    if (isMonth) {
      const weekday = new Date(`${entry.date}T00:00:00.000Z`).getUTCDay();
      const occurrence = sourceDatesForWeekday(entry.date, sourceStartIso).filter((date) => date <= entry.date).length;
      const matches = targetDates.filter((date) => new Date(`${date}T00:00:00.000Z`).getUTCDay() === weekday);
      targetDate = matches[occurrence - 1];
      if (!targetDate) return null;
    } else {
      const sourceDate = parseDate(entry.date, 'date');
      const offset = Math.round((sourceDate - parseDate(sourceStartIso, 'sourceStart')) / 86400000);
      targetDate = targetDates[offset];
    }
    const { _id, createdAt, updatedAt, ...rosterData } = entry;
    return {
      updateOne: {
        filter: { companyId, employeeId: entry.employeeId, date: targetDate },
        update: { $set: { ...rosterData, date: targetDate, assignedBy: req.user._id } },
        upsert: true,
      },
    };
  }).filter(Boolean);
  if (operations.length) await ShiftRoster.bulkWrite(operations);
  emitShiftScheduleChanged(companyId, { source: 'ROSTER_COPY' });
  return res.status(200).json(new ApiResponse(200, {
    copiedCount: operations.length,
  }, isMonth ? 'Previous month roster copied successfully.' : 'Previous week roster copied successfully.'));
});

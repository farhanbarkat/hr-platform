import { Company } from '../models/company.model.js';
import { Employee } from '../models/employee.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { assignmentCoversDate, isIsoDate, parseIsoDate, toIsoDate } from './shiftDates.js';

const SHIFT_FIELDS = 'name startTime endTime gracePeriodOverride weeklyOffDays isFlexibleTiming requiredWorkMinutes isActive';
const companyOffCache = new Map();

export function normalizeWeeklyOffDays(days, fallback = []) {
  if (!Array.isArray(days)) return [...fallback];
  return [...new Set(days.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort((left, right) => left - right);
}

export async function loadCompanyWeeklyOffDays(companyId) {
  const key = String(companyId || '');
  const cached = companyOffCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.days;
  const company = await Company.findById(companyId).select('settings.weeklyOffDays').lean();
  const days = Array.isArray(company?.settings?.weeklyOffDays)
    ? normalizeWeeklyOffDays(company.settings.weeklyOffDays, [])
    : [0, 6];
  companyOffCache.set(key, { days, expires: Date.now() + 30000 });
  return days;
}

const assignmentQueryForDate = (companyId, employeeId, dateString) => {
  const targetDate = parseIsoDate(dateString);
  return {
    companyId,
    employeeId,
    status: { $in: ['ACTIVE', 'COMPLETED'] },
    startDate: { $lte: targetDate },
    $or: [{ endDate: null }, { endDate: { $gte: targetDate } }],
  };
};

function pickAssignment(assignments, dateString) {
  const covering = (assignments || []).filter((assignment) => assignmentCoversDate(assignment, dateString));
  covering.sort((left, right) => {
    if (left.status === 'ACTIVE' && right.status !== 'ACTIVE') return -1;
    if (right.status === 'ACTIVE' && left.status !== 'ACTIVE') return 1;
    return String(toIsoDate(right.startDate) || '').localeCompare(String(toIsoDate(left.startDate) || ''));
  });
  return covering[0] || null;
}

export function scheduleFromParts({ dateString, roster, assignment, defaultShift, companyWeeklyOffDays = null }) {
  const shift = roster?.shiftId || assignment?.shiftTemplateId || defaultShift || null;
  const weekday = new Date(`${dateString}T00:00:00.000Z`).getUTCDay();
  const shiftOffDays = Array.isArray(shift?.weeklyOffDays) ? normalizeWeeklyOffDays(shift.weeklyOffDays, []) : null;
  const fallbackOffDays = normalizeWeeklyOffDays(companyWeeklyOffDays, [0]);
  const isDayOff = roster
    ? Boolean(roster.isDayOff)
    : (shiftOffDays ? shiftOffDays.includes(weekday) : fallbackOffDays.includes(weekday));
  const source = roster ? 'ROSTER' : assignment?.shiftTemplateId ? 'ASSIGNMENT' : 'DEFAULT_SHIFT';

  return {
    source,
    shiftId: shift?._id || null,
    isDayOff,
    isFlexibleTiming: Boolean(shift?.isFlexibleTiming),
    startTime: roster?.customStartTime || shift?.startTime || null,
    endTime: roster?.customEndTime || shift?.endTime || null,
    graceMinutes: shift?.gracePeriodOverride ?? 15,
    shiftName: shift?.name || (isDayOff ? 'Day Off' : 'Unassigned'),
    requiredWorkMinutes: shift?.requiredWorkMinutes || 480,
    notes: roster?.notes || '',
    inchargeId: assignment?.inchargeId || null,
  };
}

export async function resolveEmployeeScheduleForDate(employeeId, dateString, companyId) {
  if (!isIsoDate(dateString)) throw new Error('dateString must use YYYY-MM-DD format.');

  const [employee, roster] = await Promise.all([
    Employee.findOne({ _id: employeeId, companyId }).select('shiftId').lean(),
    ShiftRoster.findOne({ companyId, employeeId, date: dateString })
      .populate('shiftId', SHIFT_FIELDS)
      .lean(),
  ]);
  if (!employee) return null;

  let assignment = null;
  if (!roster) {
    assignment = await ShiftAssignment.findOne(assignmentQueryForDate(companyId, employeeId, dateString))
      .sort({ status: 1, startDate: -1 })
      .populate('shiftTemplateId', SHIFT_FIELDS)
      .lean();
  } else {
    assignment = await ShiftAssignment.findOne(assignmentQueryForDate(companyId, employeeId, dateString))
      .sort({ status: 1, startDate: -1 })
      .select('inchargeId shiftTemplateId status startDate endDate')
      .lean();
  }

  let defaultShift = null;
  if (!roster?.shiftId && !assignment?.shiftTemplateId && employee.shiftId) {
    defaultShift = await ShiftTemplate.findOne({ _id: employee.shiftId, companyId }).select(SHIFT_FIELDS).lean();
  }

  return scheduleFromParts({
    dateString,
    roster,
    assignment,
    defaultShift,
    companyWeeklyOffDays: await loadCompanyWeeklyOffDays(companyId),
  });
}

export async function loadScheduleContext(companyId, employeeIds, startDate, endDate) {
  const ids = (employeeIds || []).filter(Boolean);
  if (!ids.length) {
    return {
      rosterByKey: new Map(),
      assignmentsByEmployee: new Map(),
      shiftById: new Map(),
      companyWeeklyOffDays: await loadCompanyWeeklyOffDays(companyId),
    };
  }

  const rangeStart = parseIsoDate(startDate, 'startDate');
  const rangeEnd = parseIsoDate(endDate, 'endDate');
  const [rosters, assignments] = await Promise.all([
    ShiftRoster.find({
      companyId,
      employeeId: { $in: ids },
      date: { $gte: startDate, $lte: endDate },
    }).populate('shiftId', SHIFT_FIELDS).lean(),
    ShiftAssignment.find({
      companyId,
      employeeId: { $in: ids },
      status: { $in: ['ACTIVE', 'COMPLETED'] },
      startDate: { $lte: rangeEnd },
      $or: [{ endDate: null }, { endDate: { $gte: rangeStart } }],
    }).populate('shiftTemplateId', SHIFT_FIELDS).lean(),
  ]);

  const shiftIds = new Set();
  const rosterByKey = new Map();
  for (const roster of rosters) {
    rosterByKey.set(`${roster.employeeId}:${roster.date}`, roster);
    if (roster.shiftId?._id) shiftIds.add(String(roster.shiftId._id));
  }
  const assignmentsByEmployee = new Map();
  for (const assignment of assignments) {
    const key = String(assignment.employeeId);
    if (!assignmentsByEmployee.has(key)) assignmentsByEmployee.set(key, []);
    assignmentsByEmployee.get(key).push(assignment);
    if (assignment.shiftTemplateId?._id) shiftIds.add(String(assignment.shiftTemplateId._id));
  }

  return {
    rosterByKey,
    assignmentsByEmployee,
    shiftById: new Map(),
    shiftIds,
    companyWeeklyOffDays: await loadCompanyWeeklyOffDays(companyId),
  };
}

export async function hydrateDefaultShifts(companyId, employees, context) {
  const missingIds = [...new Set(
    (employees || [])
      .map((employee) => employee.shiftId)
      .filter(Boolean)
      .map((id) => String(id))
  )];
  if (!missingIds.length) return context;
  const shifts = await ShiftTemplate.find({ companyId, _id: { $in: missingIds } }).select(SHIFT_FIELDS).lean();
  const shiftById = context.shiftById || new Map();
  for (const shift of shifts) shiftById.set(String(shift._id), shift);
  context.shiftById = shiftById;
  return context;
}

export function resolveScheduleFromContext(context, employee, dateString) {
  const employeeId = String(employee._id || employee.employeeId);
  const roster = context.rosterByKey.get(`${employee._id}:${dateString}`)
    || context.rosterByKey.get(`${employeeId}:${dateString}`)
    || null;
  const assignment = pickAssignment(context.assignmentsByEmployee.get(String(employee._id)) || [], dateString);
  const defaultShift = employee.shiftId
    ? context.shiftById.get(String(employee.shiftId._id || employee.shiftId)) || null
    : null;
  return scheduleFromParts({
    dateString,
    roster,
    assignment,
    defaultShift,
    companyWeeklyOffDays: context.companyWeeklyOffDays,
  });
}

export async function getEmployeeMonthlyScheduledDays(employeeId, year, month, companyId) {
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let workingDays = 0;
  let dayOffDays = 0;
  for (let day = 1; day <= totalDays; day += 1) {
    const dateString = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const schedule = await resolveEmployeeScheduleForDate(employeeId, dateString, companyId);
    if (schedule?.isDayOff) dayOffDays += 1;
    else workingDays += 1;
  }
  return { totalDays, workingDays, dayOffDays };
}

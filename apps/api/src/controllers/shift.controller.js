import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { Employee } from '../models/employee.model.js';
import { ShiftRoster } from '../models/shiftRoster.model.js';
import mongoose from 'mongoose';

const parseDate = (value, fieldName) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) {
    throw new ApiError(400, `${fieldName} must use YYYY-MM-DD format.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new ApiError(400, `${fieldName} is not a valid calendar date.`);
  }
  return date;
};

const dateRange = (startDate, endDate) => {
  const dates = [];
  for (let cursor = new Date(startDate); cursor <= endDate; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    dates.push(cursor.toISOString().slice(0, 10));
  }
  return dates;
};

const assertDateRange = (startDate, endDate) => {
  const start = parseDate(startDate, 'startDate');
  const end = parseDate(endDate, 'endDate');
  if (end < start) throw new ApiError(400, 'endDate cannot be earlier than startDate.');
  if (dateRange(start, end).length > 366) throw new ApiError(400, 'Roster range cannot exceed 366 days.');
  return { start, end };
};

const validateTime = (value, fieldName) => {
  if (value !== null && value !== undefined && !/^\d{2}:\d{2}$/.test(value)) {
    throw new ApiError(400, `${fieldName} must use HH:mm format.`);
  }
};

/**
 * 1. Create Shift Template
 */
export const createShiftTemplate = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const {
    name, startTime, endTime, gracePeriodOverride, isNightShift,
    weeklyOffDays, isFlexibleTiming, requiredWorkMinutes,
  } = req.body;

  if (!name || !startTime || !endTime) {
    throw new ApiError(400, 'Shift name, startTime (HH:mm), and endTime (HH:mm) are required.');
  }

  const existing = await ShiftTemplate.findOne({ companyId, name: name.trim() });
  if (existing) {
    throw new ApiError(409, `Shift template '${name}' already exists.`);
  }

  const template = await ShiftTemplate.create({
    companyId,
    name: name.trim(),
    startTime,
    endTime,
    gracePeriodOverride: gracePeriodOverride !== undefined ? Number(gracePeriodOverride) : null,
    isNightShift: Boolean(isNightShift),
    weeklyOffDays: Array.isArray(weeklyOffDays) ? weeklyOffDays.map(Number) : [0],
    isFlexibleTiming: Boolean(isFlexibleTiming),
    requiredWorkMinutes: Number(requiredWorkMinutes) || 480,
    createdBy: req.user._id,
  });

  return res.status(201).json(
    new ApiResponse(201, template, 'Shift template created successfully.')
  );
});

/**
 * 2. Get All Shift Templates
 */
export const getShiftTemplates = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const templates = await ShiftTemplate.find({ companyId, isActive: true }).sort({ createdAt: -1 });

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
    weeklyOffDays, isFlexibleTiming, requiredWorkMinutes } = req.body;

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
      },
    },
    { new: true }
  );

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

  const employee = await Employee.findOne({ companyId, _id: employeeId });
  if (!employee) {
    throw new ApiError(404, 'Employee not found in this company.');
  }

  const shiftTemplate = await ShiftTemplate.findOne({ _id: shiftTemplateId, companyId, isActive: true });
  if (!shiftTemplate) {
    throw new ApiError(404, 'Shift template not found or inactive.');
  }

  const start = new Date(startDate);
  const end = endDate ? new Date(endDate) : null;

  if (end && end < start) {
    throw new ApiError(400, 'End date cannot be earlier than start date.');
  }

  // Prevent overlapping active shift assignments for same employee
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

  const existingOverlap = await ShiftAssignment.findOne(overlapQuery);
  if (existingOverlap) {
    // If overlapping, auto-close previous assignment or throw conflict
    existingOverlap.endDate = new Date(start.getTime() - 24 * 60 * 60 * 1000);
    existingOverlap.status = 'COMPLETED';
    await existingOverlap.save();
  }

  const assignment = await ShiftAssignment.create({
    companyId,
    employeeId,
    shiftTemplateId,
    startDate: start,
    endDate: end,
    inchargeId: inchargeId || null,
    status: 'ACTIVE',
    assignedBy: req.user._id,
  });

  employee.shiftId = shiftTemplate._id;
  await employee.save();

  const populated = await ShiftAssignment.findById(assignment._id)
    .populate('employeeId', 'firstName lastName employeeId designation')
    .populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride isNightShift')
    .populate('inchargeId', 'firstName lastName employeeId designation');

  return res.status(201).json(
    new ApiResponse(201, populated, 'Shift assigned successfully.')
  );
});

/**
 * 5. Get Shift Assignments (Filter by Date Range, Employee, or Incharge)
 */
export const getShiftAssignments = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { employeeId, inchargeId, status, date } = req.query;

  const query = { companyId };
  if (employeeId) query.employeeId = employeeId;
  if (inchargeId) query.inchargeId = inchargeId;
  if (status) query.status = status;

  if (date) {
    const targetDate = new Date(date);
    query.startDate = { $lte: targetDate };
    query.$or = [{ endDate: null }, { endDate: { $gte: targetDate } }];
  }

  const assignments = await ShiftAssignment.find(query)
    .populate('employeeId', 'firstName lastName employeeId designation email')
    .populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride isNightShift')
    .populate('inchargeId', 'firstName lastName employeeId designation')
    .sort({ startDate: -1 });

  return res.status(200).json(
    new ApiResponse(200, { assignments }, 'Shift assignments retrieved successfully.')
  );
});

/**
 * 6. Helper: Resolve Employee Effective Shift for Attendance Calculation (TICKET-011 integration)
 */
export const getEffectiveShiftForDate = async (companyId, employeeId, targetDate = new Date()) => {
  const assignment = await ShiftAssignment.findOne({
    companyId,
    employeeId,
    status: 'ACTIVE',
    startDate: { $lte: targetDate },
    $or: [{ endDate: null }, { endDate: { $gte: targetDate } }],
  }).populate('shiftTemplateId');

  return assignment ? assignment.shiftTemplateId : null;
};

export const getRoster = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { startDate, endDate, departmentId } = req.query;
  const range = assertDateRange(startDate, endDate);
  const employeeQuery = {
    companyId,
    employmentStatus: { $nin: ['TERMINATED', 'RESIGNED', 'INACTIVE'] },
  };
  if (departmentId) employeeQuery.departmentId = departmentId;

  const [employees, rosterEntries] = await Promise.all([
    Employee.find(employeeQuery)
      .select('firstName lastName employeeId employeeCode designation departmentId shiftId')
      .populate('departmentId', 'name code')
      .sort({ firstName: 1, lastName: 1 })
      .lean(),
    ShiftRoster.find({ companyId, date: { $gte: startDate, $lte: endDate } })
      .populate('shiftId', 'name startTime endTime gracePeriodOverride weeklyOffDays isFlexibleTiming requiredWorkMinutes')
      .lean(),
  ]);
  const rosterByEmployeeDate = new Map(
    rosterEntries.map((entry) => [`${entry.employeeId}:${entry.date}`, entry])
  );
  const dates = dateRange(range.start, range.end);
  const scheduleEmployees = await Promise.all(employees.map(async (employee) => {
    const defaultShift = employee.shiftId
      ? await ShiftTemplate.findOne({ _id: employee.shiftId, companyId }).lean()
      : null;
    const schedule = {};
    for (const date of dates) {
      const roster = rosterByEmployeeDate.get(`${employee._id}:${date}`);
      const shift = roster?.shiftId || defaultShift;
      schedule[date] = {
        source: roster ? 'ROSTER' : 'DEFAULT_SHIFT',
        shiftId: shift?._id || null,
        isDayOff: roster ? Boolean(roster.isDayOff) : Boolean(shift?.weeklyOffDays?.includes(new Date(`${date}T00:00:00.000Z`).getUTCDay())),
        isFlexibleTiming: Boolean(shift?.isFlexibleTiming),
        startTime: roster?.customStartTime || shift?.startTime || null,
        endTime: roster?.customEndTime || shift?.endTime || null,
        graceMinutes: shift?.gracePeriodOverride ?? 15,
        shiftName: shift?.name || (roster?.isDayOff ? 'Day Off' : 'Unassigned'),
        notes: roster?.notes || '',
      };
    }
    return { employee, schedule };
  }));

  return res.status(200).json(new ApiResponse(200, {
    startDate,
    endDate,
    dates,
    employees: scheduleEmployees,
  }, 'Roster schedules retrieved successfully.'));
});

const validateRosterAccess = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  if (!['COMPANY_ADMIN', 'HR', 'MANAGER'].includes(role)) {
    throw new ApiError(403, 'Only Company Admin, HR, or Manager can manage rosters.');
  }
};

export const bulkAssignRoster = asyncHandler(async (req, res) => {
  validateRosterAccess(req);
  const companyId = req.companyId;
  const { employeeIds, startDate, endDate, daysOfWeek, shiftId, isDayOff, notes = '' } = req.body;
  if (!Array.isArray(employeeIds) || employeeIds.length === 0) throw new ApiError(400, 'At least one employee is required.');
  if (!shiftId && !isDayOff) throw new ApiError(400, 'Provide shiftId or set isDayOff to true.');
  const { start, end } = assertDateRange(startDate, endDate);
  const validEmployeeIds = employeeIds.map((id) => {
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ApiError(400, 'Invalid employee ID.');
    return new mongoose.Types.ObjectId(id);
  });
  const employees = await Employee.countDocuments({ companyId, _id: { $in: validEmployeeIds } });
  if (employees !== validEmployeeIds.length) throw new ApiError(404, 'One or more employees were not found in this company.');
  if (shiftId) {
    if (!mongoose.Types.ObjectId.isValid(shiftId) || !await ShiftTemplate.exists({ _id: shiftId, companyId, isActive: true })) {
      throw new ApiError(404, 'Shift template not found or inactive.');
    }
  }
  const allowedDays = daysOfWeek?.length ? new Set(daysOfWeek.map(Number)) : null;
  const operations = [];
  for (const date of dateRange(start, end)) {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    if (allowedDays && !allowedDays.has(weekday)) continue;
    for (const employeeId of validEmployeeIds) {
      operations.push({
        updateOne: {
          filter: { companyId, employeeId, date },
          update: {
            $set: {
              shiftId: isDayOff ? null : shiftId,
              isDayOff: Boolean(isDayOff),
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
  return res.status(200).json(new ApiResponse(200, { assignedCount: operations.length }, 'Roster assigned successfully.'));
});

export const overrideRosterDay = asyncHandler(async (req, res) => {
  validateRosterAccess(req);
  const companyId = req.companyId;
  const { employeeId, date, shiftId, isDayOff = false, customStartTime = null, customEndTime = null, notes = '' } = req.body;
  parseDate(date, 'date');
  if (!mongoose.Types.ObjectId.isValid(employeeId)) throw new ApiError(400, 'Invalid employee ID.');
  if (!await Employee.exists({ _id: employeeId, companyId })) throw new ApiError(404, 'Employee not found in this company.');
  if (shiftId && !await ShiftTemplate.exists({ _id: shiftId, companyId, isActive: true })) throw new ApiError(404, 'Shift template not found or inactive.');
  validateTime(customStartTime, 'customStartTime');
  validateTime(customEndTime, 'customEndTime');
  const entry = await ShiftRoster.findOneAndUpdate(
    { companyId, employeeId, date },
    { $set: { shiftId: isDayOff ? null : shiftId || null, isDayOff: Boolean(isDayOff), customStartTime: isDayOff ? null : customStartTime, customEndTime: isDayOff ? null : customEndTime, notes, assignedBy: req.user._id } },
    { upsert: true, new: true, runValidators: true }
  );
  return res.status(200).json(new ApiResponse(200, entry, 'Roster day override saved successfully.'));
});

export const copyPreviousWeekRoster = asyncHandler(async (req, res) => {
  validateRosterAccess(req);
  const companyId = req.companyId;
  const { targetStartDate, employeeIds } = req.body;
  const targetStart = parseDate(targetStartDate, 'targetStartDate');
  const targetDates = dateRange(targetStart, new Date(targetStart.getTime() + 6 * 86400000));
  const sourceStart = new Date(targetStart.getTime() - 7 * 86400000);
  const sourceEnd = new Date(targetStart.getTime() - 86400000);
  const query = { companyId, date: { $gte: sourceStart.toISOString().slice(0, 10), $lte: sourceEnd.toISOString().slice(0, 10) } };
  if (employeeIds?.length) query.employeeId = { $in: employeeIds };
  const previous = await ShiftRoster.find(query).lean();
  const operations = previous.map((entry) => {
    const sourceDate = new Date(`${entry.date}T00:00:00.000Z`);
    const offset = Math.round((sourceDate - sourceStart) / 86400000);
    const { _id, createdAt, updatedAt, ...rosterData } = entry;
    return {
      updateOne: {
        filter: { companyId, employeeId: entry.employeeId, date: targetDates[offset] },
        update: { $set: { ...rosterData, date: targetDates[offset], assignedBy: req.user._id } },
        upsert: true,
      },
    };
  });
  if (operations.length) await ShiftRoster.bulkWrite(operations);
  return res.status(200).json(new ApiResponse(200, { copiedCount: operations.length }, 'Previous week roster copied successfully.'));
});
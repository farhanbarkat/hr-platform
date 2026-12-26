import { Department } from '../models/department.model.js';
import { Employee } from '../models/employee.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { ApiError } from '../utils/ApiError.js';
import {
  EXITED_EMPLOYMENT_STATUSES,
  isExitedEmployment,
  parseIsoDate,
  toIsoDate,
} from '../utils/shiftDates.js';

export async function assertActiveCompanyEmployee(companyId, employeeId, label = 'Employee') {
  if (!employeeId) throw new ApiError(400, `${label} is required.`);
  const employee = await Employee.findOne({ _id: employeeId, companyId })
    .select('_id firstName lastName employmentStatus')
    .lean();
  if (!employee) throw new ApiError(404, `${label} was not found in this company.`);
  if (isExitedEmployment(employee.employmentStatus)) {
    throw new ApiError(400, `${label} has left the company and cannot be used on the roster.`);
  }
  return employee;
}

export async function closeShiftDutiesForExit({
  companyId,
  employeeId,
  lastWorkingDate,
  session = null,
} = {}) {
  if (!companyId || !employeeId) return { closedAssignments: 0, clearedIncharge: 0, clearedHeads: 0 };

  const endIso = toIsoDate(lastWorkingDate) || new Date().toISOString().slice(0, 10);
  const endDate = parseIsoDate(endIso, 'lastWorkingDate');

  const assignmentFilter = {
    companyId,
    employeeId,
    status: 'ACTIVE',
  };
  const assignmentUpdate = {
    $set: {
      status: 'COMPLETED',
      endDate,
    },
  };
  const closed = session
    ? await ShiftAssignment.updateMany(assignmentFilter, assignmentUpdate, { session })
    : await ShiftAssignment.updateMany(assignmentFilter, assignmentUpdate);

  const inchargeFilter = {
    companyId,
    inchargeId: employeeId,
    status: 'ACTIVE',
  };
  const inchargeUpdate = { $set: { inchargeId: null } };
  const clearedIncharge = session
    ? await ShiftAssignment.updateMany(inchargeFilter, inchargeUpdate, { session })
    : await ShiftAssignment.updateMany(inchargeFilter, inchargeUpdate);

  const headFilter = { companyId, headOfDepartment: employeeId };
  const headUpdate = { $set: { headOfDepartment: null } };
  const clearedHeads = session
    ? await Department.updateMany(headFilter, headUpdate, { session })
    : await Department.updateMany(headFilter, headUpdate);

  return {
    closedAssignments: closed.modifiedCount || 0,
    clearedIncharge: clearedIncharge.modifiedCount || 0,
    clearedHeads: clearedHeads.modifiedCount || 0,
  };
}

export async function repairExitedShiftDuties(companyId) {
  if (!companyId) return;

  const exited = await Employee.find({
    companyId,
    employmentStatus: { $in: EXITED_EMPLOYMENT_STATUSES },
  }).select('_id lastWorkingDate').lean();
  if (!exited.length) return;

  const exitedIds = exited.map((employee) => employee._id);
  const [staleAssignments, staleIncharge, staleHeads] = await Promise.all([
    ShiftAssignment.exists({ companyId, employeeId: { $in: exitedIds }, status: 'ACTIVE' }),
    ShiftAssignment.exists({ companyId, inchargeId: { $in: exitedIds }, status: 'ACTIVE' }),
    Department.exists({ companyId, headOfDepartment: { $in: exitedIds } }),
  ]);
  if (!staleAssignments && !staleIncharge && !staleHeads) return;

  for (const employee of exited) {
    await closeShiftDutiesForExit({
      companyId,
      employeeId: employee._id,
      lastWorkingDate: employee.lastWorkingDate,
    });
  }
}

export async function completeExpiredAssignments(companyId, todayIso) {
  if (!companyId || !todayIso) return;
  const today = parseIsoDate(todayIso, 'today');
  await ShiftAssignment.updateMany(
    {
      companyId,
      status: 'ACTIVE',
      endDate: { $ne: null, $lt: today },
    },
    { $set: { status: 'COMPLETED' } }
  );
}

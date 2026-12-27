import { Employee } from '../models/employee.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { isExitedEmployment } from '../utils/shiftDates.js';

/**
 * Team Hub manager becomes the shift incharge for members who do not already
 * have a nominated incharge. An explicit shift incharge is left unchanged.
 */
export async function assignTeamManagerAsShiftIncharge(companyId, managerId, memberIds = []) {
  const ids = [...new Set((memberIds || []).map((id) => String(id?._id || id)).filter(Boolean))]
    .filter((id) => id !== String(managerId));
  if (!companyId || !managerId || !ids.length) return { matched: 0, modified: 0 };

  const manager = await Employee.findOne({ _id: managerId, companyId }).select('employmentStatus').lean();
  if (!manager || isExitedEmployment(manager.employmentStatus)) {
    return { matched: 0, modified: 0 };
  }

  const result = await ShiftAssignment.updateMany(
    {
      companyId,
      employeeId: { $in: ids },
      status: 'ACTIVE',
      $or: [{ inchargeId: null }, { inchargeId: { $exists: false } }],
    },
    { $set: { inchargeId: managerId } }
  );

  return { matched: result.matchedCount || 0, modified: result.modifiedCount || 0 };
}

export async function clearTeamManagerShiftIncharge(companyId, managerId, memberIds = []) {
  const ids = [...new Set((memberIds || []).map((id) => String(id?._id || id)).filter(Boolean))];
  if (!companyId || !managerId || !ids.length) return { modified: 0 };
  const result = await ShiftAssignment.updateMany(
    {
      companyId,
      employeeId: { $in: ids },
      inchargeId: managerId,
      status: 'ACTIVE',
    },
    { $set: { inchargeId: null } }
  );
  return { modified: result.modifiedCount || 0 };
}

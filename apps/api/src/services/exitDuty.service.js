import { Team } from '../models/team.model.js';
import { Employee } from '../models/employee.model.js';
import { ApprovalDelegation } from '../models/approvalDelegation.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { hasLeftWorkforce } from '../utils/workforceVisibility.js';

export async function releaseTeamAndDelegationDuties(companyId, employeeId) {
  if (!companyId || !employeeId) return;

  await Team.updateMany(
    { companyId, members: employeeId },
    { $pull: { members: employeeId } }
  );
  await Team.updateMany(
    { companyId, managerId: employeeId, isActive: true },
    { $set: { isActive: false } }
  );
  await ShiftAssignment.updateMany(
    { companyId, inchargeId: employeeId, status: 'ACTIVE' },
    { $set: { inchargeId: null } }
  );
  await ApprovalDelegation.updateMany(
    {
      companyId,
      status: 'ACTIVE',
      $or: [{ delegatorEmployeeId: employeeId }, { delegateEmployeeId: employeeId }],
    },
    { $set: { status: 'CANCELLED' } }
  );
}

export async function repairExitedTeamDuties(companyId) {
  if (!companyId) return;
  const employees = await Employee.find({ companyId })
    .populate('userId', 'status')
    .select('_id userId employmentStatus')
    .lean();
  const ids = employees.filter(hasLeftWorkforce).map((employee) => employee._id);
  if (!ids.length) return;
  await Team.updateMany(
    { companyId, members: { $in: ids } },
    { $pull: { members: { $in: ids } } }
  );
  await Team.updateMany(
    { companyId, managerId: { $in: ids }, isActive: true },
    { $set: { isActive: false } }
  );
}

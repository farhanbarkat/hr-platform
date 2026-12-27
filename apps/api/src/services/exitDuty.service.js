import { Team } from '../models/team.model.js';
import { ApprovalDelegation } from '../models/approvalDelegation.model.js';
import { ShiftAssignment } from '../models/shiftAssignment.model.js';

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

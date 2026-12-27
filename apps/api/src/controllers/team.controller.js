import mongoose from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { Team } from '../models/team.model.js';
import { TeamDiscussion } from '../models/teamDiscussion.model.js';
import { Employee } from '../models/employee.model.js';
import { Task } from '../models/task.model.js';
import { assignTeamManagerAsShiftIncharge, clearTeamManagerShiftIncharge } from '../services/teamShift.service.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Company } from '../models/company.model.js';
import { companyTodayIso } from '../utils/companyCalendar.js';
import { isHrOrAdmin } from '../services/teamScope.service.js';
import { repairExitedTeamDuties } from '../services/exitDuty.service.js';
import { hasLeftWorkforce } from '../utils/workforceVisibility.js';
import '../models/attendance.model.js';

const TEAM_PERSON_FIELDS = 'firstName lastName email employeeId designation employmentStatus departmentId userId';

const populateTeamPeople = (query) => query
  .populate({
    path: 'managerId',
    select: TEAM_PERSON_FIELDS,
    populate: { path: 'userId', select: 'status' },
  })
  .populate({
    path: 'members',
    select: TEAM_PERSON_FIELDS,
    populate: [
      { path: 'userId', select: 'status' },
      { path: 'departmentId', select: 'name' },
    ],
  });

const visibleTeamMembers = (members = []) => members.filter((member) => member && !hasLeftWorkforce(member));

async function assertActiveSquadPeople(companyId, employeeIds, label) {
  const ids = [...new Set((employeeIds || []).map((id) => String(id?._id || id)).filter(Boolean))];
  if (!ids.length) return;
  if (ids.some((id) => !/^[a-fA-F0-9]{24}$/.test(id))) {
    throw new ApiError(400, `${label} could not be opened. Refresh the page and try again.`);
  }
  const employees = await Employee.find({ companyId, _id: { $in: ids } })
    .populate('userId', 'status')
    .select('_id employmentStatus userId')
    .lean();
  if (employees.length !== ids.length) {
    throw new ApiError(404, `${label} was not found in this company.`);
  }
  if (employees.some((employee) => hasLeftWorkforce(employee))) {
    throw new ApiError(400, 'Squads can only include people who still work here.');
  }
}



/**
 * 0. Get All Teams for Company (Admin/HR/Manager/Member)
 */
export const getTeams = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const user = req.user;
  await repairExitedTeamDuties(companyId);

  const isPrivileged = isHrOrAdmin(user);

  let query = { companyId, isActive: true };

  if (!isPrivileged) {
    const employee = await Employee.findOne({
      companyId,
      $or: [{ userId: user._id }, { _id: user.employeeId || user._id }],
    });

    if (!employee) {
      return res.status(200).json(new ApiResponse(200, [], 'No teams found.'));
    }

    // Manager of team OR member in team
    query.$or = [{ managerId: employee._id }, { members: employee._id }];
  }

  const teams = await populateTeamPeople(Team.find(query)).sort({ createdAt: -1 });
  const visible = teams
    .filter((team) => team.managerId && !hasLeftWorkforce(team.managerId))
    .map((team) => {
      const plain = team.toObject();
      plain.members = visibleTeamMembers(plain.members);
      return plain;
    });

  return res.status(200).json(new ApiResponse(200, visible, 'Teams retrieved successfully.'));
});


/**
 * 1. Create Team (Admin / HR / Manager)
 */
export const createTeam = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { name, department, managerId, members } = req.body;

  if (!name || !managerId) {
    throw new ApiError(400, 'Team name and managerId are required.');
  }

  const existingTeam = await Team.findOne({ companyId, name: name.trim() });
  if (existingTeam) {
    throw new ApiError(409, `Team with name '${name}' already exists.`);
  }

  const memberIds = members && Array.isArray(members) ? members : [];
  await assertActiveSquadPeople(companyId, [managerId], 'Squad lead');
  await assertActiveSquadPeople(companyId, memberIds, 'Squad member');

  const team = await Team.create({
    companyId,
    name: name.trim(),
    department: department || '',
    managerId,
    members: memberIds,
    createdBy: req.user._id,
  });

  await assignTeamManagerAsShiftIncharge(companyId, managerId, memberIds);

  const populatedTeam = await populateTeamPeople(Team.findById(team._id));

  return res.status(201).json(
    new ApiResponse(201, populatedTeam, 'Team created successfully.')
  );
});

/**
 * 2. Post Team Discussion Message (Restricted to Team Members & Manager)
 */
export const postTeamDiscussion = asyncHandler(async (req, res) => {
  const companyId = req.companyId;
  const { teamId } = req.params;
  const { body, attachments } = req.body;

  if (!body || !body.trim()) {
    throw new ApiError(400, 'Discussion body text is required.');
  }

  const team = await Team.findOne({ _id: teamId, companyId, isActive: true });
  if (!team) {
    throw new ApiError(404, 'Team not found.');
  }

  // Resolve current Employee
  const employee = await Employee.findOne({
    companyId,
    $or: [{ userId: req.user._id }, { _id: req.user.employeeId || req.user._id }],
  });

  if (!employee) {
    throw new ApiError(404, 'Employee record not found for this user.');
  }

  const isManager = team.managerId.toString() === employee._id.toString();
  const isMember = team.members.some((m) => m.toString() === employee._id.toString());
  const isPrivileged = isHrOrAdmin(req.user);

  if (!isManager && !isMember && !isPrivileged) {
    throw new ApiError(403, 'Access denied. You are neither a member nor the manager of this team.');
  }

  const message = await TeamDiscussion.create({
    companyId,
    teamId: team._id,
    authorId: employee._id,
    body: body.trim(),
    attachments: attachments || [],
  });

  const populated = await TeamDiscussion.findById(message._id).populate(
    'authorId',
    'firstName lastName email employeeId designation'
  );

  return res.status(201).json(
    new ApiResponse(201, populated, 'Message posted to team discussion.')
  );
});

/**
 * 3. Aggregated Team Dashboard (Single Backend Call)
 * Restricted to Team Members, Manager & HR/Admins
 */
export const getTeamDashboard = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { teamId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(teamId)) {
    throw new ApiError(400, 'This team could not be opened. Refresh the page and try again.');
  }

  await repairExitedTeamDuties(req.companyId);

  const team = await populateTeamPeople(Team.findOne({ _id: teamId, companyId, isActive: true }));

  if (!team) {
    throw new ApiError(404, 'Team not found.');
  }
  team.members = visibleTeamMembers(team.members);
  if (!team.managerId || hasLeftWorkforce(team.managerId)) {
    throw new ApiError(404, 'Team not found.');
  }

  const viewer = await Employee.findOne({
    companyId,
    $or: [{ userId: req.user._id }, { _id: req.user.employeeId || req.user._id }],
  }).select('_id');
  const isManager = viewer && String(team.managerId?._id || team.managerId) === String(viewer._id);
  const isMember = viewer && (team.members || []).some((member) => String(member._id || member) === String(viewer._id));
  if (!isHrOrAdmin(req.user) && !isManager && !isMember) {
    throw new ApiError(403, 'You can open this team dashboard only if you manage or belong to the team.');
  }

  const allTeamMemberIds = [
    ...(team.managerId?._id ? [team.managerId._id] : []),
    ...(team.members || []).map((m) => m._id || m),
  ];

  // 1. Fetch Tasks safely
  let tasks = [];
  try {
    tasks = await Task.find({
      companyId,
      $or: [
        { assignedTo: { $in: allTeamMemberIds } },
        { assigneeId: { $in: allTeamMemberIds } }
      ]
    }).select('title status priority deadline').lean();
  } catch (err) {
    throw new ApiError(500, `Failed to load team tasks: ${err.message}`);
  }

  // 2. Fetch Discussions safely
  let discussions = [];
  try {
    discussions = await TeamDiscussion.find({ teamId: team._id, companyId })
      .populate('authorId', 'firstName lastName email employeeId designation')
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
  } catch (err) {
    throw new ApiError(500, `Failed to load team discussions: ${err.message}`);
  }

  // Task Summary Calculation
  const taskBoardSummary = {
    totalTasks: tasks.length,
    todo: tasks.filter((t) => t.status === 'TODO').length,
    inProgress: tasks.filter((t) => t.status === 'IN_PROGRESS').length,
    completed: tasks.filter((t) => t.status === 'COMPLETED').length,
    tasks,
  };

  const company = await Company.findById(req.companyId).select('defaultTimezone timezone').lean();
  const today = companyTodayIso(company);
  const todayRecords = allTeamMemberIds.length
    ? await AttendanceRecord.find({ companyId: req.companyId, employeeId: { $in: allTeamMemberIds }, date: today })
      .select('employeeId status checkInTime checkOutTime')
      .lean()
    : [];
  const presentToday = todayRecords.filter((record) => record.checkInTime).length;
  const attendanceSnapshot = {
    totalTeamSize: allTeamMemberIds.length,
    presentToday,
    absentToday: Math.max(0, allTeamMemberIds.length - presentToday),
    records: todayRecords,
  };

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        team: {
          _id: team._id,
          name: team.name,
          department: team.department,
          manager: team.managerId,
          members: team.members,
        },
        taskBoardSummary,
        attendanceSnapshot,
        discussions: discussions.reverse(),
      },
      'Team dashboard aggregated successfully.'
    )
  );
});

// Add or Remove members from existing team
export const updateTeamMembers = asyncHandler(async (req, res) => {
  const companyId = new mongoose.Types.ObjectId(req.companyId);
  const { teamId } = req.params;
  const { memberIds } = req.body; // Array of employee ObjectIds

  if (!mongoose.Types.ObjectId.isValid(teamId)) {
    throw new ApiError(400, 'This team could not be opened. Refresh the page and try again.');
  }

  const team = await Team.findOne({ _id: teamId, companyId, isActive: true });
  if (!team) {
    throw new ApiError(404, 'Team not found.');
  }

  const nextMemberIds = Array.isArray(memberIds) ? memberIds : [];
  await assertActiveSquadPeople(companyId, nextMemberIds, 'Squad member');

  const previousMembers = (team.members || []).map((id) => String(id));
  team.members = nextMemberIds;
  await team.save();
  const nextMembers = team.members.map((id) => String(id));
  const removed = previousMembers.filter((id) => !nextMembers.includes(id));
  if (removed.length) {
    await clearTeamManagerShiftIncharge(companyId, team.managerId, removed);
  }
  await assignTeamManagerAsShiftIncharge(companyId, team.managerId, team.members);

  const updatedTeam = await populateTeamPeople(Team.findOne({ _id: teamId, companyId }));
  if (updatedTeam) updatedTeam.members = visibleTeamMembers(updatedTeam.members);

  return res.status(200).json(
    new ApiResponse(200, updatedTeam, 'Team roster updated successfully.')
  );
});
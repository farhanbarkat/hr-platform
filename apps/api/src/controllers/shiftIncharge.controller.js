import { ShiftAssignment } from '../models/shiftAssignment.model.js';
import { AttendanceRecord } from '../models/attendance.model.js';
import { Employee } from '../models/employee.model.js';
import { LeaveRequest } from '../models/leaveRequest.model.js';
import { Company } from '../models/company.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { companyTodayIso, isoToUtcDate } from '../utils/companyCalendar.js';
import { resolveEmployeeScheduleForDate } from '../utils/shiftResolver.js';
import { calculateCheckIn } from '../services/attendanceCalculations.js';
import { configForSchedule } from '../services/attendanceScheduleConfig.js';
import { ACTIVE_EMPLOYMENT_STATUSES, parseIsoDate } from '../utils/shiftDates.js';
import { hasLeftWorkforce } from '../utils/workforceVisibility.js';
import { completeExpiredAssignments, repairExitedShiftDuties } from '../services/shiftLifecycle.service.js';

/**
 * 1. Get Real-Time Live Shift Monitoring Dashboard for Incharge
 * GET /api/v1/shift-incharge/dashboard
 */
export const getInchargeShiftDashboard = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const company = await Company.findById(companyId).select('defaultTimezone timezone settings').lean();
  const todayIso = companyTodayIso(company);
  const today = isoToUtcDate(todayIso);
  const endOfToday = new Date(`${todayIso}T23:59:59.999Z`);

  await repairExitedShiftDuties(companyId);
  await completeExpiredAssignments(companyId, todayIso);

  const role = req.user?.role?.toUpperCase();
  const isAdminOrHr = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'ADMIN', 'HR', 'HR_MANAGER'].includes(role);

  const assignmentQuery = {
    companyId,
    status: 'ACTIVE',
    startDate: { $lte: parseIsoDate(todayIso) },
    $or: [{ endDate: null }, { endDate: { $gte: today } }],
  };

  if (isAdminOrHr) {
    if (req.query.inchargeId && req.query.inchargeId !== 'ALL') {
      assignmentQuery.inchargeId = req.query.inchargeId;
    }
  } else {
    const employee = await Employee.findOne({
      $or: [{ userId: req.user._id }, { email: req.user.email }],
      companyId,
    });

    if (!employee) {
      throw new ApiError(404, 'Your employee profile was not found. Ask HR to link your login to an employee record.');
    }

    assignmentQuery.inchargeId = employee._id;
  }

  const assignments = await ShiftAssignment.find(assignmentQuery)
    .populate('shiftTemplateId', 'name startTime endTime gracePeriodOverride isNightShift')
    .populate({
      path: 'employeeId',
      select: 'firstName lastName email designation departmentId employeeCode avatar employmentStatus userId',
      populate: { path: 'userId', select: 'status' },
    })
    .populate('inchargeId', 'firstName lastName employeeId designation employmentStatus')
    .lean();

  const activeAssignments = assignments.filter((assignment) => (
    assignment.employeeId
    && ACTIVE_EMPLOYMENT_STATUSES.includes(String(assignment.employeeId.employmentStatus || '').toUpperCase())
    && !hasLeftWorkforce(assignment.employeeId)
  ));

  if (!activeAssignments.length) {
    return res.status(200).json(
      new ApiResponse(
        200,
        {
          shiftSummary: {
            totalAssigned: 0,
            presentCount: 0,
            lateCount: 0,
            absentCount: 0,
            onLeaveCount: 0,
          },
          roster: [],
          incharges: [],
        },
        'No active employees found under shift supervision for today.'
      )
    );
  }

  const assignedEmployeeIds = activeAssignments.map((assignment) => assignment.employeeId._id);

  const [attendanceLogs, activeLeaves] = await Promise.all([
    AttendanceRecord.find({
      companyId,
      employeeId: { $in: assignedEmployeeIds },
      date: todayIso,
    }).lean(),

    LeaveRequest.find({
      companyId,
      employeeId: { $in: assignedEmployeeIds },
      status: 'APPROVED',
      startDate: { $lte: endOfToday },
      endDate: { $gte: today },
    }).lean(),
  ]);

  const attendanceMap = new Map(
    attendanceLogs.map((log) => [log.employeeId.toString(), log])
  );
  const leaveMap = new Map(
    activeLeaves.map((leave) => [leave.employeeId.toString(), leave])
  );

  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let onLeaveCount = 0;

  const now = new Date();

  const roster = [];
  for (const item of activeAssignments) {
    const emp = item.employeeId;
    const schedule = await resolveEmployeeScheduleForDate(emp._id, todayIso, companyId);
    const shift = {
      _id: schedule?.shiftId || item.shiftTemplateId?._id,
      name: schedule?.shiftName || item.shiftTemplateId?.name || 'General Shift',
      startTime: schedule?.startTime || item.shiftTemplateId?.startTime || '09:00',
      endTime: schedule?.endTime || item.shiftTemplateId?.endTime || '18:00',
      gracePeriodOverride: schedule?.graceMinutes ?? item.shiftTemplateId?.gracePeriodOverride ?? company?.settings?.attendance?.gracePeriodMinutes ?? 15,
    };
    const empIdStr = emp?._id?.toString();

    const attendanceRecord = attendanceMap.get(empIdStr);
    const leaveRecord = leaveMap.get(empIdStr);

    let status = 'NOT_CHECKED_IN';
    let checkInTime = attendanceRecord?.clockIn || attendanceRecord?.checkInTime || null;
    let checkOutTime = attendanceRecord?.clockOut || attendanceRecord?.checkOutTime || null;

    if (schedule?.isDayOff) {
      status = 'WEEKLY_OFF';
    } else if (leaveRecord) {
      status = 'ON_LEAVE';
      onLeaveCount++;
    } else if (attendanceRecord?.status === 'PRESENT' || checkInTime) {
      const shiftConfig = configForSchedule(company, {
        ...schedule,
        startTime: shift.startTime,
        endTime: shift.endTime,
        graceMinutes: shift.gracePeriodOverride,
      });
      const checkInEval = calculateCheckIn({ checkInTime, config: shiftConfig });
      const arrivedLate = checkInEval.isLate || attendanceRecord?.status === 'LATE' || Number(attendanceRecord?.lateMinutes) > 0;
      if (arrivedLate) lateCount++;
      if (checkOutTime) {
        status = 'CHECKED_OUT';
      } else if (arrivedLate) {
        status = 'LATE';
        presentCount++;
      } else {
        status = 'CHECKED_IN';
        presentCount++;
      }
    } else {
      const shiftConfig = configForSchedule(company, {
        ...schedule,
        startTime: shift.startTime,
        endTime: shift.endTime,
        graceMinutes: shift.gracePeriodOverride,
      });
      const lateEval = calculateCheckIn({ checkInTime: now, config: shiftConfig });

      if (lateEval.isLate) {
        status = 'ABSENT';
        absentCount++;
      } else {
        status = 'EXPECTED';
      }
    }

    roster.push({
      assignmentId: item._id,
      incharge: item.inchargeId ? {
        _id: item.inchargeId._id,
        name: `${item.inchargeId.firstName || ''} ${item.inchargeId.lastName || ''}`.trim() || 'Incharge',
        designation: item.inchargeId.designation || 'Supervisor',
      } : null,
      employee: {
        _id: emp?._id,
        name: `${emp?.firstName || ''} ${emp?.lastName || ''}`.trim() || 'Worker',
        employeeCode: emp?.employeeCode || emp?.employeeId || 'EMP',
        designation: emp?.designation || 'Staff',
        email: emp?.email,
      },
      shift: {
        _id: shift?._id,
        name: shift?.name || 'General Shift',
        startTime: shift?.startTime || '09:00',
        endTime: shift?.endTime || '18:00',
        gracePeriod: shift?.gracePeriodOverride ?? 15,
      },
      attendance: {
        status,
        checkInTime,
        checkOutTime,
        durationMinutes: attendanceRecord?.totalWorkMinutes || 0,
      },
    });
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        shiftSummary: {
          totalAssigned: roster.length,
          presentCount,
          lateCount,
          absentCount,
          onLeaveCount,
        },
        roster,
        incharges: [...new Map(
          roster
            .filter((row) => row.incharge?._id)
            .map((row) => [String(row.incharge._id), row.incharge])
        ).values()],
      },
      'Shift incharge monitoring dashboard data retrieved successfully.'
    )
  );
});

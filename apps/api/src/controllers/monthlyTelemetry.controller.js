import mongoose from 'mongoose';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { excludeCompanyOwners } from '../utils/workforceScope.js';
import { todayDateKey } from '../utils/attendanceReportWindow.js';
import { Company } from '../models/company.model.js';
import { companyTimeZone } from '../utils/companyCalendar.js';
import { holidaySetForRange } from '../services/attendanceDisplay.service.js';
import { loadMonthlyTelemetryReports, monthBounds } from '../services/monthlyTelemetry.service.js';

const activeStatuses = ['ACTIVE', 'PROBATION', 'ON_LEAVE'];

const getScope = (req) => {
  const role = String(req.user?.role || '').toUpperCase();
  if (role === 'MANAGER') {
    return {
      $or: [
        { reportingManagerId: req.user.employeeId },
        { managerId: req.user.employeeId },
      ],
    };
  }
  if (role === 'EMPLOYEE') return { _id: req.user.employeeId };
  return {};
};

export const getMonthlyTelemetry = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user?.companyId;
  const month = Number(req.query.month);
  const year = Number(req.query.year);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !/^\d{4}$/.test(String(req.query.year))) {
    throw new ApiError(400, 'month (1-12) and year (YYYY) are required.');
  }
  if (!mongoose.Types.ObjectId.isValid(companyId)) throw new ApiError(400, 'Company context is missing.');

  const bounds = monthBounds(month, year);
  const company = await Company.findById(companyId).select('settings defaultTimezone timezone').lean();
  const todayKey = todayDateKey(new Date(), companyTimeZone(company));
  const holidays = await holidaySetForRange(company, bounds.startDate, bounds.endDate);
  const scope = getScope(req);
  if (req.user?.role === 'MANAGER' && !req.user?.employeeId) {
    throw new ApiError(403, 'Manager account is not linked to an employee profile.');
  }
  if (req.user?.role === 'EMPLOYEE' && !scope._id) {
    throw new ApiError(403, 'Employee account is not linked to an employee profile.');
  }

  const employeeFilter = {
    companyId,
    employmentStatus: { $in: activeStatuses },
    ...scope,
  };
  if (req.query.departmentId) {
    if (!mongoose.Types.ObjectId.isValid(req.query.departmentId)) throw new ApiError(400, 'Choose a department from the list.');
    employeeFilter.departmentId = req.query.departmentId;
  }
  if (req.query.employeeId) {
    if (!mongoose.Types.ObjectId.isValid(req.query.employeeId)) throw new ApiError(400, 'Choose an employee from the list.');
    employeeFilter._id = req.query.employeeId;
  }

  await excludeCompanyOwners(employeeFilter, companyId);
  const employees = await Employee.find(employeeFilter)
    .select('firstName lastName employeeId designation departmentId shiftId dateOfJoining joiningDate lastWorkingDate')
    .populate('departmentId', 'name')
    .sort({ firstName: 1, lastName: 1 })
    .lean();
  if (req.query.employeeId && !employees.length) throw new ApiError(404, 'Employee not found or outside your reporting scope.');

  const includeDetails = Boolean(req.query.employeeId);
  const reports = await loadMonthlyTelemetryReports({
    companyId,
    employees,
    bounds,
    todayKey,
    holidays,
    includeDetails,
    timezone: companyTimeZone(company),
  });

  if (req.query.employeeId) {
    const report = reports[0];
    return res.status(200).json(new ApiResponse(200, {
      mode: 'SPECIFIC',
      month,
      year,
      employee: report.employee,
      kpis: report.metrics,
      dailyTimeline: report.dailyTimeline,
      leaves: report.leaves,
      tasks: report.tasks,
      financials: { loanRepayments: report.repayments, expenseClaims: report.claims },
    }, 'Monthly employee telemetry retrieved successfully.'));
  }

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || reports.length || 1));
  const summaryList = reports.map((report) => ({ ...report.employee, ...report.metrics }));
  const paged = req.query.page || req.query.limit
    ? summaryList.slice((page - 1) * limit, page * limit)
    : summaryList;

  return res.status(200).json(new ApiResponse(200, {
    mode: 'ALL',
    month,
    year,
    totalEmployees: reports.length,
    page,
    limit: req.query.page || req.query.limit ? limit : reports.length,
    summaryList: paged,
    employees: summaryList.map((item) => ({
      _id: item._id,
      employeeId: item.employeeId,
      name: item.name,
      departmentId: item.departmentId,
      department: item.department,
    })),
  }, 'Monthly workforce telemetry retrieved successfully.'));
});

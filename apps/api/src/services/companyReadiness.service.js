import { Employee } from '../models/employee.model.js';
import { LeaveType } from '../models/leaveType.model.js';
import { SalaryStructure } from '../models/salaryStructure.model.js';
import { ShiftTemplate } from '../models/shiftTemplate.model.js';
import { TaxSlab } from '../models/taxSlab.model.js';
import { Company } from '../models/company.model.js';
import {
  PAYROLL_SKIP_LABELS,
  payrollEligibility,
  payrollSkipReason,
} from '../utils/payrollCalculator.js';
import { requiresVariableInput, resolvePayrollSalary } from '../utils/payrollSalaryType.js';
import { VariablePayrollInput } from '../models/variablePayrollInput.model.js';
import { payrollAbsenceSettings } from './payrollCompanyConfig.service.js';
import { companyTodayDate, companyTodayIso, monthEndIso, payrollPeriodStatus } from '../utils/companyCalendar.js';

/**
 * Payroll readiness for the month that contains `periodEnd`. Uses the same
 * employee selection as the payroll run: everyone employed for at least one
 * day of the month, including people who resigned/were terminated in it.
 */
export async function getCompanyReadiness(companyId, periodEnd = new Date()) {
  const end = new Date(periodEnd);
  const year = end.getUTCFullYear();
  const month = end.getUTCMonth() + 1;
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));

  const [company, leaveTypes, taxSlabs, shift, candidates] = await Promise.all([
    Company.findById(companyId).lean(),
    LeaveType.countDocuments({ companyId, isActive: true }),
    TaxSlab.countDocuments({ companyId, isActive: true }),
    ShiftTemplate.countDocuments({ companyId, isActive: true }),
    Employee.find({
      companyId,
      $and: [
        { $or: [{ dateOfJoining: { $lte: monthEnd } }, { dateOfJoining: null }] },
        { $or: [{ lastWorkingDate: { $gte: monthStart } }, { lastWorkingDate: null }] },
      ],
    })
      .select('_id userId firstName lastName dateOfJoining joiningDate lastWorkingDate employmentStatus basicSalary salaryStructure excludeFromPayroll finalSettlementPayslipId finalSettlementPeriod paymentMethod bankDetails bankChangeRequest')
      .populate('userId', 'role')
      .lean(),
  ]);

  const todayIso = companyTodayIso(company);
  const asOfDate = companyTodayDate(company);
  const periodStatus = payrollPeriodStatus(year, month, todayIso);
  const employees = candidates.filter((employee) => payrollEligibility(employee, year, month, asOfDate).eligible);

  const settings = company?.settings || {};
  const structures = await SalaryStructure.find({
    companyId,
    effectiveFrom: { $lte: monthEnd },
  })
    .sort({ effectiveFrom: -1 })
    .select('employeeId effectiveFrom basicPay allowances salaryTypeId')
    .populate('salaryTypeId')
    .lean();
  const structureByEmployee = new Map();
  for (const structure of structures) {
    if (!structureByEmployee.has(String(structure.employeeId))) structureByEmployee.set(String(structure.employeeId), structure);
  }

  const missingSalary = [];
  const missingVariableInput = [];
  const missingJoiningDate = [];
  const missingBankDetails = [];
  const pendingBankChanges = [];
  const skipped = [];
  let usingCompanyDefault = 0;
  const variableInputs = await VariablePayrollInput.find({ companyId, month, year }).select('employeeId').lean();
  const employeesWithVariableInput = new Set(variableInputs.map((row) => String(row.employeeId)));
  for (const employee of employees) {
    const name = `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || String(employee._id);
    const salary = resolvePayrollSalary({
      structure: structureByEmployee.get(String(employee._id)),
      employee,
      company,
    });
    const skipReason = payrollSkipReason({ employee, salary, year, month });
    if (skipReason) {
      // Not on this payroll, so missing salary / joining date cannot block it.
      skipped.push({ employeeId: employee._id, employeeName: name, reason: PAYROLL_SKIP_LABELS[skipReason] });
      continue;
    }
    if (!salary) missingSalary.push({ employeeId: employee._id, employeeName: name });
    else if (salary.source === 'COMPANY_DEFAULT') usingCompanyDefault += 1;
    if (salary && requiresVariableInput(salary.payMode) && !employeesWithVariableInput.has(String(employee._id))) {
      missingVariableInput.push({
        employeeId: employee._id,
        employeeName: name,
        reason: salary.payMode === 'PER_UNIT'
          ? `Record ${salary.unitLabel || 'units'} worked for this month.`
          : `Record the ${salary.metricSource || 'performance'} figure for this month.`,
      });
    }
    if (!employee.dateOfJoining) {
      missingJoiningDate.push({ employeeId: employee._id, employeeName: name });
    }
    const method = String(employee.paymentMethod || 'BANK').toUpperCase();
    if (method !== 'CASH') {
      const bank = employee.bankDetails || {};
      const hasAccount = Boolean(String(bank.accountNumber || '').trim() || String(bank.iban || '').trim());
      const hasTitle = Boolean(String(bank.accountTitle || '').trim());
      const hasBankName = Boolean(String(bank.bankName || '').trim());
      if (!hasBankName || !hasTitle || !hasAccount) {
        missingBankDetails.push({
          employeeId: employee._id,
          employeeName: name,
          reason: 'Bank name, account title, and account number/IBAN are required for Bank/Cheque payees.',
        });
      }
    }
    if (employee.bankChangeRequest?.status === 'PENDING') {
      pendingBankChanges.push({
        employeeId: employee._id,
        employeeName: name,
        reason: 'Bank detail change is waiting for HR approval.',
      });
    }
  }

  const salaryItem = missingSalary.length
    ? {
      key: 'salaryStructures',
      label: 'Active employees have no effective salary structures',
      hint: 'Add a salary structure for each of them, or set a company default basic salary in Company Setup → Salary.',
      status: 'blocking',
      missing: missingSalary,
    }
    : {
      key: 'salaryStructures',
      label: usingCompanyDefault
        ? `All active employees have a salary (${usingCompanyDefault} using the company default)`
        : 'All active employees have effective salary structures',
      status: usingCompanyDefault ? 'warning' : 'ok',
      missing: [],
    };

  const items = [
    { key: 'settings', label: 'Company payroll settings', status: settings.workingDaysPerMonth > 0 && settings.workingHoursPerDay > 0 ? 'ok' : 'blocking' },
    {
      key: 'officeLocation',
      label: company?.worksiteLocation?.latitude != null && company?.worksiteLocation?.longitude != null
        && Number.isFinite(Number(company.worksiteLocation.latitude)) && Number.isFinite(Number(company.worksiteLocation.longitude))
        ? 'Main office map location is set'
        : 'Main office map location is missing',
      hint: 'GPS attendance needs the office pin. Set it in Company Settings → Location.',
      status: company?.worksiteLocation?.latitude != null && company?.worksiteLocation?.longitude != null
        && Number.isFinite(Number(company.worksiteLocation.latitude)) && Number.isFinite(Number(company.worksiteLocation.longitude)) ? 'ok' : 'warning',
      missing: [],
    },
    { key: 'leaveTypes', label: 'Active leave types', status: leaveTypes > 0 ? 'ok' : 'warning' },
    { key: 'taxSlabs', label: 'Active tax slabs', status: taxSlabs > 0 ? 'ok' : 'warning' },
    { key: 'defaultShift', label: 'Default shift', status: shift > 0 ? 'ok' : 'blocking' },
    salaryItem,
    {
      key: 'variablePayrollInput',
      label: missingVariableInput.length
        ? 'Per-unit or performance employees are missing this month\'s units or metric'
        : 'Variable salary inputs are recorded for this month',
      hint: 'Enter units or the performance figure on the payroll page before calculating.',
      status: missingVariableInput.length ? 'blocking' : 'ok',
      missing: missingVariableInput,
    },
    {
      key: 'payrollExclusions',
      label: skipped.length
        ? `${skipped.length} not paid through this payroll (excluded, final settlement already paid, or Company Admin without a salary)`
        : 'No one is excluded from payroll',
      status: 'ok',
      missing: skipped,
    },
    {
      key: 'dateOfJoining',
      label: missingJoiningDate.length ? 'Active employees have no joining date' : 'All active employees have joining dates',
      status: missingJoiningDate.length ? 'blocking' : 'ok',
      missing: missingJoiningDate,
    },
    {
      key: 'bankDetails',
      label: missingBankDetails.length
        ? `${missingBankDetails.length} Bank/Cheque employee(s) missing bank details`
        : 'Bank/Cheque employees have bank details (Cash exempt)',
      status: missingBankDetails.length ? 'warning' : 'ok',
      missing: missingBankDetails,
    },
    {
      key: 'absenceDeduction',
      label: (() => {
        const absence = payrollAbsenceSettings(settings);
        if (!absence.deductAbsentDays) return 'Absence deduction is turned off. Absent days will not reduce pay.';
        if (absence.missingAttendancePolicy === 'warn') {
          return 'Recorded absences reduce pay. Missing punches are counted and shown as a warning.';
        }
        return 'Recorded absences and missing punches reduce pay';
      })(),
      status: payrollAbsenceSettings(settings).deductAbsentDays ? 'ok' : 'warning',
      missing: [],
    },
    {
      key: 'pendingBankChanges',
      label: pendingBankChanges.length
        ? `${pendingBankChanges.length} bank change request(s) pending HR approval`
        : 'No pending bank change requests',
      status: pendingBankChanges.length ? 'warning' : 'ok',
      missing: pendingBankChanges,
    },
  ];

  if (periodStatus === 'FUTURE') {
    items.unshift({
      key: 'payrollPeriod',
      label: 'This payroll month has not started yet',
      hint: 'Calculate payroll only for the current month or a month that has already started.',
      status: 'blocking',
      missing: [],
    });
  }

  return {
    ready: !items.some((item) => item.status === 'blocking'),
    items,
    periodEnd,
    payrollWindow: {
      today: todayIso,
      periodStatus,
      monthEnd: monthEndIso(year, month),
      canApprove: periodStatus === 'CLOSED',
    },
  };
}

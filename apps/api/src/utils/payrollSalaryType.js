import { resolveEffectiveSalary } from './payrollCalculator.js';

const roundMoney = (value) => parseFloat(Number(value || 0).toFixed(2));

const moneyOf = (value) => {
  const n = Number(value?.toString?.() ?? value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function salaryTypeFromStructure(structure) {
  const type = structure?.salaryTypeId;
  if (!type || typeof type !== 'object' || !type.type) return { type: 'FIXED' };
  return type;
}

export function structureAllowances(structure) {
  return roundMoney((structure?.allowances || []).reduce((sum, allowance) => sum + moneyOf(allowance?.amount), 0));
}

/**
 * Salary payroll should use, including PER_UNIT and PERFORMANCE_BASED types.
 * A populated salaryTypeId on the structure is required for variable types.
 */
export function resolvePayrollSalary({ structure, employee, company }) {
  const salaryType = salaryTypeFromStructure(structure);
  const allowances = structure ? structureAllowances(structure) : 0;

  if (salaryType.type === 'PER_UNIT') {
    const ratePerUnit = moneyOf(salaryType.perUnitConfig?.ratePerUnit);
    if (ratePerUnit > 0) {
      return {
        source: 'SALARY_STRUCTURE',
        basicSalary: 0,
        allowances,
        payMode: 'PER_UNIT',
        ratePerUnit,
        unitLabel: salaryType.perUnitConfig?.unitLabel || 'unit',
        salaryTypeName: salaryType.name || 'Per unit',
      };
    }
  }

  if (salaryType.type === 'PERFORMANCE_BASED') {
    const basePay = moneyOf(salaryType.performanceConfig?.basePay) || moneyOf(structure?.basicPay);
    if (basePay > 0 || allowances > 0) {
      return {
        source: 'SALARY_STRUCTURE',
        basicSalary: basePay,
        allowances,
        payMode: 'PERFORMANCE_BASED',
        bonusPercent: moneyOf(salaryType.performanceConfig?.bonusPercent),
        metricSource: salaryType.performanceConfig?.metricSource || 'sales',
        salaryTypeName: salaryType.name || 'Performance',
      };
    }
  }

  const resolved = resolveEffectiveSalary({ structure, employee, company });
  return resolved ? { ...resolved, payMode: 'FIXED' } : null;
}

export function requiresVariableInput(payMode) {
  return payMode === 'PER_UNIT' || payMode === 'PERFORMANCE_BASED';
}

/** Performance pay uses the type base. Per-unit history still needs a positive basic so day segments exist. */
export function structuresForPayroll(structures = []) {
  return structures.map((structure) => {
    const salary = resolvePayrollSalary({ structure, employee: {}, company: {} });
    if (salary?.payMode === 'PERFORMANCE_BASED') {
      return { ...structure, basicPay: salary.basicSalary };
    }
    if (salary?.payMode === 'PER_UNIT' && !(moneyOf(structure.basicPay) > 0)) {
      return { ...structure, basicPay: 1 };
    }
    return structure;
  });
}

function allowanceShare(allowances, payableDays, totalBasisDays) {
  if (!(totalBasisDays > 0)) return roundMoney(allowances);
  if (payableDays >= totalBasisDays) return roundMoney(allowances);
  return roundMoney((allowances * payableDays) / totalBasisDays);
}

/**
 * Replace fixed monthly gross with the salary-type result.
 * PER_UNIT pays recorded units and does not deduct calendar absences again.
 * PERFORMANCE_BASED keeps the prorated base and adds the month incentive.
 */
export function applyVariableSalaryPay({ calculation, salary, variableInput, loanEmi = 0 }) {
  if (!salary || !requiresVariableInput(salary.payMode)) {
    return { calculation, salaryTrace: null, earnedBasic: null, earnedAllowances: null };
  }
  if (!variableInput) {
    const error = new Error(
      salary.payMode === 'PER_UNIT'
        ? 'Record units worked for this month before payroll can be calculated.'
        : 'Record the performance metric for this month before payroll can be calculated.'
    );
    error.code = 'MISSING_VARIABLE_INPUT';
    throw error;
  }

  const payableDays = Number(calculation.payableDays) || 0;
  const totalBasisDays = Number(calculation.totalBasisDays) || 0;
  const allowances = allowanceShare(salary.allowances, payableDays, totalBasisDays);
  const requestedLoan = Math.max(0, Number(loanEmi) || 0);

  if (salary.payMode === 'PER_UNIT') {
    const unitsWorked = moneyOf(variableInput.unitsWorked);
    const unitPay = roundMoney(unitsWorked * salary.ratePerUnit);
    const earnedGrossPay = roundMoney(unitPay + allowances);
    const unpaidLeaveDeduction = 0;
    const loanEmiDeduction = roundMoney(Math.min(requestedLoan, earnedGrossPay));
    return {
      calculation: {
        ...calculation,
        earnedGrossPay,
        monthlyGrossSalary: earnedGrossPay,
        perDayRate: payableDays > 0 ? roundMoney(earnedGrossPay / payableDays) : 0,
        unpaidLeaveDeduction,
        unpaidLeaveLines: [],
        unpaidDays: 0,
        loanEmiDeduction,
        netPay: roundMoney(Math.max(0, earnedGrossPay - loanEmiDeduction)),
      },
      earnedBasic: unitPay,
      earnedAllowances: allowances,
      salaryTrace: {
        step: 'salaryType',
        typeUsed: 'PER_UNIT',
        salaryTypeName: salary.salaryTypeName,
        unitsWorked,
        ratePerUnit: salary.ratePerUnit,
        unitLabel: salary.unitLabel,
        unitPay,
        allowances,
        formula: `${unitsWorked} ${salary.unitLabel} × ${salary.ratePerUnit} + allowances`,
        result: earnedGrossPay,
      },
    };
  }

  const metricValue = moneyOf(variableInput.metricValue);
  const incentive = roundMoney((metricValue * salary.bonusPercent) / 100);
  const earnedGrossPay = roundMoney(Number(calculation.earnedGrossPay || 0) + incentive);
  const unpaidLeaveDeduction = Number(calculation.unpaidLeaveDeduction || 0);
  const loanEmiDeduction = roundMoney(Math.min(requestedLoan, Math.max(0, earnedGrossPay - unpaidLeaveDeduction)));
  return {
    calculation: {
      ...calculation,
      earnedGrossPay,
      monthlyGrossSalary: roundMoney(Number(calculation.monthlyGrossSalary || 0) + incentive),
      loanEmiDeduction,
    },
    earnedBasic: null,
    earnedAllowances: null,
    salaryTrace: {
      step: 'salaryType',
      typeUsed: 'PERFORMANCE_BASED',
      salaryTypeName: salary.salaryTypeName,
      metricSource: salary.metricSource,
      metricValue,
      bonusPercent: salary.bonusPercent,
      incentive,
      formula: `prorated base and allowances + (${metricValue} ${salary.metricSource} × ${salary.bonusPercent}%)`,
      result: earnedGrossPay,
    },
  };
}

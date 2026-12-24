import { calculateProgressiveTax } from '../services/taxCalculation.service.js';

const roundMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
const moneyOf = (value) => {
  const n = Number(value?.toString?.() ?? value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export function taxableMonthlySalary(structure, salary) {
  const basic = moneyOf(salary?.basicSalary ?? structure?.basicPay);
  if (Array.isArray(structure?.allowances) && structure.allowances.length) {
    const taxable = structure.allowances
      .filter((allowance) => allowance?.isTaxable !== false)
      .reduce((sum, allowance) => sum + moneyOf(allowance?.amount), 0);
    return roundMoney(basic + taxable);
  }
  return roundMoney(basic + moneyOf(salary?.allowances));
}

export function prorateMonthlyTax(monthlyTax, payableDays, totalBasisDays) {
  const tax = Math.max(0, moneyOf(monthlyTax));
  if (!(totalBasisDays > 0)) return roundMoney(tax);
  const days = Math.min(Math.max(0, moneyOf(payableDays)), totalBasisDays);
  return roundMoney((tax * days) / totalBasisDays);
}

/**
 * Monthly tax is computed on the contractual taxable salary, then prorated by
 * payable days. Variable unit pay is taxed on the earned amount instead.
 */
export async function calculatePayrollTax({
  companyId,
  structure,
  salary,
  calculation,
  earnedTaxableIncome,
}) {
  if (salary?.payMode === 'PER_UNIT') {
    const taxResult = await calculateProgressiveTax(companyId, Math.max(0, earnedTaxableIncome || 0), { seedIfMissing: false });
    return {
      taxableIncome: Math.max(0, roundMoney(earnedTaxableIncome || 0)),
      monthlyTax: roundMoney(taxResult.monthlyTax || 0),
      taxAmount: roundMoney(taxResult.monthlyTax || 0),
      taxResult,
    };
  }

  const segments = calculation?.salarySegments || [];
  const totalBasisDays = calculation?.totalBasisDays || 0;
  if (segments.length > 1 && totalBasisDays > 0) {
    let taxAmount = 0;
    let taxableIncome = 0;
    let taxResult = null;
    for (const segment of segments) {
      const monthlyTaxable = taxableMonthlySalary(
        { basicPay: segment.basicSalary, allowances: segment.allowances ?? structure?.allowances },
        { basicSalary: segment.basicSalary, allowances: segment.allowances ?? structure?.allowances }
      );
      taxResult = await calculateProgressiveTax(companyId, monthlyTaxable, { seedIfMissing: false });
      taxAmount = roundMoney(taxAmount + prorateMonthlyTax(taxResult.monthlyTax || 0, segment.days, totalBasisDays));
      taxableIncome = roundMoney(taxableIncome + prorateMonthlyTax(monthlyTaxable, segment.days, totalBasisDays));
    }
    return { taxableIncome, monthlyTax: taxAmount, taxAmount, taxResult };
  }

  const taxableIncome = taxableMonthlySalary(structure, salary);
  const taxResult = await calculateProgressiveTax(companyId, taxableIncome, { seedIfMissing: false });
  const taxAmount = prorateMonthlyTax(taxResult.monthlyTax || 0, calculation?.payableDays, totalBasisDays || calculation?.payableDays);
  return {
    taxableIncome,
    monthlyTax: roundMoney(taxResult.monthlyTax || 0),
    taxAmount,
    taxResult,
  };
}

import { useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { firstAmount, formatAmount, parseAmount } from '../../lib/money.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { brandSrc } from '../../lib/brandSrc.js';

export default function PayslipViewerModal({ slip, onClose, onAdjustmentTriggered }) {
  const { user } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const companyName = user?.company?.name || user?.companyName || 'Company';
  const companyLogo = brandSrc(user?.company?.logo || '', user?.companyId || user?.company?._id);

  if (!slip) return null;

  const emp = slip.employeeId;
  const earnings = slip.earnings || {};
  const deductions = slip.deductions || {};

  // parseAmount handles numbers, strings and { $numberDecimal } so nothing renders NaN.
  const basicSalary = firstAmount(earnings.basicSalary, slip.basicSalary);
  const allowances = parseAmount(earnings.allowances);
  const overtimePay = parseAmount(earnings.overtimePay);
  const expenseReimbursement = parseAmount(slip.expenseReimbursement);
  const grossPay = firstAmount(slip.grossPay, earnings.grossPay, earnings.totalEarnings) ||
    basicSalary + allowances + overtimePay + expenseReimbursement;
  const monthlyGross = firstAmount(
    slip.monthlyGrossSalary,
    slip.calculation?.monthlyGrossSalary,
    earnings.monthlyGrossSalary
  ) || (basicSalary + allowances);

  const lateDeduction = firstAmount(deductions.lateDeductions, deductions.attendanceDeduction, slip.attendanceDeduction);
  const absenceDeduction = parseAmount(deductions.absenceDeductions);
  const unpaidLeaveDeduction = firstAmount(deductions.unpaidLeaveDeductions, deductions.unpaidLeaveDeduction, slip.unpaidLeavesDeduction);
  const loanEmi = firstAmount(slip.recoveredLoanAndAdvance, deductions.loanEmiPlaceholder, deductions.loanEmi);
  const tax = firstAmount(deductions.taxPlaceholder, deductions.tax);
  const arrearsPay = parseAmount(slip.arrearsPay);
  const unrecovered = parseAmount(slip.unrecoveredDeductions);
  const deferredAmount = parseAmount(slip.deferredAmount);
  const totalDeductions = firstAmount(slip.totalDeductions, deductions.totalDeductions) ||
    lateDeduction + absenceDeduction + unpaidLeaveDeduction + loanEmi + tax;
  const employedDays = slip.payableDays ?? 0;
  const monthDays = slip.totalBasisDays || 0;
  const presentDays = slip.attendanceSummary?.presentDays ?? 0;
  const absentDays = slip.attendanceSummary?.absentDays ?? 0;
  const unpaidLeaveDays = slip.attendanceSummary?.unpaidLeaveDays ?? 0;
  const prorationStep = (slip.trace || []).find((step) => step.step === 'proration');
  const segments = prorationStep?.salarySegments || [];
  const employedPay = Math.max(0, grossPay - overtimePay - expenseReimbursement);
  const dayShare = monthDays > 0 ? employedDays / monthDays : 1;
  const segmentEarned = (pick) => segments.reduce((sum, segment) => {
    const basic = Number(segment.basicSalary) || 0;
    const allow = Number(segment.allowances) || 0;
    const earned = Number(segment.earnedGrossPay) || 0;
    const share = basic + allow > 0 ? pick(basic, allow) / (basic + allow) : 0;
    return sum + earned * share;
  }, 0);
  const earnedBasic = segments.length
    ? segmentEarned((basic) => basic)
    : (employedDays >= monthDays && monthDays > 0 ? basicSalary : basicSalary * dayShare);
  const earnedAllowances = segments.length
    ? segmentEarned((_basic, allow) => allow)
    : (employedDays >= monthDays && monthDays > 0 ? allowances : Math.max(0, employedPay - earnedBasic));
  const leaveStep = (slip.trace || []).find((step) => step.step === 'leaveAndAbsence');
  const salaryTypeStep = (slip.trace || []).find((step) => step.step === 'salaryType');
  const needsRecalc = String(slip.status || '').toUpperCase() === 'CALCULATED' && leaveStep && leaveStep.presentDays === undefined;
  const shownBasic = salaryTypeStep?.typeUsed === 'PER_UNIT' ? basicSalary : earnedBasic;
  const shownAllowances = salaryTypeStep?.typeUsed === 'PER_UNIT' ? allowances : earnedAllowances;

  const hasNetPay = slip.netPay !== undefined && slip.netPay !== null;
  const netPay = hasNetPay ? parseAmount(slip.netPay) : Math.max(0, grossPay - totalDeductions);
  const calculationBasis = slip.calculationBasis || 'CALENDAR_DAYS';
  const isLocked = ['APPROVED', 'PAID'].includes(String(slip.status || '').toUpperCase());

  const handleDownloadPdf = async () => {
    try {
      setDownloading(true);
      setFeedback(null);

      // Step A: Trigger Generation
      try {
        await apiClient.post(`/payslips/${slip._id}/generate-pdf`);
      } catch (genErr) {
        console.warn('PDF generation service fallback notice:', genErr);
      }

      // Step B: Get Secure URL
      const res = await apiClient.get(`/payslips/${slip._id}/download`);
      const downloadUrl = res.data?.data?.url || res.data?.data?.downloadUrl || res.data?.data;

      if (downloadUrl && typeof downloadUrl === 'string') {
        window.open(downloadUrl, '_blank');
      } else {
        window.print();
      }
    } catch {
      setFeedback({
        text: 'Cloud PDF engine offline. Direct print view ready.',
        ok: false,
      });
      window.print();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-2xl w-full max-w-2xl overflow-hidden animate-in fade-in duration-150">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E4E7EC] flex justify-between items-center bg-[#F8FAFC]">
          <div className="flex items-center gap-3">
            {companyLogo ? (
              <img src={companyLogo} alt="" className="h-10 w-10 rounded border border-[#E4E7EC] bg-white object-contain" />
            ) : null}
            <div>
              <span className="text-[9px] font-mono uppercase tracking-widest text-[#475467] font-bold">
                {companyName}
              </span>
              <h2 className="text-base font-serif font-bold text-[#101828]">
                {emp ? `${emp.firstName || ''} ${emp.lastName || ''}`.trim() : (slip.employeeName || 'Employee')}
              </h2>
              <p className="text-[10px] font-mono text-[#475467]">
                {slip.payslipType === 'FINAL_SETTLEMENT' ? 'Final settlement payslip' : 'Salary slip'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-[#475467] hover:text-[#101828] text-xl font-mono leading-none cursor-pointer p-1"
          >
            &times;
          </button>
        </div>

        {/* Feedback */}
        {feedback && (
          <div className="p-2 text-xs font-mono text-center bg-[#EFF4FF] text-[#1570EF] border-b border-[#E4E7EC]">
            {feedback.text}
          </div>
        )}

        {/* Body */}
        <div className="p-6 space-y-5 text-xs max-h-[75vh] overflow-y-auto">
          {String(slip.status || '').toUpperCase() === 'NEEDS_REVIEW' && (
            <div className="rounded border border-[#F5E6C8] bg-[#FFF8EB] p-3 text-xs text-[#8A6100]">
              This payslip needs review{slip.reviewReason ? `: ${slip.reviewReason}` : '.'}
            </div>
          )}
          {slip.settlementKind === 'DEFERRED_ARREARS' && (
            <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs text-[#1570EF]">
              DEFERRED_ARREARS: this cycle pays 0 and carries {formatAmount(deferredAmount)} PKR into the next payroll as Arrears Pay.
            </div>
          )}
          {arrearsPay > 0 && (
            <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs text-[#1570EF]">
              Arrears Pay from an earlier deferred cycle: {formatAmount(arrearsPay)} PKR. Settlement happens only on Approve & Lock.
            </div>
          )}
          {unrecovered > 0 && (
            <div className="rounded border border-[#F5E6C8] bg-[#FFF8EB] p-3 text-xs text-[#8A6100]">
              Unrecovered deductions carried forward: {formatAmount(unrecovered)} PKR. Net pay stays at or above 0.
            </div>
          )}

          {/* Metadata Ribbon */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#F8FAFC] p-3.5 rounded border border-[#E4E7EC]">
            <div>
              <span className="text-[9px] font-mono text-[#475467] uppercase block">EMPLOYEE CODE</span>
              <span className="font-mono font-bold text-[#101828]">
                {emp?.employeeCode || emp?.employeeId || 'EMP-N/A'}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-mono text-[#475467] uppercase block">PERIOD</span>
              <span className="font-mono font-bold text-[#101828]">
                {slip.period?.month || '--'}/{slip.period?.year || '--'}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-mono text-[#475467] uppercase block">STATUS</span>
              <span className="font-mono font-bold text-[#1570EF]">
                {slip.status}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-mono text-[#475467] uppercase block">DAYS EMPLOYED</span>
              <span className="font-mono font-bold text-[#101828]">
                {employedDays} / {monthDays || '--'} days
              </span>
            </div>
          </div>

          <div className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-xs text-[#475467] space-y-1">
            {salaryTypeStep?.typeUsed === 'PER_UNIT' ? (
              <p>
                This month is paid per {salaryTypeStep.unitLabel || 'unit'}: <b className="text-[#101828]">{salaryTypeStep.unitsWorked}</b> × <b className="text-[#101828]">{formatAmount(salaryTypeStep.ratePerUnit)}</b>
                {allowances > 0 ? <>, plus allowances of <b className="text-[#101828]">{formatAmount(allowances)}</b></> : null}.
              </p>
            ) : salaryTypeStep?.typeUsed === 'PERFORMANCE_BASED' ? (
              <p>
                Base and allowances are prorated for employed days. The {salaryTypeStep.metricSource || 'performance'} figure of <b className="text-[#101828]">{salaryTypeStep.metricValue}</b> adds <b className="text-[#101828]">{formatAmount(salaryTypeStep.incentive)}</b>.
              </p>
            ) : (
              <p>
                Monthly pay is <b className="text-[#101828]">{formatAmount(basicSalary)}</b> basic
                {allowances > 0 ? <> plus <b className="text-[#101828]">{formatAmount(allowances)}</b> allowances</> : <> and no allowances</>}.
                That is <b className="text-[#101828]">{formatAmount(monthlyGross)}</b> for a full month.
              </p>
            )}
            <p>
              This person was employed for <b className="text-[#101828]">{employedDays}</b> of <b className="text-[#101828]">{monthDays}</b> {calculationBasis === 'WORKING_DAYS' ? 'working' : 'calendar'} days.
              One day is worth <b className="text-[#101828]">{formatAmount(slip.perDayRate)}</b>.
              Pay for employed days is <b className="text-[#101828]">{formatAmount(employedPay)}</b>.
            </p>
            <p>
              Present {presentDays} · Absent {absentDays} · Unpaid leave {unpaidLeaveDays} · Tax {formatAmount(tax)}.
              {absentDays > 0 && absenceDeduction > 0
                ? ` ${employedDays} employed days, ${presentDays} present, ${absentDays} absent working days, so pay was reduced. Weekly offs stay paid.`
                : absentDays > 0 && leaveStep?.missingAttendancePolicy === 'warn'
                  ? ' Missing punches are shown here. The company policy counts them and does not reduce pay.'
                  : absentDays > 0
                    ? ' Absent days are shown here. Pay was not reduced for those days.'
                    : ' No absent working days were deducted.'}
            </p>
            {needsRecalc && (
              <p className="text-[#B45309]">This slip was calculated before absent days were deducted. Recalculate this month to refresh it.</p>
            )}
          </div>

          {/* Earnings vs Deductions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Earnings */}
            <div className="border border-[#E4E7EC] rounded-lg p-3.5 space-y-2.5">
              <div className="text-[10px] font-mono uppercase text-[#1570EF] font-bold pb-1 border-b border-[#E4E7EC] flex justify-between">
                <span>PAY</span>
                <span>AMOUNT (PKR)</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">{salaryTypeStep?.typeUsed === 'PER_UNIT' ? 'Unit pay' : 'Basic for employed days'}</span>
                <span className="font-semibold text-[#101828]">{formatAmount(shownBasic)}</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">{salaryTypeStep?.typeUsed === 'PER_UNIT' ? 'Allowances' : 'Allowances for employed days'}</span>
                <span className="font-semibold text-[#101828]">{shownAllowances > 0 ? formatAmount(shownAllowances) : 'None'}</span>
              </div>
              {salaryTypeStep?.typeUsed === 'PERFORMANCE_BASED' && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#475467]">Performance incentive</span>
                  <span className="font-semibold text-[#101828]">{formatAmount(salaryTypeStep.incentive)}</span>
                </div>
              )}
              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">Pay for employed days</span>
                <span className="font-semibold text-[#101828]">{formatAmount(employedPay)}</span>
              </div>

              {overtimePay > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#475467]">Overtime Pay</span>
                  <span className="font-semibold text-[#101828]">{formatAmount(overtimePay)}</span>
                </div>
              )}

              {expenseReimbursement > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#475467]">Expense Reimbursement</span>
                  <span className="font-semibold text-[#101828]">{formatAmount(expenseReimbursement)}</span>
                </div>
              )}
              {arrearsPay > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#475467]">Arrears Pay</span>
                  <span className="font-semibold text-[#101828]">{formatAmount(arrearsPay)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-[#F2F4F7] flex justify-between font-mono font-bold text-[#1570EF]">
                <span>Pay before deductions</span>
                <span>{formatAmount(grossPay)}</span>
              </div>
            </div>

            {/* Deductions */}
            <div className="border border-[#E4E7EC] rounded-lg p-3.5 space-y-2.5">
              <div className="text-[10px] font-mono uppercase text-[#EE0000] font-bold pb-1 border-b border-[#E4E7EC] flex justify-between">
                <span>DEDUCTIONS</span>
                <span>AMOUNT (PKR)</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">Absent days</span>
                <span className="font-semibold text-[#EE0000]">-{formatAmount(absenceDeduction)}</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">Unpaid leave</span>
                <span className="font-semibold text-[#EE0000]">-{formatAmount(unpaidLeaveDeduction)}</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">Late arrival</span>
                <span className="font-semibold text-[#EE0000]">-{formatAmount(lateDeduction)}</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#475467]">Tax on salary</span>
                <span className="font-semibold text-[#EE0000]">-{formatAmount(tax)}</span>
              </div>

              {loanEmi > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#475467]">Loan / advance recovered</span>
                  <span className="font-semibold text-[#EE0000]">-{formatAmount(loanEmi)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-[#F2F4F7] flex justify-between font-mono font-bold text-[#EE0000]">
                <span>Total Deductions</span>
                <span>-{formatAmount(totalDeductions)}</span>
              </div>
            </div>
          </div>

          {/* Net Payable Ribbon */}
          <div className="bg-[#EFF4FF] border border-[#E4E7EC] rounded-lg p-4 flex justify-between items-center">
            <div>
              <span className="text-[10px] font-mono text-[#1570EF] uppercase tracking-wider block font-bold">
                NET PAY
              </span>
              <span className="text-xs text-[#475467]">
                Amount payable after absent days, unpaid leave, and other deductions.
              </span>
            </div>
            <div className="text-2xl font-mono font-bold text-[#1570EF]">
              {formatAmount(netPay)} <span className="text-xs text-[#475467]">PKR</span>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-3.5 border-t border-[#E4E7EC] bg-[#F8FAFC] flex justify-between items-center">
          <div className="flex gap-2">
            {onAdjustmentTriggered && isLocked && (
              <button
                onClick={() => onAdjustmentTriggered(slip)}
                className="px-3 py-1.5 bg-[#F8FAFC] border border-[#E4E7EC] text-xs font-mono font-bold text-[#1570EF] rounded cursor-pointer hover:bg-[#EFF4FF]"
              >
                + POST-APPROVAL ADJUSTMENT
              </button>
            )}
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-white border border-[#E4E7EC] hover:bg-[#F8FAFC] text-xs font-mono font-bold rounded cursor-pointer transition-colors"
            >
              🖨️ PRINT
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors disabled:opacity-50"
            >
              {downloading ? 'GENERATING...' : 'DOWNLOAD PDF ↓'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
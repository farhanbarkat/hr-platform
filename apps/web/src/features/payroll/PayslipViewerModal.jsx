import { useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { firstAmount, formatAmount, parseAmount } from '../../lib/money.js';

export default function PayslipViewerModal({ slip, onClose, onAdjustmentTriggered }) {
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState(null);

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

  const attendanceDeduction = firstAmount(deductions.lateDeductions, deductions.attendanceDeduction, slip.attendanceDeduction);
  const unpaidLeaveDeduction = firstAmount(deductions.unpaidLeaveDeductions, deductions.unpaidLeaveDeduction, slip.unpaidLeavesDeduction);
  const loanEmi = firstAmount(deductions.loanEmiPlaceholder, deductions.loanEmi);
  const tax = firstAmount(deductions.taxPlaceholder, deductions.tax);
  const totalDeductions = firstAmount(slip.totalDeductions, deductions.totalDeductions) ||
    attendanceDeduction + unpaidLeaveDeduction + loanEmi + tax;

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
      <div className="bg-white border border-[#EBEBEB] rounded-lg shadow-2xl w-full max-w-2xl overflow-hidden animate-in fade-in duration-150">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#EBEBEB] flex justify-between items-center bg-[#FAFAFA]">
          <div>
            <span className="text-[9px] font-mono uppercase tracking-widest text-[#4D4D4D] font-bold">
              PAYROLL LEDGER AUDIT // COMPENSATION BREAKDOWN
            </span>
            <h2 className="text-base font-serif font-bold text-[#171717]">
              Salary Voucher: {emp ? `${emp.firstName || ''} ${emp.lastName || ''}`.trim() : (slip.employeeName || 'Staff Member')}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-[#4D4D4D] hover:text-[#171717] text-xl font-mono leading-none cursor-pointer p-1"
          >
            &times;
          </button>
        </div>

        {/* Feedback */}
        {feedback && (
          <div className="p-2 text-xs font-mono text-center bg-[#D3E5FF] text-[#0070F3] border-b border-[#EBEBEB]">
            {feedback.text}
          </div>
        )}

        {/* Body */}
        <div className="p-6 space-y-5 text-xs max-h-[75vh] overflow-y-auto">
          {/* Metadata Ribbon */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#FAFAFA] p-3.5 rounded border border-[#EBEBEB]">
            <div>
              <span className="text-[9px] font-mono text-[#4D4D4D] uppercase block">EMPLOYEE CODE</span>
              <span className="font-mono font-bold text-[#171717]">
                {emp?.employeeCode || emp?.employeeId || 'EMP-N/A'}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-mono text-[#4D4D4D] uppercase block">PERIOD</span>
              <span className="font-mono font-bold text-[#171717]">
                {slip.period?.month || '--'}/{slip.period?.year || '--'}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-mono text-[#4D4D4D] uppercase block">STATUS</span>
              <span className="font-mono font-bold text-[#0070F3]">
                {slip.status}
              </span>
            </div>
            <div>
              <span className="text-[9px] font-mono text-[#4D4D4D] uppercase block">SETTLED DAYS</span>
              <span className="font-mono font-bold text-[#171717]">
                {slip.payableDays ?? slip.attendanceSummary?.workedDays ?? slip.workedDays ?? 30} / {slip.totalBasisDays || 30} Days
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[10px] font-mono uppercase">
            <span className="rounded-full bg-[#D3E5FF] px-2.5 py-1 font-bold text-[#0761D1]">
              {calculationBasis === 'WORKING_DAYS' ? 'WORKING DAYS' : 'CALENDAR DAYS'}
            </span>
            <span className="text-[#4D4D4D]">
              PER-DAY RATE: <strong className="text-[#171717]">{formatAmount(slip.perDayRate)} PKR</strong>
            </span>
          </div>

          {/* Earnings vs Deductions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Earnings */}
            <div className="border border-[#EBEBEB] rounded-lg p-3.5 space-y-2.5">
              <div className="text-[10px] font-mono uppercase text-[#0070F3] font-bold pb-1 border-b border-[#EBEBEB] flex justify-between">
                <span>EARNINGS COMPONENT</span>
                <span>AMOUNT (PKR)</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#4D4D4D]">Basic Salary</span>
                <span className="font-semibold text-[#171717]">{formatAmount(basicSalary)}</span>
              </div>

              {allowances > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#4D4D4D]">Allowances</span>
                  <span className="font-semibold text-[#171717]">{formatAmount(allowances)}</span>
                </div>
              )}

              {overtimePay > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#4D4D4D]">Overtime Pay</span>
                  <span className="font-semibold text-[#171717]">{formatAmount(overtimePay)}</span>
                </div>
              )}

              {expenseReimbursement > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#4D4D4D]">Expense Reimbursement</span>
                  <span className="font-semibold text-[#171717]">{formatAmount(expenseReimbursement)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-[#F5F5F5] flex justify-between font-mono font-bold text-[#0070F3]">
                <span>Gross Earnings</span>
                <span>{formatAmount(grossPay)}</span>
              </div>
            </div>

            {/* Deductions */}
            <div className="border border-[#EBEBEB] rounded-lg p-3.5 space-y-2.5">
              <div className="text-[10px] font-mono uppercase text-[#EE0000] font-bold pb-1 border-b border-[#EBEBEB] flex justify-between">
                <span>DEDUCTIONS COMPONENT</span>
                <span>AMOUNT (PKR)</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#4D4D4D]">Absents / Late Deductions</span>
                <span className="font-semibold text-[#EE0000]">-{formatAmount(attendanceDeduction)}</span>
              </div>

              <div className="flex justify-between font-mono text-xs">
                <span className="text-[#4D4D4D]">Unpaid Leave Fine</span>
                <span className="font-semibold text-[#EE0000]">-{formatAmount(unpaidLeaveDeduction)}</span>
              </div>

              {loanEmi > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#4D4D4D]">Loan EMI Auto-Recovery</span>
                  <span className="font-semibold text-[#EE0000]">-{formatAmount(loanEmi)}</span>
                </div>
              )}

              {tax > 0 && (
                <div className="flex justify-between font-mono text-xs">
                  <span className="text-[#4D4D4D]">Tax Deductions</span>
                  <span className="font-semibold text-[#EE0000]">-{formatAmount(tax)}</span>
                </div>
              )}

              <div className="pt-2 border-t border-[#F5F5F5] flex justify-between font-mono font-bold text-[#EE0000]">
                <span>Total Deductions</span>
                <span>-{formatAmount(totalDeductions)}</span>
              </div>
            </div>
          </div>

          {/* Net Payable Ribbon */}
          <div className="bg-[#D3E5FF] border border-[#EBEBEB] rounded-lg p-4 flex justify-between items-center">
            <div>
              <span className="text-[10px] font-mono text-[#0070F3] uppercase tracking-wider block font-bold">
                NET DISBURSEMENT PAYABLE
              </span>
              <span className="text-xs text-[#4D4D4D]">
                Automated compensation breakdown for this payroll cycle.
              </span>
            </div>
            <div className="text-2xl font-mono font-bold text-[#0070F3]">
              {formatAmount(netPay)} <span className="text-xs text-[#4D4D4D]">PKR</span>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-6 py-3.5 border-t border-[#EBEBEB] bg-[#FAFAFA] flex justify-between items-center">
          <div className="flex gap-2">
            {onAdjustmentTriggered && isLocked && (
              <button
                onClick={() => onAdjustmentTriggered(slip)}
                className="px-3 py-1.5 bg-[#FAFAFA] border border-[#EBEBEB] text-xs font-mono font-bold text-[#0070F3] rounded cursor-pointer hover:bg-[#D3E5FF]"
              >
                + POST-APPROVAL ADJUSTMENT
              </button>
            )}
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-white border border-[#EBEBEB] hover:bg-[#FAFAFA] text-xs font-mono font-bold rounded cursor-pointer transition-colors"
            >
              🖨️ PRINT
            </button>
            <button
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="px-4 py-1.5 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors disabled:opacity-50"
            >
              {downloading ? 'GENERATING...' : 'DOWNLOAD PDF ↓'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
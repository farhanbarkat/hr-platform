import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { firstAmount, formatAmount, parseAmount } from '../../lib/money.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { PayslipViewerModal, PayslipAdjustmentModal } from '../payroll/index.js';

export default function PayrollCompensation() {
  const { user, isSuperAdmin, hasPermission } = useAuth();

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const [activeRun, setActiveRun] = useState(null);
  const [payslips, setPayslips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [pdfLoadingId, setPdfLoadingId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [search, setSearch] = useState('');

  // Modular Modals State
  const [inspectSlip, setInspectSlip] = useState(null);
  const [adjustingSlip, setAdjustingSlip] = useState(null);

  const canManagePayroll =
    isSuperAdmin ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN' ||
    hasPermission(PERMISSIONS.PAYROLL.CREATE) ||
    hasPermission(PERMISSIONS.PAYROLL.RUN);

  // 1. Fetch Runs List
  const fetchPayslipsForRun = useCallback(async (runId) => {
    try {
      const res = await apiClient.get(`/payroll/runs/${runId}/payslips`);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      setPayslips(res.data?.data || []);
    } catch (err) {
      console.error('Failed to fetch run payslips:', err);
      setPayslips([]);
    }
  }, []);

  const fetchRuns = useCallback(async () => {
    try {
      setLoading(true);
      setFeedback(null);
      const res = await apiClient.get('/payroll/runs');
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const runsList = res.data?.data || [];
      const matched = runsList.find(
        (r) => r.period?.month === Number(selectedMonth) && r.period?.year === Number(selectedYear)
      );

      if (matched) {
        setActiveRun(matched);
        await fetchPayslipsForRun(matched._id);
      } else {
        setActiveRun(null);
        setPayslips([]);
      }
    } catch (err) {
      console.error('Failed to fetch payroll runs:', err);
      setPayslips([]);
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, selectedYear, fetchPayslipsForRun]);

  useEffect(() => {
    const timeout = setTimeout(() => fetchRuns(), 0);
    return () => clearTimeout(timeout);
  }, [fetchRuns]);

  // 3. Stage 1 & 2: Calculate Run
  const handleRunPayroll = async () => {
    try {
      setExecuting(true);
      setFeedback(null);

      let runId = activeRun?._id;

      if (!runId) {
        const createRes = await apiClient.post('/payroll/runs', {
          month: Number(selectedMonth),
          year: Number(selectedYear),
        });
        if (!createRes?.data) throw new Error('Access denied or data unavailable');
        runId = createRes.data?.data?._id;
      }

      const calcRes = await apiClient.post(`/payroll/runs/${runId}/calculate`);
      await fetchRuns();

      const skipped = calcRes?.data?.data?.skippedEmployees || [];
      const skippedNote = skipped.length
        ? ` Not included: ${skipped.map((s) => `${s.employeeName} (${s.reason})`).join(', ')}.`
        : '';
      setFeedback({
        text: `Payroll calculated successfully for ${selectedMonth}/${selectedYear}. Ready for review.${skippedNote}`,
        ok: true,
      });
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Failed to process payroll calculation.',
        ok: false,
      });
    } finally {
      setExecuting(false);
    }
  };

  // 4. Stage 3: Approve & Lock Run
  const handleApprovePayroll = async () => {
    if (!activeRun?._id) return;
    if (!window.confirm('Are you sure you want to approve and lock this payroll run? This will finalize all payslips.')) return;

    try {
      setExecuting(true);
      setFeedback(null);
      await apiClient.post(`/payroll/runs/${activeRun._id}/approve`);
      await fetchRuns();
      setFeedback({
        text: `Payroll run approved and locked. Payslips released for disbursement.`,
        ok: true,
      });
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Failed to approve payroll run.',
        ok: false,
      });
    } finally {
      setExecuting(false);
    }
  };

  // 5. Robust PDF Generation & Download
  const handleDownloadPdf = async (slip) => {
    try {
      setPdfLoadingId(slip._id);
      setFeedback(null);

      // Step A: Ensure PDF is generated on backend
      try {
        await apiClient.post(`/payslips/${slip._id}/generate-pdf`);
      } catch (genErr) {
        console.warn('PDF generation notice:', genErr);
      }

      // Step B: Fetch download URL
      const res = await apiClient.get(`/payslips/${slip._id}/download`);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      const downloadUrl = res.data?.data?.url || res.data?.data?.downloadUrl || res.data?.data;

      if (downloadUrl && typeof downloadUrl === 'string') {
        window.open(downloadUrl, '_blank');
      } else {
        // Fallback: Open in Inspect modal for direct printing
        setInspectSlip(slip);
        setFeedback({
          text: 'Opening printable voucher view for direct browser download.',
          ok: true,
        });
      }
    } catch {
      setInspectSlip(slip);
      setFeedback({
        text: 'Cloud PDF engine offline. Opened printable payslip view for instant PDF saving.',
        ok: true,
      });
    } finally {
      setPdfLoadingId(null);
    }
  };

  const slipGross = (p) => firstAmount(p.grossPay, p.earnings?.grossPay, p.earnings?.totalEarnings);
  const slipDeductions = (p) => firstAmount(p.totalDeductions, p.deductions?.totalDeductions);
  const totalGross = payslips.reduce((acc, p) => acc + slipGross(p), 0);
  const totalDeductions = payslips.reduce((acc, p) => acc + slipDeductions(p), 0);
  const totalNet = payslips.reduce((acc, p) => acc + parseAmount(p.netPay), 0);

  const filteredPayslips = payslips.filter((slip) => {
    const emp = slip.employeeId;
    const name = `${emp?.firstName || ''} ${emp?.lastName || ''}`.toLowerCase();
    const code = String(emp?.employeeCode || emp?.employeeId || '').toLowerCase();
    const term = search.toLowerCase();
    return name.includes(term) || code.includes(term);
  });

  const missingData = Array.isArray(activeRun?.validationErrors) ? activeRun.validationErrors : [];
  const allPayslipsCalculated = payslips.length > 0 && payslips.every((slip) => ['CALCULATED', 'APPROVED', 'PAID'].includes(slip.status));
  const canApproveRun = activeRun?.status === 'CALCULATED' && missingData.length === 0 && allPayslipsCalculated;

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#171717] pb-12">
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#EBEBEB] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#4D4D4D] uppercase font-semibold">
            HR OPERATIONS // MONTHLY PAYROLL
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#171717] mt-0.5">
            Payroll & Compensation Desk
          </h1>
          <p className="text-xs text-[#4D4D4D] mt-0.5">
            Run payroll for all active employees, review every payslip, then approve and lock the month.
          </p>
        </div>

        {/* Date Filters & Trigger */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-1.5 bg-white border border-[#EBEBEB] rounded text-xs font-mono font-bold text-[#171717] focus:outline-none focus:border-[#0070F3] shadow-2xs cursor-pointer"
          >
            {monthNames.map((m, idx) => (
              <option key={idx + 1} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-1.5 bg-white border border-[#EBEBEB] rounded text-xs font-mono font-bold text-[#171717] focus:outline-none focus:border-[#0070F3] shadow-2xs cursor-pointer"
          >
            {[2024, 2025, 2026, 2027].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          {canManagePayroll && (
            <>
              {(!activeRun || ['DRAFT', 'CALCULATED', 'FAILED'].includes(activeRun.status)) && (
                <button
                  onClick={handleRunPayroll}
                  disabled={executing}
                  className="px-4 py-1.5 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                >
                  {executing
                    ? 'PROCESSING ALL EMPLOYEES...'
                    : activeRun?.status === 'CALCULATED'
                      ? '↻ RE-CALCULATE ALL'
                      : activeRun?.status === 'FAILED'
                        ? '↻ RETRY ALL EMPLOYEE PAYROLL'
                        : '⚡ RUN ALL EMPLOYEE PAYROLL'}
                </button>
              )}

              {activeRun?.status === 'CALCULATED' && (
                <button
                  onClick={handleApprovePayroll}
                  disabled={executing || !canApproveRun}
                  title={!canApproveRun ? 'Every employee must have a successfully calculated payslip before approval.' : 'Approve and lock this payroll run'}
                  className="px-4 py-1.5 bg-[#0070F3] hover:bg-[#0070F3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                >
                  ✓ APPROVE & LOCK
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div className={`p-3 text-xs font-mono rounded border ${
          feedback.ok
            ? 'bg-[#D3E5FF] border-[#D3E5FF] text-[#0070F3]'
            : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {feedback.ok ? '✓ ' : '⚠️ '}
          {feedback.text}
        </div>
      )}

      {missingData.length > 0 && (
        <div className="rounded-lg border border-[#F7D4D6] bg-[#F7D4D6] p-4">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#EE0000]">Calculation blocked: missing employee data</h2>
              <p className="mt-1 text-xs text-[#4D4D4D]">Payroll cannot be approved or completed until every listed employee has the required data.</p>
            </div>
            <span className="font-mono text-lg font-bold text-[#EE0000]">{missingData.length} blocked</span>
          </div>
          <div className="mt-3 overflow-x-auto rounded border border-[#F7D4D6] bg-white">
            <table className="w-full text-left text-xs"><thead className="bg-[#F7D4D6] text-[10px] font-mono uppercase text-[#EE0000]"><tr><th className="px-3 py-2">Employee</th><th className="px-3 py-2">Required action</th></tr></thead><tbody className="divide-y divide-[#F7D4D6]">{missingData.map((item) => <tr key={item.employeeId}><td className="px-3 py-2 font-bold text-[#171717]">{item.employeeName || item.employeeId}</td><td className="px-3 py-2 text-[#4D4D4D]">{item.reason || 'Complete the required payroll data.'}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}

      {activeRun?.status === 'CALCULATED' && missingData.length === 0 && !allPayslipsCalculated && (
        <div className="rounded border border-[#D3E5FF] bg-[#D3E5FF] p-3 text-xs text-[#0070F3]">Approval is locked until every employee has a calculated payslip. Calculated slips: {payslips.filter((slip) => slip.status === 'CALCULATED').length} of {payslips.length}.</div>
      )}

      {/* 2. Top Stats Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">CYCLE STATUS</span>
          <div className="text-xl font-bold font-mono text-[#171717] mt-1">
            {activeRun ? activeRun.status : 'NOT STARTED'}
          </div>
          <div className="text-[10px] text-[#4D4D4D] mt-0.5">
            {activeRun?.lockedAt ? `Locked on ${new Date(activeRun.lockedAt).toLocaleDateString()}` : 'Awaiting calculation/approval'}
          </div>
        </div>

        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">TOTAL GROSS</span>
          <div className="text-xl font-bold font-mono text-[#0070F3] mt-1">
            {formatAmount(totalGross)} <span className="text-xs font-normal text-[#4D4D4D]">PKR</span>
          </div>
          <div className="text-[10px] text-[#4D4D4D] mt-0.5">Base compensation sum</div>
        </div>

        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">TOTAL DEDUCTIONS</span>
          <div className="text-xl font-bold font-mono text-[#EE0000] mt-1">
            {formatAmount(totalDeductions)} <span className="text-xs font-normal text-[#4D4D4D]">PKR</span>
          </div>
          <div className="text-[10px] text-[#EE0000] mt-0.5">Absents, leaves & loans</div>
        </div>

        <div className="bg-white border border-[#EBEBEB] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#4D4D4D] uppercase tracking-wider block">NET OUTFLOW</span>
          <div className="text-xl font-bold font-mono text-[#0070F3] mt-1">
            {formatAmount(totalNet)} <span className="text-xs font-normal text-[#4D4D4D]">PKR</span>
          </div>
          <div className="text-[10px] text-[#0070F3] mt-0.5">Payable across {payslips.length} employees</div>
        </div>
      </div>

      {/* 3. Search Bar */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg p-3 flex justify-between items-center shadow-2xs">
        <input
          type="text"
          placeholder="Search employee name or code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-sm px-3 py-1.5 border border-[#EBEBEB] rounded text-xs focus:outline-none focus:border-[#0070F3] bg-[#FAFAFA]/40 font-sans"
        />
        <span className="text-xs font-mono text-[#4D4D4D]">
          Generated Slips: <b className="text-[#171717]">{filteredPayslips.length}</b>
        </span>
      </div>

      {/* 4. Payslips Table */}
      <div className="bg-white border border-[#EBEBEB] rounded-lg overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EBEBEB] bg-[#FAFAFA] text-[10px] font-mono uppercase tracking-wider text-[#4D4D4D]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Gross Pay</th>
                <th className="py-3 px-4">Total Deductions</th>
                <th className="py-3 px-4">Net Payable</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F5] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center font-mono text-xs text-[#4D4D4D]">
                    Synchronizing payroll run & payslips...
                  </td>
                </tr>
              ) : filteredPayslips.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center select-none">
                    <div className="font-mono text-xs text-[#4D4D4D]">
                      No payslips found for {monthNames[selectedMonth - 1]} {selectedYear}.
                    </div>
                    <p className="text-[11px] text-[#888888] mt-1 max-w-md mx-auto">
                      Run payroll to calculate every active employee for this month. Review the payslips before approval.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredPayslips.map((slip) => {
                  const emp = slip.employeeId;
                  const gross = slipGross(slip);
                  const deductions = slipDeductions(slip);
                  const net = parseAmount(slip.netPay);
                  const isDownloading = pdfLoadingId === slip._id;

                  return (
                    <tr key={slip._id} className="hover:bg-[#FAFAFA]/60 transition-colors">
                      {/* Employee Profile */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#171717]">
                          {emp ? `${emp.firstName || ''} ${emp.lastName || ''}`.trim() : (slip.employeeName || 'Staff Member')}
                        </div>
                        <div className="text-[10px] font-mono text-[#4D4D4D]">
                          {emp?.employeeCode || emp?.employeeId || 'EMP'} • {emp?.userId?.email || 'Active'}
                        </div>
                      </td>

                      {/* Gross */}
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#171717]">
                        {formatAmount(gross)} <span className="text-[10px] text-[#4D4D4D]">PKR</span>
                      </td>

                      {/* Deductions */}
                      <td className="py-3.5 px-4 font-mono text-[#EE0000]">
                        -{formatAmount(deductions)} <span className="text-[10px] text-[#4D4D4D]">PKR</span>
                      </td>

                      {/* Net Pay */}
                      <td className="py-3.5 px-4 font-mono font-bold text-[#0070F3]">
                        {formatAmount(net)} <span className="text-[10px] text-[#4D4D4D]">PKR</span>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase border ${
                          slip.status === 'APPROVED' || slip.status === 'PAID'
                            ? 'bg-[#D3E5FF] text-[#0070F3] border-[#D3E5FF]'
                            : 'bg-[#D3E5FF] text-[#0070F3] border-[#EBEBEB]'
                        }`}>
                          {slip.status}
                        </span>
                      </td>

                      {/* Actions: Inspect & PDF */}
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <button
                          onClick={() => setInspectSlip(slip)}
                          className="px-2.5 py-1 bg-white hover:bg-[#FAFAFA] border border-[#EBEBEB] text-[#171717] text-[10px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
                        >
                          🔍 INSPECT
                        </button>

                        <button
                          onClick={() => handleDownloadPdf(slip)}
                          disabled={isDownloading}
                          className="px-2.5 py-1 bg-[#FAFAFA] hover:bg-[#D3E5FF] border border-[#EBEBEB] text-[#0070F3] text-[10px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                        >
                          {isDownloading ? 'GETTING...' : 'PDF ↓'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modular Inspect Modal */}
      <PayslipViewerModal
        slip={inspectSlip}
        onClose={() => setInspectSlip(null)}
        onAdjustmentTriggered={(slip) => {
          setInspectSlip(null);
          setAdjustingSlip(slip);
        }}
      />

      {/* Modular Post-Approval Adjustment Modal */}
      <PayslipAdjustmentModal
        slip={adjustingSlip}
        onClose={() => setAdjustingSlip(null)}
        onSuccess={fetchRuns}
      />

    </div>
  );
}   
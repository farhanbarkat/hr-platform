import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { firstAmount, formatAmount, parseAmount } from '../../lib/money.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import { PayslipViewerModal, PayslipAdjustmentModal } from '../payroll/index.js';
import { localTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function PayrollCompensation() {
  const { user, isSuperAdmin, hasPermission } = useAuth();

  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());

  const [activeRun, setActiveRun] = useState(null);
  const [payslips, setPayslips] = useState([]);
  const [finalPayslips, setFinalPayslips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [executing, setExecuting] = useState(false);
  const [pdfLoadingId, setPdfLoadingId] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [search, setSearch] = useState('');

  // Modular Modals State
  const [inspectSlip, setInspectSlip] = useState(null);
  const [adjustingSlip, setAdjustingSlip] = useState(null);
  const [readiness, setReadiness] = useState(null);
  const [disbursement, setDisbursement] = useState(null);
  const [selectedPaidIds, setSelectedPaidIds] = useState([]);
  const [paidDate, setPaidDate] = useState(() => localTodayIso());
  const [bankReference, setBankReference] = useState('');
  const [markPaidBusy, setMarkPaidBusy] = useState(false);
  const [variableRows, setVariableRows] = useState([]);
  const [variableSavingId, setVariableSavingId] = useState(null);

  const canManagePayroll =
    isSuperAdmin ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN' ||
    user?.role === 'HR' ||
    hasPermission(PERMISSIONS.PAYROLL.CREATE) ||
    hasPermission(PERMISSIONS.PAYROLL.RUN);

  const canExportDisbursement =
    isSuperAdmin ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'HR' ||
    user?.role === 'ADMIN' ||
    hasPermission(PERMISSIONS.PAYROLL.EXPORT);

  // 1. Fetch Runs List
  const fetchPayslipsForRun = useCallback(async (runId) => {
    try {
      const res = await apiClient.get(`/payroll/runs/${runId}/payslips`);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      setPayslips(res.data?.data || []);
    } catch (err) {
      console.error('Run payslips could not be loaded. Refresh the page and try again.', err);
      setPayslips([]);
    }
  }, []);

  const fetchFinalPayslips = useCallback(async () => {
    try {
      const res = await apiClient.get('/payroll/final-settlements', {
        params: { year: selectedYear, month: selectedMonth },
      });
      setFinalPayslips(res.data?.data || []);
    } catch {
      setFinalPayslips([]);
    }
  }, [selectedMonth, selectedYear]);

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
      await fetchFinalPayslips();
    } catch (err) {
      console.error('Payroll runs could not be loaded. Refresh the page and try again.', err);
      setPayslips([]);
      setFinalPayslips([]);
    } finally {
      setLoading(false);
    }
  }, [selectedMonth, selectedYear, fetchPayslipsForRun, fetchFinalPayslips]);

  const fetchVariableInputs = useCallback(async () => {
    if (!canManagePayroll) {
      setVariableRows([]);
      return;
    }
    try {
      const res = await apiClient.get('/salary-types/variable-input', {
        params: { year: selectedYear, month: selectedMonth },
      });
      setVariableRows(res.data?.data || []);
    } catch {
      setVariableRows([]);
    }
  }, [canManagePayroll, selectedMonth, selectedYear]);

  const fetchReadiness = useCallback(async () => {
    try {
      const res = await apiClient.get('/company/readiness', {
        params: { year: selectedYear, month: selectedMonth },
      });
      setReadiness(res?.data?.data || null);
    } catch {
      setReadiness(null);
    }
  }, [selectedMonth, selectedYear]);

  const fetchDisbursement = useCallback(async (runId) => {
    if (!runId) {
      setDisbursement(null);
      return;
    }
    try {
      const res = await apiClient.get(`/payroll/runs/${runId}/disbursement`);
      setDisbursement(res?.data?.data || null);
    } catch {
      setDisbursement(null);
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      fetchRuns();
      fetchReadiness();
      fetchVariableInputs();
    }, 0);
    return () => clearTimeout(timeout);
  }, [fetchRuns, fetchReadiness, fetchVariableInputs]);

  useEffect(() => {
    if (activeRun && ['APPROVED', 'PAID'].includes(activeRun.status)) {
      fetchDisbursement(activeRun._id);
    } else {
      setDisbursement(null);
      setSelectedPaidIds([]);
    }
  }, [activeRun, fetchDisbursement]);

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
        text: `Payroll preview is ready for ${selectedMonth}/${selectedYear}. Ready for review.${skippedNote}`,
        ok: true,
      });
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Payroll could not be calculated. Check salary and attendance data, then try again.',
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
        text: 'Payroll approved and locked. Employees notified that payslips are ready. Open Disbursement to pay.',
        ok: true,
      });
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Payroll could not be approved. Recalculate through month end, then try again.',
        ok: false,
      });
    } finally {
      setExecuting(false);
    }
  };

  const handleReverseRun = async () => {
    if (!activeRun?._id) return;
    const reason = window.prompt('Reason for reversing this approved run (required):');
    if (!reason || reason.trim().length < 3) {
      setFeedback({ text: 'Reverse cancelled — a reason is required.', ok: false });
      return;
    }
    try {
      setExecuting(true);
      await apiClient.post(`/payroll/runs/${activeRun._id}/reverse`, { reason: reason.trim() });
      await fetchRuns();
      await fetchReadiness();
      setFeedback({ text: 'Run reversed to DRAFT. Recalculate when ready.', ok: true });
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'Payroll could not be reversed. Enter a reason and try again.', ok: false });
    } finally {
      setExecuting(false);
    }
  };

  const handleExportDisbursement = async (method) => {
    if (!activeRun?._id) return;
    try {
      const res = await apiClient.get(`/payroll/runs/${activeRun._id}/disbursement/export`, {
        params: method ? { method } : undefined,
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const mon = monthNames[selectedMonth - 1].slice(0, 3);
      const suffix = method
        ? method.charAt(0) + method.slice(1).toLowerCase()
        : 'Disbursement';
      const fileName = `OpsDeck_Payroll_${mon}${selectedYear}_${suffix}.xlsx`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({ text: `Downloaded ${fileName} (audited).`, ok: true });
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'The payroll Excel file could not be downloaded. Try again.', ok: false });
    }
  };

  const unpaidDisbursementRows = (disbursement?.rows || []).filter((r) =>
    ['APPROVED', 'RETURNED'].includes(r.status)
  );

  const handleMarkPaid = async () => {
    if (!activeRun?._id || markPaidBusy) return;
    const targets = selectedPaidIds.length
      ? unpaidDisbursementRows.filter((r) => selectedPaidIds.includes(r.payslipId))
      : unpaidDisbursementRows;
    if (!targets.length) {
      setFeedback({ text: 'No unpaid payslips to mark as paid.', ok: false });
      return;
    }
    const total = targets.reduce((s, r) => s + Number(r.netPay || 0), 0);
    const ok = window.confirm(
      `Mark ${targets.length} employee(s) as paid for ${formatAmount(total)} PKR?\n\nPaid date: ${paidDate}\nBank ref: ${bankReference || '(none)'}\n\nEmployees will receive a “Salary credited” notice.`
    );
    if (!ok) return;

    try {
      setMarkPaidBusy(true);
      setExecuting(true);
      const res = await apiClient.post(`/payroll/runs/${activeRun._id}/mark-paid`, {
        paidDate,
        bankReference,
        payslipIds: selectedPaidIds.length ? selectedPaidIds : undefined,
      });
      await fetchRuns();
      setSelectedPaidIds([]);
      setFeedback({
        text: res?.data?.message || 'Marked as paid.',
        ok: true,
      });
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'This payslip could not be marked paid. Check bank details and try again.', ok: false });
    } finally {
      setMarkPaidBusy(false);
      setExecuting(false);
    }
  };

  const handleReturnPayslip = async (payslipId) => {
    const reason = window.prompt('Return / failed payment reason (required):');
    if (!reason || reason.trim().length < 3) return;
    try {
      await apiClient.post(`/payroll/runs/${activeRun._id}/return-payslip`, {
        payslipId,
        reason: reason.trim(),
      });
      await fetchDisbursement(activeRun._id);
      await fetchRuns();
      setFeedback({ text: 'Payslip marked RETURNED (still unpaid). Fix bank details, then Mark as Paid again.', ok: true });
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'This payment could not be marked returned. Try again.', ok: false });
    }
  };

  // 5. Robust PDF Generation & Download
  const handleReviewPayslip = async (slip) => {
    const note = window.prompt('Review note', slip.reviewReason || 'Reviewed and accepted.');
    if (!note) return;
    try {
      setExecuting(true);
      const res = await apiClient.post(`/payslips/${slip._id}/review`, { note });
      setFeedback({ text: res.data?.message || 'Payslip reviewed.', ok: true });
      await fetchRuns();
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'This review could not be saved. Refresh the page and try again.', ok: false });
    } finally {
      setExecuting(false);
    }
  };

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

  const matchesSearch = (slip) => {
    const emp = slip.employeeId;
    const name = `${emp?.firstName || ''} ${emp?.lastName || ''}`.toLowerCase();
    const code = String(emp?.employeeCode || emp?.employeeId || '').toLowerCase();
    const term = search.toLowerCase();
    return name.includes(term) || code.includes(term);
  };
  const filteredPayslips = payslips.filter(matchesSearch);
  const filteredFinalPayslips = finalPayslips.filter(matchesSearch);

  const missingData = Array.isArray(activeRun?.validationErrors) ? activeRun.validationErrors : [];
  const allPayslipsCalculated = payslips.length > 0 && payslips.every((slip) => ['CALCULATED', 'APPROVED', 'PAID', 'RETURNED'].includes(slip.status));
  const hasNeedsReview = payslips.some((slip) => slip.status === 'NEEDS_REVIEW');
  const periodStatus = readiness?.payrollWindow?.periodStatus;
  const monthEnded = periodStatus === 'CLOSED';
  const calculatedThrough = activeRun?.calculatedThrough
    ? String(activeRun.calculatedThrough).slice(0, 10)
    : '';
  const calculatedThroughMonthEnd = Boolean(
    calculatedThrough && readiness?.payrollWindow?.monthEnd && calculatedThrough >= readiness.payrollWindow.monthEnd
  );
  const canApproveRun = activeRun?.status === 'CALCULATED'
    && missingData.length === 0
    && allPayslipsCalculated
    && !hasNeedsReview
    && monthEnded
    && calculatedThroughMonthEnd;
  const readinessBlocking = (readiness?.items || []).filter((i) => i.status === 'blocking');
  const readinessWarnings = (readiness?.items || []).filter((i) => i.status === 'warning');
  const canCalculate = readiness?.ready !== false;

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-12">
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            PAYROLL
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Monthly payroll
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            1. Choose the month. 2. Check salary, joining date, bank and shift. 3. Calculate to preview pay through today. 4. After the month ends, recalculate, then approve and lock.
          </p>
        </div>

        {/* Date Filters & Trigger */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <SearchableSelect
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(Number(e.target.value))}
            className="px-3 py-1.5 bg-white border border-[#E4E7EC] rounded text-xs font-mono font-bold text-[#101828] focus:outline-none focus:border-[#1570EF] shadow-2xs cursor-pointer"
          >
            {monthNames.map((m, idx) => (
              <option key={idx + 1} value={idx + 1}>
                {m}
              </option>
            ))}
          </SearchableSelect>

          <SearchableSelect
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="px-3 py-1.5 bg-white border border-[#E4E7EC] rounded text-xs font-mono font-bold text-[#101828] focus:outline-none focus:border-[#1570EF] shadow-2xs cursor-pointer"
          >
            {[2024, 2025, 2026, 2027].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </SearchableSelect>

          {canManagePayroll && (
            <>
              {(!activeRun || ['DRAFT', 'CALCULATED', 'FAILED'].includes(activeRun.status)) && (
                <button
                  onClick={handleRunPayroll}
                  disabled={executing || !canCalculate}
                  title={!canCalculate ? 'Resolve blocking readiness items first.' : ''}
                  className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                >
                  {executing
                    ? 'PROCESSING ALL EMPLOYEES...'
                    : activeRun?.status === 'CALCULATED'
                      ? 'Recalculate this month'
                      : activeRun?.status === 'FAILED'
                        ? 'Try calculation again'
                        : 'Calculate payroll'}
                </button>
              )}

              {activeRun?.status === 'CALCULATED' && (
                <button
                  onClick={handleApprovePayroll}
                  disabled={executing || !canApproveRun}
                  title={!monthEnded
                    ? 'This month is still open. Calculate to preview pay through today. Approve after the month ends.'
                    : !calculatedThroughMonthEnd
                      ? 'Recalculate after the month ends, then approve.'
                      : !canApproveRun
                        ? 'Every employee must have a calculated payslip before approval.'
                        : 'Approve and lock this payroll run'}
                  className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#1570EF] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                >
                  Approve and lock
                </button>
              )}

              {activeRun?.status === 'APPROVED' && (
                <button
                  onClick={handleReverseRun}
                  disabled={executing}
                  className="px-4 py-1.5 bg-white border border-[#F7D4D6] text-[#EE0000] text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
                >
                  ↩ REVERSE RUN
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Readiness checklist */}
      {readiness?.items?.length > 0 && (!activeRun || ['DRAFT', 'FAILED', 'CALCULATED'].includes(activeRun.status)) && (
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#101828]">
              Before you calculate — {monthNames[selectedMonth - 1]} {selectedYear}
            </h2>
            <span className={`text-[10px] font-mono font-bold uppercase ${readiness.ready ? 'text-[#1570EF]' : 'text-[#EE0000]'}`}>
              {readiness.ready ? 'Ready to calculate' : 'Fix the items below first'}
            </span>
          </div>
          <ul className="mt-3 space-y-2">
            {[...readinessBlocking, ...readinessWarnings].map((item) => (
              <li key={item.key} className="text-xs text-[#475467]">
                <span className={`font-mono font-bold mr-2 ${item.status === 'blocking' ? 'text-[#EE0000]' : 'text-[#B45309]'}`}>
                  {item.status === 'blocking' ? 'Must fix' : 'Check'}
                </span>
                {item.label}
                {Array.isArray(item.missing) && item.missing.length > 0 && (
                  <span className="block mt-1 text-[11px] text-[#888]">
                    {item.missing.slice(0, 5).map((m) => m.employeeName || m.employeeId).join(', ')}
                    {item.missing.length > 5 ? ` +${item.missing.length - 5} more` : ''}
                    {' · '}
                    <a className="text-[#1570EF] underline" href="/company-admin/employees">Fix in Workforce</a>
                  </span>
                )}
              </li>
            ))}
            {readinessBlocking.length === 0 && readinessWarnings.length === 0 && (
              <li className="text-xs text-[#1570EF] font-mono">All checklist items OK.</li>
            )}
          </ul>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div className={`p-3 text-xs font-mono rounded border ${
          feedback.ok
            ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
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
              <p className="mt-1 text-xs text-[#475467]">Payroll cannot be approved or completed until every listed employee has the required data.</p>
            </div>
            <span className="font-mono text-lg font-bold text-[#EE0000]">{missingData.length} blocked</span>
          </div>
          <div className="mt-3 overflow-x-auto rounded border border-[#F7D4D6] bg-white">
            <table className="w-full text-left text-xs"><thead className="bg-[#F7D4D6] text-[10px] font-mono uppercase text-[#EE0000]"><tr><th className="px-3 py-2">Employee</th><th className="px-3 py-2">Required action</th></tr></thead><tbody className="divide-y divide-[#F7D4D6]">{missingData.map((item) => <tr key={item.employeeId}><td className="px-3 py-2 font-bold text-[#101828]">{item.employeeName || item.employeeId}</td><td className="px-3 py-2 text-[#475467]">{item.reason || 'Complete the required payroll data.'}</td></tr>)}</tbody></table>
          </div>
        </div>
      )}

      {canManagePayroll && variableRows.length > 0 && (
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-4 shadow-2xs">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#101828]">
            Units and performance for {monthNames[selectedMonth - 1]} {selectedYear}
          </h2>
          <p className="mt-1 text-xs text-[#475467]">
            Per-unit pay uses the units recorded here. Performance pay adds the metric bonus on top of the prorated base.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]">
                <tr>
                  <th className="px-3 py-2">Employee</th>
                  <th className="px-3 py-2">Pay type</th>
                  <th className="px-3 py-2">This month</th>
                  <th className="px-3 py-2 text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {variableRows.map((row) => (
                  <tr key={row.employeeId}>
                    <td className="px-3 py-2 font-bold text-[#101828]">{row.employeeName}</td>
                    <td className="px-3 py-2 font-mono text-[#475467]">
                      {row.payMode === 'PER_UNIT' ? `Per ${row.unitLabel || 'unit'}` : `Performance · ${row.metricSource || 'metric'}`}
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.payMode === 'PER_UNIT' ? row.unitsWorked : row.metricValue}
                        onChange={(event) => {
                          const value = event.target.value;
                          setVariableRows((current) => current.map((item) => (
                            item.employeeId === row.employeeId
                              ? { ...item, ...(row.payMode === 'PER_UNIT' ? { unitsWorked: value } : { metricValue: value }) }
                              : item
                          )));
                        }}
                        className="w-32 rounded border border-[#E4E7EC] px-2 py-1 font-mono text-xs"
                        placeholder={row.payMode === 'PER_UNIT' ? row.unitLabel || 'units' : row.metricSource || 'metric'}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={variableSavingId === row.employeeId}
                        onClick={async () => {
                          setVariableSavingId(row.employeeId);
                          setFeedback(null);
                          try {
                            await apiClient.post('/salary-types/variable-input', {
                              employeeId: row.employeeId,
                              month: Number(selectedMonth),
                              year: Number(selectedYear),
                              unitsWorked: row.payMode === 'PER_UNIT' ? Number(row.unitsWorked || 0) : 0,
                              metricValue: row.payMode === 'PERFORMANCE_BASED' ? Number(row.metricValue || 0) : 0,
                            });
                            setFeedback({ ok: true, text: `${row.employeeName} saved for this month. Recalculate payroll to use it.` });
                            await fetchVariableInputs();
                            await fetchReadiness();
                          } catch (err) {
                            setFeedback({ ok: false, text: err.response?.data?.message || 'The monthly figure could not be saved. Check the amount and try again.' });
                          } finally {
                            setVariableSavingId(null);
                          }
                        }}
                        className="rounded bg-[#101828] px-2.5 py-1 text-[10px] font-mono font-bold text-white disabled:opacity-50"
                      >
                        {row.recorded ? 'Update' : 'Save'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {periodStatus === 'OPEN' && (
        <div className="rounded border border-[#EFF4FF] bg-[#F3F8FF] p-3 text-xs text-[#1570EF]">
          Preview only. Pay is counted through {readiness?.payrollWindow?.today || 'today'}. Approve and lock after {monthNames[selectedMonth - 1]} ends, then recalculate so the full month is included.
        </div>
      )}
      {periodStatus === 'CLOSED' && activeRun?.status === 'CALCULATED' && !calculatedThroughMonthEnd && (
        <div className="rounded border border-[#F5E6C8] bg-[#FFF8EB] p-3 text-xs text-[#8A6100]">
          This month has ended. Recalculate before approve and lock, so pay covers the full month.
        </div>
      )}
      {activeRun?.status === 'CALCULATED' && missingData.length === 0 && !allPayslipsCalculated && (
        <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs text-[#1570EF]">Approval is locked until every employee has a calculated payslip. Calculated slips: {payslips.filter((slip) => slip.status === 'CALCULATED').length} of {payslips.length}.</div>
      )}

      {/* 2. Top Stats Ribbon */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">STATUS</span>
          <div className="text-xl font-bold font-mono text-[#101828] mt-1">
            {activeRun ? activeRun.status : 'Not started'}
          </div>
          <div className="text-[10px] text-[#475467] mt-0.5">
            {activeRun?.lockedAt ? `Locked on ${new Date(activeRun.lockedAt).toLocaleDateString()}` : 'Awaiting calculation/approval'}
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">PAY BEFORE DEDUCTIONS</span>
          <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">
            {formatAmount(totalGross)} <span className="text-xs font-normal text-[#475467]">PKR</span>
          </div>
          <div className="text-[10px] text-[#475467] mt-0.5">Employed-day pay for everyone</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">TOTAL DEDUCTIONS</span>
          <div className="text-xl font-bold font-mono text-[#EE0000] mt-1">
            {formatAmount(totalDeductions)} <span className="text-xs font-normal text-[#475467]">PKR</span>
          </div>
          <div className="text-[10px] text-[#EE0000] mt-0.5">Absent days, unpaid leave, late, loans</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">NET PAY</span>
          <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">
            {formatAmount(totalNet)} <span className="text-xs font-normal text-[#475467]">PKR</span>
          </div>
          <div className="text-[10px] text-[#1570EF] mt-0.5">Payable across {payslips.length} employees</div>
        </div>
      </div>

      {/* Disbursement (locked runs) */}
      {activeRun && ['APPROVED', 'PAID'].includes(activeRun.status) && disbursement && (
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-4 shadow-2xs space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-[#101828]">Disbursement</h2>
              <p className="text-[11px] text-[#475467] mt-0.5">
                Unpaid {disbursement.totals?.unpaidCount || 0} · Paid {disbursement.totals?.paidCount || 0}
                {disbursement.totals?.returnedCount ? ` · Returned ${disbursement.totals.returnedCount}` : ''}
                {' · '}Total unpaid {formatAmount(disbursement.totals?.unpaid || 0)} PKR
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canExportDisbursement && (
                <>
                  <button type="button" onClick={() => handleExportDisbursement('BANK')} className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[10px] font-mono font-bold">Excel Bank</button>
                  <button type="button" onClick={() => handleExportDisbursement('CASH')} className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[10px] font-mono font-bold">Excel Cash</button>
                  <button type="button" onClick={() => handleExportDisbursement('CHEQUE')} className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[10px] font-mono font-bold">Excel Cheque</button>
                </>
              )}
            </div>
          </div>

          {activeRun.status === 'APPROVED' && (
            <div className="flex flex-wrap items-end gap-2 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3">
              <label className="text-[10px] font-mono uppercase text-[#475467]">
                Paid date
                <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} className="mt-1 block px-2 py-1 border border-[#E4E7EC] rounded text-xs bg-white" />
              </label>
              <label className="text-[10px] font-mono uppercase text-[#475467] flex-1 min-w-[160px]">
                Bank reference
                <input type="text" value={bankReference} onChange={(e) => setBankReference(e.target.value)} className="mt-1 block w-full px-2 py-1 border border-[#E4E7EC] rounded text-xs bg-white" placeholder="FT / cheque no." />
              </label>
              <button
                type="button"
                onClick={handleMarkPaid}
                disabled={executing || markPaidBusy || unpaidDisbursementRows.length === 0}
                className="px-4 py-1.5 bg-[#1570EF] text-white text-xs font-mono font-bold rounded disabled:opacity-50"
              >
                {markPaidBusy ? 'MARKING…' : selectedPaidIds.length ? `MARK ${selectedPaidIds.length} PAID` : 'MARK ALL UNPAID'}
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded border border-[#E4E7EC]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]">
                <tr>
                  <th className="px-2 py-2">{activeRun.status === 'APPROVED' ? 'Sel' : ''}</th>
                  <th className="px-2 py-2">Code</th>
                  <th className="px-2 py-2">Name</th>
                  <th className="px-2 py-2">CNIC</th>
                  <th className="px-2 py-2">Dept</th>
                  <th className="px-2 py-2">Bank</th>
                  <th className="px-2 py-2">Title</th>
                  <th className="px-2 py-2">Account</th>
                  <th className="px-2 py-2">Net</th>
                  <th className="px-2 py-2">Method</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Warn</th>
                  <th className="px-2 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {(disbursement.rows || []).map((row) => {
                  const unpaid = ['APPROVED', 'RETURNED'].includes(row.status);
                  const warns = Object.entries(row.warnings || {}).filter(([, v]) => v).map(([k]) => k);
                  return (
                    <tr key={row.payslipId} className={row.status === 'RETURNED' ? 'bg-[#FFF7ED]' : ''}>
                      <td className="px-2 py-2">
                        {activeRun.status === 'APPROVED' && unpaid && (
                          <input
                            type="checkbox"
                            checked={selectedPaidIds.includes(row.payslipId)}
                            onChange={(e) => {
                              setSelectedPaidIds((prev) =>
                                e.target.checked ? [...prev, row.payslipId] : prev.filter((id) => id !== row.payslipId)
                              );
                            }}
                          />
                        )}
                      </td>
                      <td className="px-2 py-2 font-mono">{row.employeeCode}</td>
                      <td className="px-2 py-2 font-bold">{row.employeeName}</td>
                      <td className="px-2 py-2 font-mono">{row.cnic || '—'}</td>
                      <td className="px-2 py-2">{row.departmentName || '—'}</td>
                      <td className="px-2 py-2">{row.bankName || '—'}</td>
                      <td className="px-2 py-2">{row.accountTitle || '—'}</td>
                      <td className="px-2 py-2 font-mono">{row.accountNumberMasked || '—'}</td>
                      <td className="px-2 py-2 font-mono font-bold text-[#1570EF]">{formatAmount(row.netPay)}</td>
                      <td className="px-2 py-2 font-mono">{row.paymentMethod}</td>
                      <td className="px-2 py-2 font-mono text-[10px]">{row.status}</td>
                      <td className="px-2 py-2 text-[10px] text-[#B45309]">{warns.join(', ') || '—'}</td>
                      <td className="px-2 py-2 text-right">
                        {activeRun.status === 'APPROVED' && unpaid && (
                          <button type="button" onClick={() => handleReturnPayslip(row.payslipId)} className="text-[10px] font-mono text-[#EE0000] underline">
                            Return
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-mono font-bold text-xs">
                  <td colSpan={8} className="px-2 py-2 text-right">TOTAL</td>
                  <td className="px-2 py-2 text-[#1570EF]">{formatAmount(disbursement.totals?.all || 0)}</td>
                  <td colSpan={4}></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 3. Search Bar */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex justify-between items-center shadow-2xs">
        <input
          type="text"
          placeholder="Search employee name or code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-sm px-3 py-1.5 border border-[#E4E7EC] rounded text-xs focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/40 font-sans"
        />
        <span className="text-xs font-mono text-[#475467]">
          Salary slips: <b className="text-[#101828]">{filteredPayslips.length}</b>
        </span>
      </div>

      {/* 4. Payslips Table */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4">Present</th>
                <th className="py-3 px-4">Absent</th>
                <th className="py-3 px-4">Pay before deductions</th>
                <th className="py-3 px-4">Tax</th>
                <th className="py-3 px-4">Deductions</th>
                <th className="py-3 px-4">Net pay</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center font-mono text-xs text-[#475467]">
                    Loading payroll...
                  </td>
                </tr>
              ) : filteredPayslips.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center select-none">
                    <div className="font-mono text-xs text-[#475467]">
                      No payslips found for {monthNames[selectedMonth - 1]} {selectedYear}.
                    </div>
                    <p className="text-[11px] text-[#667085] mt-1 max-w-md mx-auto">
                      Calculate payroll to see employed days, present, absent, tax, and net pay for this month.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredPayslips.map((slip) => {
                  const emp = slip.employeeId;
                  const gross = slipGross(slip);
                  const deductions = slipDeductions(slip);
                  const net = parseAmount(slip.netPay);
                  const tax = parseAmount(slip.deductions?.taxPlaceholder);
                  const isDownloading = pdfLoadingId === slip._id;

                  return (
                    <tr key={slip._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                      {/* Employee Profile */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#101828]">
                          {emp ? `${emp.firstName || ''} ${emp.lastName || ''}`.trim() : (slip.employeeName || 'Staff Member')}
                        </div>
                        <div className="text-[10px] font-mono text-[#475467]">
                          {emp?.employeeCode || emp?.employeeId || 'EMP'} • {emp?.userId?.email || 'Active'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-[#101828]">{slip.payableDays ?? 0}</td>
                      <td className="py-3.5 px-4 font-mono text-[#1570EF]">{slip.attendanceSummary?.presentDays ?? 0}</td>
                      <td className="py-3.5 px-4 font-mono text-[#EE0000]">{slip.attendanceSummary?.absentDays ?? 0}</td>

                      {/* Gross */}
                      <td className="py-3.5 px-4 font-mono font-semibold text-[#101828]">
                        {formatAmount(gross)} <span className="text-[10px] text-[#475467]">PKR</span>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-[#EE0000]">
                        -{formatAmount(tax)} <span className="text-[10px] text-[#475467]">PKR</span>
                      </td>

                      {/* Deductions */}
                      <td className="py-3.5 px-4 font-mono text-[#EE0000]">
                        -{formatAmount(deductions)} <span className="text-[10px] text-[#475467]">PKR</span>
                      </td>

                      {/* Net Pay */}
                      <td className="py-3.5 px-4 font-mono font-bold text-[#1570EF]">
                        {formatAmount(net)} <span className="text-[10px] text-[#475467]">PKR</span>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase border ${
                          slip.status === 'NEEDS_REVIEW'
                            ? 'bg-[#FFF4CC] text-[#8A6100] border-[#F5E6C8]'
                            : slip.status === 'APPROVED' || slip.status === 'PAID'
                            ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                            : 'bg-[#EFF4FF] text-[#1570EF] border-[#E4E7EC]'
                        }`}>
                          {slip.status}
                        </span>
                        {slip.status === 'NEEDS_REVIEW' && slip.reviewReason && (
                          <p className="mt-1 max-w-[180px] text-[10px] text-[#8A6100]">{slip.reviewReason}</p>
                        )}
                        {slip.settlementKind === 'DEFERRED_ARREARS' && (
                          <span className="mt-1 block text-[9px] font-bold uppercase text-[#1570EF]">DEFERRED_ARREARS</span>
                        )}
                        {parseAmount(slip.arrearsPay) > 0 && (
                          <span className="mt-1 block text-[9px] font-bold uppercase text-[#1570EF]">Arrears Pay</span>
                        )}
                        {parseAmount(slip.unrecoveredDeductions) > 0 && (
                          <span className="mt-1 block text-[9px] font-bold uppercase text-[#8A6100]">Unrecovered {formatAmount(slip.unrecoveredDeductions)}</span>
                        )}
                      </td>

                      {/* Actions: Inspect & PDF */}
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <button
                          onClick={() => setInspectSlip(slip)}
                          className="px-2.5 py-1 bg-white hover:bg-[#F8FAFC] border border-[#E4E7EC] text-[#101828] text-[10px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
                        >
                          View slip
                        </button>
                        {canManagePayroll && slip.status === 'NEEDS_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => handleReviewPayslip(slip)}
                            className="px-2.5 py-1 bg-[#1570EF] text-white text-[10px] font-mono font-bold rounded"
                          >
                            Mark reviewed
                          </button>
                        )}

                        <button
                          onClick={() => handleDownloadPdf(slip)}
                          disabled={isDownloading}
                          className="px-2.5 py-1 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#1570EF] text-[10px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs disabled:opacity-50"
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

      <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
        <div className="px-4 py-3 border-b border-[#E4E7EC]">
          <h3 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">Final settlement payslips</h3>
          <p className="mt-1 text-[11px] text-[#475467]">
            Employees who completed exit this month. These slips are paid on exit and are not part of the monthly run.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4">Net pay</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs">
              {filteredFinalPayslips.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center font-mono text-xs text-[#475467]">
                    No final settlement payslips for {monthNames[selectedMonth - 1]} {selectedYear}.
                  </td>
                </tr>
              ) : (
                filteredFinalPayslips.map((slip) => {
                  const emp = slip.employeeId;
                  return (
                    <tr key={slip._id}>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#101828]">
                          {emp ? `${emp.firstName || ''} ${emp.lastName || ''}`.trim() : 'Staff Member'}
                        </div>
                        <div className="text-[10px] font-mono text-[#475467]">
                          {emp?.employeeCode || emp?.employeeId || 'EMP'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono">{slip.payableDays ?? 0} / {slip.totalBasisDays || 0}</td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#1570EF]">{formatAmount(slip.netPay)} PKR</td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase border ${
                          slip.status === 'NEEDS_REVIEW'
                            ? 'bg-[#FFF4CC] text-[#8A6100] border-[#F5E6C8]'
                            : 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                        }`}>
                          {slip.status}
                        </span>
                        {slip.status === 'NEEDS_REVIEW' && (
                          <p className="mt-1 max-w-[220px] text-[10px] text-[#8A6100]">
                            {slip.reviewReason || 'Deductions exceed final earnings. Review this slip before the exit can be completed.'}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => setInspectSlip(slip)}
                          className="px-2.5 py-1 bg-white hover:bg-[#F8FAFC] border border-[#E4E7EC] text-[#101828] text-[10px] font-mono font-bold rounded"
                        >
                          View slip
                        </button>
                        {canManagePayroll && slip.status === 'NEEDS_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => handleReviewPayslip(slip)}
                            className="px-2.5 py-1 bg-[#1570EF] text-white text-[10px] font-mono font-bold rounded"
                          >
                            Mark reviewed
                          </button>
                        )}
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
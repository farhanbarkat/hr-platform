import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { PERMISSIONS } from '../../config/permissions.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

export default function LoanManagementDesk() {
  const { hasPermission, user } = useAuth();
  const isHRorAdmin = hasPermission(PERMISSIONS.FINANCE.READ_EXPENSE)
    || ['COMPANY_ADMIN', 'ADMIN', 'HR', 'MANAGER', 'SUPER_ADMIN'].includes(String(user?.role || '').toUpperCase());
  const canApproveLoan = hasPermission(PERMISSIONS.FINANCE.APPROVE_LOAN) || hasPermission('payroll.run');
  const isManagerReviewer = String(user?.role || '').toUpperCase() === 'MANAGER' && !canApproveLoan;
  const openLoanStatuses = ['PENDING', 'APPLIED', 'PENDING_MANAGER', 'PENDING_HR'];
  const canReviewLoan = (loan) => {
    if (loan.status === 'PENDING_MANAGER') return isManagerReviewer || String(user?.role || '').toUpperCase() === 'MANAGER';
    return canApproveLoan && ['PENDING', 'APPLIED', 'PENDING_HR'].includes(loan.status);
  };
  const canApplyForLoan = hasPermission(PERMISSIONS.FINANCE.CREATE_LOAN);

  const [activeTab, setActiveTab] = useState(isHRorAdmin ? 'company-loans' : 'my-loans');
  const [loading, setLoading] = useState(false);
  const [companyLoans, setCompanyLoans] = useState([]);
  const [myLoans, setMyLoans] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [requestTypeFilter, setRequestTypeFilter] = useState('');

  // Modals
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [preApprovalModal, setPreApprovalModal] = useState(null); // { loan, flags, payoffDate }
  const [rejectModalLoanId, setRejectModalLoanId] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [repaymentsDrawer, setRepaymentsDrawer] = useState(null); // { loan, items: [] }

  // Apply Form State
  const [applyForm, setApplyForm] = useState({
    requestType: 'LOAN',
    principal: '',
    tenureMonths: 12,
    purpose: '',
  });

  const [feedback, setFeedback] = useState({ text: '', ok: true });

  // 1. Fetch Company Loans (HR / Admin)
  const fetchCompanyLoans = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (requestTypeFilter) params.set('requestType', requestTypeFilter);
      const query = params.toString() ? `/loans?${params.toString()}` : '/loans';
      const res = await apiClient.get(query);
      if (!res?.data) throw new Error('Access denied or data unavailable');
      setCompanyLoans(res.data?.data || []);
    } catch (err) {
      console.warn('Company loans could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, requestTypeFilter]);

  // 2. Fetch Personal Loans (ESS)
  const fetchMyLoans = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/loans/my-loans');
      if (!res?.data) throw new Error('Access denied or data unavailable');
      setMyLoans(res.data?.data || []);
    } catch (err) {
      console.warn('Personal loans could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'company-loans' && isHRorAdmin) {
      fetchCompanyLoans();
    } else {
      fetchMyLoans();
    }
  }, [activeTab, isHRorAdmin, fetchCompanyLoans, fetchMyLoans]);

  useLiveRefresh(() => {
    if (activeTab === 'company-loans' && isHRorAdmin) return fetchCompanyLoans();
    return fetchMyLoans();
  });

  // Handle Apply Loan (ESS)
  const handleApplyLoan = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setFeedback({ text: '', ok: true });

      await apiClient.post('/loans/apply', {
        requestType: applyForm.requestType,
        principal: parseFloat(applyForm.principal),
        tenureMonths: applyForm.requestType === 'SALARY_ADVANCE' ? 1 : parseInt(applyForm.tenureMonths, 10),
        purpose: applyForm.purpose,
      });

      setFeedback({ text: applyForm.requestType === 'SALARY_ADVANCE' ? 'Salary advance request submitted. Your manager will review it first.' : 'Loan application submitted. Your manager will review it first.', ok: true });
      setIsApplyModalOpen(false);
      setApplyForm({ requestType: 'LOAN', principal: '', tenureMonths: 12, purpose: '' });
      fetchMyLoans();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Loan application could not be submitted. Check the details and try again.',
        ok: false,
      });
    } finally {
      setLoading(false);
    }
  };

  // Pre-Approval Check
  const handleCheckPreApproval = async (loanId) => {
    try {
      setLoading(true);
      const res = await apiClient.get(`/loans/pre-approval-check/${loanId}`);
      setPreApprovalModal(res.data?.data || null);
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'This loan could not be checked. Refresh the page and try again.',
        ok: false,
      });
    } finally {
      setLoading(false);
    }
  };

  // Process Approval or Rejection
  const handleProcessDecision = async (loanId, decision, reason = '') => {
    try {
      setLoading(true);
      await apiClient.patch(`/loans/${loanId}/approval`, {
        decision,
        rejectionReason: reason,
      });

      setFeedback({
        text: decision === 'APPROVED'
          ? 'The loan request was approved. If a manager approved it, HR still needs to review it.'
          : 'The loan request was rejected. The employee can see this decision.',
        ok: true,
      });

      setPreApprovalModal(null);
      setRejectModalLoanId(null);
      setRejectionReason('');
      fetchCompanyLoans();
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || `This loan could not be updated. Refresh the page and try again.`,
        ok: false,
      });
    } finally {
      setLoading(false);
    }
  };

  // Fetch Repayment History
  const handleViewRepayments = async (loan) => {
    try {
      setLoading(true);
      const res = await apiClient.get(`/loans/${loan._id}/repayments`);
      setRepaymentsDrawer({
        loan,
        items: res.data?.data || [],
      });
    } catch (err) {
      setFeedback({
        text: err.response?.data?.message || 'Repayment history could not be loaded. Refresh the page and try again.',
        ok: false,
      });
    } finally {
      setLoading(false);
    }
  };

  // Portfolio KPIs (Admin)
  const totalDisbursed = companyLoans
    .filter((l) => ['APPROVED', 'COMPLETED'].includes(l.status))
    .reduce((acc, l) => acc + (parseFloat(l.principal?.toString()) || 0), 0);

  const totalOutstanding = companyLoans
    .filter((l) => ['APPROVED', 'ACTIVE'].includes(l.status))
    .reduce((acc, l) => acc + (parseFloat(l.remainingBalance?.toString()) || 0), 0);

  const pendingCount = companyLoans.filter((l) => openLoanStatuses.includes(l.status)).length;

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            CAPITAL DISBURSEMENTS & PAYROLL ADVANCES // LOAN DESK
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Loan & Advance Management
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Administer enterprise loan sanctions, contract expiry risk evaluations, and payroll recovery according to company auto-deduct policy.
          </p>
        </div>

        {canApplyForLoan && <button
          onClick={() => setIsApplyModalOpen(true)}
          className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-all shadow-xs"
        >
          + APPLY FOR LOAN
        </button>}
      </div>

      {feedback.text && (
        <div
          className={`p-3 rounded text-xs font-mono border ${
            feedback.ok
              ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]'
              : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Tabs Switcher */}
      <div className="flex border-b border-[#E4E7EC] gap-6 text-xs font-mono">
        {isHRorAdmin && (
          <button
            onClick={() => setActiveTab('company-loans')}
            className={`pb-2.5 transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'company-loans'
                ? 'border-b-2 border-[#1570EF] font-bold text-[#101828]'
                : 'text-[#475467] hover:text-[#101828]'
            }`}
          >
            <span>COMPANY DISBURSEMENT DIRECTORY</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.2 bg-[#1570EF] text-white rounded-full text-[9px]">
                {pendingCount}
              </span>
            )}
          </button>
        )}
        <button
          onClick={() => setActiveTab('my-loans')}
          className={`pb-2.5 transition-all cursor-pointer ${
            activeTab === 'my-loans'
              ? 'border-b-2 border-[#1570EF] font-bold text-[#101828]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          MY LOAN PORTFOLIO (ESS)
        </button>
      </div>

      {/* TAB 1: COMPANY LOANS DIRECTORY (ADMIN/HR) */}
      {activeTab === 'company-loans' && isHRorAdmin && (
        <div className="space-y-6">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-4 rounded-lg border border-[#E4E7EC] shadow-2xs">
              <span className="text-[10px] font-mono text-[#475467] uppercase block">
                Total Sanctioned Principal
              </span>
              <div className="text-xl font-bold font-mono text-[#101828] mt-1">
                {totalDisbursed.toLocaleString()}{' '}
                <span className="text-xs font-normal text-[#475467]">PKR</span>
              </div>
              <span className="text-[9.5px] font-mono text-[#1570EF] mt-1 block">
                Active & completed lifecycles
              </span>
            </div>

            <div className="bg-white p-4 rounded-lg border border-[#E4E7EC] shadow-2xs">
              <span className="text-[10px] font-mono text-[#475467] uppercase block">
                Outstanding Principal Due
              </span>
              <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">
                {totalOutstanding.toLocaleString()}{' '}
                <span className="text-xs font-normal text-[#475467]">PKR</span>
              </div>
              <span className="text-[9.5px] font-mono text-[#475467] mt-1 block">
                Scheduled for payroll EMI recovery
              </span>
            </div>

            <div className="bg-white p-4 rounded-lg border border-[#E4E7EC] shadow-2xs">
              <span className="text-[10px] font-mono text-[#475467] uppercase block">
                Pending Loan Petitions
              </span>
              <div className="text-xl font-bold font-mono text-[#EE0000] mt-1">
                {pendingCount}
              </div>
              <span className="text-[9.5px] font-mono text-[#475467] mt-1 block">
                Awaiting pre-approval evaluation
              </span>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex items-center justify-between bg-white p-3.5 rounded-lg border border-[#E4E7EC]">
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="text-[#475467]">Filter Status:</span>
              {['', 'PENDING', 'PENDING_MANAGER', 'PENDING_HR', 'APPLIED', 'APPROVED', 'ACTIVE', 'COMPLETED', 'REJECTED'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#101828] text-white'
                      : 'bg-[#F8FAFC] border border-[#E4E7EC] text-[#475467] hover:text-[#101828]'
                  }`}
                >
                  {st || 'ALL'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[10px] font-mono">
              {[
                ['', 'ALL REQUESTS'],
                ['SALARY_ADVANCE', 'SALARY ADVANCES'],
                ['LOAN', 'INSTALLMENT LOANS'],
              ].map(([type, label]) => (
                <button
                  key={type || 'all'}
                  onClick={() => setRequestTypeFilter(type)}
                  className={`px-2.5 py-1 rounded border ${
                    requestTypeFilter === type
                      ? 'bg-[#1570EF] text-white border-[#1570EF]'
                      : 'bg-[#F8FAFC] text-[#475467] border-[#E4E7EC]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Loans Directory Table */}
          <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] text-[#475467] uppercase">
                  <tr>
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-3">Request Type</th>
                    <th className="py-3 px-3">Principal</th>
                    <th className="py-3 px-3">Tenure / Monthly EMI</th>
                    <th className="py-3 px-3">Remaining Balance</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Applied Date</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-[#475467]">
                        Querying loan ledger telemetry...
                      </td>
                    </tr>
                  ) : companyLoans.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center py-8 text-[#475467]">
                        No loans match the current filter.
                      </td>
                    </tr>
                  ) : (
                    companyLoans.map((l) => {
                      const emp = l.employeeId || {};
                      const principal = parseFloat(l.principal?.toString() || 0);
                      const balance = parseFloat(l.remainingBalance?.toString() || 0);
                      const emi = parseFloat(l.monthlyEmi?.toString() || 0);

                      return (
                        <tr key={l._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                          <td className="py-3 px-4 font-sans">
                            <div className="font-bold text-[#101828] text-xs">
                              {emp.firstName ? `${emp.firstName} ${emp.lastName || ''}` : 'Employee'}
                            </div>
                            <div className="text-[10px] font-mono text-[#475467]">
                              {emp.employeeId || emp.email || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded border bg-[#EFF4FF] text-[#101828] border-[#EFF4FF]">
                              {l.requestType === 'SALARY_ADVANCE' ? 'Salary Advance' : 'Installment Loan'}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-bold text-[#101828]">
                            {principal.toLocaleString()} PKR
                          </td>
                          <td className="py-3 px-3">
                            <div>{l.tenureMonths} Months</div>
                            <span className="text-[10px] text-[#1570EF] font-semibold">
                              {emi.toLocaleString()} PKR/mo
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-bold text-[#101828]">
                              {balance.toLocaleString()} PKR
                            </span>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`text-[9px] font-bold px-2 py-0.5 rounded border ${
                                l.status === 'APPROVED'
                                  ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                                  : l.status === 'COMPLETED'
                                  ? 'bg-[#F8FAFC] text-[#101828] border-[#E4E7EC]'
                                  : l.status === 'REJECTED'
                                  ? 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]'
                                  : 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                              }`}
                            >
                              {l.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[#475467]">
                            {new Date(l.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-4 text-right space-x-1.5">
                            {canReviewLoan(l) ? (
                              <button
                                onClick={() => handleCheckPreApproval(l._id)}
                                className="px-2.5 py-1 bg-[#101828] hover:bg-[#101828] text-white rounded text-[10px] font-bold cursor-pointer transition-colors"
                              >
                                {l.status === 'PENDING_MANAGER' && !canApproveLoan ? 'Review for HR' : 'Review & Approve'}
                              </button>
                            ) : (
                              <button
                                onClick={() => handleViewRepayments(l)}
                                className="px-2 py-1 bg-white hover:bg-[#F8FAFC] border border-[#E4E7EC] text-[#101828] rounded text-[10px] font-bold cursor-pointer"
                              >
                                View Ledger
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
        </div>
      )}

      {/* TAB 2: MY LOANS (ESS VIEW) */}
      {activeTab === 'my-loans' && (
        <div className="space-y-4">
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-5 shadow-2xs">
            <h3 className="text-sm font-bold text-[#101828]">Active & Historical Advances</h3>
            <p className="text-xs text-[#475467] mt-0.5 font-mono">
              Payroll recovery follows the company loan and advance auto-deduct setting.
            </p>

            <div className="mt-4 space-y-3">
              {myLoans.length === 0 ? (
                <div className="py-12 text-center text-xs font-mono text-[#475467] border border-dashed border-[#E4E7EC] rounded">
                  You have no loan or salary advance records.
                </div>
              ) : (
                myLoans.map((l) => {
                  const principal = parseFloat(l.principal?.toString() || 0);
                  const balance = parseFloat(l.remainingBalance?.toString() || 0);
                  const emi = parseFloat(l.monthlyEmi?.toString() || 0);
                  const paid = principal - balance;
                  const percentPaid = principal > 0 ? Math.min(100, Math.round((paid / principal) * 100)) : 0;

                  return (
                    <div key={l._id} className="p-4 bg-[#F8FAFC] border border-[#E4E7EC] rounded-lg">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-base font-bold text-[#101828] font-mono">
                              {principal.toLocaleString()} PKR
                            </span>
                            <span
                              className={`text-[9px] font-bold font-mono px-2 py-0.5 rounded border ${
                                l.status === 'APPROVED'
                                  ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                                  : l.status === 'COMPLETED'
                                  ? 'bg-white text-[#101828] border-[#E4E7EC]'
                                  : l.status === 'REJECTED'
                                  ? 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]'
                                  : 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                              }`}
                            >
                              {l.status}
                            </span>
                            <span className="text-[9px] font-bold font-mono px-2 py-0.5 rounded border bg-[#EFF4FF] text-[#101828] border-[#EFF4FF]">
                              {l.requestType === 'SALARY_ADVANCE' ? 'Salary Advance' : 'Installment Loan'}
                            </span>
                          </div>
                          <div className="text-xs text-[#475467] mt-1 font-sans">
                            Purpose: <span className="text-[#101828]">{l.purpose || 'Personal Support'}</span>
                          </div>
                        </div>

                        <div className="text-left sm:text-right font-mono text-xs">
                          <span className="text-[#475467] block text-[10px]">MONTHLY RECOVERY:</span>
                          <span className="font-bold text-[#1570EF]">
                            {emi.toLocaleString()} PKR / Month
                          </span>
                        </div>
                      </div>

                      {/* Repayment Progress Bar */}
                      {l.status === 'APPROVED' && (
                        <div className="mt-4 pt-3 border-t border-[#E4E7EC]/60">
                          <div className="flex justify-between text-[10px] font-mono text-[#475467] mb-1">
                            <span>Paid: {paid.toLocaleString()} PKR ({percentPaid}%)</span>
                            <span>Remaining Balance: {balance.toLocaleString()} PKR</span>
                          </div>
                          <div className="w-full h-2 bg-[#E4E7EC] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#1570EF] rounded-full transition-all duration-500"
                              style={{ width: `${percentPaid}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {l.rejectionReason && (
                        <div className="mt-2 p-2 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded text-[11px] font-sans">
                          Reason: {l.rejectionReason}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: APPLY FOR LOAN (ESS) */}
      {isApplyModalOpen && canApplyForLoan && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-6 max-w-md w-full shadow-lg font-sans">
            <h3 className="text-sm font-bold text-[#101828]">Apply for Company Advance / Loan</h3>
            <p className="text-xs text-[#475467] mt-1 font-mono">
              Subject to company policy and active employment contract validation.
            </p>

            <form onSubmit={handleApplyLoan} className="space-y-4 mt-4 text-xs">
              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Request type
                </label>
                <select
                  value={applyForm.requestType}
                  onChange={(e) => setApplyForm({ ...applyForm, requestType: e.target.value, tenureMonths: e.target.value === 'SALARY_ADVANCE' ? 1 : 12 })}
                  className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] font-mono"
                >
                  <option value="LOAN">Installment loan</option>
                  <option value="SALARY_ADVANCE">Salary advance</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Requested Principal (PKR)
                </label>
                <input
                  type="number"
                  required
                  min="1000"
                  step="500"
                  value={applyForm.principal}
                  onChange={(e) => setApplyForm({ ...applyForm, principal: e.target.value })}
                  placeholder="e.g. 150000"
                  className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Tenure (Months)
                </label>
                <SearchableSelect
                  value={applyForm.tenureMonths}
                  onChange={(e) => setApplyForm({ ...applyForm, tenureMonths: e.target.value })}
                  className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] font-mono"
                >
                  <option value={3}>3 Months</option>
                  <option value={6}>6 Months</option>
                  <option value={12}>12 Months (1 Year)</option>
                  <option value={24}>24 Months (2 Years)</option>
                </SearchableSelect>
              </div>

              {/* Live EMI calculation preview */}
              {applyForm.principal && (
                <div className="p-3 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono">
                  <span className="text-[#475467] block text-[9.5px]">ESTIMATED MONTHLY EMI:</span>
                  <span className="text-base font-bold text-[#1570EF]">
                    {(parseFloat(applyForm.principal) / parseInt(applyForm.tenureMonths, 10)).toFixed(2)}{' '}
                    PKR / mo
                  </span>
                </div>
              )}

              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
                  Reason / Purpose of Advance
                </label>
                <textarea
                  rows="2"
                  required
                  value={applyForm.purpose}
                  onChange={(e) => setApplyForm({ ...applyForm, purpose: e.target.value })}
                  placeholder="Medical expenses, home renovation, education..."
                  className="w-full p-2.5 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 font-mono">
                <button
                  type="button"
                  onClick={() => setIsApplyModalOpen(false)}
                  className="px-3 py-2 border border-[#E4E7EC] rounded text-[#475467] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white font-bold rounded cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Submitting...' : 'Submit Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: PRE-APPROVAL AUDIT CHECK & DECISION (ADMIN/HR) */}
      {preApprovalModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-6 max-w-lg w-full shadow-lg font-sans">
            <div className="flex justify-between items-start pb-3 border-b border-[#E4E7EC]">
              <div>
                <span className="text-[9.5px] font-mono uppercase tracking-wider text-[#475467] font-bold">
                  PRE-APPROVAL RISK EVALUATION
                </span>
                <h3 className="text-sm font-bold text-[#101828] mt-0.5">
                  Sanction Review:{' '}
                  {preApprovalModal.loan?.employeeId?.firstName}{' '}
                  {preApprovalModal.loan?.employeeId?.lastName}
                </h3>
              </div>
              <button
                onClick={() => setPreApprovalModal(null)}
                className="text-[#475467] hover:text-[#101828] text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 bg-[#F8FAFC] rounded border border-[#E4E7EC] font-mono">
                <div>
                  <span className="text-[#475467] block text-[9.5px]">PRINCIPAL:</span>
                  <span className="font-bold text-[#101828]">
                    {parseFloat(preApprovalModal.loan?.principal?.toString() || 0).toLocaleString()} PKR
                  </span>
                </div>
                <div>
                  <span className="text-[#475467] block text-[9.5px]">TENURE & EMI:</span>
                  <span className="font-bold text-[#1570EF]">
                    {preApprovalModal.loan?.tenureMonths} Mo @{' '}
                    {parseFloat(preApprovalModal.loan?.monthlyEmi?.toString() || 0).toLocaleString()}{' '}
                    PKR
                  </span>
                </div>
              </div>

              {/* Warning Flags */}
              {preApprovalModal.flags?.length > 0 ? (
                <div className="space-y-2">
                  {preApprovalModal.flags.map((flag, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] rounded text-xs"
                    >
                      <div className="font-mono font-bold text-[10px] uppercase">
                        ⚠️ {flag.code} ({flag.severity})
                      </div>
                      <div className="mt-1 font-sans">{flag.message}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] rounded text-xs font-mono">
                  ✓ No contract risk flags detected. Repayment concludes within contract tenure.
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E7EC] font-mono">
                <button
                  onClick={() => {
                    setRejectModalLoanId(preApprovalModal.loan._id);
                    setPreApprovalModal(null);
                  }}
                  className="px-3 py-1.5 bg-[#EE0000] hover:bg-[#C50000] text-white font-bold rounded cursor-pointer text-xs"
                >
                  Reject
                </button>
                <button
                  onClick={() => handleProcessDecision(preApprovalModal.loan._id, 'APPROVED')}
                  disabled={loading}
                  className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#1570EF] text-white font-bold rounded cursor-pointer text-xs disabled:opacity-50"
                >
                  {loading ? 'Processing...' : (preApprovalModal.loan?.status === 'PENDING_MANAGER' && !canApproveLoan ? 'Approve for HR' : 'Approve & Sanction')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: REJECTION REASON */}
      {rejectModalLoanId && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-5 max-w-sm w-full shadow-lg font-sans">
            <h3 className="text-sm font-bold text-[#EE0000]">Reject Loan Petition</h3>
            <p className="text-xs text-[#475467] mt-1 font-mono">
              Audit reason required for employee portal record.
            </p>
            <div className="mt-3">
              <textarea
                rows="3"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Contract tenure insufficient, probation period, or policy threshold..."
                className="w-full p-2 text-xs border border-[#E4E7EC] rounded outline-none focus:border-[#EE0000]"
              />
            </div>
            <div className="flex justify-end gap-2 mt-3 text-xs font-mono">
              <button
                onClick={() => {
                  setRejectModalLoanId(null);
                  setRejectionReason('');
                }}
                className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[#475467] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleProcessDecision(rejectModalLoanId, 'REJECT', rejectionReason)}
                disabled={!rejectionReason.trim()}
                className="px-4 py-1.5 bg-[#EE0000] hover:bg-[#C50000] text-white font-bold rounded cursor-pointer disabled:opacity-50"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER: REPAYMENT LEDGER (TICKET-030) */}
      {repaymentsDrawer && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-end z-50">
          <div className="bg-white w-full max-w-md h-full p-6 shadow-xl overflow-y-auto border-l border-[#E4E7EC] flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-center pb-4 border-b border-[#E4E7EC]">
                <div>
                  <span className="text-[10px] font-mono text-[#475467] uppercase font-bold">
                    REPAYMENT AUDIT LEDGER
                  </span>
                  <h3 className="text-base font-bold text-[#101828]">
                    {repaymentsDrawer.loan?.employeeId?.firstName}{' '}
                    {repaymentsDrawer.loan?.employeeId?.lastName}
                  </h3>
                </div>
                <button
                  onClick={() => setRepaymentsDrawer(null)}
                  className="text-gray-400 hover:text-gray-700 text-lg cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="my-4 space-y-2">
                {repaymentsDrawer.items.length === 0 ? (
                  <div className="py-12 text-center text-xs font-mono text-[#475467]">
                    No payroll deductions executed yet for this loan.
                  </div>
                ) : (
                  repaymentsDrawer.items.map((item) => (
                    <div
                      key={item._id}
                      className="p-3 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono space-y-1"
                    >
                      <div className="flex justify-between font-bold text-[#101828]">
                        <span>Deduction: {parseFloat(item.amount?.toString() || 0).toLocaleString()} PKR</span>
                        <span className="text-[#1570EF]">PROCESSED ✓</span>
                      </div>
                      <div className="flex justify-between text-[10px] text-[#475467]">
                        <span>
                          Principal: {parseFloat(item.principalBefore?.toString() || 0).toLocaleString()} &rarr;{' '}
                          {parseFloat(item.principalAfter?.toString() || 0).toLocaleString()} PKR
                        </span>
                        <span>{new Date(item.repaymentDate).toLocaleDateString()}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <button
              onClick={() => setRepaymentsDrawer(null)}
              className="w-full py-2 bg-[#101828] text-white text-xs font-mono font-bold rounded cursor-pointer mt-4"
            >
              Close Ledger
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
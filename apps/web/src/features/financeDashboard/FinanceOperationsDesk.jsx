import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import ApproveExpenseModal from './ApproveExpenseModal.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

export default function FinanceOperationsDesk() {
  const { user, hasPermission } = useAuth();
  const role = String(user?.role || '').toUpperCase();
  const isHrReviewer = ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'HR'].includes(role)
    || hasPermission('*')
    || hasPermission('payroll.run')
    || (hasPermission('finance.view_dashboard') && hasPermission('finance.approve_expense'));
  const canReviewQueue = ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'HR', 'MANAGER'].includes(role)
    || hasPermission('finance.approve_expense');
  const openStatuses = ['PENDING', 'PENDING_MANAGER', 'PENDING_HR'];

  const [activeTab, setActiveTab] = useState(
    ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(user?.role) ? 'claims' : 'my-claims'
  );
  const [loading, setLoading] = useState(false);
  const [claimsQueue, setClaimsQueue] = useState([]);
  const [myClaims, setMyClaims] = useState([]);
  const [statusFilter, setStatusFilter] = useState('PENDING');

  // Modals / Drawers
  const [isNewClaimModalOpen, setIsNewClaimModalOpen] = useState(false);
  const [rejectingClaimId, setRejectingClaimId] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvingClaim, setApprovingClaim] = useState(null);

  // Form states
  const [claimForm, setClaimForm] = useState({ category: 'TRAVEL', amount: '', description: '' });
  const [receiptFile, setReceiptFile] = useState(null);

  const [feedback, setFeedback] = useState({ text: '', ok: true });

  // Fetch the employee reimbursement queue.
  const fetchClaimsQueue = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get(`/expenses/queue?status=${statusFilter}`);
      setClaimsQueue(res.data?.data || []);
    } catch (err) {
      console.warn('Claims queue could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  // Fetch the signed-in employee's own claims.
  const fetchMyClaims = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/expenses/my-claims');
      setMyClaims(res.data?.data || []);
    } catch (err) {
      console.warn('Personal claims could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (activeTab === 'claims') fetchClaimsQueue();
      if (activeTab === 'my-claims') fetchMyClaims();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [activeTab, fetchClaimsQueue, fetchMyClaims]);

  useLiveRefresh(() => {
    if (activeTab === 'claims') return fetchClaimsQueue();
    return fetchMyClaims();
  });

  // Handle Claims Actions (Approve / Reject)
  const handleReviewClaim = async (id, action, reason = '', settlement = {}) => {
    try {
      await apiClient.patch(`/expenses/${id}/action`, {
        action,
        rejectionReason: reason,
        ...settlement,
      });
      setFeedback({
        text: String(action).toUpperCase() === 'APPROVE'
          ? 'The expense was approved. If a manager approved it, HR still needs to review it.'
          : 'The expense was rejected. The employee can see this decision.',
        ok: true,
      });
      setRejectingClaimId(null);
      setApprovingClaim(null);
      setRejectionReason('');
      fetchClaimsQueue();
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || `This expense could not be updated. Refresh the page and try again.`, ok: false });
    }
  };

  // Submit Expense Claim
  const handleSubmitClaim = async (e) => {
    e.preventDefault();
    try {
      let receiptDocumentId = null;
      if (receiptFile) {
        const employeeId = user?.employeeId || user?.employee?._id;
        const form = new FormData();
        form.append('file', receiptFile);
        form.append('employeeId', employeeId);
        form.append('documentType', 'OTHER');
        const confirmed = await apiClient.post('/documents/upload', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        receiptDocumentId = confirmed.data?.data?._id;
      }

      await apiClient.post('/expenses', { ...claimForm, receiptDocumentId });
      setFeedback({ text: 'Expense claim dispatched for manager approval.', ok: true });
      setIsNewClaimModalOpen(false);
      setClaimForm({ category: 'TRAVEL', amount: '', description: '' });
      setReceiptFile(null);
      if (activeTab === 'my-claims') fetchMyClaims();
    } catch (err) {
      setFeedback({ text: err.response?.data?.message || 'Claim could not be submitted. Check the details and try again.', ok: false });
    }
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            EMPLOYEE SUPPORT // REIMBURSEMENTS
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Expense Claims
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Submit, review, and track employee reimbursement claims.
          </p>
        </div>
      </div>

      {feedback.text && (
        <div className={`p-3 rounded text-xs font-mono border ${
          feedback.ok ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {feedback.text}
        </div>
      )}
      {/* Tabs Switcher */}
      <div className="flex border-b border-[#E4E7EC] gap-6 text-xs font-mono">
        {canReviewQueue ? <button
          onClick={() => setActiveTab('claims')}
          className={`pb-2.5 transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'claims'
              ? 'border-b-2 border-[#1570EF] font-bold text-[#101828]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>REIMBURSEMENT QUEUE</span>
          {claimsQueue.filter((c) => ['PENDING', 'PENDING_MANAGER', 'PENDING_HR'].includes(c.status)).length > 0 && (
            <span className="px-1.5 py-0.2 bg-[#1570EF] text-white rounded-full text-[9px]">
              {claimsQueue.filter((c) => ['PENDING', 'PENDING_MANAGER', 'PENDING_HR'].includes(c.status)).length}
            </span>
          )}
        </button> : null}
        <button
          onClick={() => setActiveTab('my-claims')}
          className={`pb-2.5 transition-all cursor-pointer ${
            activeTab === 'my-claims'
              ? 'border-b-2 border-[#1570EF] font-bold text-[#101828]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          MY EXPENSE CLAIMS
        </button>
      </div>

      {/* Reimbursement approval queue */}
      {activeTab === 'claims' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white p-3.5 rounded-lg border border-[#E4E7EC]">
            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="text-[#475467]">Filter by Status:</span>
              {['PENDING', 'PENDING_MANAGER', 'PENDING_HR', 'APPROVED', 'REJECTED', 'QUEUED_FOR_PAYROLL', 'PAID_INSTANTLY'].map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#101828] text-white'
                      : 'bg-[#F8FAFC] border border-[#E4E7EC] text-[#475467] hover:text-[#101828]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Claims Table */}
          <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] text-[#475467] uppercase">
                  <tr>
                    <th className="py-3 px-4">Claimant Employee</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Amount</th>
                    <th className="py-3 px-3">Description</th>
                    <th className="py-3 px-3">Date</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="text-center py-8 text-[#475467]">
                        Querying claims approval queue...
                      </td>
                    </tr>
                  ) : claimsQueue.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center py-8 text-[#475467]">
                        No {statusFilter.toLowerCase()} expense claims in this tenant.
                      </td>
                    </tr>
                  ) : (
                    claimsQueue.map((claim) => {
                      const emp = claim.employeeId || {};
                      const isSelf =
                        emp.userId?.toString() === user?._id?.toString() ||
                        emp._id?.toString() === user?.employeeId?.toString() ||
                        (emp.email && emp.email.toLowerCase() === user?.email?.toLowerCase());

                      return (
                        <tr key={claim._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                          <td className="py-3 px-4 font-sans">
                            <div className="font-bold text-[#101828] text-xs">
                              {emp.firstName ? `${emp.firstName} ${emp.lastName || ''}` : 'Employee'}
                            </div>
                            <div className="text-[10px] font-mono text-[#475467]">{emp.email}</div>
                          </td>
                          <td className="py-3 px-3">
                            <span className="text-[9.5px] px-2 py-0.5 rounded bg-[#F8FAFC] border border-[#E4E7EC] font-bold text-[#1570EF]">
                              {claim.category}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-bold text-[#101828]">
                            {claim.amount?.toLocaleString()} PKR
                          </td>
                          <td className="py-3 px-3 max-w-xs truncate text-[#475467] font-sans text-xs">
                            {claim.description}
                          </td>
                          <td className="py-3 px-3 text-[#475467]">
                            {new Date(claim.createdAt).toLocaleDateString()}
                          </td>
                          <td className="py-3 px-3">
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${
                              claim.status === 'APPROVED' && claim.settlementStatus === 'PAID_INSTANTLY'
                                ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                                : claim.status === 'APPROVED' && claim.settlementStatus === 'QUEUED_FOR_PAYROLL'
                                ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                                : claim.status === 'APPROVED' && claim.settlementStatus === 'ADJUSTED_IN_PAYROLL'
                                ? 'bg-[#EFF4FF] text-[#175CD3] border-[#EFF4FF]'
                                : claim.status === 'REJECTED'
                                ? 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]'
                                : 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                            }`}>
                              {claim.status === 'APPROVED' ? ({
                                PAID_INSTANTLY: 'Paid Instantly',
                                QUEUED_FOR_PAYROLL: 'Queued for Next Payroll',
                                ADJUSTED_IN_PAYROLL: 'Settled in Payslip',
                              }[claim.settlementStatus] || 'Approved') : claim.status}
                              {claim.settlementStatus === 'ADJUSTED_IN_PAYROLL' && claim.adjustedPayslipId?.period
                                ? ` (${claim.adjustedPayslipId.period.month}/${claim.adjustedPayslipId.period.year})`
                                : ''}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            {openStatuses.includes(claim.status) ? (
                              isSelf ? (
                                <span className="text-[9.5px] text-[#475467] italic">Self-Claim Guard</span>
                              ) : isHrReviewer && claim.status === 'PENDING_MANAGER' ? (
                                <span className="text-[10px] text-[#475467]">Waiting for manager</span>
                              ) : !isHrReviewer && claim.status !== 'PENDING_MANAGER' && claim.status !== 'PENDING' ? (
                                <span className="text-[10px] text-[#475467]">Waiting for HR</span>
                              ) : (
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    onClick={() => {
                                      if (isHrReviewer || claim.status !== 'PENDING_MANAGER') setApprovingClaim(claim);
                                      else handleReviewClaim(claim._id, 'APPROVE');
                                    }}
                                    className="px-2 py-1 bg-[#1570EF] hover:bg-[#1570EF] text-white rounded text-[10px] font-bold cursor-pointer"
                                  >
                                    {claim.status === 'PENDING_MANAGER' && !isHrReviewer ? 'Approve for HR' : 'Approve'}
                                  </button>
                                  <button
                                    onClick={() => setRejectingClaimId(claim._id)}
                                    className="px-2 py-1 bg-[#EE0000] hover:bg-[#C50000] text-white rounded text-[10px] font-bold cursor-pointer"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )
                            ) : (
                              <span className="text-[10px] text-[#475467]">
                                {claim.approvedBy?.name ? `By ${claim.approvedBy.name}` : 'Closed'}
                              </span>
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

      {/* Personal expense claims */}
      {activeTab === 'my-claims' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-white p-3.5 rounded-lg border border-[#E4E7EC]">
            <span className="text-xs font-mono text-[#475467]">Self-Service Claims Archive</span>
            <button
              onClick={() => setIsNewClaimModalOpen(true)}
              className="px-3 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer"
            >
              + Submit New Claim
            </button>
          </div>

          <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] text-[#475467] uppercase">
                  <tr>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-3">Amount</th>
                    <th className="py-3 px-3">Description</th>
                    <th className="py-3 px-3">Submission Date</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4">Remarks / Rejection</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7]">
                  {myClaims.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-8 text-[#475467]">
                        You haven't submitted any expense claims yet.
                      </td>
                    </tr>
                  ) : (
                    myClaims.map((c) => (
                      <tr key={c._id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                        <td className="py-3 px-4 font-bold text-[#1570EF]">{c.category}</td>
                        <td className="py-3 px-3 font-bold text-[#101828]">{c.amount?.toLocaleString()} PKR</td>
                        <td className="py-3 px-3 text-[#475467] font-sans text-xs">{c.description}</td>
                        <td className="py-3 px-3 text-[#475467]">{new Date(c.createdAt).toLocaleDateString()}</td>
                        <td className="py-3 px-3">
                          <span className={`text-[9px] font-bold px-2 py-0.5 rounded border ${
                            c.status === 'APPROVED' && c.settlementStatus === 'PAID_INSTANTLY' ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]' :
                            c.status === 'APPROVED' && c.settlementStatus === 'QUEUED_FOR_PAYROLL' ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]' :
                            c.status === 'APPROVED' && c.settlementStatus === 'ADJUSTED_IN_PAYROLL' ? 'bg-[#EFF4FF] text-[#175CD3] border-[#EFF4FF]' :
                            c.status === 'REJECTED' ? 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]' :
                            'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                          }`}>
                            {c.status === 'APPROVED' ? ({
                              PAID_INSTANTLY: 'Paid Instantly',
                              QUEUED_FOR_PAYROLL: 'Queued for Next Payroll',
                              ADJUSTED_IN_PAYROLL: 'Settled in Payslip',
                            }[c.settlementStatus] || 'Approved') : c.status}
                            {c.settlementStatus === 'ADJUSTED_IN_PAYROLL' && c.adjustedPayslipId?.period
                              ? ` (${c.adjustedPayslipId.period.month}/${c.adjustedPayslipId.period.year})`
                              : ''}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#EE0000] text-xs font-sans">
                          {c.rejectionReason || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Submit Claim */}
      {isNewClaimModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-5 max-w-md w-full shadow-lg font-sans">
            <h3 className="text-sm font-bold text-[#101828]">Submit Expense Claim</h3>
            <form onSubmit={handleSubmitClaim} className="space-y-3 mt-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">Category</label>
                  <SearchableSelect
                    value={claimForm.category}
                    onChange={(e) => setClaimForm({ ...claimForm, category: e.target.value })}
                    className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                  >
                    <option value="TRAVEL">Travel / Taxi</option>
                    <option value="MEALS">Client Meals</option>
                    <option value="EQUIPMENT">Equipment</option>
                    <option value="OFFICE_SUPPLIES">Office Supplies</option>
                    <option value="TRAINING">Training</option>
                    <option value="OTHER">Other</option>
                  </SearchableSelect>
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">Amount (PKR)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={claimForm.amount}
                    onChange={(e) => setClaimForm({ ...claimForm, amount: e.target.value })}
                    className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">Business Purpose & Details</label>
                <textarea
                  rows="3"
                  required
                  value={claimForm.description}
                  onChange={(e) => setClaimForm({ ...claimForm, description: e.target.value })}
                  placeholder="Explain the expense business justification..."
                  className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                />
              </div>
              <div>
                <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">Receipt (Optional)</label>
                <input
                  type="file"
                  accept="image/*,.pdf"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                  className="w-full rounded border border-[#E4E7EC] bg-white p-2 text-xs"
                />
                {receiptFile && <p className="mt-1 text-[10px] text-[#475467]">Selected: {receiptFile.name}</p>}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNewClaimModalOpen(false)}
                  className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[#475467] font-mono cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-mono font-bold rounded cursor-pointer"
                >
                  Dispatch Claim
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Reject Reason */}
      <ApproveExpenseModal
        claim={approvingClaim}
        onClose={() => setApprovingClaim(null)}
        onApprove={(settlement) => handleReviewClaim(approvingClaim._id, 'APPROVE', '', settlement)}
      />

      {rejectingClaimId && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#E4E7EC] p-5 max-w-sm w-full shadow-lg font-sans">
            <h3 className="text-sm font-bold text-[#EE0000]">Reject Expense Claim</h3>
            <p className="text-xs text-[#475467] mt-1 font-mono">
              Provide a clear audit reason for rejecting this claim.
            </p>
            <div className="mt-3">
              <textarea
                rows="3"
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Missing valid tax invoice or exceeds policy limit."
                className="w-full p-2 text-xs border border-[#E4E7EC] rounded outline-none focus:border-[#EE0000]"
              />
            </div>
            <div className="flex justify-end gap-2 mt-3 text-xs font-mono">
              <button
                onClick={() => {
                  setRejectingClaimId(null);
                  setRejectionReason('');
                }}
                className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[#475467] cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleReviewClaim(rejectingClaimId, 'REJECT', rejectionReason)}
                disabled={!rejectionReason.trim()}
                className="px-4 py-1.5 bg-[#EE0000] hover:bg-[#C50000] text-white font-bold rounded cursor-pointer disabled:opacity-50"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
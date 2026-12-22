import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

export default function ApproveExpenseModal({ claim, onClose, onApprove }) {
  const [reimbursementMode, setReimbursementMode] = useState('INSTANT_PAYOUT');
  const [payoutReference, setPayoutReference] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState(claim?.receiptDocumentId?.fileUrl || '');

  useEffect(() => {
    const receiptId = claim?.receiptDocumentId?._id || claim?.receiptDocumentId;
    if (!receiptId) return undefined;
    let cancelled = false;
    apiClient.get(`/documents/${receiptId}/download-url`)
      .then((res) => {
        if (!cancelled) setReceiptUrl(res.data?.data?.downloadUrl || '');
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [claim]);

  if (!claim) return null;

  const employee = claim.employeeId || {};
  const employeeName = `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || 'Employee';

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      await onApprove({ reimbursementMode, payoutReference, adminNote });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <form onSubmit={submit} className="w-full max-w-lg space-y-4 rounded-lg border border-[#EBEBEB] bg-white p-5 shadow-2xl">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#4D4D4D]">Expense settlement</span>
          <h2 className="mt-1 text-lg font-bold text-[#171717]">Approve &amp; Settle Expense</h2>
        </div>
        <div className="grid grid-cols-3 gap-3 rounded border border-[#EBEBEB] bg-[#FAFAFA] p-3 text-xs">
          <div><span className="block text-[9px] uppercase text-[#4D4D4D]">Employee</span><strong>{employeeName}</strong></div>
          <div><span className="block text-[9px] uppercase text-[#4D4D4D]">Category</span><strong>{claim.category}</strong></div>
          <div><span className="block text-[9px] uppercase text-[#4D4D4D]">Amount</span><strong>{Number(claim.amount || 0).toLocaleString()} PKR</strong></div>
        </div>
        {receiptUrl && (
          <a href={receiptUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded border border-[#EBEBEB]">
            <img src={receiptUrl} alt="Expense receipt" className="max-h-40 w-full object-contain bg-[#FAFAFA]" />
          </a>
        )}
        <div className="space-y-2">
          {[
            ['INSTANT_PAYOUT', 'Pay Instantly (Cash / Bank Transfer)', 'Disburse now and record immediately in the finance ledger.'],
            ['PAYROLL_ADJUSTMENT', 'Adjust in Next Payroll', 'Queue reimbursement to be added automatically to the employee’s next monthly payslip.'],
          ].map(([value, title, subtitle]) => (
            <label key={value} className={`flex cursor-pointer gap-3 rounded border p-3 ${reimbursementMode === value ? 'border-[#0070F3] bg-[#D3E5FF]' : 'border-[#EBEBEB]'}`}>
              <input type="radio" name="reimbursementMode" value={value} checked={reimbursementMode === value} onChange={(event) => setReimbursementMode(event.target.value)} />
              <span><strong className="block text-xs text-[#171717]">{title}</strong><span className="text-[11px] text-[#4D4D4D]">{subtitle}</span></span>
            </label>
          ))}
        </div>
        {reimbursementMode === 'INSTANT_PAYOUT' && (
          <input value={payoutReference} onChange={(event) => setPayoutReference(event.target.value)} placeholder="Transaction / Voucher Ref (optional)" className="w-full rounded border border-[#EBEBEB] p-2 text-xs outline-none focus:border-[#0070F3]" />
        )}
        <textarea value={adminNote} onChange={(event) => setAdminNote(event.target.value)} placeholder="Admin note (optional)" rows="2" className="w-full rounded border border-[#EBEBEB] p-2 text-xs outline-none focus:border-[#0070F3]" />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-[#EBEBEB] px-3 py-1.5 text-xs font-bold">Cancel</button>
          <button disabled={submitting} className="rounded bg-[#0070F3] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">{submitting ? 'Saving...' : 'Approve & Settle'}</button>
        </div>
      </form>
    </div>
  );
}

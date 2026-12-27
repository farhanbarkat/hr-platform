import React, { useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function PayslipAdjustmentModal({ slip, onClose, onSuccess }) {
  const [type, setType] = useState('ADDITION'); // 'ADDITION' | 'DEDUCTION'
  const [category, setCategory] = useState('BONUS');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  if (!slip) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError(null);

      // Audit reason format: "[CATEGORY] user_reason"
      const formattedReason = `[${category}] ${reason.trim()}`;

      await apiClient.post('/payslips/adjustments', {
        payslipId: slip._id,
        employeeId: slip.employeeId?._id || slip.employeeId,
        payrollRunId: slip.payrollRunId,
        type, // Strictly sends 'ADDITION' or 'DEDUCTION'
        amount: Number(amount),
        reason: formattedReason,
      });

      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || 'The payslip adjustment could not be saved. Check the amount and reason, then try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-white border border-[#E4E7EC] rounded-lg shadow-xl w-full max-w-md p-5 font-sans">
        <div className="flex justify-between items-start pb-2 border-b border-[#E4E7EC]">
          <div>
            <h3 className="text-sm font-bold text-[#101828]">Post-Approval Payslip Adjustment</h3>
            <p className="text-xs text-[#475467] mt-0.5 font-mono">
              Immutable entry for {slip.employeeId?.firstName} {slip.employeeId?.lastName}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-[#475467] hover:text-[#101828] text-lg font-mono cursor-pointer leading-none"
          >
            &times;
          </button>
        </div>

        {error && (
          <div className="p-2.5 mt-3 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] rounded text-xs font-mono">
            ⚠️ {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 mt-4 text-xs">
          {/* Schema Enum Match: ADDITION vs DEDUCTION */}
          <div>
            <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
              Adjustment Flow (Schema Type)
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setType('ADDITION');
                  setCategory('BONUS');
                }}
                className={`py-2 px-3 rounded text-xs font-mono font-bold border transition-all cursor-pointer ${
                  type === 'ADDITION'
                    ? 'bg-[#EFF4FF] border-[#1570EF] text-[#1570EF]'
                    : 'bg-[#F8FAFC] border-[#E4E7EC] text-[#475467]'
                }`}
              >
                + ADDITION (Credit)
              </button>
              <button
                type="button"
                onClick={() => {
                  setType('DEDUCTION');
                  setCategory('PENALTY');
                }}
                className={`py-2 px-3 rounded text-xs font-mono font-bold border transition-all cursor-pointer ${
                  type === 'DEDUCTION'
                    ? 'bg-[#F7D4D6] border-[#EE0000] text-[#EE0000]'
                    : 'bg-[#F8FAFC] border-[#E4E7EC] text-[#475467]'
                }`}
              >
                - DEDUCTION (Debit)
              </button>
            </div>
          </div>

          {/* Sub-Category for Audit Details */}
          <div>
            <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
              Category Reason Tag
            </label>
            <SearchableSelect
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full p-2 border border-[#E4E7EC] rounded outline-none font-mono focus:border-[#1570EF]"
            >
              {type === 'ADDITION' ? (
                <>
                  <option value="BONUS">Bonus / Reward</option>
                  <option value="ARREARS">Arrears / Backpay</option>
                  <option value="INCENTIVE">Performance Incentive</option>
                  <option value="EXPENSE_REIMBURSEMENT">Approved Expense Settlement</option>
                </>
              ) : (
                <>
                  <option value="PENALTY">Late / Disciplinary Fine</option>
                  <option value="UNPAID_ABSENCE">Unrecorded Absence</option>
                  <option value="LOAN_CORRECTION">Loan EMI Recovery Adj.</option>
                  <option value="TAX_ADJUSTMENT">Tax Under-withholding</option>
                </>
              )}
            </SearchableSelect>
          </div>

          {/* Amount */}
          <div>
            <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
              Amount (PKR)
            </label>
            <input
              type="number"
              required
              min="1"
              step="1"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 5000"
              className="w-full p-2 border border-[#E4E7EC] rounded outline-none font-mono focus:border-[#1570EF]"
            />
          </div>

          {/* Mandatory Reason */}
          <div>
            <label className="text-[10px] font-mono uppercase text-[#475467] block mb-1">
              Audit Reason & Justification
            </label>
            <textarea
              rows="3"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Provide exact business rationale for auditing records..."
              className="w-full p-2 border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 font-mono">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 border border-[#E4E7EC] rounded text-[#475467] cursor-pointer hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-bold rounded cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Logging...' : 'Confirm Adjustment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
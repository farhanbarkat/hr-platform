import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const PRESETS = [
  { id: 'IT_AGENCY', title: 'IT / Agency', blurb: '15-minute grace and the current minute-based late deduction.' },
  { id: 'RETAIL_CHAIN', title: 'Retail chain', blurb: 'Shorter grace for shop-floor shifts. Late pay stays minute-based until you change it.' },
  { id: 'FACTORY_SHIFT', title: 'Factory shift', blurb: 'Tighter grace for production shifts. You can switch late penalties after applying.' },
  { id: 'CUSTOM', title: 'Custom', blurb: 'Start from the current company rules and edit every field.' },
];

const field = 'mt-1 w-full rounded border border-[#E4E7EC] p-2 text-sm';

export default function CompanyPoliciesPanel() {
  const { user } = useAuth();
  const role = String(user?.role || '').toUpperCase();
  const [policy, setPolicy] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const load = async () => {
    const res = await apiClient.get('/company/policy');
    setPolicy(res.data?.data?.policy || null);
    setCanEdit(Boolean(res.data?.data?.canEdit) && ['COMPANY_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(role));
  };

  useEffect(() => {
    load().catch((err) => setFeedback({ ok: false, text: err.response?.data?.message || 'Company policy could not be loaded.' }));
  }, []);

  const patch = (section, key, value) => {
    setPolicy((prev) => ({ ...prev, [section]: { ...(prev?.[section] || {}), [key]: value } }));
  };

  const save = async () => {
    try {
      setSaving(true);
      setFeedback(null);
      const res = await apiClient.put('/company/policy', policy);
      setPolicy(res.data?.data?.policy || policy);
      setFeedback({ ok: true, text: res.data?.message || 'Policy saved. Changes apply to future payroll runs.' });
    } catch (err) {
      setFeedback({ ok: false, text: err.response?.data?.message || 'Policy could not be saved.' });
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = async (preset) => {
    try {
      setSaving(true);
      const res = await apiClient.post('/company/policy/preset', { preset });
      setPolicy(res.data?.data?.policy || policy);
      setFeedback({ ok: true, text: res.data?.message || 'Preset applied. You can still edit every field.' });
    } catch (err) {
      setFeedback({ ok: false, text: err.response?.data?.message || 'Preset could not be applied.' });
    } finally {
      setSaving(false);
    }
  };

  if (!policy) {
    return <div className="rounded border border-[#E4E7EC] bg-white p-6 text-sm text-[#475467]">Loading company policies...</div>;
  }

  const late = policy.latePolicy || {};
  const attendance = policy.attendance || {};
  const overtime = policy.overtimePolicy || {};
  const payroll = policy.payrollPolicy || {};
  const leavePolicy = policy.leavePolicy || {};

  return (
    <div className="space-y-5">
      <div className="rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs text-[#1570EF]">
        Policy changes apply to future attendance punches and payroll runs. Locked payslips keep the snapshot from Approve & Lock.
        CompanyPolicy is the source of truth for grace minutes, half-day hours, leave quotas, and payroll proration. Working Hours only stores the company clock and weekly offs.
        Existing companies keep minute-based late deductions until DAY_CUT, FIXED_AMOUNT, or LEAVE_DEDUCT is selected.
      </div>
      {!canEdit && (
        <div className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-xs text-[#475467]">
          HR can review these policies. Only a Company Admin can change them. Any later save applies to future punches and payroll runs; locked payslips keep their snapshot.
        </div>
      )}
      {feedback && (
        <div className={`rounded border p-3 text-xs ${feedback.ok ? 'border-[#EFF4FF] bg-[#EFF4FF] text-[#1570EF]' : 'border-[#F7D4D6] bg-[#F7D4D6] text-[#EE0000]'}`}>
          {feedback.text}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-4">
        {PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={!canEdit || saving}
            onClick={() => applyPreset(preset.id)}
            className={`rounded-lg border p-3 text-left ${policy.preset === preset.id ? 'border-[#1570EF] bg-white' : 'border-[#E4E7EC] bg-white'} disabled:opacity-60`}
          >
            <div className="text-sm font-bold text-[#101828]">{preset.title}</div>
            <p className="mt-1 text-[11px] text-[#475467]">{preset.blurb}</p>
          </button>
        ))}
      </div>

      <div className="grid gap-4 rounded-lg border border-[#E4E7EC] bg-white p-5 md:grid-cols-2">
        <label className="text-xs font-semibold">Grace minutes
          <input type="number" min="0" max="180" step="1" disabled={!canEdit} value={attendance.graceMinutes ?? 15} onChange={(e) => patch('attendance', 'graceMinutes', Number(e.target.value))} className={field} />
          <span className="mt-1 block font-normal text-[11px] text-[#475467]">Whole minutes after shift start. Example: 15, not 0.25 hours.</span>
        </label>
        <label className="text-xs font-semibold">Half-day minimum (hours)
          <input type="number" min="0.5" max="12" step="0.5" disabled={!canEdit} value={attendance.halfDayMinHours ?? 4} onChange={(e) => patch('attendance', 'halfDayMinHours', Number(e.target.value))} className={field} />
          <span className="mt-1 block font-normal text-[11px] text-[#475467]">Hours, not minutes. 4 means four hours and syncs as 240 minutes.</span>
        </label>
        <label className="text-xs font-semibold">Warning after lates
          <input type="number" min="0" disabled={!canEdit} value={late.warningAfterLates ?? 3} onChange={(e) => patch('latePolicy', 'warningAfterLates', Number(e.target.value))} className={field} />
        </label>
        <label className="text-xs font-semibold">Late penalty mode
          <SearchableSelect disabled={!canEdit} value={late.penaltyMode || 'MINUTE'} onChange={(e) => patch('latePolicy', 'penaltyMode', e.target.value)} className={field}>
            <option value="MINUTE">Minute-based (current default)</option>
            <option value="NONE">No late deduction</option>
            <option value="DAY_CUT">Day cut after N lates</option>
            <option value="FIXED_AMOUNT">Fixed amount after N lates</option>
            <option value="LEAVE_DEDUCT">Deduct leave after N lates</option>
          </SearchableSelect>
        </label>
        <label className="text-xs font-semibold">Penalty after lates
          <input type="number" min="0" disabled={!canEdit} value={late.penaltyAfterLates ?? 3} onChange={(e) => patch('latePolicy', 'penaltyAfterLates', Number(e.target.value))} className={field} />
        </label>
        <label className="text-xs font-semibold">Every Nth late
          <input type="number" min="1" disabled={!canEdit} value={late.everyNthLate ?? 3} onChange={(e) => patch('latePolicy', 'everyNthLate', Number(e.target.value))} className={field} />
        </label>
        <label className="text-xs font-semibold">Weekday OT multiplier
          <input type="number" min="0" step="0.1" disabled={!canEdit} value={overtime.weekdayMultiplier ?? 1.5} onChange={(e) => patch('overtimePolicy', 'weekdayMultiplier', Number(e.target.value))} className={field} />
        </label>
        <label className="text-xs font-semibold">Weekend OT multiplier
          <input type="number" min="0" step="0.1" disabled={!canEdit} value={overtime.weekendMultiplier ?? 2} onChange={(e) => patch('overtimePolicy', 'weekendMultiplier', Number(e.target.value))} className={field} />
        </label>
        <label className="text-xs font-semibold">Proration basis
          <SearchableSelect disabled={!canEdit} value={payroll.prorationBasis || 'CALENDAR'} onChange={(e) => patch('payrollPolicy', 'prorationBasis', e.target.value)} className={field}>
            <option value="CALENDAR">Calendar days (28/29/30/31)</option>
            <option value="WORKING_DAYS">Working days (exclude offs and holidays)</option>
          </SearchableSelect>
        </label>
        <label className="text-xs font-semibold">Payroll cycle days
          <input type="number" min="1" max="31" step="1" disabled={!canEdit} value={payroll.cycleDays ?? 30} onChange={(e) => patch('payrollPolicy', 'cycleDays', Number(e.target.value))} className={field} />
          <span className="mt-1 block font-normal text-[11px] text-[#475467]">1 to 31. Calendar proration still uses the actual month length; this does not replace working-day offs.</span>
        </label>
        <label className="text-xs font-semibold">New joiner cutoff day
          <input type="number" min="1" max="31" disabled={!canEdit} value={payroll.newJoinerCutoffDay ?? 31} onChange={(e) => patch('payrollPolicy', 'newJoinerCutoffDay', Number(e.target.value))} className={field} />
        </label>
        <label className="flex items-center gap-2 text-xs font-semibold">
          <input type="checkbox" disabled={!canEdit} checked={Boolean(payroll.deferPostCutoffToNextCycle)} onChange={(e) => patch('payrollPolicy', 'deferPostCutoffToNextCycle', e.target.checked)} />
          Defer joiners after the cutoff to the next cycle
        </label>
        <label className="text-xs font-semibold">Negative pay mode
          <SearchableSelect disabled={!canEdit} value={payroll.negativePayMode || 'FLOOR_ZERO_CARRY_FORWARD'} onChange={(e) => patch('payrollPolicy', 'negativePayMode', e.target.value)} className={field}>
            <option value="FLOOR_ZERO_CARRY_FORWARD">Floor net pay at 0 and carry unrecovered loan</option>
            <option value="SKIP_LOAN_DEDUCTION">Skip loan deduction this cycle</option>
            <option value="HOLD_PAYSLIP">Hold payslip for review</option>
          </SearchableSelect>
        </label>
        <label className="text-xs font-semibold">Insufficient leave balance
          <SearchableSelect disabled={!canEdit} value={leavePolicy.insufficientBalanceMode || 'REJECT'} onChange={(e) => patch('leavePolicy', 'insufficientBalanceMode', e.target.value)} className={field}>
            <option value="REJECT">Reject the request</option>
            <option value="UNPAID_SPLIT">Keep paid days and mark the rest unpaid</option>
          </SearchableSelect>
        </label>
      </div>

      {(policy.leaveBuckets || []).length > 0 && (
        <div className="rounded-lg border border-[#E4E7EC] bg-white p-5">
          <div className="mb-3 text-sm font-bold">Leave buckets</div>
          <div className="grid gap-3 md:grid-cols-3">
            {policy.leaveBuckets.map((bucket) => (
              <div key={bucket.code} className="rounded border border-[#E4E7EC] p-3 text-xs">
                <div className="font-bold">{bucket.name} · {bucket.code}</div>
                <label className="mt-2 block">Annual quota
                  <input
                    type="number"
                    min="0"
                    disabled={!canEdit}
                    value={bucket.annualQuota ?? 0}
                    onChange={(e) => setPolicy((prev) => ({
                      ...prev,
                      leaveBuckets: prev.leaveBuckets.map((row) => row.code === bucket.code ? { ...row, annualQuota: Number(e.target.value) } : row),
                    }))}
                    className={field}
                  />
                </label>
                <div className="mt-2 text-[#475467]">{bucket.isPaid === false ? 'Unpaid' : 'Paid'} · carry forward {bucket.allowCarryForward ? bucket.maxCarryForward : 0}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {canEdit ? (
        <button type="button" onClick={save} disabled={saving} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
          {saving ? 'Saving...' : 'Save policies'}
        </button>
      ) : (
        <p className="text-xs text-[#475467]">HR can review these policies. Only a Company Admin can change them. Saved changes apply to future payroll runs.</p>
      )}
    </div>
  );
}

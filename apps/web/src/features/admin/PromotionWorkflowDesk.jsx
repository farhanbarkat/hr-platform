import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { localTodayIso } from '../../lib/localDate.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const emptyAllowance = () => ({ name: '', amount: '', isTaxable: true });

const money = (value) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
};

export default function PromotionWorkflowDesk() {
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [salaryTypes, setSalaryTypes] = useState([]);
  const [form, setForm] = useState({
    newDesignation: '',
    newDepartmentId: '',
    effectiveDate: localTodayIso(),
    baseSalary: '',
    currency: 'PKR',
    salaryTypeId: '',
    justification: '',
    allowances: [],
  });

  const allowanceTotal = useMemo(
    () => form.allowances.reduce((sum, allowance) => sum + money(allowance.amount), 0),
    [form.allowances]
  );
  const grossSalary = money(form.baseSalary) + allowanceTotal;
  const netSalary = grossSalary;

  const loadData = async () => {
    try {
      setLoading(true);
      const [employeeResponse, departmentResponse, promotionResponse, salaryTypeResponse] = await Promise.all([
        apiClient.get('/employees?limit=200'),
        apiClient.get('/departments'),
        apiClient.get('/promotions'),
        apiClient.get('/salary-types'),
      ]);
      const employeePayload = employeeResponse.data?.data || employeeResponse.data || [];
      const employeeList = Array.isArray(employeePayload) ? employeePayload : employeePayload.employees || [];
      setEmployees(employeeList);
      const departmentPayload = departmentResponse.data?.data || departmentResponse.data || [];
      setDepartments(Array.isArray(departmentPayload) ? departmentPayload : []);
      const promotionPayload = promotionResponse.data?.data || promotionResponse.data || [];
      setPromotions(Array.isArray(promotionPayload) ? promotionPayload : []);
      const salaryTypePayload = salaryTypeResponse.data?.data || salaryTypeResponse.data || [];
      setSalaryTypes(Array.isArray(salaryTypePayload) ? salaryTypePayload : []);
      if (!selectedEmployeeId && employeeList[0]?._id) setSelectedEmployeeId(employeeList[0]._id);
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Promotion data could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async (employeeId) => {
    if (!employeeId) return;
    try {
      const response = await apiClient.get(`/promotions/employee/${employeeId}`);
      const payload = response.data?.data || response.data || [];
      setHistory(Array.isArray(payload) ? payload : []);
    } catch (error) {
      setHistory([]);
      setFeedback({ ok: false, text: error.response?.data?.message || 'Promotion history could not be loaded. Refresh the page and try again.' });
    }
  };

  useEffect(() => { const timeout = setTimeout(loadData, 0); return () => clearTimeout(timeout); }, []);
  useEffect(() => { const timeout = setTimeout(() => loadHistory(selectedEmployeeId), 0); return () => clearTimeout(timeout); }, [selectedEmployeeId]);

  const createProposal = async (event) => {
    event.preventDefault();
    try {
      setSaving(true);
      setFeedback(null);
      await apiClient.post('/promotions', {
        employeeId: selectedEmployeeId,
        newDesignation: form.newDesignation.trim(),
        newDepartmentId: form.newDepartmentId || null,
        effectiveDate: form.effectiveDate,
        proposedSalary: {
          baseSalary: form.baseSalary,
          grossSalary,
          netSalary,
          currency: form.currency,
          salaryTypeId: form.salaryTypeId || null,
          allowances: form.allowances
            .filter((allowance) => allowance.name.trim() && allowance.amount !== '')
            .map((allowance) => ({ ...allowance, amount: allowance.amount.toString() })),
        },
        justification: form.justification,
      });
      setFeedback({ ok: true, text: 'Promotion sent for approval. After approval, the employee can accept the offer.' });
      setForm((current) => ({
        ...current,
        newDesignation: '',
        baseSalary: '',
        salaryTypeId: '',
        justification: '',
        allowances: [],
      }));
      await loadData();
      await loadHistory(selectedEmployeeId);
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Promotion proposal could not be created. Check the details and try again.' });
    } finally { setSaving(false); }
  };

  const approvePromotion = async (promotionId) => {
    try {
      setSaving(true);
      await apiClient.patch(`/promotions/${promotionId}/approve`);
      setFeedback({ ok: true, text: 'Promotion approved. The offer was sent to the employee.' });
      await loadData();
      await loadHistory(selectedEmployeeId);
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'The promotion could not be approved. Refresh the page and try again.' });
    } finally { setSaving(false); }
  };

  const selectedEmployee = employees.find((employee) => employee._id === selectedEmployeeId);
  const updateAllowance = (index, field, value) => setForm((current) => ({
    ...current,
    allowances: current.allowances.map((allowance, allowanceIndex) => (
      allowanceIndex === index ? { ...allowance, [field]: value } : allowance
    )),
  }));

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 pb-12 font-sans text-[#101828]">
      <div className="border-b border-[#E4E7EC] pb-4">
        <span className="text-[10px] font-mono font-semibold uppercase tracking-widest text-[#475467]">PEOPLE</span>
        <h1 className="mt-1 text-2xl font-serif font-bold">Promotions</h1>
        <p className="mt-1 text-xs text-[#475467]">
          Choose an employee, enter their new job title and pay, then send it for approval. Company owners are not listed here.
        </p>
      </div>
      {feedback && (
        <div className={`rounded border p-3 text-xs ${feedback.ok ? 'border-[#EFF4FF] bg-[#EFF4FF] text-[#1570EF]' : 'border-[#F7D4D6] bg-[#F7D4D6] text-[#EE0000]'}`}>
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[360px_1fr]">
        <section className="rounded-lg border border-[#E4E7EC] bg-white p-5 shadow-2xs">
          <h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">Employee</h2>
          <SearchableSelect
            value={selectedEmployeeId}
            onChange={(event) => setSelectedEmployeeId(event.target.value)}
            disabled={loading}
            className="mt-2 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs"
          >
            <option value="">Select employee...</option>
            {employees.map((employee) => (
              <option key={employee._id} value={employee._id}>
                {employee.firstName} {employee.lastName} - {employee.employeeId || employee.email}
              </option>
            ))}
          </SearchableSelect>
          {selectedEmployee && (
            <div className="mt-4 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-xs">
              <p className="font-bold">Current job title: {selectedEmployee.designation || 'Staff'}</p>
              <p className="text-[#475467]">{selectedEmployee.department?.name || selectedEmployee.departmentId?.name || 'Department not assigned'}</p>
            </div>
          )}
          <p className="mt-4 text-[11px] leading-relaxed text-[#475467]">
            After approval, the employee accepts the offer. Then their job title and salary update.
          </p>
        </section>

        <section className="rounded-lg border border-[#E4E7EC] bg-white p-5 shadow-2xs">
          <h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">Propose a promotion</h2>
          <form onSubmit={createProposal} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                New job title
                <input
                  required
                  value={form.newDesignation}
                  onChange={(event) => setForm({ ...form, newDesignation: event.target.value })}
                  placeholder="e.g. Senior Accountant"
                  className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-sans"
                />
                <span className="mt-1 block font-sans text-[10px] font-normal normal-case text-[#475467]">
                  The designation they will have after promotion.
                </span>
              </label>
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                Starts from
                <input
                  required
                  type="date"
                  value={form.effectiveDate}
                  onChange={(event) => setForm({ ...form, effectiveDate: event.target.value })}
                  className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-sans"
                />
              </label>
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                New department
                <SearchableSelect
                  value={form.newDepartmentId}
                  onChange={(event) => setForm({ ...form, newDepartmentId: event.target.value })}
                  className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans"
                >
                  <option value="">Keep current</option>
                  {departments.map((department) => (
                    <option key={department._id} value={department._id}>{department.name}</option>
                  ))}
                </SearchableSelect>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                New basic salary
                <input
                  required
                  min="0"
                  step="0.01"
                  type="number"
                  value={form.baseSalary}
                  onChange={(event) => setForm({ ...form, baseSalary: event.target.value })}
                  className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-mono"
                />
                <span className="mt-1 block font-sans text-[10px] font-normal normal-case text-[#475467]">
                  Monthly pay before allowances.
                </span>
              </label>
              <label className="text-[10px] font-mono font-bold uppercase text-[#475467]">
                Currency
                <input
                  value={form.currency}
                  onChange={(event) => setForm({ ...form, currency: event.target.value.toUpperCase() })}
                  className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-mono"
                />
              </label>
            </div>

            <div>
              <div className="mb-2 flex justify-between">
                <span className="text-[10px] font-mono font-bold uppercase text-[#475467]">Allowances (optional)</span>
                <button
                  type="button"
                  onClick={() => setForm((current) => ({ ...current, allowances: [...current.allowances, emptyAllowance()] }))}
                  className="text-[10px] font-mono font-bold text-[#1570EF]"
                >
                  + Add allowance
                </button>
              </div>
              <p className="mb-2 text-[11px] text-[#475467]">Leave empty if this promotion does not include extras.</p>
              {form.allowances.length === 0 ? (
                <p className="text-[11px] text-[#475467]">No allowances.</p>
              ) : form.allowances.map((allowance, index) => (
                <div key={index} className="mb-2 grid grid-cols-[1fr_140px_auto] gap-2">
                  <input
                    placeholder="Allowance"
                    value={allowance.name}
                    onChange={(event) => updateAllowance(index, 'name', event.target.value)}
                    className="rounded border border-[#E4E7EC] px-3 py-2 text-xs"
                  />
                  <input
                    placeholder="Amount"
                    type="number"
                    min="0"
                    step="0.01"
                    value={allowance.amount}
                    onChange={(event) => updateAllowance(index, 'amount', event.target.value)}
                    className="rounded border border-[#E4E7EC] px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setForm((current) => ({
                      ...current,
                      allowances: current.allowances.filter((_, allowanceIndex) => allowanceIndex !== index),
                    }))}
                    className="rounded border border-[#E4E7EC] px-2 text-xs text-[#EE0000]"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-mono font-bold uppercase text-[#475467]">Gross pay</p>
                <p className="mt-1 font-mono font-bold">{form.currency} {grossSalary.toLocaleString()}</p>
                <p className="mt-1 text-[11px] text-[#475467]">Basic salary + allowances.</p>
              </div>
              <div>
                <p className="text-[10px] font-mono font-bold uppercase text-[#475467]">Net pay</p>
                <p className="mt-1 font-mono font-bold">{form.currency} {netSalary.toLocaleString()}</p>
                <p className="mt-1 text-[11px] text-[#475467]">Take-home before tax. Payroll subtracts tax and other deductions later.</p>
              </div>
            </div>

            {salaryTypes.length > 0 && (
              <label className="block text-[10px] font-mono font-bold uppercase text-[#475467]">
                How pay is calculated
                <SearchableSelect
                  value={form.salaryTypeId}
                  onChange={(event) => setForm({ ...form, salaryTypeId: event.target.value })}
                  className="mt-1 w-full rounded border border-[#E4E7EC] bg-white px-3 py-2 text-xs font-sans"
                >
                  <option value="">Keep current / fixed monthly</option>
                  {salaryTypes.map((salaryType) => (
                    <option key={salaryType._id} value={salaryType._id}>{salaryType.name}</option>
                  ))}
                </SearchableSelect>
              </label>
            )}

            <label className="block text-[10px] font-mono font-bold uppercase text-[#475467]">
              Why this promotion
              <textarea
                required
                value={form.justification}
                onChange={(event) => setForm({ ...form, justification: event.target.value })}
                rows="2"
                className="mt-1 w-full rounded border border-[#E4E7EC] px-3 py-2 text-xs font-sans"
              />
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || !selectedEmployeeId}
                className="rounded bg-[#1570EF] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Sending...' : 'Send for approval'}
              </button>
            </div>
          </form>
        </section>
      </div>

      <section className="rounded-lg border border-[#E4E7EC] bg-white shadow-2xs">
        <div className="border-b border-[#E4E7EC] bg-[#F8FAFC] px-5 py-3">
          <h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">Waiting for approval</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Job title change</th>
                <th className="px-4 py-3">Starts</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7]">
              {promotions.length === 0 ? (
                <tr><td colSpan="5" className="p-6 text-center text-[#475467]">No promotions yet.</td></tr>
              ) : promotions.map((promotion) => (
                <tr key={promotion._id}>
                  <td className="px-4 py-3 font-bold">{promotion.employeeId?.firstName} {promotion.employeeId?.lastName}</td>
                  <td className="px-4 py-3">{promotion.previousDesignation} → <b>{promotion.newDesignation}</b></td>
                  <td className="px-4 py-3 font-mono">{new Date(promotion.effectiveDate).toLocaleDateString()}</td>
                  <td className="px-4 py-3 font-mono text-[#1570EF]">{promotion.status}</td>
                  <td className="px-4 py-3 text-right">
                    {promotion.status === 'proposed' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => approvePromotion(promotion._id)}
                        className="rounded bg-[#1570EF] px-3 py-1.5 text-[10px] font-mono font-bold text-white disabled:opacity-50"
                      >
                        Approve and send offer
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border border-[#E4E7EC] bg-white shadow-2xs">
        <div className="border-b border-[#E4E7EC] bg-[#F8FAFC] px-5 py-3">
          <h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">Promotion history</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]">
              <tr>
                <th className="px-4 py-3">Starts</th>
                <th className="px-4 py-3">Job title</th>
                <th className="px-4 py-3">Gross pay</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7]">
              {history.length === 0 ? (
                <tr><td colSpan="4" className="p-6 text-center text-[#475467]">Select an employee to view history.</td></tr>
              ) : history.map((promotion) => (
                <tr key={promotion._id}>
                  <td className="px-4 py-3 font-mono">{new Date(promotion.effectiveDate).toLocaleDateString()}</td>
                  <td className="px-4 py-3">{promotion.previousDesignation} → <b>{promotion.newDesignation}</b></td>
                  <td className="px-4 py-3 font-mono">{promotion.proposedSalary?.currency || 'PKR'} {promotion.proposedSalary?.grossSalary || '-'}</td>
                  <td className="px-4 py-3 font-mono text-[#1570EF]">{promotion.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

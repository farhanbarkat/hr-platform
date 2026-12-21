import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

const SALARY_TYPES = [
  { value: 'FIXED', label: 'Fixed' },
  { value: 'PER_UNIT', label: 'Per-Unit' },
  { value: 'PERFORMANCE_BASED', label: 'Performance-Based' },
];

const emptyAllowance = () => ({ name: '', amount: '', isTaxable: true });

export default function SalaryConfigurationDesk() {
  const [activeTab, setActiveTab] = useState('STRUCTURES');
  const [employees, setEmployees] = useState([]);
  const [salaryTypes, setSalaryTypes] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [structureForm, setStructureForm] = useState({
    effectiveFrom: new Date().toISOString().slice(0, 10),
    basicPay: '',
    currency: 'PKR',
    salaryTypeId: '',
    notes: '',
    allowances: [],
  });
  const [typeForm, setTypeForm] = useState({
    name: '',
    type: 'FIXED',
    unitLabel: 'unit',
    ratePerUnit: '',
    basePay: '',
    bonusPercent: '',
    metricSource: 'sales',
  });
  const [typeSaving, setTypeSaving] = useState(false);

  const loadMetadata = async () => {
    try {
      setLoading(true);
      const [employeeResponse, typeResponse] = await Promise.all([
        apiClient.get('/employees?limit=200'),
        apiClient.get('/salary-types'),
      ]);
      const employeePayload = employeeResponse.data?.data || employeeResponse.data || [];
      const employeeList = Array.isArray(employeePayload) ? employeePayload : employeePayload.employees || [];
      setEmployees(employeeList);
      const typePayload = typeResponse.data?.data || typeResponse.data || [];
      setSalaryTypes(Array.isArray(typePayload) ? typePayload : []);
      if (!selectedEmployeeId && employeeList[0]?._id) setSelectedEmployeeId(employeeList[0]._id);
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Unable to load salary configuration data.' });
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async (employeeId) => {
    if (!employeeId) return;
    try {
      setHistoryLoading(true);
      // Purana feedback clear karein taake pichla error show na ho
      setFeedback(null); 
      const response = await apiClient.get(`/salary-structures/employee/${employeeId}/history`);
      const payload = response.data?.data || response.data || [];
      setHistory(Array.isArray(payload) ? payload : []);
    } catch (error) {
      setHistory([]);
      // Agar 404 hai (yani record nahi mila), toh error banner mat dikhayein balki khali list rakhein
      if (error.response?.status !== 404) {
        setFeedback({ ok: false, text: error.response?.data?.message || 'Unable to load salary history.' });
      }
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    const timeout = setTimeout(() => loadMetadata(), 0);
    return () => clearTimeout(timeout);
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => loadHistory(selectedEmployeeId), 0);
    return () => clearTimeout(timeout);
  }, [selectedEmployeeId]);

  const updateAllowance = (index, field, value) => {
    setStructureForm((current) => ({
      ...current,
      allowances: current.allowances.map((allowance, allowanceIndex) => allowanceIndex === index
        ? { ...allowance, [field]: value }
        : allowance),
    }));
  };

  const saveStructure = async (event) => {
    event.preventDefault();
    if (!selectedEmployeeId) {
      setFeedback({ ok: false, text: 'Select an employee before creating a salary revision.' });
      return;
    }
    try {
      setSaving(true);
      setFeedback(null);

      // Check ke basic pay valid number ho
      const parsedBasicPay = parseFloat(structureForm.basicPay);
      if (isNaN(parsedBasicPay) || parsedBasicPay < 0) {
        setFeedback({ ok: false, text: 'Valid basic pay amount is required.' });
        setSaving(false);
        return;
      }

      const payload = {
        employeeId: String(selectedEmployeeId),
        effectiveFrom: structureForm.effectiveFrom,
        basicPay: parsedBasicPay, // Number format jo Mongoose Decimal128 mein cast karega
        currency: String(structureForm.currency || 'PKR'),
        // Agar salaryTypeId empty string ya unselected hai toh explicitly null bhejein
        salaryTypeId: structureForm.salaryTypeId && structureForm.salaryTypeId !== '' ? structureForm.salaryTypeId : null,
        notes: structureForm.notes ? String(structureForm.notes).trim() : '',
        allowances: structureForm.allowances
          .filter((allowance) => allowance.name && allowance.name.trim() !== '' && allowance.amount !== '')
          .map((allowance) => ({
            name: String(allowance.name).trim(),
            amount: parseFloat(allowance.amount), // Allowance amount number format
            isTaxable: Boolean(allowance.isTaxable),
          })),
      };

      const response = await apiClient.post('/salary-structures', payload);

      setFeedback({ ok: true, text: 'New salary revision created successfully.' });
      setStructureForm((current) => ({ ...current, allowances: [], notes: '', basicPay: '' }));
      await loadHistory(selectedEmployeeId);
    } catch (error) {
      console.error('Salary Revision Error:', error.response || error);
      const serverMessage = error.response?.data?.message || error.response?.data?.error || error.message;
      setFeedback({ ok: false, text: `Error: ${serverMessage}` });
    } finally {
      setSaving(false);
    }
  };
  
  const saveSalaryType = async (event) => {
    event.preventDefault();
    try {
      setTypeSaving(true);
      setFeedback(null);
      await apiClient.post('/salary-types', {
        name: typeForm.name.trim(),
        type: typeForm.type,
        perUnitConfig: typeForm.type === 'PER_UNIT' ? {
          unitLabel: typeForm.unitLabel.trim(),
          ratePerUnit: typeForm.ratePerUnit,
        } : undefined,
        performanceConfig: typeForm.type === 'PERFORMANCE_BASED' ? {
          basePay: typeForm.basePay,
          bonusPercent: typeForm.bonusPercent,
          metricSource: typeForm.metricSource.trim(),
        } : undefined,
      });
      setFeedback({ ok: true, text: 'Salary type created for this company.' });
      setTypeForm({ name: '', type: 'FIXED', unitLabel: 'unit', ratePerUnit: '', basePay: '', bonusPercent: '', metricSource: 'sales' });
      await loadMetadata();
    } catch (error) {
      setFeedback({ ok: false, text: error.response?.data?.message || 'Unable to create salary type.' });
    } finally {
      setTypeSaving(false);
    }
  };

  const selectedEmployee = employees.find((employee) => employee._id === selectedEmployeeId);
  const selectedType = salaryTypes.find((salaryType) => salaryType._id === structureForm.salaryTypeId);

  return (
    <div className="mx-auto max-w-[1400px] space-y-6 pb-12 font-sans text-[#171717]">
      <div className="flex flex-col justify-between gap-4 border-b border-[#EBEBEB] pb-4 sm:flex-row sm:items-center">
        <div>
          <span className="text-[10px] font-mono font-semibold uppercase tracking-widest text-[#4D4D4D]">PAY</span>
          <h1 className="mt-1 text-2xl font-serif font-bold">Employee salaries</h1>
          <p className="mt-1 text-xs text-[#4D4D4D]">Set basic pay for each person. Add allowances only if that person actually receives them. Gross pay is basic plus allowances. Net pay is what they take home after tax and deductions, and payroll calculates that.</p>
        </div>
        <div className="flex rounded border border-[#EBEBEB] bg-white p-1">
          <button type="button" onClick={() => setActiveTab('STRUCTURES')} className={`rounded px-3 py-1.5 text-[10px] font-mono font-bold ${activeTab === 'STRUCTURES' ? 'bg-[#0070F3] text-white' : 'text-[#4D4D4D]'}`}>Employee pay</button>
          <button type="button" onClick={() => setActiveTab('TYPES')} className={`rounded px-3 py-1.5 text-[10px] font-mono font-bold ${activeTab === 'TYPES' ? 'bg-[#0070F3] text-white' : 'text-[#4D4D4D]'}`}>Pay methods</button>
        </div>
      </div>

      {feedback && <div className={`rounded border p-3 text-xs ${feedback.ok ? 'border-[#D3E5FF] bg-[#D3E5FF] text-[#0070F3]' : 'border-[#F7D4D6] bg-[#F7D4D6] text-[#EE0000]'}`}>{feedback.text}</div>}

      {activeTab === 'STRUCTURES' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[360px_1fr]">
          <section className="rounded-lg border border-[#EBEBEB] bg-white p-5 shadow-2xs">
            <h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#4D4D4D]">Choose employee</h2>
            <select value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)} disabled={loading} className="mt-2 w-full rounded border border-[#EBEBEB] bg-white px-3 py-2 text-xs">
              <option value="">Select employee...</option>
              {employees.map((employee) => <option key={employee._id} value={employee._id}>{employee.firstName} {employee.lastName} - {employee.employeeId || employee.email}</option>)}
            </select>
            {selectedEmployee && <div className="mt-4 rounded border border-[#EBEBEB] bg-[#FAFAFA] p-3 text-xs"><p className="font-bold">{selectedEmployee.firstName} {selectedEmployee.lastName}</p><p className="text-[#4D4D4D]">{selectedEmployee.designation || 'Employee'}</p><p className="text-[#4D4D4D]">{selectedEmployee.department?.name || selectedEmployee.departmentId?.name || 'Department not assigned'}</p></div>}
            <p className="mt-4 text-[11px] leading-relaxed text-[#4D4D4D]">To change pay, save a new amount with the date it starts. Older salary records stay in history.</p>
          </section>

          <section className="rounded-lg border border-[#EBEBEB] bg-white p-5 shadow-2xs">
            <h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#4D4D4D]">Set this employee's pay</h2>
            <form onSubmit={saveStructure} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Starts from<input required type="date" value={structureForm.effectiveFrom} onChange={(event) => setStructureForm({ ...structureForm, effectiveFrom: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-sans text-[#171717]" /></label>
                <label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Basic salary<input required min="0" step="0.01" type="number" value={structureForm.basicPay} onChange={(event) => setStructureForm({ ...structureForm, basicPay: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-mono text-[#171717]" /><span className="mt-1 block font-sans text-[10px] font-normal normal-case text-[#4D4D4D]">Monthly amount before extras.</span></label>
                <label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Currency<input value={structureForm.currency} onChange={(event) => setStructureForm({ ...structureForm, currency: event.target.value.toUpperCase() })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-mono text-[#171717]" /></label>
              </div>
              <label className="block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">How pay is calculated<select value={structureForm.salaryTypeId} onChange={(event) => setStructureForm({ ...structureForm, salaryTypeId: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] bg-white px-3 py-2 text-xs font-sans text-[#171717]"><option value="">Fixed monthly salary</option>{salaryTypes.map((salaryType) => <option key={salaryType._id} value={salaryType._id}>{salaryType.name} ({salaryType.type})</option>)}</select></label>
              {selectedType && <div className="rounded border border-[#D3E5FF] bg-[#D3E5FF] p-3 text-xs text-[#0070F3]">This person will be paid using <b>{selectedType.name}</b>.</div>}
              <div><div className="mb-2 flex items-center justify-between"><span className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Allowances (optional)</span><button type="button" onClick={() => setStructureForm((current) => ({ ...current, allowances: [...current.allowances, emptyAllowance()] }))} className="text-[10px] font-mono font-bold text-[#0070F3]">+ Add allowance</button></div><p className="mb-2 text-[11px] text-[#4D4D4D]">Leave empty if this employee gets no extras. Gross = basic salary + allowances.</p>{structureForm.allowances.length === 0 ? <p className="text-[11px] text-[#4D4D4D]">No allowances.</p> : <div className="space-y-2">{structureForm.allowances.map((allowance, index) => <div key={index} className="grid grid-cols-[1fr_140px_auto] gap-2"><input value={allowance.name} placeholder="Allowance name" onChange={(event) => updateAllowance(index, 'name', event.target.value)} className="rounded border border-[#EBEBEB] px-3 py-2 text-xs" /><input value={allowance.amount} min="0" step="0.01" type="number" placeholder="Amount" onChange={(event) => updateAllowance(index, 'amount', event.target.value)} className="rounded border border-[#EBEBEB] px-3 py-2 text-xs font-mono" /><button type="button" onClick={() => setStructureForm((current) => ({ ...current, allowances: current.allowances.filter((_, allowanceIndex) => allowanceIndex !== index) }))} className="rounded border border-[#EBEBEB] px-2 text-xs text-[#EE0000]">Remove</button></div>)}</div>}</div>
              <label className="block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Notes<textarea value={structureForm.notes} onChange={(event) => setStructureForm({ ...structureForm, notes: event.target.value })} rows="2" className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-sans" /></label>
              <div className="flex justify-end"><button type="submit" disabled={saving} className="rounded bg-[#0070F3] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50">{saving ? 'Saving...' : 'Save salary'}</button></div>
            </form>
          </section>

          <section className="xl:col-span-2 rounded-lg border border-[#EBEBEB] bg-white shadow-2xs">
            <div className="border-b border-[#EBEBEB] bg-[#FAFAFA] px-5 py-3"><h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#4D4D4D]">Salary history</h2></div>
            <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-[#FAFAFA] text-[10px] font-mono uppercase text-[#4D4D4D]"><tr><th className="px-4 py-3">Effective from</th><th className="px-4 py-3 text-right">Basic pay</th><th className="px-4 py-3">Allowances</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Notes</th></tr></thead><tbody className="divide-y divide-[#F5F5F5]">{historyLoading ? <tr><td colSpan="5" className="p-6 text-center text-[#4D4D4D]">Loading history...</td></tr> : history.length === 0 ? <tr><td colSpan="5" className="p-6 text-center text-[#4D4D4D]">No salary revisions found.</td></tr> : history.map((revision) => <tr key={revision._id}><td className="px-4 py-3 font-mono">{new Date(revision.effectiveFrom).toLocaleDateString()}</td><td className="px-4 py-3 text-right font-mono">{revision.basicPayDecimal || revision.basicPay?.$numberDecimal || revision.basicPay || '-'}</td><td className="px-4 py-3">{(revision.allowances || []).map((allowance) => `${allowance.name}: ${allowance.amountDecimal || allowance.amount?.$numberDecimal || allowance.amount}`).join(', ') || 'None'}</td><td className="px-4 py-3">{revision.salaryTypeId?.name || 'Fixed / legacy'}</td><td className="px-4 py-3 text-[#4D4D4D]">{revision.notes || '-'}</td></tr>)}</tbody></table></div>
          </section>
        </div>
      )}

      {activeTab === 'TYPES' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[420px_1fr]">
          <section className="rounded-lg border border-[#EBEBEB] bg-white p-5 shadow-2xs"><h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#4D4D4D]">Define company salary type</h2><form onSubmit={saveSalaryType} className="mt-4 space-y-4"><label className="block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Name<input required value={typeForm.name} onChange={(event) => setTypeForm({ ...typeForm, name: event.target.value })} placeholder="Production hourly" className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-sans" /></label><label className="block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Calculation strategy<select value={typeForm.type} onChange={(event) => setTypeForm({ ...typeForm, type: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] bg-white px-3 py-2 text-xs font-sans">{SALARY_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>{typeForm.type === 'PER_UNIT' && <div className="grid grid-cols-2 gap-3"><label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Unit label<input required value={typeForm.unitLabel} onChange={(event) => setTypeForm({ ...typeForm, unitLabel: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-sans" /></label><label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Rate per unit<input required min="0" step="0.01" type="number" value={typeForm.ratePerUnit} onChange={(event) => setTypeForm({ ...typeForm, ratePerUnit: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-mono" /></label></div>}{typeForm.type === 'PERFORMANCE_BASED' && <div className="space-y-3"><div className="grid grid-cols-2 gap-3"><label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Base pay<input required min="0" step="0.01" type="number" value={typeForm.basePay} onChange={(event) => setTypeForm({ ...typeForm, basePay: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-mono" /></label><label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Bonus percent<input required min="0" step="0.01" type="number" value={typeForm.bonusPercent} onChange={(event) => setTypeForm({ ...typeForm, bonusPercent: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-mono" /></label></div><label className="text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Metric source<input required value={typeForm.metricSource} onChange={(event) => setTypeForm({ ...typeForm, metricSource: event.target.value })} className="mt-1 w-full rounded border border-[#EBEBEB] px-3 py-2 text-xs font-sans" /></label></div>}<button type="submit" disabled={typeSaving} className="w-full rounded bg-[#0070F3] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50">{typeSaving ? 'SAVING...' : 'CREATE SALARY TYPE'}</button></form></section>
          <section className="rounded-lg border border-[#EBEBEB] bg-white shadow-2xs"><div className="border-b border-[#EBEBEB] bg-[#FAFAFA] px-5 py-3"><h2 className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#4D4D4D]">Active company salary types</h2></div><div className="divide-y divide-[#F5F5F5]">{salaryTypes.length === 0 ? <p className="p-6 text-xs text-[#4D4D4D]">No salary types configured.</p> : salaryTypes.map((salaryType) => <div key={salaryType._id} className="p-4"><div className="flex items-center justify-between"><div><p className="font-bold text-[#171717]">{salaryType.name}</p><p className="text-[10px] font-mono uppercase text-[#0070F3]">{salaryType.type}</p></div><span className="rounded border border-[#D3E5FF] bg-[#D3E5FF] px-2 py-1 text-[10px] font-mono text-[#0070F3]">ACTIVE</span></div>{salaryType.type === 'PER_UNIT' && <p className="mt-2 text-xs text-[#4D4D4D]">{salaryType.perUnitConfig?.unitLabel}: {salaryType.perUnitConfig?.ratePerUnit}</p>}{salaryType.type === 'PERFORMANCE_BASED' && <p className="mt-2 text-xs text-[#4D4D4D]">Base {salaryType.performanceConfig?.basePay} + {salaryType.performanceConfig?.bonusPercent}% of {salaryType.performanceConfig?.metricSource}</p>}</div>)}</div></section>
        </div>
      )}
    </div>
  );
}

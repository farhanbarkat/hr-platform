import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function AssetRegisterDesk() {
  const [assets, setAssets] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [feedback, setFeedback] = useState('');
  const [form, setForm] = useState({ employeeId: '', name: '', assetType: 'LAPTOP', serialNumber: '' });

  const load = async () => {
    const [assetRes, employeeRes] = await Promise.all([
      apiClient.get('/assets'),
      apiClient.get('/employees?limit=200'),
    ]);
    setAssets(assetRes.data?.data || []);
    const raw = employeeRes.data?.data || employeeRes.data || [];
    setEmployees(Array.isArray(raw) ? raw : raw.employees || []);
  };

  useEffect(() => {
    load().catch((err) => setFeedback(err.response?.data?.message || 'Assets could not be loaded. Refresh the page and try again.'));
  }, []);

  const assign = async (event) => {
    event.preventDefault();
    try {
      await apiClient.post('/assets', form);
      setForm({ employeeId: '', name: '', assetType: 'LAPTOP', serialNumber: '' });
      await load();
    } catch (err) {
      setFeedback(err.response?.data?.message || 'The asset could not be assigned. Check the employee, then try again.');
    }
  };

  const markReturned = async (id) => {
    await apiClient.patch(`/assets/${id}/return`);
    await load();
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#101828]">Asset register</h1>
        <p className="mt-1 text-xs text-[#475467]">Assign company property and record its return before an exit can be completed.</p>
      </div>
      {feedback ? <p className="text-xs text-[#EE0000]">{feedback}</p> : null}
      <form onSubmit={assign} className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 md:grid-cols-4">
        <SearchableSelect required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs">
          <option value="">Employee</option>
          {employees.map((employee) => (
            <option key={employee._id} value={employee._id}>{employee.firstName} {employee.lastName}</option>
          ))}
        </SearchableSelect>
        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Asset name" className="rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
        <SearchableSelect value={form.assetType} onChange={(e) => setForm({ ...form, assetType: e.target.value })} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs">
          {['LAPTOP', 'PHONE', 'MONITOR', 'TOKEN', 'ID_CARD', 'OTHER'].map((type) => <option key={type}>{type}</option>)}
        </SearchableSelect>
        <input value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} placeholder="Serial number" className="rounded border border-[#E4E7EC] px-3 py-2 text-xs" />
        <button type="submit" className="rounded bg-[#101828] px-3 py-2 text-xs font-bold text-white md:col-span-4">Assign asset</button>
      </form>
      <div className="rounded-lg border border-[#E4E7EC] bg-white">
        {assets.map((asset) => (
          <div key={asset._id} className="flex items-center justify-between border-b border-[#F2F4F7] px-4 py-3 text-xs">
            <div>
              <p className="font-bold">{asset.name} · {asset.status}</p>
              <p className="text-[#475467]">{asset.employeeId?.firstName} {asset.employeeId?.lastName} · {asset.serialNumber || 'No serial'}</p>
            </div>
            {asset.status === 'ASSIGNED' ? (
              <button type="button" onClick={() => markReturned(asset._id)} className="rounded border border-[#E4E7EC] px-3 py-1.5 font-bold">Mark returned</button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

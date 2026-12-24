import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

const apiOrigin = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1').replace(/\/api\/v1\/?$/, '');

export default function BiometricDevicesDesk() {
  const [devices, setDevices] = useState([]);
  const [form, setForm] = useState({ name: '', serialNumber: '', commKey: '', location: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = async () => {
    const res = await apiClient.get('/attendance/biometric/devices');
    setDevices(res.data?.data || []);
  };

  useEffect(() => {
    load().catch((err) => setError(err.response?.data?.message || err.message));
  }, []);

  const create = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiClient.post('/attendance/biometric/devices', form);
      setForm({ name: '', serialNumber: '', commKey: '', location: '' });
      setMessage('Gate device registered. Point the terminal cloud server at this API.');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || err.message);
    }
  };

  const toggle = async (device) => {
    await apiClient.patch(`/attendance/biometric/devices/${device._id}`, { isActive: !device.isActive });
    await load();
  };

  const remove = async (device) => {
    await apiClient.delete(`/attendance/biometric/devices/${device._id}`);
    await load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[#101828]">Gate Attendance Devices</h1>
        <p className="mt-1 text-sm text-[#475467]">
          Register the fingerprint terminal at the company gate. The device sends punches and photos to this server.
        </p>
      </div>

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4 text-sm text-[#101828]">
        <div className="font-mono text-[11px] uppercase tracking-wider text-[#475467]">Device cloud server</div>
        <div className="mt-2 font-mono text-sm">{apiOrigin}</div>
        <p className="mt-2 text-xs text-[#475467]">
          Use ADMS / cloud server mode. Employee PIN on the device must match the employee code. Photos are attached to the nearest punch.
        </p>
      </div>

      <form onSubmit={create} className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-white p-4 md:grid-cols-2">
        <input className="rounded border border-[#E4E7EC] px-3 py-2 text-sm" placeholder="Device name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        <input className="rounded border border-[#E4E7EC] px-3 py-2 text-sm" placeholder="Serial number" value={form.serialNumber} onChange={(event) => setForm({ ...form, serialNumber: event.target.value })} />
        <input className="rounded border border-[#E4E7EC] px-3 py-2 text-sm" placeholder="Location, for example Main gate" value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} />
        <input className="rounded border border-[#E4E7EC] px-3 py-2 text-sm" placeholder="Comm key, if the device uses one" value={form.commKey} onChange={(event) => setForm({ ...form, commKey: event.target.value })} />
        <button type="submit" className="rounded bg-[#101828] px-4 py-2 text-xs font-semibold text-white md:col-span-2 md:w-fit">
          Register device
        </button>
      </form>

      {message ? <p className="text-sm text-[#0F766E]">{message}</p> : null}
      {error ? <p className="text-sm text-[#EE0000]">{error}</p> : null}

      <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
            <tr>
              <th className="px-4 py-3">Device</th>
              <th className="px-4 py-3">Serial</th>
              <th className="px-4 py-3">Last seen</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {devices.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-xs text-[#475467]">No gate devices registered.</td></tr>
            ) : devices.map((device) => (
              <tr key={device._id} className="border-t border-[#F2F4F7]">
                <td className="px-4 py-3">
                  <div className="font-semibold">{device.name}</div>
                  <div className="text-xs text-[#475467]">{device.location || 'No location'}</div>
                  {device.lastError ? <div className="text-xs text-[#EE0000]">{device.lastError}</div> : null}
                </td>
                <td className="px-4 py-3 font-mono text-xs">{device.serialNumber}</td>
                <td className="px-4 py-3 font-mono text-xs">{device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never'}</td>
                <td className="px-4 py-3 text-xs">{device.isActive ? 'Active' : 'Disabled'}</td>
                <td className="px-4 py-3 text-right">
                  <button type="button" onClick={() => toggle(device)} className="mr-2 text-xs font-semibold">{device.isActive ? 'Disable' : 'Enable'}</button>
                  <button type="button" onClick={() => remove(device)} className="text-xs font-semibold text-[#EE0000]">Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

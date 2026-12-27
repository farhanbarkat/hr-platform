import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

const EMPTY_FORM = { name: '', defaultAllotment: '10', carryForwardMax: '0', isPaid: true };

/**
 * HR / Company Admin: create leave types with a yearly quota, change the quota,
 * and switch types on or off. Every employee gets each active type's quota
 * automatically; approved leave is deducted from it.
 */
export default function LeaveTypesManager() {
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const load = async () => {
    try {
      const res = await apiClient.get('/leaves/types');
      const list = res.data?.data || res.data || [];
      setTypes(Array.isArray(list) ? list : []);
    } catch (err) {
      setMessage({ ok: false, text: err.response?.data?.message || 'Leave types could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    apiClient
      .get('/leaves/types')
      .then((res) => {
        if (!active) return;
        const list = res.data?.data || res.data || [];
        setTypes(Array.isArray(list) ? list : []);
      })
      .catch((err) => {
        if (active) setMessage({ ok: false, text: err.response?.data?.message || 'Leave types could not be loaded. Refresh the page and try again.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const create = async (event) => {
    event.preventDefault();
    setMessage(null);
    if (!form.name.trim()) {
      setMessage({ ok: false, text: 'Give the leave type a name.' });
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.post('/leaves/types', {
        name: form.name.trim(),
        defaultAllotment: form.defaultAllotment,
        carryForwardMax: form.carryForwardMax,
        isPaid: form.isPaid,
      });
      setForm(EMPTY_FORM);
      setMessage({ ok: true, text: res.data?.message || 'Leave type created.' });
      await load();
    } catch (err) {
      setMessage({ ok: false, text: err.response?.data?.message || 'The leave type could not be created. Check the name and yearly days, then try again.' });
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (type) => {
    setEditingId(type._id);
    setEditForm({
      name: type.name,
      defaultAllotment: String(type.defaultAllotment ?? 0),
      carryForwardMax: String(type.carryForwardMax ?? 0),
      isPaid: type.isPaid !== false,
    });
    setMessage(null);
  };

  const update = async (type, changes, successText) => {
    setSaving(true);
    setMessage(null);
    try {
      await apiClient.patch(`/leaves/types/${type._id}`, changes);
      setMessage({ ok: true, text: successText });
      setEditingId(null);
      await load();
    } catch (err) {
      setMessage({ ok: false, text: err.response?.data?.message || 'The leave type could not be updated. Check the details and try again.' });
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = (type) => {
    if (!editForm.name.trim()) {
      setMessage({ ok: false, text: 'Give the leave type a name.' });
      return;
    }
    const quotaChanged = Number(editForm.defaultAllotment) !== Number(type.defaultAllotment);
    update(
      type,
      {
        name: editForm.name.trim(),
        defaultAllotment: editForm.defaultAllotment,
        carryForwardMax: editForm.carryForwardMax,
        isPaid: editForm.isPaid,
      },
      quotaChanged
        ? `${editForm.name.trim()} updated. This year's balances were adjusted by ${Number(editForm.defaultAllotment) - Number(type.defaultAllotment)} day(s).`
        : `${editForm.name.trim()} updated.`
    );
  };

  const inputClass = 'rounded border border-[#E4E7EC] bg-white px-2 py-1.5 text-xs text-[#101828] focus:border-[#1570EF] focus:outline-none';

  return (
    <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
      <div className="px-4 py-3 border-b border-[#E4E7EC] bg-[#F8FAFC]">
        <span className="text-[10px] font-mono uppercase tracking-wider text-[#475467] font-bold">
          Leave types &amp; yearly quotas
        </span>
        <p className="text-[11px] text-[#475467] mt-0.5">
          Every employee gets each active type&apos;s quota for the year. Unused days carry into the next year, up to the
          carry-forward limit. Approved leave is deducted from the balance.
        </p>
      </div>

      {message && (
        <div className={`mx-4 mt-3 p-2.5 text-xs font-mono rounded border ${
          message.ok ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {message.text}
        </div>
      )}

      <form onSubmit={create} className="flex flex-wrap items-end gap-2 px-4 py-3 border-b border-[#F2F4F7]">
        <label className="text-[10px] font-mono uppercase text-[#475467] font-semibold">
          Name
          <input
            className={`${inputClass} mt-1 block w-48`}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="e.g. Maternity Leave"
          />
        </label>
        <label className="text-[10px] font-mono uppercase text-[#475467] font-semibold">
          Days per year
          <input
            className={`${inputClass} mt-1 block w-24`}
            type="number"
            min="0"
            max="365"
            step="0.5"
            value={form.defaultAllotment}
            onChange={(e) => setForm({ ...form, defaultAllotment: e.target.value })}
          />
        </label>
        <label className="text-[10px] font-mono uppercase text-[#475467] font-semibold">
          Carry forward max
          <input
            className={`${inputClass} mt-1 block w-24`}
            type="number"
            min="0"
            max="365"
            step="0.5"
            value={form.carryForwardMax}
            onChange={(e) => setForm({ ...form, carryForwardMax: e.target.value })}
          />
        </label>
        <label className="flex items-center gap-1.5 pb-2 text-xs text-[#101828]">
          <input type="checkbox" checked={form.isPaid} onChange={(e) => setForm({ ...form, isPaid: e.target.checked })} />
          Paid leave
        </label>
        <button
          type="submit"
          disabled={saving}
          className="px-3 py-1.5 bg-[#101828] text-white text-[11px] font-mono font-bold rounded cursor-pointer disabled:opacity-50"
        >
          + ADD LEAVE TYPE
        </button>
      </form>

      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="border-b border-[#E4E7EC] text-[10px] font-mono uppercase tracking-wider text-[#475467] bg-[#F8FAFC]/50">
            <th className="py-2.5 px-4">Leave type</th>
            <th className="py-2.5 px-4">Quota / year</th>
            <th className="py-2.5 px-4">Carry forward</th>
            <th className="py-2.5 px-4">Pay</th>
            <th className="py-2.5 px-4">Status</th>
            <th className="py-2.5 px-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F2F4F7] text-xs">
          {loading ? (
            <tr><td colSpan={6} className="py-6 text-center font-mono text-[#475467]">Loading leave types...</td></tr>
          ) : types.length === 0 ? (
            <tr><td colSpan={6} className="py-6 text-center font-mono text-[#475467]">No leave types yet. Add one above.</td></tr>
          ) : (
            types.map((type) => {
              const active = type.isActive !== false;
              const editing = editingId === type._id;
              return (
                <tr key={type._id} className={active ? '' : 'opacity-60'}>
                  <td className="py-2.5 px-4">
                    {editing ? (
                      <input className={inputClass} value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
                    ) : (
                      <>
                        <div className="font-bold text-[#101828]">{type.name}</div>
                        <div className="text-[10px] font-mono text-[#475467]">{type.code}</div>
                      </>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono">
                    {editing ? (
                      <input
                        className={`${inputClass} w-20`}
                        type="number"
                        min="0"
                        max="365"
                        step="0.5"
                        value={editForm.defaultAllotment}
                        onChange={(e) => setEditForm({ ...editForm, defaultAllotment: e.target.value })}
                      />
                    ) : (
                      <span className="font-bold text-[#1570EF]">{type.defaultAllotment} days</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-mono">
                    {editing ? (
                      <input
                        className={`${inputClass} w-20`}
                        type="number"
                        min="0"
                        max="365"
                        step="0.5"
                        value={editForm.carryForwardMax}
                        onChange={(e) => setEditForm({ ...editForm, carryForwardMax: e.target.value })}
                      />
                    ) : (
                      <span>{Number(type.carryForwardMax || 0)} days</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    {editing ? (
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={editForm.isPaid} onChange={(e) => setEditForm({ ...editForm, isPaid: e.target.checked })} />
                        Paid
                      </label>
                    ) : type.isPaid === false ? 'Unpaid' : 'Paid'}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className={`inline-block px-2 py-0.5 text-[9px] font-mono rounded font-bold uppercase border border-[#E4E7EC] ${
                      active ? 'bg-[#EFF4FF] text-[#1570EF]' : 'bg-[#F8FAFC] text-[#475467]'
                    }`}>
                      {active ? 'Active' : 'Off'}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                    {editing ? (
                      <>
                        <button type="button" onClick={() => setEditingId(null)} className="px-2.5 py-1 border border-[#E4E7EC] text-[10px] font-mono font-bold rounded">CANCEL</button>
                        <button type="button" disabled={saving} onClick={() => saveEdit(type)} className="px-2.5 py-1 bg-[#1570EF] text-white text-[10px] font-mono font-bold rounded disabled:opacity-50">SAVE</button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => startEdit(type)} className="px-2.5 py-1 bg-[#101828] text-white text-[10px] font-mono font-bold rounded">EDIT</button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => update(type, { isActive: !active }, `${type.name} ${active ? 'turned off: employees can no longer apply for it' : 'turned on for all employees'}.`)}
                          className="px-2.5 py-1 border border-[#E4E7EC] text-[10px] font-mono font-bold rounded disabled:opacity-50"
                        >
                          {active ? 'TURN OFF' : 'TURN ON'}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

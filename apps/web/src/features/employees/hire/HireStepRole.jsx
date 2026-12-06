import { forwardRef, useImperativeHandle, useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';

const HireStepRole = forwardRef(function HireStepRole(
  {
    value,
    onChange,
    disabled = false,
    departments = [],
    managers = [],
    onDepartmentsChange,
  },
  ref
) {
  const [localError, setLocalError] = useState('');
  const [showNewDept, setShowNewDept] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [creatingDept, setCreatingDept] = useState(false);

  const setField = (field, next) => onChange({ ...value, [field]: next });

  useImperativeHandle(ref, () => ({
    async validate() {
      setLocalError('');
      if (!value.departmentId) {
        setLocalError('Department is required.');
        return false;
      }
      if (!value.designation?.trim()) {
        setLocalError('Job designation is required.');
        return false;
      }
      if (!value.role) {
        setLocalError('System role is required.');
        return false;
      }
      return true;
    },
  }));

  const createDepartment = async () => {
    setLocalError('');
    if (!newDeptName.trim()) {
      setLocalError('Department name is required.');
      return;
    }
    try {
      setCreatingDept(true);
      const res = await apiClient.post('/departments', {
        name: newDeptName.trim(),
        code: newDeptCode.trim() || undefined,
      });
      const created = res.data?.data || res.data;
      const id = created?._id || created?.id;
      const nextList = [...departments, created];
      onDepartmentsChange?.(nextList);
      onChange({ ...value, departmentId: id });
      setShowNewDept(false);
      setNewDeptName('');
      setNewDeptCode('');
    } catch (err) {
      setLocalError(err.response?.data?.message || 'Failed to create department.');
    } finally {
      setCreatingDept(false);
    }
  };

  return (
    <div className="space-y-3.5 text-xs font-sans">
      {localError ? (
        <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-[#EE0000]">
          {localError}
        </div>
      ) : null}

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Department *</span>
        <select
          disabled={disabled}
          value={value.departmentId}
          onChange={(e) => {
            if (e.target.value === '__new__') {
              setShowNewDept(true);
              return;
            }
            setField('departmentId', e.target.value);
          }}
          className="w-full rounded border border-[#EBEBEB] bg-white px-3 py-1.5 outline-none focus:border-[#0070F3]"
        >
          <option value="">Select department…</option>
          {departments.map((d) => (
            <option key={d._id || d.id} value={d._id || d.id}>
              {d.name}
            </option>
          ))}
          <option value="__new__">+ New department</option>
        </select>
      </label>

      {showNewDept ? (
        <div className="space-y-2 rounded border border-[#D3E5FF] bg-[#F5F9FF] p-3">
          <p className="text-[10px] font-mono font-bold uppercase text-[#0070F3]">Create department</p>
          <div className="grid grid-cols-2 gap-2">
            <input
              disabled={creatingDept || disabled}
              placeholder="Name *"
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              className="rounded border border-[#EBEBEB] bg-white px-3 py-1.5 outline-none focus:border-[#0070F3]"
            />
            <input
              disabled={creatingDept || disabled}
              placeholder="Code (optional)"
              value={newDeptCode}
              onChange={(e) => setNewDeptCode(e.target.value)}
              className="rounded border border-[#EBEBEB] bg-white px-3 py-1.5 font-mono outline-none focus:border-[#0070F3]"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={creatingDept || disabled}
              onClick={createDepartment}
              className="rounded bg-[#0070F3] px-3 py-1.5 text-[10px] font-mono font-bold text-white disabled:opacity-50"
            >
              {creatingDept ? 'SAVING…' : 'SAVE DEPARTMENT'}
            </button>
            <button
              type="button"
              disabled={creatingDept}
              onClick={() => setShowNewDept(false)}
              className="rounded border border-[#EBEBEB] bg-white px-3 py-1.5 text-[10px] font-mono font-bold"
            >
              CANCEL
            </button>
          </div>
        </div>
      ) : null}

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Designation *</span>
        <input
          disabled={disabled}
          placeholder="e.g. Software Engineer"
          value={value.designation}
          onChange={(e) => setField('designation', e.target.value)}
          className="w-full rounded border border-[#EBEBEB] bg-[#FAFAFA]/40 px-3 py-1.5 outline-none focus:border-[#0070F3]"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Reporting manager</span>
        <select
          disabled={disabled}
          value={value.managerId || ''}
          onChange={(e) => setField('managerId', e.target.value)}
          className="w-full rounded border border-[#EBEBEB] bg-white px-3 py-1.5 outline-none focus:border-[#0070F3]"
        >
          <option value="">None</option>
          {managers.map((m) => (
            <option key={m._id} value={m._id}>
              {m.firstName} {m.lastName}
              {m.designation ? ` — ${m.designation}` : ''}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">System role *</span>
        <select
          disabled={disabled}
          value={value.role}
          onChange={(e) => setField('role', e.target.value)}
          className="w-full rounded border border-[#EBEBEB] bg-white px-3 py-1.5 font-mono outline-none focus:border-[#0070F3]"
        >
          <option value="EMPLOYEE">STANDARD EMPLOYEE</option>
          <option value="MANAGER">LINE MANAGER</option>
          <option value="HR">HR SPECIALIST</option>
          <option value="HELPDESK">HELP DESK SUPPORT</option>
        </select>
        <p className="mt-1 text-[10px] text-[#4D4D4D]">
          Help Desk can manage tickets; HR/payroll data stays restricted.
        </p>
      </label>
    </div>
  );
});

export default HireStepRole;

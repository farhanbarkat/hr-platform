import { useEffect, useMemo, useRef, useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';
import { localTodayIso } from '../../../lib/localDate.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import HireStepIdentity from './HireStepIdentity.jsx';
import HireStepRole from './HireStepRole.jsx';
import HireStepWorkPattern from './HireStepWorkPattern.jsx';
import HireStepCompensation from './HireStepCompensation.jsx';
import HireStepReview from './HireStepReview.jsx';

const BASE_STEPS = [
  { key: 'identity', label: 'Identity' },
  { key: 'role', label: 'Role' },
  { key: 'work', label: 'Work' },
];

const emptyFromEmployee = (employee = {}, role = 'EMPLOYEE') => ({
  firstName: employee.firstName || '',
  lastName: employee.lastName || '',
  email: employee.email || '',
  cnic: employee.cnic || '',
  phone: employee.phone || '',
  employeeId: employee.employeeId || '',
  dateOfJoining: employee.dateOfJoining
    ? String(employee.dateOfJoining).slice(0, 10)
    : '',
  designation: employee.designation || '',
  departmentId: employee.departmentId?._id || employee.departmentId || '',
  managerId: employee.managerId?._id || employee.managerId || '',
  role: role || 'EMPLOYEE',
  shiftId: employee.shiftId?._id || employee.shiftId || '',
  workMode: employee.workMode || 'ON_SITE',
  worksiteId: employee.worksiteId?._id || employee.worksiteId || '',
  allowRemoteAttendance: Boolean(employee.allowRemoteAttendance),
  remoteAccessUntil: employee.remoteAccessUntil
    ? String(employee.remoteAccessUntil).slice(0, 10)
    : '',
  basicSalary: '',
  salaryTypeId: '',
  allowances: [],
  excludeFromPayroll: Boolean(employee.excludeFromPayroll),
  salaryEffectiveFrom: localTodayIso(),
  shiftEffectiveFrom: localTodayIso(),
  changePay: false,
});

export default function EditPersonWizard({
  isOpen,
  employee,
  onClose,
  onSuccess,
}) {
  const { user, isSuperAdmin, hasPermission } = useAuth();
  const actorRole = String(user?.role || '').toUpperCase();
  const canEditPay = isSuperAdmin
    || ['COMPANY_ADMIN', 'ADMIN', 'HR'].includes(actorRole)
    || hasPermission?.('payroll.update');

  const [step, setStep] = useState(0);
  const [form, setForm] = useState(emptyFromEmployee());
  const [initial, setInitial] = useState(emptyFromEmployee());
  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [salaryTypes, setSalaryTypes] = useState([]);
  const [managers, setManagers] = useState([]);
  const [meta, setMeta] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [successNote, setSuccessNote] = useState('');

  const identityRef = useRef(null);
  const roleRef = useRef(null);
  const workRef = useRef(null);
  const compensationRef = useRef(null);

  const steps = useMemo(() => {
    const list = [...BASE_STEPS];
    if (canEditPay) list.push({ key: 'pay', label: 'Pay' });
    list.push({ key: 'review', label: 'Review' });
    return list;
  }, [canEditPay]);

  const payChanged = Boolean(
    canEditPay
    && form.changePay
    && Number(form.basicSalary) > 0
    && (
      Number(form.basicSalary) !== Number(meta?.activeSalary?.basicPayDecimal || meta?.activeSalary?.basicPay || 0)
      || form.salaryTypeId !== String(meta?.activeSalary?.salaryTypeId?._id || meta?.activeSalary?.salaryTypeId || '')
    )
  );

  const loadLookups = async (emp) => {
    const empId = emp?._id;
    const [deptRes, typeRes, shiftRes, empRes, detailRes, metaRes] = await Promise.all([
      apiClient.get('/departments'),
      apiClient.get('/salary-types').catch(() => ({ data: [] })),
      apiClient.get('/shifts/templates').catch(() => ({ data: [] })),
      apiClient.get('/employees?limit=200').catch(() => ({ data: [] })),
      empId ? apiClient.get(`/employees/${empId}`) : Promise.resolve(null),
      empId ? apiClient.get(`/employees/${empId}/employment-meta`).catch(() => null) : Promise.resolve(null),
    ]);

    const deptList = deptRes.data?.data || deptRes.data || [];
    setDepartments(Array.isArray(deptList) ? deptList.filter((d) => d.isActive !== false) : []);

    const typeList = typeRes.data?.data || typeRes.data || [];
    setSalaryTypes(Array.isArray(typeList) ? typeList : []);

    const shiftPayload = shiftRes.data?.data || shiftRes.data || {};
    const shiftList = Array.isArray(shiftPayload)
      ? shiftPayload
      : (shiftPayload.templates || []);
    setShifts(Array.isArray(shiftList) ? shiftList.filter((s) => s.isActive !== false) : []);

    const empPayload = empRes.data?.data || empRes.data || [];
    const empList = Array.isArray(empPayload) ? empPayload : empPayload.employees || [];
    setManagers(empList.filter((e) => String(e._id) !== String(empId)));

    const detail = detailRes?.data?.data?.employee || detailRes?.data?.data || emp;
    const role = detail?.userId?.role || emp?.userId?.role || 'EMPLOYEE';
    const mapped = emptyFromEmployee(detail, role);
    const employmentMeta = metaRes?.data?.data || null;
    setMeta(employmentMeta);

    if (employmentMeta?.activeSalary) {
      mapped.basicSalary = employmentMeta.activeSalary.basicPayDecimal
        || employmentMeta.activeSalary.basicPay
        || '';
      mapped.salaryTypeId = employmentMeta.activeSalary.salaryTypeId?._id
        || employmentMeta.activeSalary.salaryTypeId
        || '';
    }
    if (employmentMeta?.minSalaryEffectiveFrom) {
      const min = employmentMeta.minSalaryEffectiveFrom;
      if (!mapped.salaryEffectiveFrom || mapped.salaryEffectiveFrom < min) {
        mapped.salaryEffectiveFrom = min;
      }
    }

    setForm(mapped);
    setInitial(mapped);
  };

  useEffect(() => {
    if (!isOpen || !employee?._id) return;
    setStep(0);
    setError('');
    setSuccessNote('');
    loadLookups(employee).catch((err) => {
      setError(err.response?.data?.message || 'Employee for editing could not be loaded. Refresh the page and try again.');
    });
  }, [isOpen, employee?._id]);

  if (!isOpen || !employee) return null;

  const reviewIndex = steps.findIndex((s) => s.key === 'review');
  const payIndex = steps.findIndex((s) => s.key === 'pay');
  const currentKey = steps[step]?.key;

  const validateCurrent = async () => {
    setError('');
    const map = {
      identity: identityRef,
      role: roleRef,
      work: workRef,
      pay: compensationRef,
    };
    const ref = map[currentKey];
    if (!ref?.current?.validate) return true;
    setChecking(true);
    try {
      return await ref.current.validate();
    } finally {
      setChecking(false);
    }
  };

  const goNext = async () => {
    const ok = await validateCurrent();
    if (!ok) return;

    // Pay change requires Review
    if (currentKey === 'pay' && payChanged) {
      setStep(reviewIndex);
      return;
    }
    // Skipping review when no pay change is allowed from Work (or Pay with no change)
    if (currentKey === 'work' && !canEditPay) {
      setStep(reviewIndex);
      return;
    }
    if (currentKey === 'pay' && !payChanged) {
      // still allow optional review
      setStep(reviewIndex);
      return;
    }
    setStep((s) => Math.min(s + 1, steps.length - 1));
  };

  const goBack = () => {
    setError('');
    setStep((s) => Math.max(s - 1, 0));
  };

  const handleSave = async () => {
    setError('');
    if (payChanged && currentKey !== 'review') {
      setStep(reviewIndex);
      setError('Review the pay change before saving.');
      return;
    }
    if (canEditPay && form.changePay) {
      const ok = compensationRef.current?.validate
        ? await compensationRef.current.validate()
        : true;
      if (!ok) {
        setStep(payIndex >= 0 ? payIndex : 0);
        return;
      }
    }

    const payload = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      phone: form.phone || '',
      cnic: form.cnic,
      employeeId: form.employeeId,
      dateOfJoining: form.dateOfJoining,
      designation: form.designation.trim(),
      departmentId: form.departmentId || null,
      managerId: form.managerId || null,
      role: form.role,
      shiftId: form.shiftId || null,
      shiftEffectiveFrom: form.shiftEffectiveFrom || undefined,
      workMode: form.workMode || 'ON_SITE',
      worksiteId: form.worksiteId || null,
      allowRemoteAttendance: Boolean(form.allowRemoteAttendance),
      remoteAccessUntil: form.remoteAccessUntil || null,
      excludeFromPayroll: Boolean(form.excludeFromPayroll),
    };
    if (employee?.userId?.status === 'invited') payload.email = form.email.trim().toLowerCase();

    if (canEditPay && form.changePay && Number(form.basicSalary) > 0) {
      payload.salaryChange = {
        basicPay: Number(form.basicSalary),
        effectiveFrom: form.salaryEffectiveFrom,
        salaryTypeId: form.salaryTypeId || null,
        allowances: form.allowances || [],
      };
    }

    try {
      setSubmitting(true);
      const res = await apiClient.patch(`/employees/${employee._id}/employment`, payload);
      const data = res.data?.data || {};
      setSuccessNote(res.data?.message || 'Employee updated.');
      onSuccess?.(data.employee || data);
      setTimeout(() => onClose?.(), 600);
    } catch (err) {
      setError(err.response?.data?.message || 'Employment changes could not be saved. Check the details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const reviewValue = {
    ...form,
    basicSalary: form.changePay ? form.basicSalary : (meta?.activeSalary?.basicPayDecimal || meta?.activeSalary?.basicPay || form.basicSalary),
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-xl overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-6 py-4">
          <div>
            <span className="text-[9.5px] font-mono font-bold uppercase tracking-widest text-[#475467]">
              WORKFORCE // EDIT PERSON
            </span>
            <h2 className="mt-0.5 text-base font-serif font-bold text-[#101828]">
              {employee.firstName} {employee.lastName}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-xl leading-none text-[#475467] hover:text-[#101828]">
            &times;
          </button>
        </div>

        <div className="flex gap-1 border-b border-[#E4E7EC] px-4 py-3">
          {steps.map((s, i) => (
            <div
              key={s.key}
              className={`flex-1 rounded px-1 py-1.5 text-center text-[9px] font-mono font-bold uppercase ${
                i === step
                  ? 'bg-[#1570EF] text-white'
                  : i < step
                    ? 'bg-[#EFF4FF] text-[#1570EF]'
                    : 'bg-[#F8FAFC] text-[#475467]'
              }`}
            >
              {i + 1}. {s.label}
            </div>
          ))}
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-6">
          {error ? (
            <div className="mb-3 rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-xs text-[#EE0000]">
              {error}
            </div>
          ) : null}
          {successNote ? (
            <div className="mb-3 rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 font-mono text-xs text-[#1570EF]">
              {successNote}
            </div>
          ) : null}

          <div className={currentKey === 'identity' ? '' : 'hidden'}>
            <HireStepIdentity
              ref={identityRef}
              mode="edit"
              allowEmailEdit={employee?.userId?.status === 'invited'}
              value={form}
              onChange={setForm}
              disabled={submitting}
            />
          </div>
          <div className={currentKey === 'role' ? '' : 'hidden'}>
            <HireStepRole
              ref={roleRef}
              value={form}
              onChange={setForm}
              disabled={submitting}
              departments={departments}
              managers={managers}
              onDepartmentsChange={setDepartments}
            />
          </div>
          <div className={currentKey === 'work' ? '' : 'hidden'}>
            <HireStepWorkPattern
              ref={workRef}
              mode="edit"
              value={form}
              onChange={setForm}
              disabled={submitting}
              shifts={shifts}
              onShiftsChange={setShifts}
            />
          </div>
          {canEditPay ? (
            <div className={currentKey === 'pay' ? '' : 'hidden'}>
              <HireStepCompensation
                ref={compensationRef}
                mode="edit"
                value={form}
                onChange={setForm}
                disabled={submitting}
                salaryTypes={salaryTypes}
                minEffectiveFrom={meta?.minSalaryEffectiveFrom}
                activeSalary={meta?.activeSalary}
                salaryHistory={meta?.salaryHistory}
              />
            </div>
          ) : null}
          {currentKey === 'review' ? (
            <div className="space-y-3">
              {payChanged ? (
                <div className="rounded border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
                  <p className="font-mono text-[10px] font-bold uppercase">Pay change — confirm</p>
                  <p className="mt-1">
                    Old basic: PKR {Number(meta?.activeSalary?.basicPayDecimal || meta?.activeSalary?.basicPay || 0).toLocaleString()}
                    {' → '}
                    New basic: PKR {Number(form.basicSalary).toLocaleString()}
                    {' from '}
                    {form.salaryEffectiveFrom}.
                  </p>
                  <p className="mt-1">
                    Mid-month: payroll pays previous rate for days before the effective date and the new rate from that day. Locked payslips are not changed.
                  </p>
                </div>
              ) : null}
              <HireStepReview
                value={reviewValue}
                departments={departments}
                shifts={shifts}
                salaryTypes={salaryTypes}
                managers={managers}
                hireNotes={payChanged ? {
                  backdatedJoining: false,
                  message: `Salary revision from ${form.salaryEffectiveFrom}. Past approved payroll is unchanged.`,
                } : null}
              />
              {(form.shiftId !== initial.shiftId) ? (
                <p className="text-[11px] text-[#475467]">
                  Shift change effective {form.shiftEffectiveFrom || 'today'}. Past attendance stays on the previous shift.
                </p>
              ) : null}
              {(form.managerId !== initial.managerId) ? (
                <p className="text-[11px] text-[#475467]">
                  Pending manager leave approvals will route to the new manager.
                </p>
              ) : null}
              {(form.role !== initial.role) ? (
                <p className="text-[11px] text-[#475467]">
                  System role {initial.role} → {form.role}. Their permissions update on the next API request.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-[#E4E7EC] px-6 py-3">
          <button
            type="button"
            onClick={step === 0 ? onClose : goBack}
            disabled={submitting || checking}
            className="rounded border border-[#E4E7EC] bg-white px-4 py-2 text-xs font-mono font-bold disabled:opacity-50"
          >
            {step === 0 ? 'CANCEL' : 'BACK'}
          </button>
          {currentKey !== 'review' ? (
            <button
              type="button"
              onClick={goNext}
              disabled={submitting || checking}
              className="rounded bg-[#1570EF] px-5 py-2 text-xs font-mono font-bold text-white hover:bg-[#175CD3] disabled:opacity-50"
            >
              {checking ? 'CHECKING…' : 'NEXT'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSave}
              disabled={submitting || checking}
              className="rounded bg-[#1570EF] px-5 py-2 text-xs font-mono font-bold text-white hover:bg-[#175CD3] disabled:opacity-50"
            >
              {submitting ? 'SAVING…' : 'SAVE CHANGES'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

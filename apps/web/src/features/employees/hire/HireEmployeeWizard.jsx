import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../../lib/apiClient.js';
import { emptyHireForm, normalizePkCnic } from './cnicUtils.js';
import HireStepIdentity from './HireStepIdentity.jsx';
import HireStepRole from './HireStepRole.jsx';
import HireStepWorkPattern from './HireStepWorkPattern.jsx';
import HireStepCompensation from './HireStepCompensation.jsx';
import HireStepReview from './HireStepReview.jsx';

const STEPS = [
  { key: 'identity', label: 'Identity' },
  { key: 'role', label: 'Role' },
  { key: 'work', label: 'Work' },
  { key: 'compensation', label: 'Pay' },
  { key: 'review', label: 'Review & invite' },
];

export default function HireEmployeeWizard({ isOpen, onClose, onSuccess }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState(emptyHireForm);
  const [departments, setDepartments] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [salaryTypes, setSalaryTypes] = useState([]);
  const [managers, setManagers] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [copied, setCopied] = useState(false);
  const [hireNotes, setHireNotes] = useState(null);

  const identityRef = useRef(null);
  const roleRef = useRef(null);
  const workRef = useRef(null);
  const compensationRef = useRef(null);

  const loadLookups = async () => {
    try {
      const [deptRes, typeRes, shiftRes, empRes] = await Promise.all([
        apiClient.get('/departments'),
        apiClient.get('/salary-types').catch(() => ({ data: [] })),
        apiClient.get('/shifts/templates').catch(() => ({ data: [] })),
        apiClient.get('/employees?limit=200').catch(() => ({ data: [] })),
      ]);

      const deptList = deptRes.data?.data || deptRes.data || [];
      setDepartments(Array.isArray(deptList) ? deptList.filter((d) => d.isActive !== false) : []);

      const typeList = typeRes.data?.data || typeRes.data || [];
      setSalaryTypes(Array.isArray(typeList) ? typeList : []);

      const shiftPayload = shiftRes.data?.data || shiftRes.data || {};
      const shiftList = Array.isArray(shiftPayload)
        ? shiftPayload
        : (shiftPayload.templates || shiftPayload.items || []);
      setShifts(Array.isArray(shiftList) ? shiftList.filter((s) => s.isActive !== false) : []);

      const empPayload = empRes.data?.data || empRes.data || [];
      const empList = Array.isArray(empPayload) ? empPayload : empPayload.employees || [];
      setManagers(
        empList.filter((e) => !['TERMINATED', 'RESIGNED', 'INACTIVE'].includes(String(e.employmentStatus || '').toUpperCase()))
      );
    } catch {
      setError('Company directories for hiring could not be loaded. Refresh the page and try again.');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setStep(0);
    setForm(emptyHireForm());
    setError('');
    setCreated(null);
    setCopied(false);
    setHireNotes(null);
    loadLookups();
  }, [isOpen]);

  if (!isOpen) return null;

  const validateCurrent = async () => {
    setError('');
    const refs = [identityRef, roleRef, workRef, compensationRef];
    const current = refs[step];
    if (!current?.current?.validate) return true;
    setChecking(true);
    try {
      return await current.current.validate();
    } finally {
      setChecking(false);
    }
  };

  const goNext = async () => {
    const ok = await validateCurrent();
    if (!ok) return;
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  const goBack = () => {
    setError('');
    setStep((s) => Math.max(s - 1, 0));
  };

  const handleSubmit = async () => {
    setError('');
    const stepRefs = [identityRef, roleRef, workRef, compensationRef];
    for (let i = 0; i < stepRefs.length; i += 1) {
      const r = stepRefs[i];
      if (r.current?.validate) {
        const ok = await r.current.validate();
        if (!ok) {
          setStep(i);
          setError('Please fix the highlighted fields before hiring.');
          return;
        }
      }
    }

    const normalizedCnic = normalizePkCnic(form.cnic) || form.cnic;
    const payload = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      email: form.email.trim().toLowerCase(),
      cnic: normalizedCnic,
      phone: form.phone ? form.phone.trim() : '',
      employeeId: form.employeeId.trim(),
      department: form.departmentId,
      departmentId: form.departmentId,
      designation: form.designation.trim(),
      managerId: form.managerId || null,
      role: form.role,
      customRoleId: form.customRoleId || null,
      dateOfJoining: form.dateOfJoining,
      shiftId: form.shiftId || null,
      workMode: form.workMode || 'ON_SITE',
      worksiteId: form.worksiteId || null,
      allowRemoteAttendance: Boolean(form.allowRemoteAttendance),
      remoteAccessUntil: form.remoteAccessUntil || null,
      basicSalary: Number(form.basicSalary),
      salaryTypeId: form.salaryTypeId || null,
      excludeFromPayroll: Boolean(form.excludeFromPayroll),
      allowances: Array.isArray(form.allowances) ? form.allowances : [],
    };

    try {
      setSubmitting(true);
      const res = await apiClient.post('/employees', payload);
      const data = res.data?.data || {};
      setHireNotes(data.hireNotes || null);
      setCreated({
        name: `${form.firstName} ${form.lastName}`,
        email: form.email,
        role: form.role,
        customRoleId: form.customRoleId || null,
        employeeCode: form.employeeId,
        employeeId: data.employee?._id,
        inviteEmailSent: data.authAccount?.inviteEmailSent !== false,
        hireNotes: data.hireNotes,
      });
      onSuccess?.();
    } catch (err) {
      setError(
        err.response?.data?.message
          || err.response?.data?.error
          || 'The employee could not be hired. Check the required details and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const copyInviteLink = async () => {
    if (!created?.employeeId) return;
    try {
      const res = await apiClient.get(`/employees/${created.employeeId}/invite-link`);
      const link = res.data?.data?.link;
      if (!link) throw new Error('No link');
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('The invite link could not be created. Open the employee profile and use Resend invite.');
    }
  };

  const handleClose = () => {
    setCreated(null);
    setForm(emptyHireForm());
    setStep(0);
    setError('');
    onClose?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-xl overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-6 py-4">
          <div>
            <span className="text-[9.5px] font-mono font-bold uppercase tracking-widest text-[#475467]">
              WORKFORCE // HIRE WIZARD
            </span>
            <h2 className="mt-0.5 text-base font-serif font-bold text-[#101828]">
              {created ? 'Employee hired' : 'Hire employee'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 text-xl leading-none text-[#475467] hover:text-[#101828]"
          >
            &times;
          </button>
        </div>

        {created ? (
          <div className="space-y-5 p-6 select-text">
            <div className="flex items-center gap-2 rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3 text-xs font-mono text-[#1570EF]">
              <span>✓</span>
              <span>Employee, salary, leave balances, and shift are ready.</span>
            </div>

            <div className="space-y-3 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4 font-mono text-xs">
              <div>
                <span className="block text-[10px] font-bold uppercase text-[#475467]">Staff member</span>
                <span className="text-sm font-bold text-[#101828]">{created.name}</span>
                <span className="block text-[10px] text-[#1570EF]">Role: {created.role}</span>
              </div>
              <div className="border-t border-[#E4E7EC] pt-2">
                <span className="block text-[10px] font-bold uppercase text-[#475467]">Login email</span>
                <span className="mt-1 block select-all rounded border border-[#E4E7EC] bg-white px-2 py-1 font-bold">
                  {created.email}
                </span>
              </div>
              <div
                className={`flex items-center justify-between gap-3 rounded border-2 bg-white p-3 ${
                  created.inviteEmailSent ? 'border-[#1570EF]/40' : 'border-amber-300'
                }`}
              >
                <div>
                  <span
                    className={`block text-[9.5px] font-bold uppercase ${
                      created.inviteEmailSent ? 'text-[#1570EF]' : 'text-amber-700'
                    }`}
                  >
                    {created.inviteEmailSent ? 'Invite email sent' : 'Invite email not sent'}
                  </span>
                  <span className="block font-sans text-[11px] text-[#101828]">
                    {created.inviteEmailSent
                      ? 'They set their password from the email link (valid 72 hours).'
                      : 'Copy the invite link and share it directly, or use Resend invite on their profile.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={copyInviteLink}
                  className="shrink-0 rounded bg-[#1570EF] px-3.5 py-1.5 text-[11px] font-mono font-bold text-white hover:bg-[#175CD3]"
                >
                  {copied ? '✓ LINK COPIED' : 'COPY INVITE LINK'}
                </button>
              </div>
              {created.hireNotes?.message ? (
                <p className="font-sans text-[11px] text-[#475467]">{created.hireNotes.message}</p>
              ) : null}
            </div>

            {error ? (
              <div className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 font-mono text-xs text-[#EE0000]">
                {error}
              </div>
            ) : null}

            <div className="flex justify-end border-t border-[#E4E7EC] pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded bg-[#101828] px-5 py-2 text-xs font-mono font-bold text-white"
              >
                DONE
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex gap-1 border-b border-[#E4E7EC] px-4 py-3">
              {STEPS.map((s, i) => (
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

              {/* Keep steps mounted so validate() refs stay available on final submit */}
              <div className={step === 0 ? '' : 'hidden'}>
                <HireStepIdentity ref={identityRef} value={form} onChange={setForm} disabled={submitting} />
              </div>
              <div className={step === 1 ? '' : 'hidden'}>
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
              <div className={step === 2 ? '' : 'hidden'}>
                <HireStepWorkPattern
                  ref={workRef}
                  value={form}
                  onChange={setForm}
                  disabled={submitting}
                  shifts={shifts}
                  onShiftsChange={setShifts}
                />
              </div>
              <div className={step === 3 ? '' : 'hidden'}>
                <HireStepCompensation
                  ref={compensationRef}
                  value={form}
                  onChange={setForm}
                  disabled={submitting}
                  salaryTypes={salaryTypes}
                />
              </div>
              {step === 4 ? (
                <HireStepReview
                  value={form}
                  departments={departments}
                  shifts={shifts}
                  salaryTypes={salaryTypes}
                  managers={managers}
                  hireNotes={hireNotes}
                />
              ) : null}
            </div>

            <div className="flex items-center justify-between border-t border-[#E4E7EC] px-6 py-3">
              <button
                type="button"
                onClick={step === 0 ? handleClose : goBack}
                disabled={submitting || checking}
                className="rounded border border-[#E4E7EC] bg-white px-4 py-2 text-xs font-mono font-bold disabled:opacity-50"
              >
                {step === 0 ? 'CANCEL' : 'BACK'}
              </button>
              {step < STEPS.length - 1 ? (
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
                  onClick={handleSubmit}
                  disabled={submitting || checking}
                  className="rounded bg-[#1570EF] px-5 py-2 text-xs font-mono font-bold text-white hover:bg-[#175CD3] disabled:opacity-50"
                >
                  {submitting ? 'HIRING…' : 'CONFIRM & SEND INVITE'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

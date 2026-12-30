import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { brandSrc } from '../../lib/brandSrc.js';
import { fieldErrorsFrom } from './profileFormUtils.js';
import WorksiteMapPicker from '../admin/WorksiteMapPicker.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const STEPS = [
  { key: 'identity', title: 'Company identity & schedule', blurb: 'Logo, contact details, working days and office hours.' },
  { key: 'structure', title: 'Departments & designations', blurb: 'How your company is organised.' },
  { key: 'payroll', title: 'Salary types & pay components', blurb: 'So payroll works from day one.' },
  { key: 'team', title: 'Invite your core team', blurb: 'Bring in HR and managers to help you run things.' },
];

const DAYS = [
  { value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }, { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' }, { value: 5, label: 'Fri' }, { value: 6, label: 'Sat' }, { value: 0, label: 'Sun' },
];
const CURRENCIES = ['PKR', 'USD', 'AED', 'SAR', 'GBP', 'EUR', 'INR', 'BDT'];
const COMMON_TIMEZONES = ['Asia/Karachi', 'Asia/Dubai', 'Asia/Riyadh', 'Asia/Kolkata', 'Asia/Dhaka', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'UTC'];
const DEPARTMENT_PRESETS = ['Human Resources', 'Operations', 'Sales', 'Technology', 'Finance', 'Customer Support', 'Marketing'];
const DESIGNATION_PRESETS = ['HR Manager', 'HR Officer', 'Operations Manager', 'Team Lead', 'Software Engineer', 'Sales Executive', 'Accountant', 'Support Agent', 'Intern'];
const SALARY_TYPE_PRESETS = [
  { name: 'Monthly Fixed', type: 'FIXED', unitLabel: '', ratePerUnit: 0 },
  { name: 'Hourly', type: 'PER_UNIT', unitLabel: 'hour', ratePerUnit: 500 },
];
const ROLE_OPTIONS = [
  { value: 'HR', label: 'HR' },
  { value: 'MANAGER', label: 'Manager' },
  { value: 'EMPLOYEE', label: 'Employee' },
  { value: 'HELPDESK', label: 'Helpdesk' },
];

const label = 'block text-xs font-semibold text-[#101828]';
const input = (err) =>
  `mt-1 w-full rounded border p-2 text-sm outline-none focus:border-[#1570EF] ${err ? 'border-red-400 bg-red-50' : 'border-[#E4E7EC] bg-white'}`;
const chip = (on) =>
  `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? 'border-[#1570EF] bg-[#1570EF] text-white' : 'border-[#E4E7EC] bg-white text-[#101828] hover:border-[#1570EF]'}`;

const blankInvite = () => ({ firstName: '', lastName: '', email: '', role: 'HR', departmentId: '', designation: '', salaryTypeId: '', basicSalary: '' });

function FieldError({ message }) {
  return message ? <span className="mt-1 block text-[11px] font-normal text-red-700">{message}</span> : null;
}

function ChipPicker({ presets, selected, onChange, placeholder, error }) {
  const [custom, setCustom] = useState('');
  const has = (name) => selected.some((item) => item.toLowerCase() === name.toLowerCase());
  const toggle = (name) => onChange(has(name) ? selected.filter((item) => item.toLowerCase() !== name.toLowerCase()) : [...selected, name]);
  const extras = selected.filter((item) => !presets.some((p) => p.toLowerCase() === item.toLowerCase()));
  const add = () => {
    const name = custom.trim();
    if (name && !has(name)) onChange([...selected, name]);
    setCustom('');
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {[...presets, ...extras].map((name) => (
          <button key={name} type="button" onClick={() => toggle(name)} className={chip(has(name))} aria-pressed={has(name)}>
            {has(name) ? '✓ ' : '+ '}{name}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          placeholder={placeholder}
          className={`${input(false)} mt-0`}
        />
        <button type="button" onClick={add} className="rounded border border-[#E4E7EC] px-3 text-xs font-bold">Add</button>
      </div>
      <FieldError message={error} />
    </div>
  );
}

export default function OnboardingWizard() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshUser, logout, user } = useAuth();
  const companyId = user?.companyId || user?.company?._id;

  const [state, setState] = useState(null);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [errors, setErrors] = useState({});

  const [identity, setIdentity] = useState(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [departments, setDepartments] = useState([]);
  const [designations, setDesignations] = useState([]);
  const [payroll, setPayroll] = useState(null);
  const [invites, setInvites] = useState([blankInvite()]);
  const [inviteResults, setInviteResults] = useState([]);

  const timezones = useMemo(() => {
    try {
      const all = Intl.supportedValuesOf?.('timeZone') || [];
      return [...new Set([...COMMON_TIMEZONES, ...all])];
    } catch {
      return COMMON_TIMEZONES;
    }
  }, []);

  const hydrate = (data, { jump = false } = {}) => {
    setState(data);
    setIdentity({
      ...data.identity,
      office: { ...data.identity.office },
      holidays: Array.isArray(data.identity.holidays) ? data.identity.holidays : [],
      leaveQuotas: {
        annual: data.identity.leaveQuotas?.annual ?? 14,
        casual: data.identity.leaveQuotas?.casual ?? 10,
        sick: data.identity.leaveQuotas?.sick ?? 8,
      },
      policyPreset: data.identity.policyPreset || 'IT_AGENCY',
    });
    setDepartments(data.structure.departments.length ? data.structure.departments.map((d) => d.name) : ['Human Resources', 'Operations']);
    setDesignations(data.structure.designations.length ? data.structure.designations : ['HR Manager', 'Team Lead']);
    setPayroll({
      salaryTypes: data.payroll.salaryTypes.length
        ? data.payroll.salaryTypes.map(({ name, type, unitLabel, ratePerUnit }) => ({ name, type, unitLabel, ratePerUnit }))
        : [SALARY_TYPE_PRESETS[0]],
      allowances: data.payroll.allowances.length ? data.payroll.allowances : [],
      defaultSalaryTypeName:
        data.payroll.salaryTypes.find((t) => String(t._id) === String(data.payroll.defaultSalaryTypeId))?.name ||
        data.payroll.salaryTypes[0]?.name || 'Monthly Fixed',
      deductAbsentDays: data.payroll.deductAbsentDays !== false,
      defaultBasicPay: data.payroll.defaultBasicPay ? String(data.payroll.defaultBasicPay) : '',
      loadTaxSlabs: !data.payroll.taxSlabsLoaded,
      taxSlabsLoaded: data.payroll.taxSlabsLoaded,
    });
    if (jump) {
      const requested = Number(searchParams.get('step'));
      setStep(requested >= 1 && requested <= Math.max(data.setupStep, 1) ? requested : data.setupStep || 1);
    }
  };

  useEffect(() => {
    apiClient
      .get('/company/setup')
      .then((res) => hydrate(res.data.data, { jump: true }))
      .catch((err) => setError(err.response?.data?.message || 'Your workspace setup could not be loaded. Refresh the page and try again.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (request, successMessage) => {
    setSaving(true);
    setError('');
    setNotice('');
    setErrors({});
    try {
      const res = await request();
      return res;
    } catch (err) {
      setErrors(fieldErrorsFrom(err));
      setError(err.response?.data?.message || 'This step could not be saved. Check the details and try again.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return null;
    } finally {
      setSaving(false);
      if (successMessage) setNotice(successMessage);
    }
  };

  const uploadLogo = async (file) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setErrors({ logo: 'Logo must be a PNG, JPEG or WebP image up to 2 MB.' });
      return;
    }
    setLogoUploading(true);
    setErrors({});
    try {
      const form = new FormData();
      form.append('logo', file);
      const res = await apiClient.post('/company/setup/logo', form);
      setIdentity((cur) => ({ ...cur, logo: res.data.data.logo }));
      await refreshUser();
    } catch (err) {
      setErrors({ logo: err.response?.data?.message || 'The logo could not be uploaded. Use a PNG or JPG and try again.' });
    } finally {
      setLogoUploading(false);
    }
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) return setError('Your browser does not support location access.');
    navigator.geolocation.getCurrentPosition(
      (pos) => setIdentity((cur) => ({
        ...cur,
        office: { ...cur.office, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6) },
      })),
      () => setError('Your location could not be read. Pin the office on the map instead.')
    );
  };

  const saveCurrentStep = async () => {
    let res = null;
    if (step === 1) {
      const latitude = identity.office?.latitude === '' || identity.office?.latitude == null ? NaN : Number(identity.office.latitude);
      const longitude = identity.office?.longitude === '' || identity.office?.longitude == null ? NaN : Number(identity.office.longitude);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        setErrors({ office: 'Pin the main office on the map before continuing.' });
        return;
      }
      res = await run(() => apiClient.put('/company/setup/identity', identity));
    } else if (step === 2) {
      res = await run(() => apiClient.put('/company/setup/structure', { departments, designations }));
    } else if (step === 3) {
      res = await run(() => apiClient.put('/company/setup/payroll', payroll));
    }
    if (res) {
      hydrate(res.data.data);
      setStep((s) => Math.min(4, s + 1));
      window.scrollTo({ top: 0 });
    }
  };

  const sendInvites = async () => {
    const rows = invites.filter((row) => row.email.trim());
    if (!rows.length) {
      setErrors({ invites: 'Add at least one email, or finish setup and invite people later.' });
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    setErrors({});
    try {
      const res = await apiClient.post('/company/setup/team', { invites: rows });
      const { state: next, results } = res.data.data;
      hydrate(next);
      setInviteResults(results);
      const failedEmails = new Set(results.filter((r) => !r.ok).map((r) => r.email));
      setInvites(failedEmails.size ? rows.filter((row) => failedEmails.has(row.email)) : [blankInvite()]);
      setNotice(res.data.message);
    } catch (err) {
      const payload = err.response?.data;
      if (payload?.data?.results) {
        setInviteResults(payload.data.results);
        if (payload.data.state) hydrate(payload.data.state);
      }
      setError(payload?.message || 'Invites could not be sent. Check the email addresses and try again.');
    } finally {
      setSaving(false);
    }
  };

  const finish = async () => {
    const res = await run(() => apiClient.post('/company/setup/complete'));
    if (res) {
      await refreshUser();
      navigate('/company-admin/overview', { replace: true });
    }
  };

  if (!state || !identity || !payroll) {
    return (
      <div className="auth-screen flex min-h-screen items-center justify-center bg-[#F4F7FB] text-sm text-[#475467]">
        {error || 'Loading your workspace setup...'}
      </div>
    );
  }

  const done = state.completed;
  const stepDone = [done.identity, done.structure, done.payroll, done.team];
  const maxReachable = Math.max(state.setupStep || 1, ...stepDone.map((d, i) => (d ? i + 2 : 1))).valueOf();
  const progress = Math.round((stepDone.filter(Boolean).length / 4) * 100);
  const toggleDay = (day) => setIdentity((cur) => ({
    ...cur,
    workingDays: cur.workingDays.includes(day) ? cur.workingDays.filter((d) => d !== day) : [...cur.workingDays, day].sort(),
  }));
  const setInvite = (index, patch) => setInvites((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="auth-screen min-h-screen bg-[#F4F7FB] px-4 py-8 text-[#101828]">
      <div className="mx-auto max-w-4xl">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-widest text-[#475467]">
              {state.isSetupComplete ? 'Workspace settings' : 'Set up your workspace'} · {identity.name}
            </span>
            <h1 className="mt-1 text-2xl font-bold">{STEPS[step - 1].title}</h1>
            <p className="text-sm text-[#475467]">{STEPS[step - 1].blurb}</p>
          </div>
          <div className="flex flex-col items-end gap-1 text-xs">
            {state.isSetupComplete && (
              <button type="button" onClick={() => navigate('/company-admin/overview')} className="font-semibold text-[#1570EF] underline">Back to dashboard</button>
            )}
            <button type="button" onClick={logout} className="text-[#475467] underline">Sign out</button>
          </div>
        </div>

        <ol className="mb-6 grid gap-2 sm:grid-cols-4">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const reachable = n <= maxReachable || state.isSetupComplete;
            return (
              <li key={s.key}>
                <button
                  type="button"
                  disabled={!reachable}
                  onClick={() => { setStep(n); setError(''); setErrors({}); setNotice(''); }}
                  className={`w-full rounded-lg border p-3 text-left text-xs transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    n === step ? 'border-[#1570EF] bg-white shadow-sm' : 'border-[#E4E7EC] bg-white'
                  }`}
                >
                  <span className={`mb-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${stepDone[i] ? 'bg-green-600 text-white' : n === step ? 'bg-[#1570EF] text-white' : 'bg-[#E4E7EC]'}`}>
                    {stepDone[i] ? '✓' : n}
                  </span>
                  <span className="block font-semibold">{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-[#E4E7EC]" aria-label={`${progress}% complete`}>
          <div className="h-full bg-[#1570EF] transition-all" style={{ width: `${progress}%` }} />
        </div>

        {error && <div role="alert" className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {notice && <div role="status" className="mb-4 rounded border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</div>}

        <div className="space-y-6 rounded-lg border border-[#E4E7EC] bg-white p-6 shadow-sm">
          {step === 1 && (
            <>
              <div>
                <div className="text-xs font-semibold text-[#101828]">Company policy preset</div>
                <p className="mt-1 text-[11px] text-[#666666]">Choose a starting point. Shifts, designations, salary components, and team invites stay editable.</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {[
                    ['IT_AGENCY', 'IT / Agency'],
                    ['RETAIL_CHAIN', 'Retail chain'],
                    ['FACTORY_SHIFT', 'Factory shift'],
                    ['CUSTOM', 'Custom'],
                  ].map(([id, title]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setIdentity({ ...identity, policyPreset: id })}
                      className={`rounded border p-3 text-left text-xs ${identity.policyPreset === id ? 'border-[#1570EF] bg-[#EFF4FF]' : 'border-[#E4E7EC] bg-white'}`}
                    >
                      <span className="font-semibold">{title}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#F8FAFC]">
                  {identity.logo ? <img src={brandSrc(identity.logo, companyId)} alt="Company logo" className="h-full w-full object-contain" /> : <span className="text-[10px] text-[#666666]">No logo</span>}
                </div>
                <label className={label}>
                  Company logo
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => uploadLogo(e.target.files?.[0])} className="mt-1 block text-xs" disabled={logoUploading} />
                  <span className="mt-1 block text-[11px] font-normal text-[#666666]">{logoUploading ? 'Uploading...' : 'PNG, JPEG or WebP, up to 2 MB. Optional.'}</span>
                  <FieldError message={errors.logo} />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className={`${label} sm:col-span-2`}>
                  Official address <span className="text-red-600">*</span>
                  <input value={identity.officialAddress} onChange={(e) => setIdentity({ ...identity, officialAddress: e.target.value })} className={input(errors.officialAddress)} />
                  <FieldError message={errors.officialAddress} />
                </label>
                <label className={label}>
                  Company phone <span className="text-red-600">*</span>
                  <input type="tel" value={identity.phone} onChange={(e) => setIdentity({ ...identity, phone: e.target.value })} className={input(errors.phone)} placeholder="+92 42 1234567" />
                  <FieldError message={errors.phone} />
                </label>
                <label className={label}>
                  Currency
                  <SearchableSelect value={identity.currency} onChange={(e) => setIdentity({ ...identity, currency: e.target.value })} className={input(errors.currency)}>
                    {[...new Set([identity.currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}
                  </SearchableSelect>
                </label>
                <label className={label}>
                  Timezone
                  <SearchableSelect value={identity.timezone} onChange={(e) => setIdentity({ ...identity, timezone: e.target.value })} className={input(errors.timezone)}>
                    {[...new Set([identity.timezone, ...timezones])].map((tz) => <option key={tz}>{tz}</option>)}
                  </SearchableSelect>
                  <FieldError message={errors.timezone} />
                </label>
                <label className={label}>
                  Monthly payday
                  <input type="number" min="1" max="28" value={identity.payCycleDay} onChange={(e) => setIdentity({ ...identity, payCycleDay: Number(e.target.value) })} className={input(errors.payCycleDay)} />
                  <FieldError message={errors.payCycleDay} />
                </label>
              </div>

              <div>
                <span className={label}>Working days <span className="text-red-600">*</span></span>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" className="rounded border border-[#E4E7EC] px-2 py-1 text-[11px] font-semibold" onClick={() => setIdentity({ ...identity, workingDays: [1, 2, 3, 4, 5] })}>Mon–Fri</button>
                  <button type="button" className="rounded border border-[#E4E7EC] px-2 py-1 text-[11px] font-semibold" onClick={() => setIdentity({ ...identity, workingDays: [1, 2, 3, 4, 5, 6] })}>Mon–Sat</button>
                  <span className="mx-1 h-4 w-px bg-[#E4E7EC]" />
                  {DAYS.map((d) => (
                    <button key={d.value} type="button" onClick={() => toggleDay(d.value)} className={chip(identity.workingDays.includes(d.value))} aria-pressed={identity.workingDays.includes(d.value)}>
                      {d.label}
                    </button>
                  ))}
                </div>
                <FieldError message={errors.workingDays} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className={label}>
                  Default shift start <span className="text-red-600">*</span>
                  <input type="time" value={identity.shiftStart} onChange={(e) => setIdentity({ ...identity, shiftStart: e.target.value })} className={input(errors.shiftStart)} />
                  <FieldError message={errors.shiftStart} />
                </label>
                <label className={label}>
                  Default shift end <span className="text-red-600">*</span>
                  <input type="time" value={identity.shiftEnd} onChange={(e) => setIdentity({ ...identity, shiftEnd: e.target.value })} className={input(errors.shiftEnd)} />
                  <FieldError message={errors.shiftEnd} />
                </label>
              </div>

              <section className="space-y-3 rounded border border-[#E4E7EC] p-4">
                <div>
                  <h2 className="text-sm font-bold">Main office location <span className="text-red-600">*</span></h2>
                  <p className="text-xs text-[#475467]">GPS attendance uses this pin. Extra offices can be added later in Company Settings.</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <input placeholder="Office name" value={identity.office.name} onChange={(e) => setIdentity({ ...identity, office: { ...identity.office, name: e.target.value } })} className={`${input(false)} sm:col-span-2`} />
                  <input type="number" placeholder="Latitude" value={identity.office.latitude} onChange={(e) => setIdentity({ ...identity, office: { ...identity.office, latitude: e.target.value } })} className={input(errors.office)} />
                  <input type="number" placeholder="Longitude" value={identity.office.longitude} onChange={(e) => setIdentity({ ...identity, office: { ...identity.office, longitude: e.target.value } })} className={input(errors.office)} />
                </div>
                <WorksiteMapPicker
                  idPrefix="setup-office"
                  latitude={identity.office.latitude}
                  longitude={identity.office.longitude}
                  radius={identity.office.radius}
                  onChange={([latitude, longitude]) => setIdentity({ ...identity, office: { ...identity.office, latitude, longitude } })}
                />
                <div className="flex flex-wrap items-center gap-4">
                  <button type="button" onClick={useMyLocation} className="rounded border border-[#1570EF] px-3 py-1.5 text-xs font-semibold text-[#1570EF]">Use my current location</button>
                  <label className="flex-1 text-xs font-semibold">
                    Check-in radius: {identity.office.radius}m
                    <input type="range" min="50" max="500" step="10" value={identity.office.radius} onChange={(e) => setIdentity({ ...identity, office: { ...identity.office, radius: Number(e.target.value) } })} className="mt-1 w-full accent-[#1570EF]" />
                  </label>
                </div>
                <FieldError message={errors.office} />
              </section>

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-bold">Public holidays</h2>
                  <p className="text-xs text-[#475467]">Leave, attendance, and payroll treat these dates as holidays. You can change them later in Company Settings.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(identity.holidays || []).map((date) => (
                    <button
                      key={date}
                      type="button"
                      onClick={() => setIdentity({ ...identity, holidays: identity.holidays.filter((item) => item !== date) })}
                      className={chip(true)}
                    >
                      {date} ×
                    </button>
                  ))}
                </div>
                <input
                  type="date"
                  className={input(errors.holidays)}
                  onChange={(e) => {
                    const date = e.target.value;
                    if (!date) return;
                    setIdentity((cur) => ({ ...cur, holidays: [...new Set([...(cur.holidays || []), date])].sort() }));
                    e.target.value = '';
                  }}
                />
                <FieldError message={errors.holidays} />
              </section>

              <section className="grid gap-3 sm:grid-cols-3">
                <label className={label}>
                  Annual leave days
                  <input type="number" min="0" max="365" value={identity.leaveQuotas.annual} onChange={(e) => setIdentity({ ...identity, leaveQuotas: { ...identity.leaveQuotas, annual: Number(e.target.value) } })} className={input(false)} />
                </label>
                <label className={label}>
                  Casual leave days
                  <input type="number" min="0" max="365" value={identity.leaveQuotas.casual} onChange={(e) => setIdentity({ ...identity, leaveQuotas: { ...identity.leaveQuotas, casual: Number(e.target.value) } })} className={input(false)} />
                </label>
                <label className={label}>
                  Sick leave days
                  <input type="number" min="0" max="365" value={identity.leaveQuotas.sick} onChange={(e) => setIdentity({ ...identity, leaveQuotas: { ...identity.leaveQuotas, sick: Number(e.target.value) } })} className={input(false)} />
                </label>
              </section>
            </>
          )}

          {step === 2 && (
            <>
              <section className="space-y-2">
                <h2 className="text-sm font-bold">Departments</h2>
                <p className="text-xs text-[#475467]">Pick the ones you have now. You can add, rename or deactivate departments later.</p>
                <ChipPicker presets={DEPARTMENT_PRESETS} selected={departments} onChange={setDepartments} placeholder="Add another department" error={errors.departments} />
              </section>
              <section className="space-y-2">
                <h2 className="text-sm font-bold">Designations</h2>
                <p className="text-xs text-[#475467]">Job titles you'll assign to people. These appear as options when you invite your team.</p>
                <ChipPicker presets={DESIGNATION_PRESETS} selected={designations} onChange={setDesignations} placeholder="Add another designation" error={errors.designations} />
              </section>
            </>
          )}

          {step === 3 && (
            <>
              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-bold">Salary types</h2>
                  <p className="text-xs text-[#475467]">How people are paid. Each team member is assigned one.</p>
                </div>
                {payroll.salaryTypes.map((t, i) => (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1.4fr_1fr_1fr_1fr_28px]">
                    <input value={t.name} onChange={(e) => setPayroll({ ...payroll, salaryTypes: payroll.salaryTypes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="Name, e.g. Monthly Fixed" className={`${input(false)} mt-0`} />
                    <SearchableSelect value={t.type} onChange={(e) => setPayroll({ ...payroll, salaryTypes: payroll.salaryTypes.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)) })} className={`${input(false)} mt-0`}>
                      <option value="FIXED">Fixed monthly</option>
                      <option value="PER_UNIT">Per unit (hourly etc.)</option>
                    </SearchableSelect>
                    {t.type === 'PER_UNIT' ? (
                      <>
                        <input value={t.unitLabel} onChange={(e) => setPayroll({ ...payroll, salaryTypes: payroll.salaryTypes.map((x, j) => (j === i ? { ...x, unitLabel: e.target.value } : x)) })} placeholder="Unit, e.g. hour" className={`${input(false)} mt-0`} />
                        <input type="number" min="0" value={t.ratePerUnit} onChange={(e) => setPayroll({ ...payroll, salaryTypes: payroll.salaryTypes.map((x, j) => (j === i ? { ...x, ratePerUnit: Number(e.target.value) } : x)) })} placeholder="Rate" className={`${input(false)} mt-0`} />
                      </>
                    ) : (
                      <span className="self-center text-[11px] text-[#666666] sm:col-span-2">Basic pay is set per person.</span>
                    )}
                    <button type="button" aria-label="Remove salary type" onClick={() => setPayroll({ ...payroll, salaryTypes: payroll.salaryTypes.filter((_, j) => j !== i) })} className="text-red-600">×</button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  {SALARY_TYPE_PRESETS.filter((p) => !payroll.salaryTypes.some((t) => t.name.toLowerCase() === p.name.toLowerCase())).map((p) => (
                    <button key={p.name} type="button" onClick={() => setPayroll({ ...payroll, salaryTypes: [...payroll.salaryTypes, p] })} className={chip(false)}>+ {p.name}</button>
                  ))}
                  <button type="button" onClick={() => setPayroll({ ...payroll, salaryTypes: [...payroll.salaryTypes, { name: '', type: 'FIXED', unitLabel: '', ratePerUnit: 0 }] })} className={chip(false)}>+ Custom</button>
                </div>
                <label className={label}>
                  Default salary type
                  <SearchableSelect value={payroll.defaultSalaryTypeName} onChange={(e) => setPayroll({ ...payroll, defaultSalaryTypeName: e.target.value })} className={input(false)}>
                    {payroll.salaryTypes.filter((t) => t.name.trim()).map((t) => <option key={t.name}>{t.name}</option>)}
                  </SearchableSelect>
                </label>
                <FieldError message={errors.salaryTypes} />
                <label className={label}>
                  Default basic salary (optional)
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={payroll.defaultBasicPay ?? ''}
                    onChange={(e) => setPayroll({ ...payroll, defaultBasicPay: e.target.value })}
                    placeholder="e.g. 50000"
                    className={input(!!errors.defaultBasicPay)}
                  />
                  <span className="mt-1 block text-[11px] font-normal text-[#666666]">
                    Monthly basic pay used only when someone has no salary yet. Allowances are never added automatically. Leave empty to require a salary for every employee.
                  </span>
                </label>
                <FieldError message={errors.defaultBasicPay} />
              </section>

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-bold">Pay components</h2>
                  <p className="text-xs text-[#475467]">Optional extras such as house rent or fuel. Leave this empty if your company does not pay allowances. Nothing here is added to an employee unless you enter it on their salary.</p>
                </div>
                {payroll.allowances.map((a, i) => (
                  <div key={i} className="grid items-center gap-2 sm:grid-cols-[1.6fr_120px_120px_28px]">
                    <input value={a.name} onChange={(e) => setPayroll({ ...payroll, allowances: payroll.allowances.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="Allowance name" className={`${input(false)} mt-0`} />
                    <div className="flex items-center gap-1">
                      <input type="number" min="0" max="200" value={a.percentOfBasic} onChange={(e) => setPayroll({ ...payroll, allowances: payroll.allowances.map((x, j) => (j === i ? { ...x, percentOfBasic: Number(e.target.value) } : x)) })} className={`${input(false)} mt-0`} />
                      <span className="text-xs">%</span>
                    </div>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={a.isTaxable !== false} onChange={(e) => setPayroll({ ...payroll, allowances: payroll.allowances.map((x, j) => (j === i ? { ...x, isTaxable: e.target.checked } : x)) })} />
                      Taxable
                    </label>
                    <button type="button" aria-label="Remove allowance" onClick={() => setPayroll({ ...payroll, allowances: payroll.allowances.filter((_, j) => j !== i) })} className="text-red-600">×</button>
                  </div>
                ))}
                <button type="button" onClick={() => setPayroll({ ...payroll, allowances: [...payroll.allowances, { name: '', percentOfBasic: 0, isTaxable: true }] })} className={chip(false)}>+ Add allowance</button>
                <FieldError message={errors.allowances} />
              </section>

              <section className="space-y-2 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-4">
                <h2 className="text-sm font-bold">Deductions</h2>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={payroll.deductAbsentDays} onChange={(e) => setPayroll({ ...payroll, deductAbsentDays: e.target.checked })} />
                  <span>Cut one day of pay when someone is absent without approved leave. A working day with no punch counts as absent.</span>
                </label>
                {payroll.taxSlabsLoaded ? (
                  <p className="text-sm text-green-800">✓ Income-tax slabs are loaded. Tax is deducted automatically each payroll run.</p>
                ) : (
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" checked={payroll.loadTaxSlabs} onChange={(e) => setPayroll({ ...payroll, loadTaxSlabs: e.target.checked })} />
                    <span>Load the official {state.country} income-tax slabs so tax is deducted automatically</span>
                  </label>
                )}
                <p className="text-xs text-[#475467]">Approved loan and advance installments are always recovered from the next payroll.</p>
              </section>
            </>
          )}

          {step === 4 && (
            <>
              {state.team.length > 0 && (
                <section>
                  <h2 className="mb-2 text-sm font-bold">Your team so far</h2>
                  <ul className="divide-y divide-[#F0F0F0] rounded border border-[#E4E7EC] text-sm">
                    {state.team.map((m) => (
                      <li key={m._id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <span><strong>{m.name}</strong> <span className="text-[#666666]">· {m.email}</span></span>
                        <span className="text-xs text-[#475467]">
                          {m.role} · {m.designation}{m.department ? ` · ${m.department}` : ''} ·{' '}
                          <span className={m.status === 'active' ? 'text-green-700' : 'text-amber-700'}>
                            {m.status === 'active' ? (m.profileComplete ? 'Active' : 'Profile pending') : 'Invite sent'}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-bold">Invite people</h2>
                  <p className="text-xs text-[#475467]">
                    Each person gets an email to complete their profile and set a password. They appear in your Employee Directory right away.
                    {` Seats used count toward your ${state.maxEmployees}-employee plan.`}
                  </p>
                </div>
                {invites.map((row, i) => {
                  const result = inviteResults.find((r) => r.email === row.email && !r.ok);
                  return (
                    <div key={i} className={`space-y-2 rounded border p-3 ${result ? 'border-red-300 bg-red-50' : 'border-[#E4E7EC]'}`}>
                      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_130px_28px]">
                        <input value={row.firstName} onChange={(e) => setInvite(i, { firstName: e.target.value })} placeholder="First name" className={`${input(false)} mt-0`} />
                        <input value={row.lastName} onChange={(e) => setInvite(i, { lastName: e.target.value })} placeholder="Last name" className={`${input(false)} mt-0`} />
                        <input type="email" value={row.email} onChange={(e) => setInvite(i, { email: e.target.value })} placeholder="work@company.com" className={`${input(false)} mt-0`} />
                        <SearchableSelect value={row.role} onChange={(e) => setInvite(i, { role: e.target.value })} className={`${input(false)} mt-0`}>
                          {ROLE_OPTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </SearchableSelect>
                        <button type="button" aria-label="Remove row" onClick={() => setInvites(invites.length > 1 ? invites.filter((_, j) => j !== i) : [blankInvite()])} className="text-red-600">×</button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-4">
                        <SearchableSelect value={row.departmentId} onChange={(e) => setInvite(i, { departmentId: e.target.value })} className={`${input(false)} mt-0`}>
                          <option value="">Department…</option>
                          {state.structure.departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                        </SearchableSelect>
                        <SearchableSelect value={row.designation} onChange={(e) => setInvite(i, { designation: e.target.value })} className={`${input(false)} mt-0`}>
                          <option value="">Designation…</option>
                          {state.structure.designations.map((d) => <option key={d}>{d}</option>)}
                        </SearchableSelect>
                        <SearchableSelect value={row.salaryTypeId} onChange={(e) => setInvite(i, { salaryTypeId: e.target.value })} className={`${input(false)} mt-0`}>
                          <option value="">Salary type…</option>
                          {state.payroll.salaryTypes.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}
                        </SearchableSelect>
                        <input type="number" min="0" value={row.basicSalary} onChange={(e) => setInvite(i, { basicSalary: e.target.value })} placeholder={`Basic pay (${identity.currency}) – optional`} className={`${input(false)} mt-0`} />
                      </div>
                      {result && <p className="text-xs text-red-700">{result.error}</p>}
                    </div>
                  );
                })}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setInvites([...invites, { ...blankInvite(), role: 'MANAGER' }])} className={chip(false)}>+ Add another person</button>
                  <button type="button" disabled={saving} onClick={sendInvites} className="rounded bg-[#101828] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                    {saving ? 'Sending...' : 'Send invites'}
                  </button>
                </div>
                <FieldError message={errors.invites} />
              </section>
            </>
          )}

          <div className="flex items-center justify-between border-t border-[#F2F4F7] pt-4">
            <button type="button" disabled={step === 1 || saving} onClick={() => setStep(step - 1)} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs font-bold disabled:opacity-40">Back</button>
            {step < 4 ? (
              <button type="button" disabled={saving} onClick={saveCurrentStep} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                {saving ? 'Saving...' : 'Save & continue'}
              </button>
            ) : (
              <div className="flex flex-col items-end gap-1">
                <button type="button" disabled={saving || !(done.identity && done.structure && done.payroll)} onClick={finish} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {state.isSetupComplete ? 'Done' : 'Finish setup & open dashboard'}
                </button>
                {!(done.identity && done.structure && done.payroll) && (
                  <span className="text-[11px] text-[#666666]">Complete steps 1–3 first.</span>
                )}
                {done.identity && done.structure && done.payroll && state.team.length === 0 && (
                  <span className="text-[11px] text-[#666666]">You can invite people later from the Employee Directory.</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

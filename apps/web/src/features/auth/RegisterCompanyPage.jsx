import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { getPlanDiscount, PLAN_CONFIG } from '../../constants/modules.js';
import { tokenStorage } from '../../lib/tokenStorage.js';

const plans = [
  { id: 'STARTER', name: 'Starter', popular: false },
  { id: 'BUSINESS_PRO', name: 'Business Pro', popular: true },
  { id: 'ENTERPRISE', name: 'Enterprise', popular: false },
];

export default function RegisterCompanyPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ companyName: '', slug: '', adminName: '', email: '', password: '', selectedPlan: 'BUSINESS_PRO' });
  const [logoFile, setLogoFile] = useState(null);
  const [slugStatus, setSlugStatus] = useState({ checking: false, available: null, suggestedSlug: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [planCatalog, setPlanCatalog] = useState(PLAN_CONFIG);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(async () => {
      try {
        const response = await apiClient.get('/auth/plan-catalog');
        const payload = response.data?.data || response.data;
        if (active && payload?.plans) setPlanCatalog(payload.plans);
      } catch (requestError) {
        if (active) {
          setCatalogError(requestError.response?.data?.message || 'Unable to load current plan pricing.');
        }
      } finally {
        if (active) setCatalogLoading(false);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    const slug = form.slug.trim();
    if (!slug) {
      const timeout = window.setTimeout(() => setSlugStatus({ checking: false, available: null, suggestedSlug: '' }), 0);
      return () => window.clearTimeout(timeout);
    }
    const timeout = window.setTimeout(async () => {
      setSlugStatus((current) => ({ ...current, checking: true }));
      try {
        const response = await apiClient.get('/auth/check-slug', { params: { slug } });
        const payload = response.data?.data || response.data;
        setSlugStatus({ checking: false, available: payload.available, suggestedSlug: payload.suggestedSlug || '' });
      } catch {
        setSlugStatus({ checking: false, available: null, suggestedSlug: '' });
      }
    }, 400);
    return () => window.clearTimeout(timeout);
  }, [form.slug]);

  const updateCompanyName = (value) => {
    const slug = value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    setForm((current) => ({ ...current, companyName: value, slug }));
  };

  const passwordScore = [form.password.length >= 10, /[A-Z]/.test(form.password), /[0-9]/.test(form.password), /[^A-Za-z0-9]/.test(form.password)].filter(Boolean).length;

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const registrationData = new FormData();
      Object.entries(form).forEach(([key, value]) => registrationData.append(key, value));
      if (logoFile) registrationData.append('companyLogo', logoFile);

      const response = await apiClient.post('/auth/register-company', registrationData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const payload = response.data?.data || response.data;
      tokenStorage.setAccessToken(payload.token);
      tokenStorage.setUser(payload.user);
      window.location.href = '/onboarding';
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create your workspace.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] px-4 py-10 text-[#171717]">
      <div className="mx-auto max-w-5xl">
        <button onClick={() => navigate('/login')} className="text-xs font-mono font-bold text-[#0070F3]">← Back to Sign In</button>
        <div className="mt-5 text-center">
          <span className="text-[10px] font-mono uppercase tracking-widest text-[#4D4D4D]">Step {step} of 2</span>
          <h1 className="mt-1 text-3xl font-serif font-bold">Start 14-Day Free Trial</h1>
        </div>

        {error && <div className="mx-auto mt-4 max-w-2xl rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</div>}

        {step === 1 ? (
          <form onSubmit={(event) => { event.preventDefault(); setError(''); setStep(2); }} className="mx-auto mt-6 max-w-2xl space-y-4 rounded-lg border border-[#EBEBEB] bg-white p-6 shadow-sm">
            <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Company Name</label>
              <input required value={form.companyName} onChange={(event) => updateCompanyName(event.target.value)} className="w-full rounded border border-[#EBEBEB] p-3 text-sm outline-none focus:border-[#0070F3]" />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Company Logo (Optional)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  if (file && file.size > 2 * 1024 * 1024) {
                    setError('Company logo must be 2 MB or smaller.');
                    setLogoFile(null);
                    event.target.value = '';
                    return;
                  }
                  if (file && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                    setError('Choose a PNG, JPEG, or WebP image for your company logo.');
                    setLogoFile(null);
                    event.target.value = '';
                    return;
                  }
                  setError('');
                  setLogoFile(file);
                }}
                className="w-full rounded border border-[#EBEBEB] p-2 text-xs"
              />
              <p className="mt-1 text-[10px] text-[#4D4D4D]">
                PNG, JPEG, or WebP; up to 2 MB. {logoFile ? `Selected: ${logoFile.name}` : 'You can also add one later.'}
              </p>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Workspace Slug</label>
              <div className="flex rounded border border-[#EBEBEB] overflow-hidden">
                <span className="bg-[#FAFAFA] px-3 py-3 text-xs text-[#4D4D4D]">app.opsdeck.pk/</span>
                <input required value={form.slug} onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} className="min-w-0 flex-1 p-3 text-sm outline-none" />
              </div>
              <div className="mt-1 text-[10px] font-mono">
                {slugStatus.checking ? <span className="text-[#4D4D4D]">Checking availability...</span> : slugStatus.available === true ? <span className="text-emerald-700">✓ Available</span> : slugStatus.available === false ? <span className="text-red-700">Unavailable. Try {slugStatus.suggestedSlug}</span> : null}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Admin Full Name</label>
                <input required value={form.adminName} onChange={(event) => setForm({ ...form, adminName: event.target.value })} className="w-full rounded border border-[#EBEBEB] p-3 text-sm outline-none focus:border-[#0070F3]" />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Work Email</label>
                <input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="w-full rounded border border-[#EBEBEB] p-3 text-sm outline-none focus:border-[#0070F3]" />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Password</label>
              <input required type="password" minLength={10} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className="w-full rounded border border-[#EBEBEB] p-3 text-sm outline-none focus:border-[#0070F3]" />
              <div className="mt-2 flex gap-1">{[1,2,3,4].map((item) => <span key={item} className={`h-1 flex-1 rounded ${passwordScore >= item ? 'bg-emerald-600' : 'bg-[#EBEBEB]'}`} />)}</div>
            </div>
            <button disabled={slugStatus.available === false || !form.password || form.password.length < 10} className="w-full rounded bg-[#171717] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Continue to Plan</button>
          </form>
        ) : (
          <div className="mt-6">
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-sm text-emerald-900">
              <strong>14 days free on every plan.</strong> Choose the plan that fits your company; your trial starts today.
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {plans.map((plan) => {
                const config = planCatalog[plan.id];
                const discount = getPlanDiscount(config);
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setForm({ ...form, selectedPlan: plan.id })}
                    className={`relative rounded-lg border p-5 text-left ${form.selectedPlan === plan.id ? 'border-[#0070F3] bg-white ring-2 ring-[#0070F3]/10' : 'border-[#EBEBEB] bg-white'}`}
                  >
                    {plan.popular && <span className="absolute right-3 top-3 rounded bg-[#0070F3] px-2 py-1 text-[9px] font-bold text-white">MOST POPULAR</span>}
                    <h2 className="text-lg font-bold">{plan.name}</h2>
                    <p className="mt-1 text-xs font-bold text-emerald-700">14-day free trial</p>
                    <p className="mt-1 text-xs text-[#4D4D4D]">{config.maxEmployees.toLocaleString()} employee seats</p>
                    <p className="mt-3 text-sm font-bold">Then PKR {config.monthlyPricePkr.toLocaleString()} / month after discount</p>
                    {discount && (
                      <p className="mt-1 text-[10px] text-[#4D4D4D]">
                        <del>PKR {discount.seatValue.toLocaleString()}</del> · Save PKR {discount.discountAmount.toLocaleString()}
                      </p>
                    )}
                    <p className="mt-4 text-[10px] font-mono text-[#4D4D4D]">{config.enabledModules.join(', ')}</p>
                  </button>
                );
              })}
            </div>
            {catalogLoading && <p className="mt-3 text-xs text-[#4D4D4D]">Loading current plan settings...</p>}
            {catalogError && <p className="mt-3 text-xs text-red-700">{catalogError}. Refresh the page to retry.</p>}
            <div className="mt-5 flex justify-between">
              <button type="button" onClick={() => setStep(1)} className="rounded border border-[#EBEBEB] px-4 py-2 text-xs font-bold">Back</button>
              <button type="button" disabled={submitting || catalogLoading || Boolean(catalogError)} onClick={submit} className="rounded bg-[#0070F3] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{submitting ? 'Provisioning...' : 'Start Free Trial →'}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

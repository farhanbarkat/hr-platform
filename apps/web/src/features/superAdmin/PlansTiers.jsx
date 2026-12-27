import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  formatModuleList,
  getPlanDiscount,
  getPlanLabel,
  getPlanPricePerEmployee,
  MODULE_CATALOG,
  MODULE_KEYS,
  PLAN_CONFIG,
  PLAN_LABELS,
} from '../../constants/modules.js';

const MODULE_META = Object.fromEntries(MODULE_CATALOG.map((module) => [module.key, module]));

const PLAN_ORDER = ['STARTER', 'BUSINESS_PRO', 'ENTERPRISE'];

const getPayload = (response) => response.data?.data || response.data;

export default function PlansTiers() {
  const [planCatalog, setPlanCatalog] = useState(PLAN_CONFIG);
  const [tenantAssignments, setTenantAssignments] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTenant, setSearchTenant] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');
  const [drawerCompany, setDrawerCompany] = useState(null);
  const [drawerForm, setDrawerForm] = useState(null);
  const [editingPlan, setEditingPlan] = useState(null);
  const [planForm, setPlanForm] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setFormError('');
    const [catalogResult, companiesResult, requestsResult] = await Promise.allSettled([
      apiClient.get('/super-admin/saas-plans'),
      apiClient.get('/super-admin/companies?limit=100'),
      apiClient.get('/super-admin/subscription-requests?status=PENDING'),
    ]);

    let catalog = PLAN_CONFIG;
    if (catalogResult.status === 'fulfilled') {
      const payload = getPayload(catalogResult.value);
      catalog = payload.plans || PLAN_CONFIG;
      setPlanCatalog(catalog);
    } else {
      setFormError(catalogResult.reason?.response?.data?.message || 'Canonical plan settings could not be loaded. Refresh the page and try again.');
    }

    if (companiesResult.status === 'fulfilled') {
      const payload = getPayload(companiesResult.value);
      const companies = (Array.isArray(payload) ? payload : payload.companies || payload.docs || [])
        .filter((company) => company.slug !== 'system-root');
      setTenantAssignments(companies.map((company) => {
        const subscriptionPlan = company.subscriptionPlan === 'GROWTH'
          ? 'BUSINESS_PRO'
          : company.subscriptionPlan || 'STARTER';
        const defaults = catalog[subscriptionPlan] || catalog.STARTER;
        const seatLimit = company.maxEmployees ?? company.maxSeats ?? defaults.maxEmployees;
        const headcount = company.employeeCount ?? company.headcount ?? 0;
        const monthlyPricePkr = subscriptionPlan === 'CUSTOM'
          ? seatLimit * CUSTOM_PRICE_PER_EMPLOYEE_PKR
          : company.monthlyPricePkr ?? defaults.monthlyPricePkr;

        return {
          id: company._id || company.id,
          name: company.name || 'Unnamed Tenant',
          slug: company.slug ? `TEN-${company.slug.toUpperCase().slice(0, 8)}` : 'TENANT',
          subscriptionPlan,
          subscriptionStatus: company.subscriptionStatus || 'TRIAL',
          enabledModules: company.enabledModules || defaults.enabledModules,
          monthlyPricePkr,
          renewalDate: company.renewsAt ? new Date(company.renewsAt).toISOString().slice(0, 10) : '',
          headcount,
          seatLimit,
          utilization: Math.min(100, Math.round((headcount / seatLimit) * 100)),
        };
      }));
    } else {
      setFormError(companiesResult.reason?.response?.data?.message || 'Tenant assignments could not be loaded. Refresh the page and try again.');
    }

    if (requestsResult.status === 'fulfilled') {
      const payload = getPayload(requestsResult.value);
      setPendingRequests(payload.requests || []);
    } else {
      setFormError(requestsResult.reason?.response?.data?.message || 'Pending subscription requests could not be loaded. Refresh the page and try again.');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => loadData(), 0);
    return () => window.clearTimeout(timeout);
  }, [loadData]);

  const filteredAssignments = tenantAssignments.filter((tenant) => (
    tenant.name.toLowerCase().includes(searchTenant.toLowerCase()) ||
    tenant.slug.toLowerCase().includes(searchTenant.toLowerCase())
  ));

  const resolveRequest = async (requestId, action) => {
    setFormError('');
    setActionLoading(true);
    try {
      await apiClient.patch(`/super-admin/subscription-requests/${requestId}/resolve`, { action });
      setSuccessNotice(action === 'APPROVE'
        ? 'Subscription request approved and unlocked.'
        : 'Subscription request rejected.');
      await loadData();
    } catch (error) {
      setFormError(error.response?.data?.message || 'The subscription request could not be updated. Try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const openEntitlementDrawer = (tenant) => {
    setFormError('');
    setDrawerCompany(tenant);
    setDrawerForm({
      subscriptionPlan: tenant.subscriptionPlan,
      subscriptionStatus: tenant.subscriptionStatus,
      maxEmployees: tenant.seatLimit,
      enabledModules: [...tenant.enabledModules],
      monthlyPricePkr: tenant.subscriptionPlan === 'CUSTOM'
        ? tenant.seatLimit * CUSTOM_PRICE_PER_EMPLOYEE_PKR
        : tenant.monthlyPricePkr,
      renewsAt: tenant.renewalDate,
    });
  };

  const selectPreset = (plan) => {
    if (plan === 'CUSTOM') {
      setDrawerForm((current) => ({
        ...current,
        subscriptionPlan: 'CUSTOM',
        monthlyPricePkr: current.maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR,
      }));
      return;
    }
    const preset = planCatalog[plan];
    setDrawerForm((current) => ({
      ...current,
      subscriptionPlan: plan,
      maxEmployees: preset.maxEmployees,
      enabledModules: [...preset.enabledModules],
      monthlyPricePkr: preset.monthlyPricePkr,
    }));
  };

  const updateDrawerField = (field, value) => {
    setDrawerForm((current) => {
      const updated = { ...current, [field]: value };
      const preset = planCatalog[current.subscriptionPlan];
      if (preset && field === 'maxEmployees' && Number(value) !== preset.maxEmployees) {
        updated.subscriptionPlan = 'CUSTOM';
      }
      if (field === 'maxEmployees' && updated.subscriptionPlan === 'CUSTOM') {
        updated.monthlyPricePkr = Number(value) * CUSTOM_PRICE_PER_EMPLOYEE_PKR;
      }
      return updated;
    });
  };

  const saveEntitlementDrawer = async () => {
    if (!drawerCompany || !drawerForm) return;
    setFormError('');
    setActionLoading(true);
    try {
      await apiClient.patch(`/super-admin/companies/${drawerCompany.id}/entitlements`, drawerForm);
      setSuccessNotice(`Entitlements updated for ${drawerCompany.name}.`);
      setDrawerCompany(null);
      setDrawerForm(null);
      await loadData();
    } catch (error) {
      setFormError(error.response?.data?.message || 'Tenant entitlements could not be saved. Check the details and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const openPlanEditor = (planKey) => {
    setFormError('');
    setEditingPlan(planKey);
    const current = planCatalog[planKey];
    const pricePerEmployee = getPlanPricePerEmployee(current);
    setPlanForm({
      maxEmployees: current.maxEmployees,
      pricePerEmployeePkr: pricePerEmployee,
      monthlyPricePkr: Number(pricePerEmployee) * Number(current.maxEmployees),
      enabledModules: [...current.enabledModules],
    });
  };

  const savePlan = async () => {
    if (!editingPlan || !planForm) return;
    setFormError('');
    setActionLoading(true);
    try {
      const seats = Number(planForm.maxEmployees);
      const perEmployee = Number(planForm.pricePerEmployeePkr);
      const monthly = seats * perEmployee;
      const response = await apiClient.patch(`/super-admin/saas-plans/${editingPlan}`, {
        maxEmployees: seats,
        pricePerEmployeePkr: perEmployee,
        monthlyPricePkr: monthly,
        enabledModules: [...MODULE_KEYS],
      });
      const payload = getPayload(response);
      setPlanCatalog(payload.plans);
      setSuccessNotice(`${PLAN_LABELS[editingPlan]} plan settings saved.`);
      setEditingPlan(null);
      setPlanForm(null);
      await loadData();
    } catch (error) {
      setFormError(error.response?.data?.message || 'Plan settings could not be saved. Check the details and try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const closeDrawer = () => {
    setDrawerCompany(null);
    setDrawerForm(null);
    setFormError('');
  };

  return (
    <div className="mx-auto max-w-[1380px] space-y-8 pb-12 font-sans text-[#101828]">
      {successNotice && (
        <div className="flex items-center justify-between rounded border border-[#EFF4FF] bg-[#EFF4FF] p-3.5 text-xs text-[#1570EF]">
          <span>✓ {successNotice}</span>
          <button type="button" onClick={() => setSuccessNotice('')} aria-label="Dismiss success message">✕</button>
        </div>
      )}
      {formError && !drawerCompany && !editingPlan && (
        <div className="flex items-center justify-between rounded border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <span>{formError}</span>
          <button type="button" onClick={() => setFormError('')} aria-label="Dismiss error">×</button>
        </div>
      )}

      <header>
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#1570EF]" />
          <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#1570EF]">Global Entitlements</span>
        </div>
        <h1 className="mt-0.5 text-[26px] font-serif font-bold tracking-tight">Plans & Tiers</h1>
        <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-[#475467]">
          Same plans as the public landing page — full module set on every tier, with seats and per-employee PKR price as the only differences.
          Assign these to tenants below (Custom Quote for 100+).
        </p>
      </header>

      {pendingRequests.length > 0 && (
        <section className="rounded-lg border border-[#EFF4FF] bg-[#EFF4FF] p-4" aria-label="Pending upgrade requests">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">Pending Upgrade Requests</h2>
            <span className="rounded-full bg-[#1570EF] px-2 py-0.5 text-[9px] font-bold text-white">{pendingRequests.length}</span>
          </div>
          <div className="space-y-2">
            {pendingRequests.map((request) => (
              <div key={request._id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#EFF4FF] bg-white p-3">
                <div className="text-xs">
                  <strong>{request.companyId?.name || 'Tenant'}</strong>
                  <span className="ml-2 font-mono text-[10px] text-[#475467]">
                    {request.currentPlan} → {request.requestedPlan}
                  </span>
                  {request.requestedSeats && <span className="ml-2 text-[10px] text-[#475467]">{request.requestedSeats} seats</span>}
                  {request.requestedBy && (
                    <span className="ml-2 text-[10px] text-[#475467]">
                      by {request.requestedBy.firstName} {request.requestedBy.lastName}
                    </span>
                  )}
                  {request.requestedModules?.length > 0 && (
                    <div className="mt-1 text-[10px] text-[#475467]">{formatModuleList(request.requestedModules).join(', ')}</div>
                  )}
                  {request.note && <div className="mt-1 text-[10px] text-[#475467]">{request.note}</div>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => resolveRequest(request._id, 'APPROVE')}
                    className="rounded bg-[#1570EF] px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50"
                  >
                    Approve & Unlock
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => resolveRequest(request._id, 'REJECT')}
                    className="rounded border border-[#EE0000] px-3 py-1.5 text-[10px] font-bold text-[#EE0000] disabled:opacity-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" aria-label="Landing-matched SaaS plans">
        {PLAN_ORDER.map((planKey) => {
          const config = planCatalog[planKey] || PLAN_CONFIG[planKey];
          const discount = getPlanDiscount(config);
          const pricePerEmployee = getPlanPricePerEmployee(config);
          const modules = (config.enabledModules || [])
            .map((key) => MODULE_META[key])
            .filter(Boolean);
          return (
            <article
              key={planKey}
              className={`rounded-lg border p-4 ${planKey === 'BUSINESS_PRO' ? 'border-[#101828] bg-[#101828] text-white' : 'border-[#E4E7EC] bg-white text-[#101828]'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className={`text-[9px] font-mono uppercase tracking-widest ${planKey === 'BUSINESS_PRO' ? 'text-[#A1A1A1]' : 'text-[#475467]'}`}>
                    {planKey === 'BUSINESS_PRO' ? 'Most popular' : 'Landing plan'}
                  </span>
                  <h2 className="text-base font-bold">{PLAN_LABELS[planKey]}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => openPlanEditor(planKey)}
                  className={`rounded border px-2 py-1 text-[10px] font-bold ${planKey === 'BUSINESS_PRO' ? 'border-white/30 text-white' : 'border-[#E4E7EC] text-[#1570EF]'}`}
                >
                  Edit Plan
                </button>
              </div>

              <div className="mt-3">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span className={`text-sm ${planKey === 'BUSINESS_PRO' ? 'text-[#C4C4C4]' : 'text-[#475467]'}`}>PKR</span>
                  <strong className="text-3xl font-semibold tracking-tight">{Number(pricePerEmployee || 0).toLocaleString()}</strong>
                  <small className={`text-xs ${planKey === 'BUSINESS_PRO' ? 'text-[#C4C4C4]' : 'text-[#475467]'}`}>/ employee / month</small>
                </div>
                {discount && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold ${planKey === 'BUSINESS_PRO' ? 'bg-white/15 text-white' : 'bg-[#EFF4FF] text-[#1570EF]'}`}>
                      ↓ {discount.percentOff}% OFF
                    </span>
                    <span className={`text-[10px] ${planKey === 'BUSINESS_PRO' ? 'text-[#C4C4C4]' : 'text-[#475467]'}`}>
                      Save PKR {discount.perEmployeeSave.toLocaleString()} / employee · PKR {discount.discountAmount.toLocaleString()} / month
                    </span>
                  </div>
                )}
              </div>

              <div className={`mt-3 inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${planKey === 'BUSINESS_PRO' ? 'border-white/20 bg-white/10' : 'border-[#E4E7EC] bg-[#F5F9FF]'}`}>
                {Number(config.maxEmployees || 0).toLocaleString()} Employee Seats
              </div>

              <div className={`my-3 h-px ${planKey === 'BUSINESS_PRO' ? 'bg-white/15' : 'bg-[#E4E7EC]'}`} />
              <span className={`text-[9px] font-mono font-bold uppercase tracking-widest ${planKey === 'BUSINESS_PRO' ? 'text-[#A1A1A1]' : 'text-[#475467]'}`}>
                Included in this plan
              </span>
              <ul className="mt-2 space-y-2">
                {modules.map((module) => (
                  <li key={module.key} className="text-[11px]">
                    <div className="font-semibold">{module.name}</div>
                    <div className={planKey === 'BUSINESS_PRO' ? 'text-[#A1A1A1]' : 'text-[#475467]'}>{module.blurb}</div>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}

        <article className="rounded-lg border border-dashed border-[#E4E7EC] bg-[#F8FAFC] p-4">
          <span className="text-[9px] font-mono uppercase tracking-widest text-[#475467]">Landing plan</span>
          <h2 className="text-base font-bold">Custom Quote</h2>
          <p className="mt-1 text-xs text-[#475467]">For companies with 100+ employees. Assign as Custom and set seats/modules per tenant.</p>
          <div className="mt-3">
            <strong className="text-2xl font-semibold">Custom Quote</strong>
            <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-[#E4E7EC] bg-white px-3 py-1.5 text-xs font-bold">
              100+ Employees
            </div>
          </div>
          <div className="my-3 h-px bg-[#E4E7EC]" />
          <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-[#475467]">All modules available</span>
          <p className="mt-2 text-[11px] text-[#475467]">
            PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR.toLocaleString()} list / employee as a starting estimate. Final quote is set when you assign the tenant.
          </p>
        </article>
      </section>

      <section className="space-y-4 rounded-lg border border-[#E4E7EC] bg-white p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-[#F2F4F7] pb-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <span className="text-base">📑</span>
            <h2 className="text-sm font-bold text-[#101828]">Tenant Plan Assignments</h2>
          </div>
          <input
            type="search"
            placeholder="Search tenants..."
            value={searchTenant}
            onChange={(event) => setSearchTenant(event.target.value)}
            className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-1.5 text-xs outline-none focus:border-[#1570EF] sm:w-56"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E4E7EC] text-[10px] font-mono uppercase text-[#475467]">
                <th className="px-3 py-2.5">Company</th>
                <th className="px-4 py-2.5">Assigned Plan</th>
                <th className="px-4 py-2.5">Modules</th>
                <th className="px-4 py-2.5">Employee Seats</th>
                <th className="px-4 py-2.5">Monthly Rate</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs">
              {loading ? (
                <tr><td colSpan="6" className="py-8 text-center text-[#475467]">Loading plan catalog and tenants...</td></tr>
              ) : filteredAssignments.length === 0 ? (
                <tr><td colSpan="6" className="py-8 text-center text-[#475467]">No tenant assignments found.</td></tr>
              ) : filteredAssignments.map((tenant) => (
                <tr key={tenant.id} className="hover:bg-[#F8FAFC]/80">
                  <td className="px-3 py-3.5">
                    <div className="font-bold text-[#101828]">{tenant.name}</div>
                    <div className="font-mono text-[10px] text-[#475467]">{tenant.slug}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="rounded border border-[#EFF4FF] bg-[#EFF4FF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1570EF]">
                      {getPlanLabel(tenant.subscriptionPlan)}
                    </span>
                    <div className="mt-1 text-[10px] text-[#475467]">{tenant.subscriptionStatus}</div>
                  </td>
                  <td className="min-w-[180px] px-4 py-3.5">
                    <div className="text-[11px] font-bold text-[#101828]">
                      {tenant.enabledModules.length} / {MODULE_KEYS.length} on
                    </div>
                    <div className="mt-1 text-[10px] text-[#475467]">
                      {formatModuleList(tenant.enabledModules).join(', ')}
                    </div>
                  </td>
                  <td className="min-w-[200px] px-4 py-3.5">
                    <div className="mb-1 flex justify-between font-mono text-[11px]">
                      <span>{tenant.headcount} / {tenant.seatLimit}</span>
                      <span className="font-bold text-[#475467]">{tenant.utilization}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded bg-[#F2F4F7]">
                      <div
                        className={`h-full rounded ${tenant.utilization > 90 ? 'bg-[#EE0000]' : 'bg-[#1570EF]'}`}
                        style={{ width: `${tenant.utilization}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-mono font-bold text-[#101828]">PKR {tenant.monthlyPricePkr.toLocaleString()}/mo</div>
                    <div className="text-[10px] text-[#475467]">
                      ~PKR {Math.round(Number(tenant.monthlyPricePkr || 0) / Math.max(1, Number(tenant.seatLimit || 1))).toLocaleString()} / employee
                    </div>
                    <div className="text-[10px] text-[#475467]">Renews: {tenant.renewalDate || 'Not set'}</div>
                  </td>
                  <td className="px-3 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => openEntitlementDrawer(tenant)}
                      className="font-mono text-xs font-medium text-[#1570EF] hover:underline"
                    >
                      Manage Plan & Seats →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {drawerCompany && drawerForm && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label={`Entitlements for ${drawerCompany.name}`}>
          <div className="h-full w-full max-w-[480px] overflow-y-auto bg-white shadow-2xl">
            <div className="sticky top-0 flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] p-5">
              <div>
                <span className="text-[9px] font-mono uppercase text-[#475467]">Tenant Entitlements</span>
                <h2 className="text-base font-bold">{drawerCompany.name}</h2>
              </div>
              <button type="button" onClick={closeDrawer} aria-label="Close entitlements" className="text-lg text-[#475467]">×</button>
            </div>
            <div className="space-y-5 p-5">
              <label className="block text-[10px] font-mono font-bold text-[#475467]">
                PLAN
                <SearchableSelect
                  value={drawerForm.subscriptionPlan}
                  onChange={(event) => selectPreset(event.target.value)}
                  className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                >
                  {PLAN_ORDER.map((planKey) => {
                    const config = planCatalog[planKey] || PLAN_CONFIG[planKey];
                    const perEmployee = getPlanPricePerEmployee(config);
                    return (
                      <option key={planKey} value={planKey}>
                        {PLAN_LABELS[planKey]} · {config.maxEmployees.toLocaleString()} seats · PKR {Number(perEmployee || 0).toLocaleString()}/employee
                      </option>
                    );
                  })}
                  <option value="CUSTOM">Custom Quote (100+ employees)</option>
                </SearchableSelect>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-[10px] font-mono font-bold text-[#475467]">
                  MAX EMPLOYEE SEATS
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={drawerForm.maxEmployees}
                    onChange={(event) => updateDrawerField('maxEmployees', Number(event.target.value))}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                  />
                  <span className="mt-1 block font-normal normal-case">{drawerCompany.headcount} currently active</span>
                </label>
                <label className="text-[10px] font-mono font-bold text-[#475467]">
                  SUBSCRIPTION STATUS
                  <SearchableSelect
                    value={drawerForm.subscriptionStatus}
                    onChange={(event) => updateDrawerField('subscriptionStatus', event.target.value)}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                  >
                    {['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'].map((status) => <option key={status}>{status}</option>)}
                  </SearchableSelect>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-[10px] font-mono font-bold text-[#475467]">
                  {drawerForm.subscriptionPlan === 'CUSTOM' ? 'CUSTOM MONTHLY TOTAL (PKR)' : 'MONTHLY RATE (PKR)'}
                  <input
                    type="number"
                    value={drawerForm.monthlyPricePkr}
                    readOnly
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                  />
                  <span className="mt-1 block font-normal normal-case">
                    {drawerForm.subscriptionPlan === 'CUSTOM'
                      ? `PKR ${CUSTOM_PRICE_PER_EMPLOYEE_PKR} × ${drawerForm.maxEmployees.toLocaleString()} seats (starting estimate)`
                      : `Matches landing: PKR ${getPlanPricePerEmployee(planCatalog[drawerForm.subscriptionPlan] || PLAN_CONFIG[drawerForm.subscriptionPlan] || {}) || 0}/employee`}
                  </span>
                </label>
                <label className="text-[10px] font-mono font-bold text-[#475467]">
                  RENEWAL DATE
                  <input
                    type="date"
                    value={drawerForm.renewsAt}
                    onChange={(event) => updateDrawerField('renewsAt', event.target.value)}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                  />
                </label>
              </div>

              <div>
                <span className="text-[10px] font-mono font-bold text-[#475467]">MODULE ENTITLEMENTS</span>
                <div className="mt-2 grid grid-cols-1 gap-2">
                  {MODULE_KEYS.map((module) => (
                    <label key={module} className="flex items-start justify-between gap-3 rounded border border-[#E4E7EC] p-2.5 text-xs">
                      <span>
                        <span className="block font-bold">{MODULE_META[module]?.name || module}</span>
                        <span className="mt-0.5 block text-[10px] text-[#475467]">{MODULE_META[module]?.blurb || module}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={module === 'CORE_HR' || drawerForm.enabledModules.includes(module)}
                        disabled={module === 'CORE_HR'}
                        onChange={(event) => setDrawerForm((current) => ({
                          ...current,
                          subscriptionPlan: 'CUSTOM',
                          monthlyPricePkr: current.maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR,
                          enabledModules: event.target.checked
                            ? [...new Set([...current.enabledModules, module, 'CORE_HR'])]
                            : current.enabledModules.filter((item) => item !== module && item !== 'CORE_HR').concat('CORE_HR'),
                        }))}
                        className="mt-0.5 accent-[#1570EF]"
                      />
                    </label>
                  ))}
                </div>
              </div>
              {formError && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</div>}
              <div className="flex justify-end gap-2 border-t border-[#E4E7EC] pt-4">
                <button type="button" onClick={closeDrawer} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs">Cancel</button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={saveEntitlementDrawer}
                  className="rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {actionLoading ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingPlan && planForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label={`Edit ${PLAN_LABELS[editingPlan]} plan`}>
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] p-5">
              <div>
                <span className="text-[9px] font-mono uppercase text-[#475467]">Canonical Plan Settings</span>
                <h2 className="text-base font-bold">{PLAN_LABELS[editingPlan]}</h2>
              </div>
              <button type="button" onClick={() => { setEditingPlan(null); setPlanForm(null); }} aria-label="Close plan editor">×</button>
            </div>
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-[10px] font-mono font-bold text-[#475467]">
                  MAX EMPLOYEE SEATS
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={planForm.maxEmployees}
                    onChange={(event) => setPlanForm((current) => {
                      const maxEmployees = event.target.value;
                      const pricePerEmployeePkr = Number(current.pricePerEmployeePkr) || 0;
                      return {
                        ...current,
                        maxEmployees,
                        monthlyPricePkr: Number(maxEmployees) * pricePerEmployeePkr,
                      };
                    })}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                  />
                </label>
                <label className="text-[10px] font-mono font-bold text-[#475467]">
                  PRICE / EMPLOYEE / MONTH (PKR)
                  <input
                    type="number"
                    min="0"
                    value={planForm.pricePerEmployeePkr}
                    onChange={(event) => setPlanForm((current) => {
                      const pricePerEmployeePkr = event.target.value;
                      const seats = Number(current.maxEmployees) || 0;
                      return {
                        ...current,
                        pricePerEmployeePkr,
                        monthlyPricePkr: seats * Number(pricePerEmployeePkr || 0),
                      };
                    })}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2 text-xs"
                  />
                </label>
              </div>
              {(() => {
                const seats = Number(planForm.maxEmployees) || 0;
                const perEmployee = Number(planForm.pricePerEmployeePkr) || 0;
                const discount = getPlanDiscount({
                  maxEmployees: seats,
                  pricePerEmployeePkr: perEmployee,
                  monthlyPricePkr: seats * perEmployee,
                });
                return (
                  <div className="space-y-2 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-3 text-[10px] text-[#475467]">
                    <p>Package total: <strong className="text-[#101828]">PKR {(seats * perEmployee).toLocaleString()}/month</strong> ({seats} × {perEmployee})</p>
                    {discount ? (
                      <p className="text-emerald-800">
                        ↓ {discount.percentOff}% OFF · Save PKR {discount.perEmployeeSave.toLocaleString()}/employee · PKR {discount.discountAmount.toLocaleString()}/month
                      </p>
                    ) : null}
                  </div>
                );
              })()}
              <div>
                <span className="text-[10px] font-mono font-bold text-[#475467]">MODULES (SAME AS LANDING)</span>
                <p className="mt-1 text-[10px] text-[#475467]">
                  Every canonical plan includes the full module set. Edit seats and per-employee PKR only — product features stay identical across Starter / Business Pro / Enterprise.
                </p>
                <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {MODULE_KEYS.map((module) => (
                    <li key={module} className="rounded border border-[#E4E7EC] bg-[#F8FAFC] p-2.5 text-xs">
                      <span className="block font-bold">{MODULE_META[module]?.name || module}</span>
                      <span className="mt-0.5 block text-[10px] text-[#475467]">{MODULE_META[module]?.blurb || ''}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {formError && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</div>}
              <div className="flex justify-end gap-2 border-t border-[#E4E7EC] pt-4">
                <button
                  type="button"
                  onClick={() => { setEditingPlan(null); setPlanForm(null); setFormError(''); }}
                  className="rounded border border-[#E4E7EC] px-3 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={savePlan}
                  className="rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {actionLoading ? 'Saving...' : 'Save Plan'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

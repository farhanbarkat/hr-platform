import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  getPlanDiscount,
  MODULE_KEYS,
  PLAN_CONFIG,
} from '../../constants/modules.js';

const PLAN_LABELS = {
  STARTER: 'Starter',
  BUSINESS_PRO: 'Business Pro',
  ENTERPRISE: 'Enterprise',
  CUSTOM: 'Custom',
};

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
      setFormError(catalogResult.reason?.response?.data?.message || 'Unable to load canonical plan settings.');
    }

    if (companiesResult.status === 'fulfilled') {
      const payload = getPayload(companiesResult.value);
      const companies = Array.isArray(payload) ? payload : payload.companies || payload.docs || [];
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
      setFormError(companiesResult.reason?.response?.data?.message || 'Unable to load tenant assignments.');
    }

    if (requestsResult.status === 'fulfilled') {
      const payload = getPayload(requestsResult.value);
      setPendingRequests(payload.requests || []);
    } else {
      setFormError(requestsResult.reason?.response?.data?.message || 'Unable to load pending subscription requests.');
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
      setFormError(error.response?.data?.message || 'Unable to resolve subscription request.');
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
      setFormError(error.response?.data?.message || 'Unable to save tenant entitlements.');
    } finally {
      setActionLoading(false);
    }
  };

  const openPlanEditor = (planKey) => {
    setFormError('');
    setEditingPlan(planKey);
    setPlanForm({
      maxEmployees: planCatalog[planKey].maxEmployees,
      monthlyPricePkr: planCatalog[planKey].monthlyPricePkr,
      enabledModules: [...planCatalog[planKey].enabledModules],
    });
  };

  const savePlan = async () => {
    if (!editingPlan || !planForm) return;
    setFormError('');
    setActionLoading(true);
    try {
      const response = await apiClient.patch(`/super-admin/saas-plans/${editingPlan}`, {
        maxEmployees: Number(planForm.maxEmployees),
        monthlyPricePkr: Number(planForm.monthlyPricePkr),
        enabledModules: planForm.enabledModules,
      });
      const payload = getPayload(response);
      setPlanCatalog(payload.plans);
      setSuccessNotice(`${PLAN_LABELS[editingPlan]} plan settings saved.`);
      setEditingPlan(null);
      setPlanForm(null);
      await loadData();
    } catch (error) {
      setFormError(error.response?.data?.message || 'Unable to save plan settings.');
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
    <div className="mx-auto max-w-[1380px] space-y-8 pb-12 font-sans text-[#171717]">
      {successNotice && (
        <div className="flex items-center justify-between rounded border border-[#D3E5FF] bg-[#D3E5FF] p-3.5 text-xs text-[#0070F3]">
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
          <span className="h-2 w-2 rounded-full bg-[#0070F3]" />
          <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-[#0070F3]">Global Entitlements</span>
        </div>
        <h1 className="mt-0.5 text-[26px] font-serif font-bold tracking-tight">Subscription Plans</h1>
        <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-[#4D4D4D]">
          Edit the three canonical plans. Company-specific seat or module overrides are managed per tenant below.
        </p>
      </header>

      {pendingRequests.length > 0 && (
        <section className="rounded-lg border border-[#D3E5FF] bg-[#D3E5FF] p-4" aria-label="Pending upgrade requests">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-bold">Pending Upgrade Requests</h2>
            <span className="rounded-full bg-[#0070F3] px-2 py-0.5 text-[9px] font-bold text-white">{pendingRequests.length}</span>
          </div>
          <div className="space-y-2">
            {pendingRequests.map((request) => (
              <div key={request._id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#D3E5FF] bg-white p-3">
                <div className="text-xs">
                  <strong>{request.companyId?.name || 'Tenant'}</strong>
                  <span className="ml-2 font-mono text-[10px] text-[#4D4D4D]">
                    {request.currentPlan} → {request.requestedPlan}
                  </span>
                  {request.requestedSeats && <span className="ml-2 text-[10px] text-[#4D4D4D]">{request.requestedSeats} seats</span>}
                  {request.requestedBy && (
                    <span className="ml-2 text-[10px] text-[#4D4D4D]">
                      by {request.requestedBy.firstName} {request.requestedBy.lastName}
                    </span>
                  )}
                  {request.requestedModules?.length > 0 && (
                    <div className="mt-1 text-[10px] text-[#4D4D4D]">{request.requestedModules.join(', ')}</div>
                  )}
                  {request.note && <div className="mt-1 text-[10px] text-[#4D4D4D]">{request.note}</div>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => resolveRequest(request._id, 'APPROVE')}
                    className="rounded bg-[#0070F3] px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50"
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

      <section className="grid gap-3 md:grid-cols-3" aria-label="Editable canonical SaaS plans">
        {Object.entries(planCatalog).map(([planKey, config]) => {
          const discount = getPlanDiscount(config);
          return (
            <article key={planKey} className="rounded-lg border border-[#EBEBEB] bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold">{PLAN_LABELS[planKey]}</h2>
                <button
                  type="button"
                  onClick={() => openPlanEditor(planKey)}
                  className="rounded border border-[#EBEBEB] px-2 py-1 text-[10px] font-bold text-[#0070F3]"
                >
                  Edit Plan
                </button>
              </div>
              <p className="mt-1 text-xs text-[#4D4D4D]">
                {config.maxEmployees.toLocaleString()} seats · PKR {config.monthlyPricePkr.toLocaleString()} / month after discount
              </p>
              {discount && (
                <p className="mt-1 text-[10px] text-emerald-700">
                  PKR {discount.seatValue.toLocaleString()} seat value · save PKR {discount.discountAmount.toLocaleString()}
                </p>
              )}
              <p className="mt-2 text-[10px] text-[#4D4D4D]">{config.enabledModules.join(' · ')}</p>
            </article>
          );
        })}
      </section>

      <section className="space-y-4 rounded-lg border border-[#EBEBEB] bg-white p-6 shadow-xs">
        <div className="flex flex-col justify-between gap-3 border-b border-[#F5F5F5] pb-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <span className="text-base">📑</span>
            <h2 className="text-sm font-bold text-[#171717]">Tenant Plan Assignments</h2>
          </div>
          <input
            type="search"
            placeholder="Search tenants..."
            value={searchTenant}
            onChange={(event) => setSearchTenant(event.target.value)}
            className="w-full rounded border border-[#EBEBEB] bg-[#FAFAFA] px-3 py-1.5 text-xs outline-none focus:border-[#0070F3] sm:w-56"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#EBEBEB] text-[10px] font-mono uppercase text-[#4D4D4D]">
                <th className="px-3 py-2.5">Company</th>
                <th className="px-4 py-2.5">Assigned Plan</th>
                <th className="px-4 py-2.5">Employee Seats</th>
                <th className="px-4 py-2.5">Monthly Rate</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F5F5F5] text-xs">
              {loading ? (
                <tr><td colSpan="5" className="py-8 text-center text-[#4D4D4D]">Loading plan catalog and tenants...</td></tr>
              ) : filteredAssignments.length === 0 ? (
                <tr><td colSpan="5" className="py-8 text-center text-[#4D4D4D]">No tenant assignments found.</td></tr>
              ) : filteredAssignments.map((tenant) => (
                <tr key={tenant.id} className="hover:bg-[#FAFAFA]/80">
                  <td className="px-3 py-3.5">
                    <div className="font-bold text-[#171717]">{tenant.name}</div>
                    <div className="font-mono text-[10px] text-[#4D4D4D]">{tenant.slug}</div>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="rounded border border-[#D3E5FF] bg-[#D3E5FF] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0070F3]">
                      {PLAN_LABELS[tenant.subscriptionPlan] || tenant.subscriptionPlan}
                    </span>
                    <div className="mt-1 text-[10px] text-[#4D4D4D]">{tenant.subscriptionStatus}</div>
                  </td>
                  <td className="min-w-[200px] px-4 py-3.5">
                    <div className="mb-1 flex justify-between font-mono text-[11px]">
                      <span>{tenant.headcount} / {tenant.seatLimit}</span>
                      <span className="font-bold text-[#4D4D4D]">{tenant.utilization}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded bg-[#F5F5F5]">
                      <div
                        className={`h-full rounded ${tenant.utilization > 90 ? 'bg-[#EE0000]' : 'bg-[#0070F3]'}`}
                        style={{ width: `${tenant.utilization}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-mono font-bold text-[#171717]">PKR {tenant.monthlyPricePkr.toLocaleString()}</div>
                    <div className="text-[10px] text-[#4D4D4D]">Renews: {tenant.renewalDate || 'Not set'}</div>
                  </td>
                  <td className="px-3 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => openEntitlementDrawer(tenant)}
                      className="font-mono text-xs font-medium text-[#0070F3] hover:underline"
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
            <div className="sticky top-0 flex items-center justify-between border-b border-[#EBEBEB] bg-[#FAFAFA] p-5">
              <div>
                <span className="text-[9px] font-mono uppercase text-[#4D4D4D]">Tenant Entitlements</span>
                <h2 className="text-base font-bold">{drawerCompany.name}</h2>
              </div>
              <button type="button" onClick={closeDrawer} aria-label="Close entitlements" className="text-lg text-[#4D4D4D]">×</button>
            </div>
            <div className="space-y-5 p-5">
              <label className="block text-[10px] font-mono font-bold text-[#4D4D4D]">
                PLAN
                <select
                  value={drawerForm.subscriptionPlan}
                  onChange={(event) => selectPreset(event.target.value)}
                  className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                >
                  {Object.entries(planCatalog).map(([planKey, config]) => (
                    <option key={planKey} value={planKey}>
                      {PLAN_LABELS[planKey]} ({config.maxEmployees.toLocaleString()} seats)
                    </option>
                  ))}
                  <option value="CUSTOM">Custom</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-[10px] font-mono font-bold text-[#4D4D4D]">
                  MAX EMPLOYEE SEATS
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={drawerForm.maxEmployees}
                    onChange={(event) => updateDrawerField('maxEmployees', Number(event.target.value))}
                    className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                  />
                  <span className="mt-1 block font-normal normal-case">{drawerCompany.headcount} currently active</span>
                </label>
                <label className="text-[10px] font-mono font-bold text-[#4D4D4D]">
                  SUBSCRIPTION STATUS
                  <select
                    value={drawerForm.subscriptionStatus}
                    onChange={(event) => updateDrawerField('subscriptionStatus', event.target.value)}
                    className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                  >
                    {['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'].map((status) => <option key={status}>{status}</option>)}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-[10px] font-mono font-bold text-[#4D4D4D]">
                  {drawerForm.subscriptionPlan === 'CUSTOM' ? 'CUSTOM MONTHLY TOTAL (PKR)' : 'MONTHLY RATE (PKR)'}
                  <input
                    type="number"
                    value={drawerForm.monthlyPricePkr}
                    readOnly
                    className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                  />
                  <span className="mt-1 block font-normal normal-case">
                    {drawerForm.subscriptionPlan === 'CUSTOM'
                      ? `PKR ${CUSTOM_PRICE_PER_EMPLOYEE_PKR} × ${drawerForm.maxEmployees.toLocaleString()} seats`
                      : 'Set canonical rates in plan settings.'}
                  </span>
                </label>
                <label className="text-[10px] font-mono font-bold text-[#4D4D4D]">
                  RENEWAL DATE
                  <input
                    type="date"
                    value={drawerForm.renewsAt}
                    onChange={(event) => updateDrawerField('renewsAt', event.target.value)}
                    className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                  />
                </label>
              </div>

              <div>
                <span className="text-[10px] font-mono font-bold text-[#4D4D4D]">MODULE ENTITLEMENTS</span>
                <div className="mt-2 grid grid-cols-1 gap-2">
                  {MODULE_KEYS.map((module) => (
                    <label key={module} className="flex items-center justify-between rounded border border-[#EBEBEB] p-2.5 text-xs">
                      <span className="font-mono font-bold">{module}</span>
                      <input
                        type="checkbox"
                        checked={drawerForm.enabledModules.includes(module)}
                        onChange={(event) => setDrawerForm((current) => ({
                          ...current,
                          subscriptionPlan: 'CUSTOM',
                          monthlyPricePkr: current.maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR,
                          enabledModules: event.target.checked
                            ? [...new Set([...current.enabledModules, module])]
                            : current.enabledModules.filter((item) => item !== module),
                        }))}
                        className="accent-[#0070F3]"
                      />
                    </label>
                  ))}
                </div>
              </div>
              {formError && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</div>}
              <div className="flex justify-end gap-2 border-t border-[#EBEBEB] pt-4">
                <button type="button" onClick={closeDrawer} className="rounded border border-[#EBEBEB] px-3 py-2 text-xs">Cancel</button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={saveEntitlementDrawer}
                  className="rounded bg-[#0070F3] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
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
            <div className="flex items-center justify-between border-b border-[#EBEBEB] bg-[#FAFAFA] p-5">
              <div>
                <span className="text-[9px] font-mono uppercase text-[#4D4D4D]">Canonical Plan Settings</span>
                <h2 className="text-base font-bold">{PLAN_LABELS[editingPlan]}</h2>
              </div>
              <button type="button" onClick={() => { setEditingPlan(null); setPlanForm(null); }} aria-label="Close plan editor">×</button>
            </div>
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-2 gap-3">
                <label className="text-[10px] font-mono font-bold text-[#4D4D4D]">
                  MAX EMPLOYEE SEATS
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={planForm.maxEmployees}
                    onChange={(event) => setPlanForm((current) => ({ ...current, maxEmployees: event.target.value }))}
                    className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                  />
                </label>
                <label className="text-[10px] font-mono font-bold text-[#4D4D4D]">
                  MONTHLY PRICE AFTER DISCOUNT (PKR)
                  <input
                    type="number"
                    min="0"
                    value={planForm.monthlyPricePkr}
                    onChange={(event) => setPlanForm((current) => ({ ...current, monthlyPricePkr: event.target.value }))}
                    className="mt-1 w-full rounded border border-[#EBEBEB] p-2 text-xs"
                  />
                </label>
              </div>
              {(() => {
                const discount = getPlanDiscount({
                  maxEmployees: planForm.maxEmployees,
                  monthlyPricePkr: planForm.monthlyPricePkr,
                });
                return discount ? (
                  <p className="rounded border border-emerald-200 bg-emerald-50 p-2 text-[10px] text-emerald-800">
                    Seat value: PKR {discount.seatValue.toLocaleString()} · Discount: PKR {discount.discountAmount.toLocaleString()}
                  </p>
                ) : null;
              })()}
              <div>
                <span className="text-[10px] font-mono font-bold text-[#4D4D4D]">DEFAULT MODULES</span>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {MODULE_KEYS.map((module) => (
                    <label key={module} className="flex items-center justify-between rounded border border-[#EBEBEB] p-2.5 text-xs">
                      <span className="font-mono">{module}</span>
                      <input
                        type="checkbox"
                        checked={planForm.enabledModules.includes(module)}
                        onChange={(event) => setPlanForm((current) => ({
                          ...current,
                          enabledModules: event.target.checked
                            ? [...new Set([...current.enabledModules, module])]
                            : current.enabledModules.filter((item) => item !== module),
                        }))}
                        className="accent-[#0070F3]"
                      />
                    </label>
                  ))}
                </div>
              </div>
              {formError && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">{formError}</div>}
              <div className="flex justify-end gap-2 border-t border-[#EBEBEB] pt-4">
                <button
                  type="button"
                  onClick={() => { setEditingPlan(null); setPlanForm(null); setFormError(''); }}
                  className="rounded border border-[#EBEBEB] px-3 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={actionLoading}
                  onClick={savePlan}
                  className="rounded bg-[#0070F3] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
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

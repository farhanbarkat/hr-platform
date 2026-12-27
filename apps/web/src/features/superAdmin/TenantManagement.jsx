import { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { tokenStorage } from '../../lib/tokenStorage.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import {
  CUSTOM_PRICE_PER_EMPLOYEE_PKR,
  formatModuleList,
  getModuleMeta,
  getPlanDiscount,
  getPlanLabel,
  MODULE_KEYS,
  PLAN_CONFIG,
  PLAN_PRESETS,
} from '../../constants/modules.js';

export default function TenantManagement() {
  const location = useLocation();

  // State Management
  const [tenants, setTenants] = useState([]);
  const [planCatalog, setPlanCatalog] = useState(PLAN_CONFIG);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modal State
  const [showProvisionModal, setShowProvisionModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');
  const [showImpersonationModal, setShowImpersonationModal] = useState(false);
  const [selectedTenant, setSelectedTenant] = useState(null);
  const [impersonationReason, setImpersonationReason] = useState('');
  const [showEntitlementsModal, setShowEntitlementsModal] = useState(false);
  const [entitlementForm, setEntitlementForm] = useState({
    subscriptionPlan: 'STARTER',
    subscriptionStatus: 'TRIAL',
    maxEmployees: 25,
    enabledModules: [...PLAN_PRESETS.STARTER],
  });

  // Form matching backend controller exactly
  const [formData, setFormData] = useState({
    legalName: '',
    slug: '',
    baseCurrency: 'PKR',
    defaultTimezone: 'Asia/Karachi',
    adminFirstName: '',
    adminLastName: '',
    adminEmail: '',
    subscriptionTier: 'BUSINESS_PRO',
    customSeatCount: '10',
  });

  // Check if routed from PlatformTelemetry with auto-open intent
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      if (location.state?.openOnboardModal) setShowProvisionModal(true);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [location.state]);

  // Auto-generate tenant slug from legal name
  const handleNameChange = (e) => {
    const name = e.target.value;
    const derivedSlug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-');

    setFormData((prev) => ({
      ...prev,
      legalName: name,
      slug: derivedSlug,
    }));
  };

  // 1. Fetch live tenants strictly from backend
  const fetchTenants = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/super-admin/companies', {
        params: { page: 1, limit: 100, search },
      });

      if (!res?.data) throw new Error('Access denied or data unavailable');
      const payload = res.data?.data || res.data || [];
      const list = Array.isArray(payload)
        ? payload
        : payload.companies || payload.docs || [];

      setTenants(list);
    } catch (err) {
      console.error('Tenants could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timeout = window.setTimeout(() => fetchTenants(), 0);
    return () => window.clearTimeout(timeout);
  }, [fetchTenants]);

  useEffect(() => {
    const timeout = window.setTimeout(async () => {
      try {
        const response = await apiClient.get('/super-admin/saas-plans');
        const payload = response.data?.data || response.data;
        if (payload?.plans) setPlanCatalog(payload.plans);
      } catch (error) {
        setFormError(error.response?.data?.message || 'Canonical plan settings could not be loaded. Refresh the page and try again.');
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  // 2. Submit Provisioning Form (Fixed Payload for backend compatibility)
  const handleProvisionTenant = async (e) => {
    e.preventDefault();
    setFormError('');
    setSuccessNotice('');

    const customSeatCount = Number(formData.customSeatCount);
    if (
      formData.subscriptionTier === 'CUSTOM' &&
      (!Number.isInteger(customSeatCount) || customSeatCount < 1 || customSeatCount > 10000)
    ) {
      setFormError('Custom plans require between 1 and 10,000 employee seats.');
      return;
    }

    const payload = {
      name: formData.legalName.trim(),
      slug: formData.slug.trim(),
      currency: formData.baseCurrency,
      timezone: formData.defaultTimezone,
      adminFirstName: formData.adminFirstName.trim(),
      adminLastName: formData.adminLastName.trim(),
      adminEmail: formData.adminEmail.trim().toLowerCase(),
      subscriptionPlan: formData.subscriptionTier,
      ...(formData.subscriptionTier === 'CUSTOM' ? { maxEmployees: customSeatCount } : {}),
    };

    const requiredFields = [
      ['Company name', payload.name],
      ['Company slug', payload.slug],
      ['Admin first name', payload.adminFirstName],
      ['Admin last name', payload.adminLastName],
      ['Admin email', payload.adminEmail],
    ];
    const missingField = requiredFields.find(([, value]) => !value);
    if (missingField) {
      setFormError(`${missingField[0]} is required.`);
      return;
    }

    setSubmitting(true);

    try {
      const response = await apiClient.post('/super-admin/companies', payload);
      const created = response.data?.data || {};
      const tempPassword = created.adminUser?.tempPassword;
      const emailSent = created.adminUser?.welcomeEmailSent;
      setSuccessNotice(
        tempPassword
          ? `Tenant "${formData.legalName}" provisioned. Temporary password: ${tempPassword}${emailSent ? '' : ' (welcome email was not sent)'}`
          : `Company "${formData.legalName}" was created.`
      );
      setShowProvisionModal(false);
      setFormData({
        legalName: '',
        slug: '',
        baseCurrency: 'PKR',
        defaultTimezone: 'Asia/Karachi',
        adminFirstName: '',
        adminLastName: '',
        adminEmail: '',
        subscriptionTier: 'BUSINESS_PRO',
        customSeatCount: '10',
      });
      fetchTenants();
    } catch (err) {
      console.error('Provisioning Error:', err);
      setFormError(
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        'The company could not be created. Use a unique admin email and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // 3. Toggle Status (Active / Suspended)
  const handleToggleStatus = async (tenantId, currentStatus) => {
    try {
      const nextStatus = !currentStatus;
      await apiClient.patch(`/super-admin/companies/${tenantId}/status`, {
        isActive: nextStatus,
        status: nextStatus ? 'ACTIVE' : 'SUSPENDED',
      });

      setTenants((prev) =>
        prev.map((t) =>
          t._id === tenantId ? { ...t, isActive: nextStatus, status: nextStatus ? 'ACTIVE' : 'SUSPENDED' } : t
        )
      );
    } catch (err) {
      console.error('The company status could not be changed. Try again.', err);
      alert('The company status could not be updated. Try again.');
    }
  };

  const openEntitlements = (tenant) => {
    const plan = tenant.subscriptionPlan || 'STARTER';
    const planDefaults = planCatalog[plan] || planCatalog.STARTER;
    const maxEmployees = tenant.maxEmployees ?? planDefaults.maxEmployees;
    setSelectedTenant(tenant);
    setEntitlementForm({
      subscriptionPlan: plan,
      subscriptionStatus: tenant.subscriptionStatus || (tenant.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE'),
      maxEmployees,
      monthlyPricePkr: plan === 'CUSTOM'
        ? maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR
        : tenant.monthlyPricePkr ?? planDefaults.monthlyPricePkr,
      enabledModules: tenant.enabledModules?.length
        ? [...tenant.enabledModules]
        : [...planDefaults.enabledModules],
    });
    setShowEntitlementsModal(true);
  };

  const saveEntitlements = async () => {
    if (!selectedTenant) return;
    try {
      setSubmitting(true);
      await apiClient.patch(`/super-admin/companies/${selectedTenant._id}/entitlements`, entitlementForm);
      setSuccessNotice(`Entitlements updated for ${selectedTenant.name}.`);
      setShowEntitlementsModal(false);
      fetchTenants();
    } catch (err) {
      setFormError(err.response?.data?.message || 'Entitlements could not be updated. Check the details and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartImpersonation = async (event) => {
    event.preventDefault();
    const reason = impersonationReason.trim();
    if (!selectedTenant || reason.length < 10) {
      setFormError('Enter an impersonation reason with at least 10 characters.');
      return;
    }

    try {
      setSubmitting(true);
      setFormError('');
      const response = await apiClient.post(
        `/super-admin/companies/${selectedTenant._id}/impersonate`,
        { reason }
      );
      const payload = response.data?.data || response.data || {};
      if (!payload.impersonationToken) throw new Error('Impersonation token was not returned.');

      sessionStorage.setItem('impersonation_previous_token', tokenStorage.getAccessToken() || '');
      sessionStorage.setItem('impersonation_active', reason);
      sessionStorage.setItem('impersonated_company_name', selectedTenant.name || 'Tenant');
      tokenStorage.setAccessToken(payload.impersonationToken);
      setShowImpersonationModal(false);
      setImpersonationReason('');
      window.location.href = '/company-admin/overview';
    } catch (err) {
      setFormError(err.response?.data?.message || err.message || 'This company workspace could not be opened. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Filter list
  const filteredTenants = tenants.filter((t) => {
    if (t.slug === 'system-root') return false;
    const matchesSearch =
      (t.name || '').toLowerCase().includes(search.toLowerCase()) ||
      (t.slug || '').toLowerCase().includes(search.toLowerCase()) ||
      (t.contactEmail || t.adminEmail || '').toLowerCase().includes(search.toLowerCase());

    const isTenantActive = t.isActive ?? t.status === 'ACTIVE';
    if (statusFilter === 'ACTIVE') return matchesSearch && isTenantActive;
    if (statusFilter === 'SUSPENDED') return matchesSearch && !isTenantActive;
    return matchesSearch;
  });
  const provisioningDiscount = planCatalog[formData.subscriptionTier]
    ? getPlanDiscount(planCatalog[formData.subscriptionTier])
    : null;
  const entitlementDiscount = getPlanDiscount(entitlementForm);

  return (
    <div className="space-y-5 max-w-[1380px] mx-auto select-none font-sans text-[#101828]">
      {/* Top Banner Notice */}
      {successNotice && (
        <div className="p-3.5 bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] text-xs font-mono rounded flex justify-between items-center animate-fade-in">
          <span>✓ {successNotice}</span>
          <button onClick={() => setSuccessNotice('')} className="cursor-pointer text-sm">✕</button>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold tracking-tight text-[#101828]">
            Tenant Management
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Provision isolated tenant enclaves, configure platform subscriptions, and enforce lifecycle controls.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormError('');
            setShowProvisionModal(true);
          }}
          className="inline-flex items-center gap-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-medium px-4 py-2.5 rounded-[4px] shadow-2xs transition-all cursor-pointer w-fit"
        >
          <span className="text-sm font-bold leading-none">+</span>
          <span>Provision New Tenant</span>
        </button>
      </div>

      {/* Filter & Controls Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded border border-[#E4E7EC]">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input
            type="text"
            placeholder="Filter by company name, slug or admin..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="px-3.5 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#E4E7EC] rounded w-full sm:w-80 outline-none focus:border-[#1570EF]"
          />
        </div>

        <div className="flex items-center gap-2 text-xs font-mono w-full sm:w-auto justify-end">
          <span className="text-[#475467]">STATUS:</span>
          <button
            onClick={() => setStatusFilter('ALL')}
            className={`px-2.5 py-1 rounded cursor-pointer ${
              statusFilter === 'ALL' ? 'bg-[#101828] text-white font-bold' : 'bg-[#F8FAFC] text-[#475467]'
            }`}
          >
            ALL
          </button>
          <button
            onClick={() => setStatusFilter('ACTIVE')}
            className={`px-2.5 py-1 rounded cursor-pointer ${
              statusFilter === 'ACTIVE' ? 'bg-[#1570EF] text-white font-bold' : 'bg-[#F8FAFC] text-[#475467]'
            }`}
          >
            ACTIVE
          </button>
          <button
            onClick={() => setStatusFilter('SUSPENDED')}
            className={`px-2.5 py-1 rounded cursor-pointer ${
              statusFilter === 'SUSPENDED' ? 'bg-[#EE0000] text-white font-bold' : 'bg-[#F8FAFC] text-[#475467]'
            }`}
          >
            SUSPENDED
          </button>
        </div>
      </div>

      {/* Tenants Table */}
      <div className="bg-white rounded border border-[#E4E7EC] overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] font-mono uppercase text-[#475467] tracking-wider">
                <th className="py-3 px-4">Organization Name</th>
                <th className="py-3 px-4">Tenant Slug</th>
                <th className="py-3 px-4">Base Currency</th>
                <th className="py-3 px-4">Timezone</th>
                <th className="py-3 px-4">Employees</th>
                <th className="py-3 px-4">Plan & modules</th>
                <th className="py-3 px-4 text-right">Status / Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7] text-xs font-sans">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-10 text-center font-mono text-xs text-[#475467]">
                    Hydrating platform tenant registry...
                  </td>
                </tr>
              ) : filteredTenants.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-10 text-center font-mono text-xs text-[#475467]">
                    No matching tenants provisioned. Click "+ Provision New Tenant" to start.
                  </td>
                </tr>
              ) : (
                filteredTenants.map((t) => {
                  const isActive = t.isActive ?? t.status === 'ACTIVE';
                  const statusLabel = !isActive
                    ? 'SUSPENDED'
                    : (t.subscriptionStatus === 'SUSPENDED' ? 'TRIAL ENDED' : (t.subscriptionStatus || 'ACTIVE'));
                  return (
                    <tr key={t._id} className={`${isActive ? 'hover:bg-[#F8FAFC]/80' : 'bg-[#F7D4D6]/60 opacity-80'} transition-colors`}>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#101828]">{t.name}</div>
                        <div className="text-[10px] font-mono text-[#475467]">
                          {t.adminEmail || t.contactEmail || 'No company admin email'}
                        </div>
                        <div className="text-[10px] font-mono text-[#475467]">
                          {t.onboardingCompleted ? 'Setup complete' : 'Setup incomplete'}
                          {t.officeConfigured ? '' : ' · Office not set'}
                          {t.logoConfigured ? '' : ' · No logo'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#475467]">
                        /{t.slug || 'tenant'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#101828]">
                        {t.currency || 'PKR'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#475467]">
                        {t.defaultTimezone || t.timezone || 'Asia/Karachi'}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#101828]">
                        {t.employeeCount ?? t.headcount ?? 0}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded bg-[#FFEFCF] border border-[#FFEFCF] text-[#1570EF] font-mono text-[10px] font-bold uppercase">
                            {getPlanLabel(t.subscriptionPlan || t.plan || t.tier || 'STARTER')}
                        </span>
                        <div className="mt-1 max-w-[220px] text-[10px] text-[#475467]">
                          {(t.enabledModules || []).length} / {MODULE_KEYS.length} modules
                          {(t.enabledModules || []).length
                            ? ` · ${formatModuleList(t.enabledModules).join(', ')}`
                            : ''}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-3">
                          <span className={`text-[9px] font-mono font-bold ${isActive ? 'text-[#1570EF]' : 'text-[#EE0000]'}`}>
                            {statusLabel}
                          </span>
                          <label className="relative inline-flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isActive}
                              onChange={() => handleToggleStatus(t._id, isActive)}
                              className="sr-only peer"
                            />
                            <div className="w-8 h-4 bg-[#E4E7EC] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-[#E4E7EC] after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[#1570EF]"></div>
                          </label>
                          <button
                            type="button"
                            onClick={() => openEntitlements(t)}
                            className="text-[10px] font-mono font-bold text-[#101828] hover:underline"
                          >
                            ENTITLEMENTS
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTenant(t);
                              setFormError('');
                              setShowImpersonationModal(true);
                            }}
                            disabled={!isActive}
                            className="text-[10px] font-mono font-bold text-[#1570EF] hover:underline disabled:text-[#667085] disabled:no-underline"
                          >
                            IMPERSONATE
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL: PROVISION NEW TENANT ORGANIZATION */}
      {showProvisionModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-2xl w-full max-w-[560px] overflow-hidden">
            <div className="p-5 px-6 border-b border-[#F2F4F7] bg-[#F8FAFC] flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <span className="text-base">🏢</span>
                <h2 className="text-base font-bold text-[#101828]">
                  Provision New Tenant Organization
                </h2>
              </div>
              <button
                onClick={() => setShowProvisionModal(false)}
                className="text-sm text-[#475467] hover:text-[#101828] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleProvisionTenant} className="p-6 space-y-5 text-xs">
              {formError && (
                <div className="p-3 bg-[#EE0000]/10 border border-[#EE0000]/30 text-[#EE0000] rounded font-mono text-[11px]">
                  ⚠️ {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                    LEGAL COMPANY NAME
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Al-Noor Traders (Pvt) Ltd"
                    value={formData.legalName}
                    onChange={handleNameChange}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                      TENANT SLUG
                    </label>
                    <span className="text-[9px] font-mono text-[#667085]">auto-derived</span>
                  </div>
                  <div className="relative flex items-center">
                    <span className="absolute left-2.5 text-[#667085] text-xs">🔗</span>
                    <input
                      type="text"
                      required
                      placeholder="al-noor-traders"
                      value={formData.slug}
                      onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
                      className="w-full pl-8 pr-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded font-mono text-xs text-[#475467] outline-none focus:border-[#1570EF]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                    BASE CURRENCY
                  </label>
                  <SearchableSelect
                    value={formData.baseCurrency}
                    onChange={(e) => setFormData({ ...formData, baseCurrency: e.target.value })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none cursor-pointer"
                  >
                    <option value="USD">USD - US Dollar</option>
                    <option value="PKR">PKR - Pakistani Rupee</option>
                    <option value="EUR">EUR - Euro</option>
                    <option value="GBP">GBP - British Pound</option>
                    <option value="AED">AED - UAE Dirham</option>
                  </SearchableSelect>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                    DEFAULT TIMEZONE
                  </label>
                  <SearchableSelect
                    value={formData.defaultTimezone}
                    onChange={(e) => setFormData({ ...formData, defaultTimezone: e.target.value })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none cursor-pointer"
                  >
                    <option value="America/New_York">America/New_York</option>
                    <option value="Asia/Karachi">Asia/Karachi (PKT)</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="Asia/Dubai">Asia/Dubai</option>
                    <option value="UTC">UTC</option>
                  </SearchableSelect>
                </div>
              </div>

              {/* Updated Admin First Name & Last Name inputs matching backend */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                    ADMIN FIRST NAME
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ahmed"
                    value={formData.adminFirstName}
                    onChange={(e) => setFormData({ ...formData, adminFirstName: e.target.value })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                    ADMIN LAST NAME
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Khan"
                    value={formData.adminLastName}
                    onChange={(e) => setFormData({ ...formData, adminLastName: e.target.value })}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs text-[#101828] outline-none focus:border-[#1570EF]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                  ADMIN EMAIL ADDRESS
                </label>
                <input
                  type="email"
                  required
                  placeholder="e.g. admin@alnoor.pk"
                  value={formData.adminEmail}
                  onChange={(e) => setFormData({ ...formData, adminEmail: e.target.value })}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                  SUBSCRIPTION TIER
                </label>
                <SearchableSelect
                  value={formData.subscriptionTier}
                  onChange={(e) => setFormData({ ...formData, subscriptionTier: e.target.value })}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none cursor-pointer"
                >
                  {Object.entries(planCatalog).map(([plan, config]) => {
                    const perEmployee = config.pricePerEmployeePkr
                      || Math.round(Number(config.monthlyPricePkr || 0) / Math.max(1, Number(config.maxEmployees || 1)));
                    return (
                      <option key={plan} value={plan}>
                        {plan === 'BUSINESS_PRO' ? 'Business Pro' : plan} · {config.maxEmployees.toLocaleString()} seats · PKR {Number(perEmployee).toLocaleString()}/employee
                      </option>
                    );
                  })}
                  <option value="CUSTOM">Custom Quote (100+ · PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR}/employee estimate)</option>
                </SearchableSelect>
                {provisioningDiscount && (
                  <p className="text-[10px] text-emerald-700">
                    PKR {provisioningDiscount.seatValue.toLocaleString()} seat value · save PKR {provisioningDiscount.discountAmount.toLocaleString()}
                  </p>
                )}
              </div>

              {formData.subscriptionTier === 'CUSTOM' && (
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]" htmlFor="custom-provision-seats">
                    CUSTOM EMPLOYEE SEATS
                  </label>
                  <input
                    id="custom-provision-seats"
                    type="number"
                    min="1"
                    max="10000"
                    required
                    value={formData.customSeatCount}
                    onChange={(e) => setFormData({ ...formData, customSeatCount: e.target.value })}
                    className="w-full rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2 text-xs text-[#101828]"
                  />
                  <p className="text-[10px] text-[#475467]">
                    PKR {CUSTOM_PRICE_PER_EMPLOYEE_PKR} × {Number(formData.customSeatCount || 0).toLocaleString()} seats = PKR {(Number(formData.customSeatCount || 0) * CUSTOM_PRICE_PER_EMPLOYEE_PKR).toLocaleString()} / month
                  </p>
                </div>
              )}

              <div className="pt-4 flex justify-end gap-3 border-t border-[#F2F4F7]">
                <button
                  type="button"
                  onClick={() => setShowProvisionModal(false)}
                  className="px-4 py-2 bg-white border border-[#E4E7EC] text-xs font-mono text-[#475467] rounded hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded text-xs font-mono font-semibold flex items-center gap-2 cursor-pointer shadow-xs transition-all disabled:opacity-60"
                >
                  <span>{submitting ? 'Provisioning...' : 'Provision Company'}</span>
                  <span>&rarr;</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showEntitlementsModal && selectedTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
            <div className="flex justify-between border-b border-[#F2F4F7] bg-[#F8FAFC] p-5">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">Subscription & Feature Modules</span>
                <h2 className="mt-1 text-base font-bold text-[#101828]">{selectedTenant.name}</h2>
              </div>
              <button type="button" onClick={() => setShowEntitlementsModal(false)} className="text-[#475467]">✕</button>
            </div>
            <div className="space-y-5 p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="text-[10px] font-mono font-bold text-[#475467]">PLAN
                  <SearchableSelect
                    value={entitlementForm.subscriptionPlan}
                    onChange={(event) => {
                      const plan = event.target.value;
                      setEntitlementForm((current) => ({
                        ...current,
                        subscriptionPlan: plan,
                        ...(plan === 'CUSTOM'
                          ? { monthlyPricePkr: current.maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR }
                          : {
                            maxEmployees: planCatalog[plan].maxEmployees,
                            monthlyPricePkr: planCatalog[plan].monthlyPricePkr,
                            enabledModules: [...planCatalog[plan].enabledModules],
                          }),
                      }));
                    }}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2"
                  >
                    <option value="STARTER">Starter</option>
                    <option value="BUSINESS_PRO">Business Pro</option>
                    <option value="ENTERPRISE">Enterprise</option>
                    <option value="CUSTOM">Custom</option>
                  </SearchableSelect>
                </label>
                <label className="text-[10px] font-mono font-bold text-[#475467]">STATUS
                  <SearchableSelect value={entitlementForm.subscriptionStatus} onChange={(event) => setEntitlementForm({ ...entitlementForm, subscriptionStatus: event.target.value })} className="mt-1 w-full rounded border border-[#E4E7EC] p-2">
                    <option value="TRIAL">Trial</option>
                    <option value="ACTIVE">Active</option>
                    <option value="PAST_DUE">Past Due</option>
                    <option value="SUSPENDED">Suspended</option>
                  </SearchableSelect>
                </label>
                <label className="text-[10px] font-mono font-bold text-[#475467]">MAX SEATS
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={entitlementForm.maxEmployees}
                    onChange={(event) => {
                      const maxEmployees = Number(event.target.value);
                      setEntitlementForm((current) => {
                        const subscriptionPlan = current.subscriptionPlan !== 'CUSTOM' &&
                          maxEmployees !== planCatalog[current.subscriptionPlan]?.maxEmployees
                          ? 'CUSTOM'
                          : current.subscriptionPlan;
                        return {
                          ...current,
                          maxEmployees,
                          subscriptionPlan,
                          ...(subscriptionPlan === 'CUSTOM'
                            ? { monthlyPricePkr: maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR }
                            : {}),
                        };
                      });
                    }}
                    className="mt-1 w-full rounded border border-[#E4E7EC] p-2"
                  />
                </label>
              </div>
              <label className="block text-[10px] font-mono font-bold text-[#475467]">
                {entitlementForm.subscriptionPlan === 'CUSTOM' ? 'CUSTOM MONTHLY TOTAL (PKR)' : 'MONTHLY PRICE AFTER DISCOUNT (PKR)'}
                <input
                  type="number"
                  value={entitlementForm.monthlyPricePkr ?? 0}
                  readOnly
                  className="mt-1 w-full rounded border border-[#E4E7EC] p-2"
                />
                <span className="mt-1 block font-normal normal-case">
                  {entitlementForm.subscriptionPlan === 'CUSTOM'
                    ? `PKR ${CUSTOM_PRICE_PER_EMPLOYEE_PKR} per employee / month.`
                    : entitlementDiscount
                      ? `Seat value PKR ${entitlementDiscount.seatValue.toLocaleString()} · discount PKR ${entitlementDiscount.discountAmount.toLocaleString()}.`
                      : 'Based on the selected canonical plan.'}
                </span>
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {MODULE_KEYS.map((key) => (
                  <label key={key} className="flex items-center justify-between rounded border border-[#E4E7EC] p-2.5 text-xs">
                    <span>
                      <span className="block font-bold text-[#101828]">{getModuleMeta(key).name}</span>
                      <span className="mt-0.5 block text-[10px] text-[#475467]">{getModuleMeta(key).blurb}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={entitlementForm.enabledModules.includes(key)}
                      disabled={key === 'CORE_HR'}
                      onChange={(event) => setEntitlementForm((current) => ({
                        ...current,
                        subscriptionPlan: 'CUSTOM',
                        monthlyPricePkr: current.maxEmployees * CUSTOM_PRICE_PER_EMPLOYEE_PKR,
                        enabledModules: event.target.checked
                          ? [...new Set(['CORE_HR', ...current.enabledModules, key])]
                          : ['CORE_HR', ...current.enabledModules.filter((item) => item !== key)],
                      }))}
                      className="accent-[#1570EF]"
                    />
                  </label>
                ))}
              </div>
              {formError && <div className="rounded border border-[#EE0000]/30 bg-[#EE0000]/10 p-2 text-xs text-[#EE0000]">{formError}</div>}
              <div className="flex justify-end gap-2 border-t border-[#F2F4F7] pt-4">
                <button type="button" onClick={() => setShowEntitlementsModal(false)} className="rounded border border-[#E4E7EC] px-3 py-2 text-xs">Cancel</button>
                <button type="button" disabled={submitting} onClick={saveEntitlements} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                  {submitting ? 'Saving...' : 'Save Entitlements'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showImpersonationModal && selectedTenant && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-lg border border-[#E4E7EC] shadow-2xl w-full max-w-[520px] overflow-hidden">
            <div className="p-5 border-b border-[#F2F4F7] bg-[#F8FAFC] flex justify-between items-start gap-4">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#1570EF] font-bold">SECURE SUPPORT ACCESS</span>
                <h2 className="text-base font-bold text-[#101828] mt-1">Impersonate {selectedTenant.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowImpersonationModal(false)}
                className="text-sm text-[#475467] hover:text-[#101828] cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleStartImpersonation} className="p-6 space-y-4 text-xs">
              <p className="text-[#475467] leading-relaxed">
                This creates a temporary read-only tenant session and records your reason in the audit log.
              </p>
              {formError && (
                <div className="p-3 bg-[#EE0000]/10 border border-[#EE0000]/30 text-[#EE0000] rounded font-mono text-[11px]">
                  {formError}
                </div>
              )}
              <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
                Reason for impersonation *
                <textarea
                  required
                  minLength={10}
                  rows={4}
                  value={impersonationReason}
                  onChange={(e) => setImpersonationReason(e.target.value)}
                  placeholder="Describe the support or investigation reason..."
                  className="mt-1 w-full px-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-sans text-[#101828] outline-none focus:border-[#1570EF]"
                />
              </label>
              <div className="pt-4 flex justify-end gap-3 border-t border-[#F2F4F7]">
                <button
                  type="button"
                  onClick={() => setShowImpersonationModal(false)}
                  className="px-4 py-2 bg-white border border-[#E4E7EC] text-xs font-mono text-[#475467] rounded hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || impersonationReason.trim().length < 10}
                  className="px-5 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white rounded text-xs font-mono font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Starting...' : 'Start Read-only Session'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
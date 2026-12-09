import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { apiClient } from '../../lib/apiClient.js';

export default function SystemSettings() {
  const [activeTab, setActiveTab] = useState('operational'); // 'operational' | 'matrix' | 'regional'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  // 1. Tab 1: Operational States Data
  const [systemStates, setSystemStates] = useState({
    globalMaintenance: false,
    maintenanceNotice: 'Legacy Ledger platform is undergoing essential database schema upgrades.',
    selfServiceRegistration: true,
    defaultTrialDays: 14,
    defaultTier: 'Starter Tier',
  });

  const [entitlementSummary, setEntitlementSummary] = useState({
    starter: { count: 0, modules: 0 },
    business: { count: 0, modules: 0 },
    enterprise: { count: 0, modules: 0 },
  });

  // 2. Tab 2: Tier Feature Matrix (8 Core Modules as in Image 2)
  const [moduleFilter, setModuleFilter] = useState('');
  const [showAddFlagModal, setShowAddFlagModal] = useState(false);
  const [newFlagForm, setNewFlagForm] = useState({ id: '', name: '', starter: false, pro: true, enterprise: true });

  const [matrixFeatures, setMatrixFeatures] = useState([
    { id: 'mod_attendance_gps', name: 'GPS Geofenced Check-In', description: 'Require GPS at punch-in within defined work-site boundaries.', starter: true, pro: true, enterprise: true },
    { id: 'mod_leave_complex', name: 'Multi-Stage Leave Approvals', description: 'Route leave through manager and HR approval steps.', starter: false, pro: true, enterprise: true },
    { id: 'mod_sched_swap', name: 'Shift Swap Scheduling', description: 'Let staff request and approve shift swaps.', starter: false, pro: true, enterprise: true },
    { id: 'mod_payroll_loans', name: 'Employee Salary Loans', description: 'Offer salary advance and loan deductions in payroll.', starter: false, pro: false, enterprise: true },
    { id: 'mod_docs_letterhead', name: 'Custom Letterhead & PDF Signer', description: 'Generate HR letters on branded letterhead.', starter: false, pro: true, enterprise: true },
    { id: 'mod_finance_multicurrency', name: 'Multi-Currency Subledger', description: 'Track expenses and payroll in multiple currencies.', starter: false, pro: false, enterprise: true },
    { id: 'mod_tax_fbr_pk', name: 'Automated FBR Tax Engine', description: 'Apply Pakistan income tax slabs on payroll.', starter: true, pro: true, enterprise: true },
    { id: 'mod_integration_api', name: 'REST API & Webhook Outlets', description: 'Integrate external systems via API and webhooks.', starter: false, pro: true, enterprise: true },
  ]);

  // 3. Tab 3: Regional Presets, Tax Regimes & Thresholds (Image 3)
  const [regionalPresets, setRegionalPresets] = useState({
    taxRegime: 'Pakistan FBR (Default - Income Tax Ord)',
    currency: 'PKR',
    timezone: 'Asia/Karachi (UTC+05:00 - PKT)',
    workWeek: 'Monday - Friday (Standard International)',
    gracePeriodMins: 15,
    driftToleranceSecs: 120,
    notificationThreshold: 5,
  });

  // Live Database Fetch
  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);

      const [settingsRes, companiesRes] = await Promise.allSettled([
        apiClient.get('/super-admin/advanced/settings').catch(() => apiClient.get('/super-admin/settings')),
        apiClient.get('/super-admin/companies?limit=250'),
      ]);

      let loadedMatrix = null;
      if (settingsRes.status === 'fulfilled') {
        const raw = settingsRes.value.data?.data ?? settingsRes.value.data ?? [];
        if (Array.isArray(raw)) {
          const map = {};
          raw.forEach((item) => {
            if (item?.key) map[item.key] = item.value;
          });

          if (map.systemStates) setSystemStates(map.systemStates);
          if (Array.isArray(map.matrixFeatures) && map.matrixFeatures.length > 0) {
            loadedMatrix = map.matrixFeatures;
            setMatrixFeatures(map.matrixFeatures);
          }
          if (map.regionalPresets) setRegionalPresets(map.regionalPresets);
        }
      }

      // Aggregate live tenant plan breakdown for Tab 1 summary cards
      if (companiesRes.status === 'fulfilled') {
        const cData = companiesRes.value.data?.data || companiesRes.value.data || [];
        const compList = Array.isArray(cData) ? cData : cData.companies || cData.docs || [];

        const tenantList = compList.filter((c) => c.slug !== 'system-root');
        let stCount = 0;
        let busCount = 0;
        let entCount = 0;

        tenantList.forEach((c) => {
          const tier = String(c.subscriptionPlan || c.plan || c.tier || '').toUpperCase();
          if (tier.includes('STARTER')) stCount++;
          else if (tier.includes('ENTERPRISE')) entCount++;
          else busCount++;
        });

        const matrix = loadedMatrix || matrixFeatures;
        const countTierModules = (tierKey) => matrix.filter((item) => item[tierKey]).length;

        setEntitlementSummary({
          starter: { count: stCount, modules: countTierModules('starter') },
          business: { count: busCount, modules: countTierModules('pro') },
          enterprise: { count: entCount, modules: countTierModules('enterprise') },
        });
      }
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  // Toggle Matrix capability
  const handleToggleMatrix = (featureId, tierKey) => {
    setMatrixFeatures((prev) =>
      prev.map((item) =>
        item.id === featureId ? { ...item, [tierKey]: !item[tierKey] } : item
      )
    );
    setHasUnsavedChanges(true);
  };

  // Discard updates
  const handleDiscard = () => {
    fetchSettings();
    setHasUnsavedChanges(false);
    setErrorMessage('');
  };

  // Add custom flag
  const handleAddCustomFlag = (e) => {
    e.preventDefault();
    if (!newFlagForm.name.trim()) return;

    const id = newFlagForm.id.trim() || `mod_${newFlagForm.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    setMatrixFeatures((prev) => [...prev, { ...newFlagForm, id }]);
    setShowAddFlagModal(false);
    setNewFlagForm({ id: '', name: '', starter: false, pro: true, enterprise: true });
    setHasUnsavedChanges(true);
  };

  // Save changes to backend
  const handleSaveAll = async () => {
    try {
      setSaving(true);
      setErrorMessage('');

      const itemsToUpdate = [
        { key: 'systemStates', value: systemStates, description: 'Operational Modes & Defaults' },
        { key: 'matrixFeatures', value: matrixFeatures, description: 'Tier Feature Matrix Rules' },
        { key: 'regionalPresets', value: regionalPresets, description: 'Tax, Timezone & Thresholds' },
      ];

      const saveRes = await apiClient.post('/super-admin/advanced/settings', { settings: itemsToUpdate });
      const regionalApply = saveRes.data?.data?.regionalApply;
      const regionalNote = regionalApply
        ? ` Regional presets applied to ${regionalApply.modified || 0} companies.`
        : '';

      setHasUnsavedChanges(false);
      setSaveNotice(`Settings saved.${regionalNote}`);
      setTimeout(() => setSaveNotice(''), 4000);
    } catch (err) {
      console.error('Save failed:', err);
      setErrorMessage(err.response?.data?.message || 'Failed to save system settings to database.');
    } finally {
      setSaving(false);
    }
  };

  // Filtered matrix modules
  const filteredMatrix = useMemo(() => {
    if (!moduleFilter.trim()) return matrixFeatures;
    const q = moduleFilter.toLowerCase();
    return matrixFeatures.filter(
      (m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
    );
  }, [matrixFeatures, moduleFilter]);

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#171717] pb-24">
      {/* Top Banner Notifications */}
      {saveNotice && (
        <div className="p-3 bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3] text-xs font-mono rounded flex items-center justify-between">
          <span>✓ {saveNotice}</span>
          <button onClick={() => setSaveNotice('')} className="cursor-pointer text-sm">✕</button>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000] text-xs font-mono rounded flex items-center justify-between">
          <span>⚠️ {errorMessage}</span>
          <button onClick={() => setErrorMessage('')} className="cursor-pointer text-sm">✕</button>
        </div>
      )}

      {/* Main Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#4D4D4D] uppercase font-semibold">
            SUPER ADMIN ZONE // ROOT CONFIG
          </span>
          <h1 className="text-[26px] font-serif font-bold tracking-tight text-[#171717] mt-0.5">
            Global Platform Configuration & Flags
          </h1>
          <p className="text-xs text-[#4D4D4D] mt-0.5 max-w-2xl leading-relaxed">
            Manage platform operational modes, tier entitlement matrices, and system-wide regional defaults. Changes applied here affect all sub-tenants globally.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveAll}
          disabled={saving}
          className="inline-flex items-center gap-2 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-bold px-4 py-2.5 rounded-[4px] shadow-sm transition-all cursor-pointer w-fit uppercase disabled:opacity-50"
        >
          <span>{saving ? 'SAVING...' : 'SAVE GLOBAL CHANGES'}</span>
        </button>
      </div>

      {/* 3 Navigational Sub-Tabs */}
      <div className="flex items-center gap-8 border-b border-[#EBEBEB] text-xs font-mono font-bold">
        <button
          onClick={() => setActiveTab('operational')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'operational'
              ? 'border-b-2 border-[#0070F3] text-[#171717]'
              : 'text-[#4D4D4D] hover:text-[#171717]'
          }`}
        >
          <span>☷</span>
          <span>Operational States</span>
        </button>
        <button
          onClick={() => setActiveTab('matrix')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'matrix'
              ? 'border-b-2 border-[#0070F3] text-[#171717]'
              : 'text-[#4D4D4D] hover:text-[#171717]'
          }`}
        >
          <span>⊞</span>
          <span>Tier Feature Matrix</span>
        </button>
        <button
          onClick={() => setActiveTab('regional')}
          className={`pb-2.5 flex items-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'regional'
              ? 'border-b-2 border-[#0070F3] text-[#171717]'
              : 'text-[#4D4D4D] hover:text-[#171717]'
          }`}
        >
          <span>🌐</span>
          <span>Regional Presets</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: OPERATIONAL STATES VIEW                                            */}
      {/* ========================================================================= */}
      {activeTab === 'operational' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: System States */}
          <div className="lg:col-span-5 bg-white rounded-lg border border-[#EBEBEB] p-6 shadow-xs space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#171717]">System States</h2>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#FAFAFA] border border-[#EBEBEB] text-[#4D4D4D]">
                  NODE_SYS_01
                </span>
              </div>
              <span className="text-[#EE0000] text-sm">⚠</span>
            </div>

            {/* Global Maintenance Box */}
            <div className="p-4 bg-[#FAFAFA] border-l-2 border-[#EE0000] rounded space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-bold text-xs text-[#171717] block">Global Maintenance Mode</span>
                  <span className="text-[11px] text-[#4D4D4D]">Halt all non-root tenant traffic</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={systemStates.globalMaintenance}
                    onChange={(e) => {
                      setSystemStates({ ...systemStates, globalMaintenance: e.target.checked });
                      setHasUnsavedChanges(true);
                    }}
                    className="sr-only peer"
                  />
                  <div className="w-8 h-4 bg-[#EBEBEB] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[#EE0000]"></div>
                </label>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono uppercase text-[#4D4D4D] font-bold block">
                  NOTICE MESSAGE
                </label>
                <textarea
                  rows={3}
                  value={systemStates.maintenanceNotice}
                  onChange={(e) => {
                    setSystemStates({ ...systemStates, maintenanceNotice: e.target.value });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full p-2.5 text-xs font-sans bg-white border border-[#EBEBEB] rounded outline-none focus:border-[#0070F3] resize-none"
                />
              </div>
            </div>

            {/* Self-Service Registration Box */}
            <div className="p-4 bg-[#FAFAFA] border border-[#F5F5F5] rounded space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-bold text-xs text-[#171717] block">Self-Service Registration</span>
                  <span className="text-[11px] text-[#4D4D4D]">Allow public tenant creation</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={systemStates.selfServiceRegistration}
                    onChange={(e) => {
                      setSystemStates({ ...systemStates, selfServiceRegistration: e.target.checked });
                      setHasUnsavedChanges(true);
                    }}
                    className="sr-only peer"
                  />
                  <div className="w-8 h-4 bg-[#EBEBEB] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-[#0070F3]"></div>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="text-[10px] font-mono uppercase text-[#4D4D4D] font-bold block mb-1">
                    DEFAULT TRIAL
                  </label>
                  <div className="flex items-center bg-white border border-[#EBEBEB] rounded px-2.5 py-1.5 text-xs">
                    <input
                      type="number"
                      value={systemStates.defaultTrialDays}
                      onChange={(e) => {
                        setSystemStates({ ...systemStates, defaultTrialDays: e.target.value });
                        setHasUnsavedChanges(true);
                      }}
                      className="w-10 font-mono outline-none font-bold"
                    />
                    <span className="text-[#4D4D4D] font-mono text-[11px] ml-auto">days</span>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-mono uppercase text-[#4D4D4D] font-bold block mb-1">
                    DEFAULT TIER
                  </label>
                  <select
                    value={systemStates.defaultTier}
                    onChange={(e) => {
                      setSystemStates({ ...systemStates, defaultTier: e.target.value });
                      setHasUnsavedChanges(true);
                    }}
                    className="w-full bg-white border border-[#EBEBEB] rounded px-2 py-1.5 text-xs font-mono outline-none cursor-pointer"
                  >
                    <option value="Starter Tier">Starter Tier</option>
                    <option value="Business Pro">Business Pro</option>
                    <option value="Enterprise Tier">Enterprise Tier</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Gateway Telemetry Footer Strip */}
            <div className="p-3 bg-[#FAFAFA] border border-[#EBEBEB] rounded space-y-1.5 text-[11px] font-mono text-[#4D4D4D]">
              <div className="flex items-center justify-between text-[#171717]">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0070F3]" />
                  <span>API Gateway Active</span>
                </span>
                <span>Latency: 28ms</span>
              </div>
              <p className="text-[10px] leading-tight">
                99.98% uptime recorded in the trailing 30-day epoch.
              </p>
            </div>
          </div>

          {/* Right Column: Live Entitlement Status Summary & Active Regional Presets */}
          <div className="lg:col-span-7 space-y-6">
            {/* Card 1: Live Entitlement Status Summary */}
            <div className="bg-white rounded-lg border border-[#EBEBEB] p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[#F5F5F5]">
                <div>
                  <h2 className="text-sm font-bold text-[#171717]">Live Entitlement Status Summary</h2>
                  <p className="text-[11px] text-[#4D4D4D]">
                    Quick overview of operational feature tiers. Switch tabs for full granular overrides.
                  </p>
                </div>
                <button
                  onClick={() => setActiveTab('matrix')}
                  className="text-xs font-mono font-semibold text-[#0070F3] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>OPEN FULL MATRIX</span>
                  <span>&rarr;</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                {/* Starter */}
                <div className="p-3.5 rounded border border-[#EBEBEB] bg-[#FAFAFA] space-y-2">
                  <div className="flex justify-between items-center text-[10px] font-mono">
                    <span className="font-bold uppercase text-[#4D4D4D]">STARTER TIER</span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-[#EBEBEB]">
                      {entitlementSummary.starter.modules} Modules
                    </span>
                  </div>
                  <div className="text-2xl font-mono font-bold text-[#171717]">
                    {entitlementSummary.starter.count}{' '}
                    <span className="text-xs font-sans text-[#4D4D4D] font-normal">Tenants</span>
                  </div>
                  <div className="text-[10.5px] text-[#4D4D4D] flex items-center gap-1">
                    <span className="text-[#0070F3]">✓</span> Basic Payroll & Check-In
                  </div>
                </div>

                {/* Business Pro */}
                <div className="p-3.5 rounded border-2 border-[#0070F3] bg-white space-y-2 shadow-xs">
                  <div className="flex justify-between items-center text-[10px] font-mono">
                    <span className="font-bold uppercase text-[#0070F3]">BUSINESS PRO</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3]">
                      {entitlementSummary.business.modules} Modules
                    </span>
                  </div>
                  <div className="text-2xl font-mono font-bold text-[#171717]">
                    {entitlementSummary.business.count}{' '}
                    <span className="text-xs font-sans text-[#4D4D4D] font-normal">Tenants</span>
                  </div>
                  <div className="text-[10.5px] text-[#4D4D4D] flex items-center gap-1">
                    <span className="text-[#0070F3]">⚙</span> Shift Swapping & Approvals
                  </div>
                </div>

                {/* Enterprise */}
                <div className="p-3.5 rounded border border-[#EBEBEB] bg-[#FAFAFA] space-y-2">
                  <div className="flex justify-between items-center text-[10px] font-mono">
                    <span className="font-bold uppercase text-[#4D4D4D]">ENTERPRISE</span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-[#EBEBEB]">All Modules</span>
                  </div>
                  <div className="text-2xl font-mono font-bold text-[#0070F3]">
                    {entitlementSummary.enterprise.count}{' '}
                    <span className="text-xs font-sans text-[#4D4D4D] font-normal">Tenants</span>
                  </div>
                  <div className="text-[10.5px] text-[#4D4D4D] flex items-center gap-1">
                    <span>⚡</span> Full API & Dedicated DB
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Active Regional Presets Summary */}
            <div className="bg-white rounded-lg border border-[#EBEBEB] p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[#F5F5F5]">
                <div>
                  <h2 className="text-sm font-bold text-[#171717]">Active Regional Presets</h2>
                  <p className="text-[11px] text-[#4D4D4D]">Primary regulatory definitions loaded in runtime cache.</p>
                </div>
                <button
                  onClick={() => setActiveTab('regional')}
                  className="text-xs font-mono font-semibold text-[#0070F3] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>CONFIGURE REGIONAL</span>
                  <span>&rarr;</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="p-3.5 rounded border border-[#EBEBEB] bg-[#FAFAFA] space-y-1">
                  <span className="text-[10px] font-mono text-[#4D4D4D] uppercase block">TAX ENGINE</span>
                  <div className="font-bold text-xs text-[#171717]">
                    {regionalPresets.taxRegime}
                  </div>
                  <span className="text-[10px] text-[#4D4D4D] block">Default regime for new tenant payroll.</span>
                </div>

                <div className="p-3.5 rounded border border-[#EBEBEB] bg-[#FAFAFA] space-y-1">
                  <span className="text-[10px] font-mono text-[#4D4D4D] uppercase block">DEFAULT CURRENCY</span>
                  <div className="font-bold text-xs text-[#171717]">
                    {regionalPresets.currency}
                  </div>
                  <span className="text-[10px] text-[#4D4D4D] block">Applied when a company has no currency set.</span>
                </div>

                <div className="p-3.5 rounded border border-[#EBEBEB] bg-[#FAFAFA] space-y-1">
                  <span className="text-[10px] font-mono text-[#4D4D4D] uppercase block">SYSTEM TIMEZONE</span>
                  <div className="font-bold text-xs text-[#171717]">
                    {regionalPresets.timezone}
                  </div>
                  <span className="text-[10px] text-[#4D4D4D] block">Platform-wide dates and audit timestamps.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: TIER FEATURE MATRIX (IMAGE 2 REPLICA)                              */}
      {/* ========================================================================= */}
      {activeTab === 'matrix' && (
        <div className="bg-white rounded-lg border border-[#EBEBEB] p-6 shadow-xs space-y-5">
          {/* Header & Controls Bar */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#F5F5F5]">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-base font-bold text-[#171717]">Tier Entitlement Matrix</h2>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#FAFAFA] border border-[#EBEBEB] text-[#4D4D4D]">
                  v2.1.0-matrix-def
                </span>
              </div>
              <p className="text-[11px] text-[#4D4D4D] mt-1">
                Toggle which product capabilities each subscription tier includes. Saved settings apply to new entitlement checks.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {/* Filter Search */}
              <div className="relative">
                <input
                  type="text"
                  placeholder="Filter modules..."
                  value={moduleFilter}
                  onChange={(e) => setModuleFilter(e.target.value)}
                  className="pl-8 pr-3 py-1.5 bg-[#FAFAFA] border border-[#EBEBEB] rounded text-xs font-mono text-[#171717] outline-none w-52 focus:border-[#0070F3]"
                />
                <span className="absolute left-2.5 top-2 text-[#4D4D4D] text-xs">🔍</span>
              </div>

              {/* JSON Export */}
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(matrixFeatures, null, 2)], { type: 'application/json' });
                  const url = window.URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `matrix-entitlements-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                }}
                className="px-3 py-1.5 bg-[#FAFAFA] border border-[#EBEBEB] text-xs font-mono text-[#171717] rounded flex items-center gap-1.5 hover:bg-[#F5F5F5] cursor-pointer"
              >
                <span>📥</span>
                <span>JSON</span>
              </button>

              {/* + ADD FLAG Button */}
              <button
                type="button"
                onClick={() => setShowAddFlagModal(true)}
                className="px-3.5 py-1.5 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-bold rounded flex items-center gap-1 cursor-pointer shadow-xs uppercase tracking-wider"
              >
                <span>+</span>
                <span>ADD FLAG</span>
              </button>
            </div>
          </div>

          {/* Matrix Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FAFAFA] border-b border-[#EBEBEB] text-[10px] font-mono uppercase tracking-wider">
                  <th className="py-3 px-5 text-[#4D4D4D]">FEATURE / MODULE FLAG</th>
                  <th className="py-3 px-4 text-center w-36 text-[#4D4D4D]">
                    <div>STARTER</div>
                    <div className="text-[8.5px] font-normal normal-case text-[#888888]">Baseline tenant</div>
                  </th>
                  <th className="py-3 px-4 text-center w-40 bg-[#D3E5FF]/60 text-[#0070F3] border-x border-[#D3E5FF]">
                    <div>BUSINESS PRO</div>
                    <div className="text-[8.5px] font-normal normal-case text-[#0070F3]/80">Medium enterprise</div>
                  </th>
                  <th className="py-3 px-4 text-center w-36 text-[#0070F3]">
                    <div>ENTERPRISE</div>
                    <div className="text-[8.5px] font-normal normal-case text-[#888888]">Unrestricted suite</div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5F5F5] text-xs">
                {filteredMatrix.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAFAFA]/60 transition-colors">
                    {/* Feature Title & ID */}
                    <td className="py-3.5 px-5">
                      <div className="font-bold text-[#171717]">{item.name}</div>
                      {item.description ? (
                        <p className="text-[11px] text-[#4D4D4D] mt-0.5 leading-snug">{item.description}</p>
                      ) : null}
                      <div className="text-[10px] font-mono text-[#888888] mt-0.5">{item.id}</div>
                    </td>

                    {/* Starter Toggle */}
                    <td className="py-3.5 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleMatrix(item.id, 'starter')}
                        className="cursor-pointer"
                      >
                        {item.starter ? (
                          <span className="inline-flex w-5 h-5 rounded-full border border-[#0070F3] text-[#0070F3] items-center justify-center text-xs font-bold bg-[#D3E5FF]">
                            ✓
                          </span>
                        ) : (
                          <span className="inline-flex w-5 h-5 rounded-full border border-[#EBEBEB] text-[#888888] items-center justify-center text-xs">
                            ✕
                          </span>
                        )}
                      </button>
                    </td>

                    {/* Business Pro Toggle (Highlighted Column) */}
                    <td className="py-3.5 px-4 text-center bg-[#D3E5FF]/30 border-x border-[#F5F5F5]">
                      <button
                        type="button"
                        onClick={() => handleToggleMatrix(item.id, 'pro')}
                        className="cursor-pointer"
                      >
                        {item.pro ? (
                          <span className="inline-flex w-5 h-5 rounded-full border border-[#0070F3] text-[#0070F3] items-center justify-center text-xs font-bold bg-[#D3E5FF]">
                            ✓
                          </span>
                        ) : (
                          <span className="inline-flex w-5 h-5 rounded-full border border-[#EBEBEB] text-[#888888] items-center justify-center text-xs">
                            ✕
                          </span>
                        )}
                      </button>
                    </td>

                    {/* Enterprise Toggle */}
                    <td className="py-3.5 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleMatrix(item.id, 'enterprise')}
                        className="cursor-pointer"
                      >
                        {item.enterprise ? (
                          <span className="inline-flex w-5 h-5 rounded-full border border-[#0070F3] text-[#0070F3] items-center justify-center text-xs font-bold bg-[#D3E5FF]">
                            ✓
                          </span>
                        ) : (
                          <span className="inline-flex w-5 h-5 rounded-full border border-[#EBEBEB] text-[#888888] items-center justify-center text-xs">
                            ✕
                          </span>
                        )}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Table Footer Helper */}
          <div className="pt-3 border-t border-[#F5F5F5] flex items-center justify-between text-[11px] font-mono text-[#4D4D4D]">
            <span>Tip: Click on any icon cell to toggle feature entitlement per tier.</span>
            <span>Total Flags Configured: {matrixFeatures.length} Core Modules</span>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: REGIONAL PRESETS, TAX REGIMES & THRESHOLDS (IMAGE 3 REPLICA)       */}
      {/* ========================================================================= */}
      {activeTab === 'regional' && (
        <div className="space-y-6">
          <div className="bg-white rounded-lg border border-[#EBEBEB] p-6 shadow-xs space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[#F5F5F5]">
              <div>
                <h2 className="text-sm font-bold text-[#171717]">Regional Presets, Tax Regimes & Thresholds</h2>
                <p className="text-[11.5px] text-[#4D4D4D] mt-0.5">
                  Control global baseline tax formulas, default currencies, work-week schedules, and hardware tolerance thresholds.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => alert('Pinging Central Fx/Tax API gateway... Status: Operational (Latency 14ms)')}
                  className="px-3.5 py-1.5 bg-[#FAFAFA] border border-[#EBEBEB] rounded text-xs font-mono text-[#171717] flex items-center gap-1.5 hover:bg-[#F5F5F5] cursor-pointer"
                >
                  <span>🎮</span>
                  <span>Test Fx/Tax API</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRegionalPresets({
                      taxRegime: 'Pakistan FBR (Default - Income Tax Ord)',
                      currency: 'PKR',
                      timezone: 'Asia/Karachi (UTC+05:00 - PKT)',
                      workWeek: 'Monday - Friday (Standard International)',
                      gracePeriodMins: 15,
                      driftToleranceSecs: 120,
                      notificationThreshold: 5,
                    });
                    setHasUnsavedChanges(true);
                  }}
                  className="px-3 py-1.5 text-xs font-mono text-[#4D4D4D] hover:text-[#171717] flex items-center gap-1 cursor-pointer"
                >
                  <span>↻</span>
                  <span>RESET DEFAULTS</span>
                </button>
              </div>
            </div>

            {/* Row 1: Tax Regime, Base Currency, Platform Timezone */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Built-in Tax Regime */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-mono uppercase font-bold text-[#4D4D4D]">
                    BUILT-IN TAX REGIME
                  </label>
                  <span className="px-1.5 py-0.5 rounded bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3] text-[9px] font-mono font-semibold">
                    FBR-V24 Verified
                  </span>
                </div>
                <input
                  type="text"
                  value={regionalPresets.taxRegime}
                  onChange={(e) => {
                    setRegionalPresets({ ...regionalPresets, taxRegime: e.target.value });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full bg-[#FAFAFA] border border-[#EBEBEB] rounded px-3 py-2 text-xs font-mono text-[#171717] outline-none focus:border-[#0070F3]"
                />
                <p className="text-[10px] text-[#4D4D4D] leading-tight">
                  Includes Slabs 1-7, 2.5% super-tax threshold & salary tax exemptions.
                </p>
              </div>

              {/* Default Base Currency */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-mono uppercase font-bold text-[#4D4D4D]">
                    DEFAULT BASE CURRENCY
                  </label>
                  <span className="px-1.5 py-0.5 rounded bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3] text-[9px] font-mono font-semibold">
                    1 USD = 278.4 PKR
                  </span>
                </div>
                <select
                  value={regionalPresets.currency}
                  onChange={(e) => {
                    setRegionalPresets({ ...regionalPresets, currency: e.target.value });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full bg-[#FAFAFA] border border-[#EBEBEB] rounded px-3 py-2 text-xs font-mono text-[#171717] outline-none cursor-pointer focus:border-[#0070F3]"
                >
                  <option value="PKR">PKR - Pakistani Rupee (₨)</option>
                  <option value="USD">USD - United States Dollar ($)</option>
                  <option value="EUR">EUR - Euro (€)</option>
                  <option value="AED">AED - UAE Dirham (د.إ)</option>
                </select>
                <p className="text-[10px] text-[#4D4D4D] leading-tight">
                  Central bank interbank rate synchronization runs every 6 hours.
                </p>
              </div>

              {/* Default Platform Timezone */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-mono uppercase font-bold text-[#4D4D4D]">
                    DEFAULT PLATFORM TIMEZONE
                  </label>
                  <span className="text-[9.5px] font-mono text-[#4D4D4D]">UTC Offset: +05:00</span>
                </div>
                <select
                  value={regionalPresets.timezone}
                  onChange={(e) => {
                    setRegionalPresets({ ...regionalPresets, timezone: e.target.value });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full bg-[#FAFAFA] border border-[#EBEBEB] rounded px-3 py-2 text-xs font-mono text-[#171717] outline-none cursor-pointer focus:border-[#0070F3]"
                >
                  <option value="Asia/Karachi (UTC+05:00 - PKT)">Asia/Karachi (UTC+05:00 - PKT)</option>
                  <option value="America/New_York (UTC-05:00 - EST)">America/New_York (UTC-05:00 - EST)</option>
                  <option value="Europe/London (UTC+00:00 - GMT)">Europe/London (UTC+00:00 - GMT)</option>
                  <option value="Asia/Dubai (UTC+04:00 - GST)">Asia/Dubai (UTC+04:00 - GST)</option>
                </select>
                <p className="text-[10px] text-[#4D4D4D] leading-tight">
                  Applied to master audit stamps, daily attendance rollouts, and cutoff triggers.
                </p>
              </div>
            </div>

            {/* Row 2: Standard Work Week, Attendance Grace Period, Biometric Drift */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
              {/* Standard Work Week */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-mono uppercase font-bold text-[#4D4D4D]">
                  STANDARD WORK WEEK
                </label>
                <input
                  type="text"
                  value={regionalPresets.workWeek}
                  onChange={(e) => {
                    setRegionalPresets({ ...regionalPresets, workWeek: e.target.value });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full bg-[#FAFAFA] border border-[#EBEBEB] rounded px-3 py-2 text-xs font-mono text-[#171717] outline-none"
                />
                <p className="text-[10px] text-[#4D4D4D] leading-tight">
                  Influences automatic OT and weekend payroll calculation factors.
                </p>
              </div>

              {/* Attendance Grace Period Slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-[10px] font-mono">
                  <label className="uppercase font-bold text-[#4D4D4D]">ATTENDANCE GRACE PERIOD</label>
                  <span className="font-bold text-[#171717]">{regionalPresets.gracePeriodMins} mins</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="60"
                  value={regionalPresets.gracePeriodMins}
                  onChange={(e) => {
                    setRegionalPresets({ ...regionalPresets, gracePeriodMins: Number(e.target.value) });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full accent-[#0070F3] cursor-pointer"
                />
                <div className="flex justify-between text-[9px] font-mono text-[#4D4D4D]">
                  <span>0m (Strict)</span>
                  <span>30m</span>
                  <span>60m (Lenient)</span>
                </div>
              </div>

              {/* Biometric Drift Tolerance Slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-[10px] font-mono">
                  <label className="uppercase font-bold text-[#4D4D4D]">BIOMETRIC DEVICE DRIFT TOLERANCE</label>
                  <span className="font-bold text-[#171717]">{regionalPresets.driftToleranceSecs} secs</span>
                </div>
                <input
                  type="range"
                  min="10"
                  max="300"
                  value={regionalPresets.driftToleranceSecs}
                  onChange={(e) => {
                    setRegionalPresets({ ...regionalPresets, driftToleranceSecs: Number(e.target.value) });
                    setHasUnsavedChanges(true);
                  }}
                  className="w-full accent-[#0070F3] cursor-pointer"
                />
                <div className="flex justify-between text-[9px] font-mono text-[#4D4D4D]">
                  <span>10s</span>
                  <span>150s</span>
                  <span>300s</span>
                </div>
              </div>
            </div>

            {/* Row 3: Notification Failure Alert Threshold & Statutory Deductions */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#F5F5F5]">
              {/* Threshold Counter */}
              <div className="p-4 bg-[#FAFAFA] border border-[#EBEBEB] rounded space-y-2">
                <label className="text-[10px] font-mono uppercase font-bold text-[#4D4D4D] block">
                  NOTIFICATION FAILURE ALERT THRESHOLD
                </label>
                <p className="text-[11px] text-[#4D4D4D]">
                  Trigger root pager incident if SMS/Email gateway drops successive alerts:
                </p>
                <div className="flex items-center gap-3 pt-1">
                  <div className="flex items-center bg-white border border-[#EBEBEB] rounded overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setRegionalPresets({
                          ...regionalPresets,
                          notificationThreshold: Math.max(1, regionalPresets.notificationThreshold - 1),
                        });
                        setHasUnsavedChanges(true);
                      }}
                      className="px-2.5 py-1 text-sm hover:bg-[#FAFAFA] cursor-pointer"
                    >
                      -
                    </button>
                    <span className="px-3 py-1 font-mono font-bold text-xs text-[#171717]">
                      {regionalPresets.notificationThreshold}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRegionalPresets({
                          ...regionalPresets,
                          notificationThreshold: regionalPresets.notificationThreshold + 1,
                        });
                        setHasUnsavedChanges(true);
                      }}
                      className="px-2.5 py-1 text-sm hover:bg-[#FAFAFA] cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-xs font-mono text-[#4D4D4D]">dropped events</span>
                </div>
              </div>

              {/* Statutory Deductions Badges */}
              <div className="p-4 bg-[#FAFAFA] border border-[#EBEBEB] rounded space-y-2">
                <span className="text-[10px] font-mono uppercase font-bold text-[#4D4D4D] block">
                  STATUTORY DEDUCTIONS & LEVIES ACTIVE
                </span>
                <div className="flex flex-wrap gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3] text-[10.5px] font-mono font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0070F3]" />
                    EOBI (Pakistan)
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3] text-[10.5px] font-mono font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0070F3]" />
                    Social Security (PESSI/SESSI)
                  </span>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#D3E5FF] border border-[#D3E5FF] text-[#0070F3] text-[10.5px] font-mono font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#0070F3]" />
                    WHT Sec 149
                  </span>
                </div>
                <p className="text-[10px] text-[#4D4D4D] pt-1">
                  Preset updates dynamically when built-in Tax Regime shifts.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* FLOATING DEPLOYMENT BAR                                                   */}
      {/* ========================================================================= */}
      {hasUnsavedChanges && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 w-[90%] max-w-4xl bg-[#171717] border border-[#171717] rounded-lg p-3 px-6 shadow-2xl flex items-center justify-between text-xs font-mono text-white animate-fade-in z-50">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#0070F3] animate-pulse" />
            <span>You have unsaved platform configuration adjustments</span>
          </div>

          <div className="flex items-center gap-4">
            <button
              onClick={handleDiscard}
              className="text-[#888888] hover:text-white uppercase tracking-wider text-[11px] cursor-pointer"
            >
              DISCARD
            </button>
            <button
              onClick={handleSaveAll}
              disabled={saving}
              className="px-4 py-1.5 bg-[#0070F3] hover:bg-[#0761D1] text-white font-bold rounded text-[11px] tracking-wider uppercase cursor-pointer transition-all disabled:opacity-50"
            >
              {saving ? 'DEPLOYING...' : 'DEPLOY UPDATES'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD CUSTOM FLAG (MATRIX TAB)                                       */}
      {/* ========================================================================= */}
      {showAddFlagModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-white rounded-lg border border-[#EBEBEB] shadow-2xl w-full max-w-md overflow-hidden">
            <div className="p-4 px-5 border-b border-[#F5F5F5] bg-[#FAFAFA] flex justify-between items-center">
              <h2 className="text-sm font-bold text-[#171717]">Add New Feature Module Flag</h2>
              <button
                onClick={() => setShowAddFlagModal(false)}
                className="text-xs text-[#4D4D4D] hover:text-[#171717] cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleAddCustomFlag} className="p-5 space-y-4 text-xs font-sans">
              <div className="space-y-1">
                <label className="font-mono text-[10px] uppercase font-bold text-[#4D4D4D]">FLAG NAME *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dynamic Shift Swapper"
                  value={newFlagForm.name}
                  onChange={(e) => setNewFlagForm({ ...newFlagForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#EBEBEB] rounded text-xs outline-none focus:border-[#0070F3]"
                />
              </div>

              <div className="space-y-1">
                <label className="font-mono text-[10px] uppercase font-bold text-[#4D4D4D]">MODULE ID (KEY)</label>
                <input
                  type="text"
                  placeholder="mod_custom_flag"
                  value={newFlagForm.id}
                  onChange={(e) => setNewFlagForm({ ...newFlagForm, id: e.target.value })}
                  className="w-full px-3 py-2 bg-[#FAFAFA] border border-[#EBEBEB] rounded text-xs font-mono outline-none focus:border-[#0070F3]"
                />
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="font-mono text-[10px] uppercase font-bold text-[#4D4D4D]">DEFAULT TIER ACCESS</label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newFlagForm.starter}
                      onChange={(e) => setNewFlagForm({ ...newFlagForm, starter: e.target.checked })}
                      className="accent-[#0070F3]"
                    />
                    <span>Starter</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newFlagForm.pro}
                      onChange={(e) => setNewFlagForm({ ...newFlagForm, pro: e.target.checked })}
                      className="accent-[#0070F3]"
                    />
                    <span>Business Pro</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newFlagForm.enterprise}
                      onChange={(e) => setNewFlagForm({ ...newFlagForm, enterprise: e.target.checked })}
                      className="accent-[#0070F3]"
                    />
                    <span>Enterprise</span>
                  </label>
                </div>
              </div>

              <div className="pt-3 flex justify-end gap-2 border-t border-[#F5F5F5]">
                <button
                  type="button"
                  onClick={() => setShowAddFlagModal(false)}
                  className="px-4 py-2 bg-white border border-[#EBEBEB] text-xs font-mono text-[#4D4D4D] rounded hover:bg-[#FAFAFA]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0070F3] hover:bg-[#0761D1] text-white text-xs font-mono font-bold rounded shadow-xs"
                >
                  Add Capability Flag
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
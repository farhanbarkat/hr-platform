import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AreaTrendChart, DonutChart, DataTable } from '@repo/ui';
import { apiClient } from '../../lib/apiClient.js';

export default function PlatformTelemetry() {
  const navigate = useNavigate();
  const [clock, setClock] = useState({ utc: '--:--:--', pkt: '--:--:--' });
  const [loading, setLoading] = useState(false);

  // Default visual baseline
  const [metrics, setMetrics] = useState({
    totalActiveTenants: 0,
    tenantGrowth: 'Live tenant count',
    totalHeadcount: 0,
    grossRunRate: 'PKR 0',
    platformHealth: '—',
    activeIncidents: '0 open tickets',
    months: [],
    trendSeries: [
      { name: 'New Companies', color: '#1570EF', data: [] },
    ],
    planDistribution: [],
    auditLogs: [],
  });

  // Dual-clock live tick
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const utc = now.toUTCString().split(' ')[4];
      const pkt = now.toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi' });
      setClock({ utc, pkt });
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Fetch real data using the EXACT same endpoint that works in TenantManagement
  useEffect(() => {
    const fetchLiveData = async () => {
      try {
        setLoading(true);
        const [analyticsRes, auditRes] = await Promise.all([
          apiClient.get('/super-admin/advanced/analytics'),
          apiClient.get('/super-admin/advanced/audit-logs', { params: { page: 1, limit: 8 } }),
        ]);
        const analytics = analyticsRes.data?.data || {};
        const overview = analytics.overview || {};
        const growth = Array.isArray(analytics.growthOverTime) ? analytics.growthOverTime : [];
        const plans = Array.isArray(analytics.companiesByPlan) ? analytics.companiesByPlan : [];
        const planTotal = plans.reduce((sum, row) => sum + Number(row.count || 0), 0) || 1;
        const auditPayload = auditRes.data?.data || {};
        const logs = Array.isArray(auditPayload.logs) ? auditPayload.logs : [];

        setMetrics((prev) => ({
          ...prev,
          totalActiveTenants: Number(overview.activeCompanies || 0),
          totalHeadcount: Number(overview.totalEmployees || 0),
          grossRunRate: `PKR ${Number(overview.monthlyRunRatePkr || 0).toLocaleString()}`,
          platformHealth: `${Number(overview.activeCompanies || 0)}/${Number(overview.totalCompanies || 0)} active`,
          activeIncidents: `${Number(overview.openSupportTickets || 0)} open tickets`,
          tenantGrowth: `${Number(overview.inactiveCompanies || 0)} suspended`,
          months: growth.map((row) => row.period),
          trendSeries: [{ name: 'New Companies', color: '#1570EF', data: growth.map((row) => Number(row.companies || 0)) }],
          planDistribution: plans.map((row, index) => ({
            label: row.plan || 'Unassigned',
            value: Number(row.count || 0),
            percent: `${Math.round((Number(row.count || 0) / planTotal) * 100)}%`,
            color: ['#475467', '#1570EF', '#101828', '#F5A623'][index % 4],
          })),
          auditLogs: logs.map((log) => {
            const actor = [log.performedBy?.firstName, log.performedBy?.lastName].filter(Boolean).join(' ')
              || log.performedBy?.email
              || 'System';
            return {
              id: log._id,
              timestamp: log.createdAt ? new Date(log.createdAt).toISOString().replace('T', ' ').substring(0, 19) : '',
              actorName: actor,
              actorInitials: actor.substring(0, 2).toUpperCase(),
              tenant: log.companyId?.name || 'Platform',
              event: log.action,
            };
          }),
        }));
      } catch (err) {
        console.warn('Fallback: Keeping UI intact, error:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchLiveData();
  }, []);

  const auditColumns = [
    {
      key: 'timestamp',
      label: 'TIMESTAMP',
      render: (val) => (
        <span className="font-mono text-[11px] text-[#101828] tracking-tight">
          [{val}]
        </span>
      ),
    },
    {
      key: 'actor',
      label: 'ACTOR',
      render: (_, row) => (
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-full bg-[#101828] text-[#F8FAFC] font-mono text-[9px] font-bold flex items-center justify-center">
            {row.actorInitials}
          </div>
          <span className="font-sans text-xs text-[#101828] font-medium">
            {row.actorName}
          </span>
        </div>
      ),
    },
    {
      key: 'tenant',
      label: 'TENANT NAME',
      render: (val) => <span className="text-xs text-[#101828]">{val}</span>,
    },
    {
      key: 'event',
      label: 'EVENT BADGE',
      type: 'badge',
    },
    {
      key: 'action',
      label: 'ACTION',
      align: 'right',
      render: (_, row) => (
        <button
          type="button"
          onClick={() => navigate('/super-admin/tenants')}
          className="text-xs font-mono font-medium text-[#1570EF] hover:text-[#175CD3] hover:underline cursor-pointer"
        >
          View Tenant
        </button>
      ),
    },
  ];

  const badgeMap = {
    TENANT_PROVISIONED: 'green',
    PAYROLL_RUN_APPROVED: 'green',
    PLAN_UPDATED: 'green',
    IMPERSONATION_STARTED: 'blue',
    COMPANY_SUSPENDED: 'red',
  };

  const notchStyle = {
    clipPath: 'polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%)',
  };

  return (
    <div className="space-y-6 max-w-[1380px] mx-auto select-none font-sans">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[26px] font-bold tracking-tight text-[#101828]">
              Platform Telemetry & Overview
            </h1>
            {loading && (
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#FFEFCF] border border-[#FFEFCF] text-[#175CD3] animate-pulse">
                SYNCING...
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs font-mono text-[#475467] mt-1">
            <svg className="w-3.5 h-3.5 text-[#475467]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>UTC: {clock.utc}</span>
            <span className="text-[#E4E7EC]">|</span>
            <span>PKT: {clock.pkt}</span>
          </div>
        </div>

        {/* Onboard New Company Button */}
        <button
          type="button"
          onClick={() => navigate('/super-admin/tenants', { state: { openOnboardModal: true } })}
          className="inline-flex items-center gap-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-medium px-4 py-2.5 rounded-[4px] shadow-2xs transition-all cursor-pointer"
        >
          <span className="text-sm font-bold leading-none">+</span>
          <span>Onboard New Company</span>
        </button>
      </div>

      {/* 4 Notched Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Active Tenants */}
        <div
          style={notchStyle}
          className="p-5 bg-white border border-[#E4E7EC] rounded-[2px] shadow-2xs flex flex-col justify-between h-[126px]"
        >
          <span className="text-[11px] font-mono tracking-wider uppercase text-[#475467]">
            Total Active Tenants
          </span>
          <div className="flex items-center gap-3">
            <span className="text-3xl font-bold font-mono text-[#101828] tracking-tight">
              {metrics.totalActiveTenants}
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] text-[10px] font-mono font-medium bg-[#1570EF]/10 text-[#1570EF] border border-[#1570EF]/30">
              {metrics.tenantGrowth}
            </span>
          </div>
          <span className="text-[10px] text-[#475467] font-sans">Live Database Sync</span>
        </div>

        {/* Card 2: Aggregate Headcount */}
        <div
          style={notchStyle}
          className="p-5 bg-white border border-[#E4E7EC] rounded-[2px] shadow-2xs flex flex-col justify-between h-[126px]"
        >
          <span className="text-[11px] font-mono tracking-wider uppercase text-[#475467]">
            Aggregate Platform Headcount
          </span>
          <span className="text-3xl font-bold font-mono text-[#101828] tracking-tight">
            {Number(metrics.totalHeadcount).toLocaleString()}
          </span>
          <span className="text-[11px] text-[#475467] font-sans truncate">
            Active across all organizations
          </span>
        </div>

        {/* Card 3: Monthly Run-Rate */}
        <div
          style={notchStyle}
          className="p-5 bg-white border border-[#E4E7EC] rounded-[2px] shadow-2xs flex flex-col justify-between h-[126px]"
        >
          <span className="text-[11px] font-mono tracking-wider uppercase text-[#475467]">
            Gross Monthly Invoiced Run-Rate
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-bold font-mono text-[#101828] tracking-tight">
              {metrics.grossRunRate}
            </span>
          </div>
          <span className="text-[11px] text-[#475467] font-sans">Current billing cycle</span>
        </div>

        {/* Card 4: Platform Health */}
        <div
          style={notchStyle}
          className="p-5 bg-white border border-[#E4E7EC] rounded-[2px] shadow-2xs flex flex-col justify-between h-[126px]"
        >
          <span className="text-[11px] font-mono tracking-wider uppercase text-[#475467]">
            Platform Health
          </span>
          <div className="flex items-center gap-3">
            <span className="text-3xl font-bold font-mono text-[#101828] tracking-tight">
              {metrics.platformHealth}
            </span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-[3px] text-[10px] font-mono font-medium bg-[#EE0000]/10 text-[#EE0000] border border-[#EE0000]/30 text-center leading-tight">
              {metrics.activeIncidents}
            </span>
          </div>
          <span className="text-[10px] text-[#475467] font-sans">Target SLA 99.90%</span>
        </div>
      </div>

      {/* Row of Two Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <AreaTrendChart
            title="Tenant Growth & Headcount Trend"
            xLabels={metrics.months}
            series={metrics.trendSeries}
          />
        </div>
        <div>
          <DonutChart
            title="Plan Tier Distribution"
            segments={metrics.planDistribution}
          />
        </div>
      </div>

      {/* Recent Critical Audit Activity Table */}
      <div className="space-y-3 pt-2">
        <h3 className="text-xs font-mono font-bold tracking-wider text-[#101828] uppercase">
          Recent Critical Audit Activity
        </h3>
        <DataTable
          columns={auditColumns}
          data={metrics.auditLogs}
          badgeColorMap={badgeMap}
        />
      </div>
    </div>
  );
}
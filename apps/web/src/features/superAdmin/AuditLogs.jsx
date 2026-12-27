import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function AuditLogs() {
  const [logs, setLogs] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [timeRange, setTimeRange] = useState('24H');
  const [selectedCompanyId, setSelectedCompanyId] = useState('ALL');
  const [actorQuery, setActorQuery] = useState('');
  const [selectedEventType, setSelectedEventType] = useState('ALL');

  // Pagination
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Inspector Drawer State
  const [inspectedLog, setInspectedLog] = useState(null);
  const [copied, setCopied] = useState(false);

  // Available Filter Pills from image
  const eventPillTypes = [
    { label: 'IMPERSONATION_STARTED', value: 'IMPERSONATION_STARTED', color: 'amber' },
    { label: 'TENANT_PROVISIONED', value: 'TENANT_PROVISIONED', color: 'blue' },
    { label: 'COMPANY_SUSPENDED', value: 'COMPANY_SUSPENDED', color: 'red' },
  ];

  // 1. Calculate Date Filters
  const getDateRangeParams = useCallback(() => {
    const now = new Date();
    let startDate = null;

    if (timeRange === '24H') {
      startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    } else if (timeRange === '7D') {
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    } else if (timeRange === '30D') {
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    }

    return { startDate, endDate: now.toISOString() };
  }, [timeRange]);

  // 2. Fetch Live Audit Logs from Backend Controller
  const fetchAuditLogs = useCallback(async () => {
    try {
      setLoading(true);
      const { startDate, endDate } = getDateRangeParams();

      const params = {
        page,
        limit: 15,
        companyId: selectedCompanyId !== 'ALL' ? selectedCompanyId : undefined,
        action: selectedEventType !== 'ALL' ? selectedEventType : undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      };

      const res = await apiClient
        .get('/super-admin/advanced/audit-logs', { params })
        .catch(() => apiClient.get('/super-admin/audit-logs', { params }));

      if (!res?.data) throw new Error('Access denied or data unavailable');
      const payload = res.data?.data || res.data || {};
      const list = Array.isArray(payload) ? payload : payload.logs || [];
      const pagination = payload.pagination || {};

      setLogs(list);
      setTotalPages(pagination.pages || 1);
      setTotalCount(pagination.total || list.length);

      // Default select first item for inspector drawer if open or null
      if (list.length > 0 && !inspectedLog) {
        setInspectedLog(list[0]);
      }
    } catch (err) {
      console.error('Audit logs could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [page, selectedCompanyId, selectedEventType, getDateRangeParams]);

  // Fetch Companies for Filter Dropdown
  useEffect(() => {
    apiClient
      .get('/super-admin/companies?limit=100')
      .then((res) => {
        if (!res?.data) throw new Error('Access denied or data unavailable');
        const d = res.data?.data || res.data || [];
        setCompanies(Array.isArray(d) ? d : d.companies || d.docs || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchAuditLogs();
  }, [fetchAuditLogs]);

  // Filter client-side actor search query
  const displayedLogs = useMemo(() => {
    if (!actorQuery.trim()) return logs;
    const q = actorQuery.toLowerCase();
    return logs.filter((l) => {
      const email = (l.performedBy?.email || l.actorEmail || '').toLowerCase();
      const name = ([l.performedBy?.firstName, l.performedBy?.lastName].filter(Boolean).join(' ') || l.performedBy?.name || l.actorName || '').toLowerCase();
      const id = String(l.performedBy?._id || l.performedBy || '').toLowerCase();
      return email.includes(q) || name.includes(q) || id.includes(q);
    });
  }, [logs, actorQuery]);

  // Copy raw JSON to clipboard
  const handleCopyJSON = () => {
    if (!inspectedLog) return;
    navigator.clipboard.writeText(JSON.stringify(inspectedLog, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Export CSV Helper
  const handleExportCSV = () => {
    if (!displayedLogs.length) return;
    const headers = 'ID,Timestamp,Actor,Role,TargetTenant,Action\n';
    const rows = displayedLogs
      .map((l) => {
        const ts = l.createdAt ? new Date(l.createdAt).toISOString() : '';
        const act = l.performedBy?.email || 'System';
        const role = l.performedBy?.role || 'SYSTEM';
        const ten = l.companyId?.name || 'Platform';
        const evt = l.action || 'EVENT';
        return `"${l._id}","${ts}","${act}","${role}","${ten}","${evt}"`;
      })
      .join('\n');

    const blob = new Blob([headers + rows], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-trail-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  // Export JSON Helper
  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(displayedLogs, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-trail-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-12">
      {/* Top Header Section Matching Image */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[26px] font-bold tracking-tight text-[#101828]">
              Global Platform Audit Trail
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] text-[10px] font-mono font-bold tracking-wider uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-[#1570EF] animate-pulse" />
              LIVE STREAM
            </span>
          </div>
          <p className="text-xs text-[#475467] mt-0.5">
            Searchable, immutable operational and security event ledger across all platform tenants.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={handleExportCSV}
            className="px-3.5 py-2 bg-white border border-[#E4E7EC] hover:bg-[#F8FAFC] text-[#101828] text-xs font-mono font-medium rounded flex items-center gap-2 transition-all cursor-pointer shadow-2xs"
          >
            <span>📥</span>
            <span>Export CSV</span>
          </button>
          <button
            onClick={handleExportJSON}
            className="px-3.5 py-2 bg-[#101828] hover:bg-[#101828] text-white text-xs font-mono font-medium rounded flex items-center gap-2 transition-all cursor-pointer shadow-2xs"
          >
            <span>&lt;&gt;</span>
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {/* Main Two-Column Enclave Grid (Logs Ledger on Left, Event Inspection on Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Filter Controls & Logs Table */}
        <div className={`${inspectedLog ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4 transition-all`}>
          {/* Filter Container Matching Image */}
          <div className="bg-white p-4 rounded-lg border border-[#E4E7EC] shadow-2xs space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Date Filter Dropdown */}
              <div className="relative">
                <SearchableSelect
                  value={timeRange}
                  onChange={(e) => {
                    setTimeRange(e.target.value);
                    setPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none cursor-pointer"
                >
                  <option value="24H">Last 24 Hours</option>
                  <option value="7D">Last 7 Days</option>
                  <option value="30D">Last 30 Days</option>
                  <option value="ALL">All Time</option>
                </SearchableSelect>
                <span className="absolute left-2.5 top-2.5 text-[#475467] text-xs">📅</span>
              </div>

              {/* All Tenants Dropdown */}
              <div className="relative">
                <SearchableSelect
                  value={selectedCompanyId}
                  onChange={(e) => {
                    setSelectedCompanyId(e.target.value);
                    setPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none cursor-pointer"
                >
                  <option value="ALL">All Tenants</option>
                  {companies.map((c) => (
                    <option key={c._id || c.id} value={c._id || c.id}>
                      {c.name}
                    </option>
                  ))}
                </SearchableSelect>
                <span className="absolute left-2.5 top-2.5 text-[#475467] text-xs">🏢</span>
              </div>
            </div>

            {/* Actor Search Input */}
            <div className="relative">
              <input
                type="text"
                placeholder="Search by actor email or ID..."
                value={actorQuery}
                onChange={(e) => setActorQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-2 bg-[#F8FAFC] border border-[#E4E7EC] rounded text-xs font-mono text-[#101828] outline-none focus:border-[#1570EF]"
              />
              <span className="absolute left-2.5 top-2.5 text-[#475467] text-xs">👤</span>
            </div>

            {/* Event Type Filter Pills Matching Image */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[10px] font-mono font-bold text-[#475467] uppercase tracking-wider mr-1">
                EVENT TYPES:
              </span>
              {eventPillTypes.map((pill) => {
                const isActive = selectedEventType === pill.value;
                return (
                  <button
                    key={pill.value}
                    type="button"
                    onClick={() => {
                      setSelectedEventType(isActive ? 'ALL' : pill.value);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[10.5px] font-mono border transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#101828] text-white border-[#101828] font-bold'
                        : pill.color === 'amber'
                        ? 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]'
                        : pill.color === 'blue'
                        ? 'bg-[#EFF4FF] text-[#175CD3] border-[#EFF4FF]'
                        : 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    <span>{pill.label}</span>
                  </button>
                );
              })}
              {selectedEventType !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedEventType('ALL')}
                  className="text-[10px] font-mono text-[#1570EF] underline ml-1 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Audit Logs Table */}
          <div className="bg-white rounded-lg border border-[#E4E7EC] overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E4E7EC] text-[10px] font-mono uppercase text-[#475467] tracking-wider">
                    <th className="py-3 px-4">TIMESTAMP</th>
                    <th className="py-3 px-4">ACTOR</th>
                    <th className="py-3 px-4">TARGET TENANT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2F4F7] text-xs font-sans">
                  {loading ? (
                    <tr>
                      <td colSpan="3" className="py-12 text-center font-mono text-xs text-[#475467]">
                        Syncing platform audit trail...
                      </td>
                    </tr>
                  ) : displayedLogs.length === 0 ? (
                    <tr>
                      <td colSpan="3" className="py-12 text-center font-mono text-xs text-[#475467]">
                        No audit events recorded for this criteria.
                      </td>
                    </tr>
                  ) : (
                    displayedLogs.map((log) => {
                      const isSelected = inspectedLog?._id === log._id;
                      const ts = log.createdAt
                        ? new Date(log.createdAt).toISOString().replace('T', ' ').slice(0, 19)
                        : '2026-09-08 14:23:45';

                      const actorEmail =
                        log.performedBy?.email ||
                        log.actorEmail ||
                        (typeof log.performedBy === 'string' ? log.performedBy : 'unknown');

                      const actorRole =
                        log.performedBy?.role ||
                        (actorEmail.includes('system') ? 'AUTOMATON' : 'SYSADMIN');

                      const tenantName =
                        log.companyId?.name ||
                        log.companyName ||
                        (log.companyId ? `Tenant ${String(log.companyId).slice(-4)}` : 'Platform Root');

                      const tenantInitials = tenantName.slice(0, 2).toUpperCase();

                      return (
                        <tr
                          key={log._id || log.id}
                          onClick={() => setInspectedLog(log)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#EFF4FF]/90 border-l-3 border-[#1570EF]'
                              : 'hover:bg-[#F8FAFC]/80'
                          }`}
                        >
                          {/* Timestamp */}
                          <td className="py-3.5 px-4 font-mono text-[11px] text-[#101828] whitespace-nowrap">
                            {ts}
                          </td>

                          {/* Actor */}
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-[#101828] font-mono text-[11.5px]">
                              {actorEmail}
                            </div>
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded-[2px] text-[8.5px] font-mono font-bold uppercase tracking-wider mt-0.5 ${
                                actorRole === 'SYSADMIN'
                                  ? 'bg-[#101828]/10 text-[#101828]'
                                  : actorRole === 'AUTOMATON'
                                  ? 'bg-[#175CD3]/10 text-[#175CD3]'
                                  : 'bg-[#EE0000]/10 text-[#EE0000]'
                              }`}
                            >
                              {actorRole}
                            </span>
                          </td>

                          {/* Target Tenant */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded bg-[#EFF4FF] border border-[#EFF4FF] text-[#1570EF] font-mono font-bold text-[9px] flex items-center justify-center shrink-0">
                                {tenantInitials}
                              </span>
                              <span className="font-medium text-[#101828] truncate max-w-[140px]">
                                {tenantName}
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="p-3 bg-[#F8FAFC] border-t border-[#E4E7EC] flex items-center justify-between text-xs font-mono text-[#475467]">
              <span>
                Showing {displayedLogs.length} of {totalCount} records
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 bg-white border border-[#E4E7EC] rounded hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Prev
                </button>
                <span className="font-bold text-[#101828]">
                  {page} / {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-2.5 py-1 bg-white border border-[#E4E7EC] rounded hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Live Event Inspection Card Matching Image */}
        {inspectedLog && (
          <div className="lg:col-span-5 bg-white rounded-lg border border-[#E4E7EC] shadow-xs overflow-hidden sticky top-6 animate-fade-in">
            {/* Inspector Header */}
            <div className="p-4 px-5 border-b border-[#F2F4F7] bg-[#F8FAFC] flex justify-between items-center">
              <div className="flex items-center gap-2">
                <span className="text-sm">🔍</span>
                <h2 className="text-sm font-bold text-[#101828]">Event Inspection</h2>
              </div>
              <button
                onClick={() => setInspectedLog(null)}
                className="text-xs text-[#475467] hover:text-[#101828] cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs font-mono">
              {/* Event Metadata Grid */}
              <div className="grid grid-cols-2 gap-4 pb-3 border-b border-[#F2F4F7]">
                <div>
                  <span className="text-[9.5px] uppercase text-[#475467] block font-bold">
                    EVENT ID
                  </span>
                  <span className="text-[#101828] font-semibold truncate block mt-0.5">
                    {inspectedLog._id || 'evt_01HD9X2YV...'}
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase text-[#475467] block font-bold">
                    SEVERITY
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#1570EF] font-bold mt-0.5">
                    <span>⚠</span>
                    <span>{inspectedLog.action?.includes('DELETE') ? 'Critical' : 'High'}</span>
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase text-[#475467] block font-bold">
                    SESSION ID
                  </span>
                  <span className="text-[#475467] block mt-0.5 truncate">
                    {inspectedLog._id || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[9.5px] uppercase text-[#475467] block font-bold">
                    GEO LOCATION / IP
                  </span>
                  <span className="text-[#475467] block mt-0.5 truncate">
                    {inspectedLog.ipAddress || '—'}
                  </span>
                </div>
              </div>

              {/* Raw JSON Payload Terminal View */}
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] uppercase font-bold text-[#475467]">
                    RAW PAYLOAD (JSON)
                  </span>
                  <button
                    onClick={handleCopyJSON}
                    className="text-[10.5px] text-[#1570EF] hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <span>📋</span>
                    <span>{copied ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>

                <div className="bg-[#101828] text-[#1570EF] p-4 rounded-md overflow-x-auto max-h-[380px] font-mono text-[11px] leading-relaxed border border-[#101828]">
                  <pre>{JSON.stringify(inspectedLog, null, 2)}</pre>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
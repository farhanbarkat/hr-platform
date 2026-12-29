import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useLiveRefresh } from '../../hooks/useLiveRefresh.js';

export default function ShiftInchargeDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Active Tab: 'ROSTER' | 'SWAPS'
  const [activeTab, setActiveTab] = useState('ROSTER');

  // Today's shift supervision
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterIncharge, setFilterIncharge] = useState('ALL');
  const [inchargeOptions, setInchargeOptions] = useState([]);
  const canSeeAllIncharges = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'ADMIN', 'HR', 'HR_MANAGER'].includes(String(user?.role || '').toUpperCase());

  // Shift Swap States
  const [swaps, setSwaps] = useState([]);
  const [swapsLoading, setSwapsLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [swapFilter, setSwapFilter] = useState('ALL');

  // 1. Fetch Incharge Telemetry Data
  const fetchInchargeData = async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const res = await apiClient.get('/shift-incharge/dashboard', {
        params: canSeeAllIncharges && filterIncharge !== 'ALL' ? { inchargeId: filterIncharge } : undefined,
      });
      if (res.data?.data) {
        setData(res.data.data);
        if (filterIncharge === 'ALL' && Array.isArray(res.data.data.incharges)) {
          setInchargeOptions(res.data.data.incharges);
        }
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
        'Today\'s shift list could not be loaded. Refresh the page and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  // 2. Fetch Shift Swap Requests
  const fetchSwapRequests = useCallback(async () => {
    try {
      setSwapsLoading(true);
      const res = await apiClient.get('/shift-swaps');
      setSwaps(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err) {
      console.warn('Shift swaps load notice:', err);
    } finally {
      setSwapsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInchargeData();
    fetchSwapRequests();
  }, [fetchSwapRequests, filterIncharge]);

  useLiveRefresh(() => {
    fetchInchargeData({ silent: true });
    fetchSwapRequests();
  }, { intervalMs: 15000 });

  // Manager Approval / Rejection Handler
  const handleManagerApproval = async (id, action) => {
    const comments = window.prompt(`Enter optional remarks for ${action}:`) || '';
    try {
      setActionLoadingId(id);
      await apiClient.put(`/shift-swaps/${id}/manager-approval`, { action, comments });
      fetchSwapRequests();
      fetchInchargeData();
    } catch (err) {
      alert(err.response?.data?.message || 'The swap request could not be reviewed. Refresh the page and try again.');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Peer Colleague Response (If incharge is also target colleague)
  const handlePeerResponse = async (id, action) => {
    try {
      setActionLoadingId(id);
      await apiClient.put(`/shift-swaps/${id}/peer-response`, { action });
      fetchSwapRequests();
    } catch (err) {
      alert(err.response?.data?.message || 'The swap response could not be saved. Refresh the page and try again.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const { shiftSummary, roster = [] } = data || {};
  const incharges = inchargeOptions;

  const filteredRoster = roster.filter((item) => {
    const emp = item.employee;
    const term = search.toLowerCase();
    const nameMatch = emp?.name?.toLowerCase().includes(term);
    const codeMatch = emp?.employeeCode?.toLowerCase().includes(term);
    const matchesSearch = nameMatch || codeMatch;

    const matchesStatus =
      filterStatus === 'ALL' || item.attendance?.status === filterStatus;

    return matchesSearch && matchesStatus;
  });

  const filteredSwaps = swaps.filter((s) => {
    if (swapFilter === 'ALL') return true;
    return s.status === swapFilter;
  });

  const pendingApprovalsCount = swaps.filter(
    (s) => s.status === 'PENDING_MANAGER_APPROVAL'
  ).length;

  const formatTime = (iso) => {
    if (!iso) return '--:--';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '--:--' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const getStatusBadge = (status) => {
    const badges = {
      PENDING_PEER_ACCEPTANCE: 'bg-[#FFEFCF] text-[#1570EF] border-[#FFEFCF]',
      PENDING_MANAGER_APPROVAL: 'bg-[#EFF4FF] text-[#175CD3] border-[#EFF4FF]',
      APPROVED: 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]',
      PEER_REJECTED: 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]',
      MANAGER_REJECTED: 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]',
      EXPIRED: 'bg-[#F8FAFC] text-[#475467] border-[#E4E7EC]',
    };
    return badges[status] || 'bg-white text-gray-700 border-gray-200';
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-16">
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[#E4E7EC] gap-4">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            TODAY'S SHIFTS
          </span>
          <h1 className="text-2xl font-serif font-bold tracking-tight text-[#101828] mt-0.5">
            Shift Incharge Desk
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            See who is assigned to today's shifts, who is at work now, and who the shift incharge is.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => navigate('/company-admin/departments')}
            className="px-3 py-1.5 bg-white border border-[#E4E7EC] hover:bg-[#F8FAFC] text-[#101828] text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
          >
            Assign shifts and incharges
          </button>
          <button
            onClick={() => {
              fetchInchargeData();
              fetchSwapRequests();
            }}
            className="px-3.5 py-1.5 bg-[#F8FAFC] hover:bg-[#EFF4FF] border border-[#E4E7EC] text-[#1570EF] text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Error / Notice Banner */}
      {error && (
        <div className="p-4 bg-[#F7D4D6] border border-[#F7D4D6] rounded-lg text-xs font-mono text-[#EE0000]">
          ⚠️ {error}
        </div>
      )}

      <div className="rounded-lg border border-[#E4E7EC] bg-white p-4">
        <h2 className="text-sm font-bold text-[#101828]">How to read this desk</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">Today's shift</div>
            <p className="mt-1 text-xs text-[#475467]">
              This is the working window for today, such as Morning 09:00 to 18:00. The people on that shift are the people being watched here.
            </p>
          </div>
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">Shift incharge</div>
            <p className="mt-1 text-xs text-[#475467]">
              The shift incharge is the floor manager for that shift. They watch attendance for the people assigned to them.
            </p>
          </div>
          <div>
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#1570EF]">People supervised</div>
            <p className="mt-1 text-xs text-[#475467]">
              {canSeeAllIncharges
                ? 'This is every person assigned under every shift incharge today, across all of today\'s shifts.'
                : 'This is every person assigned under you for today\'s shift.'}
            </p>
          </div>
        </div>
      </div>

      {/* 2. Real-Time Shift KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#475467] uppercase tracking-wider block">People supervised</span>
          <div className="text-xl font-bold font-mono text-[#101828] mt-1">
            {shiftSummary?.totalAssigned ?? 0}
          </div>
          <div className="text-[10px] text-[#475467] mt-0.5">
            {canSeeAllIncharges ? 'Assigned under all shift incharges today' : 'Assigned under you today'}
          </div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#1570EF] uppercase tracking-wider block">Currently at work</span>
          <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">
            {shiftSummary?.presentCount ?? 0}
          </div>
          <div className="text-[10px] text-[#1570EF] mt-0.5">Checked in and not yet checked out</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#1570EF] uppercase tracking-wider block">Late arrivals</span>
          <div className="text-xl font-bold font-mono text-[#1570EF] mt-1">
            {shiftSummary?.lateCount ?? 0}
          </div>
          <div className="text-[10px] text-[#1570EF] mt-0.5">Checked in after the grace time</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#EE0000] uppercase tracking-wider block">Not checked in</span>
          <div className="text-xl font-bold font-mono text-[#EE0000] mt-1">
            {shiftSummary?.absentCount ?? 0}
          </div>
          <div className="text-[10px] text-[#EE0000] mt-0.5">Grace time has passed, no check-in</div>
        </div>

        <div className="bg-white border border-[#E4E7EC] rounded-lg p-3.5 shadow-2xs">
          <span className="text-[9px] font-mono text-[#7928CA] uppercase tracking-wider block">On leave</span>
          <div className="text-xl font-bold font-mono text-[#7928CA] mt-1">
            {shiftSummary?.onLeaveCount ?? 0}
          </div>
          <div className="text-[10px] text-[#7928CA] mt-0.5">Approved leave for today</div>
        </div>
      </div>

      {/* 3. Navigation Tabs */}
      <div className="flex border-b border-[#E4E7EC] gap-6 text-xs font-mono font-bold">
        <button
          onClick={() => setActiveTab('ROSTER')}
          className={`pb-2.5 cursor-pointer transition-colors relative ${
            activeTab === 'ROSTER'
              ? 'text-[#1570EF] border-b-2 border-[#1570EF]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          Today's shift list ({roster.length})
        </button>

        <button
          onClick={() => setActiveTab('SWAPS')}
          className={`pb-2.5 cursor-pointer transition-colors relative flex items-center gap-1.5 ${
            activeTab === 'SWAPS'
              ? 'text-[#1570EF] border-b-2 border-[#1570EF]'
              : 'text-[#475467] hover:text-[#101828]'
          }`}
        >
          <span>Shift swap requests</span>
          {pendingApprovalsCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-[#EE0000] text-white font-mono">
              {pendingApprovalsCount}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: LIVE ROSTER VIEW */}
      {activeTab === 'ROSTER' && (
        <div className="space-y-4">
          {/* Search & Filter Ribbon */}
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-2xs">
            <div className="w-full sm:max-w-xs">
              <input
                type="text"
                placeholder="Search employee by name or code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full px-3 py-1.5 border border-[#E4E7EC] rounded text-xs focus:outline-none focus:border-[#1570EF] bg-[#F8FAFC]/40 font-sans"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              {canSeeAllIncharges && (
                <SearchableSelect
                  value={filterIncharge}
                  onChange={(e) => setFilterIncharge(e.target.value)}
                  className="px-2.5 py-1.5 border border-[#E4E7EC] rounded text-xs font-mono focus:outline-none focus:border-[#1570EF] bg-white min-w-[180px]"
                >
                  <option value="ALL">All shift incharges</option>
                  {incharges.map((incharge) => (
                    <option key={incharge._id} value={incharge._id}>{incharge.name}</option>
                  ))}
                </SearchableSelect>
              )}
              <span className="text-[10px] font-mono uppercase text-[#475467]">Today's status:</span>
              <SearchableSelect
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-2.5 py-1.5 border border-[#E4E7EC] rounded text-xs font-mono focus:outline-none focus:border-[#1570EF] bg-white"
              >
                <option value="ALL">All employees</option>
                <option value="CHECKED_IN">At work, on time</option>
                <option value="LATE">Late, still at work</option>
                <option value="CHECKED_OUT">Checked out</option>
                <option value="EXPECTED">Expected, not yet due</option>
                <option value="ABSENT">Not checked in</option>
                <option value="ON_LEAVE">On leave</option>
                <option value="WEEKLY_OFF">Weekly off</option>
              </SearchableSelect>
            </div>
          </div>

          {/* Supervision Table */}
          <div className="bg-white border border-[#E4E7EC] rounded-lg overflow-hidden shadow-2xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7EC] bg-[#F8FAFC] text-[10px] font-mono uppercase tracking-wider text-[#475467]">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Shift incharge</th>
                  <th className="py-3 px-4">Today's shift</th>
                  <th className="py-3 px-4">Check-in</th>
                  <th className="py-3 px-4">Check-out</th>
                  <th className="py-3 px-4">Grace time</th>
                  <th className="py-3 px-4 text-right">Today's status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center font-mono text-xs text-[#475467]">
                      Loading today's shift list...
                    </td>
                  </tr>
                ) : filteredRoster.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center select-none">
                      <div className="font-mono text-xs text-[#475467]">
                        No employees are assigned to a shift incharge for today.
                      </div>
                      <p className="text-[11px] text-[#667085] mt-1 max-w-md mx-auto">
                        Assign each employee a shift and a shift incharge. The shift incharge is the floor manager who watches that shift today.
                      </p>
                      <button
                        onClick={() => navigate('/company-admin/departments')}
                        className="mt-3 px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#175CD3] text-white font-mono text-xs font-bold rounded cursor-pointer transition-colors"
                      >
                        Assign shifts and incharges
                      </button>
                    </td>
                  </tr>
                ) : (
                  filteredRoster.map((item) => {
                    const emp = item.employee;
                    const shift = item.shift;
                    const att = item.attendance;

                    const statusBgMap = {
                      CHECKED_IN: 'bg-[#EFF4FF] text-[#1570EF] border-[#EFF4FF]',
                      LATE: 'bg-[#EFF4FF] text-[#1570EF] border-[#E4E7EC]',
                      CHECKED_OUT: 'bg-[#F8FAFC] text-[#475467] border-[#E4E7EC]',
                      EXPECTED: 'bg-[#EFF4FF] text-[#175CD3] border-[#EFF4FF]',
                      ABSENT: 'bg-[#F7D4D6] text-[#EE0000] border-[#F7D4D6]',
                      ON_LEAVE: 'bg-[#D8CCF1] text-[#7928CA] border-[#D8CCF1]',
                      WEEKLY_OFF: 'bg-[#F8FAFC] text-[#475467] border-[#E4E7EC]',
                    };
                    const statusLabelMap = {
                      CHECKED_IN: 'At work',
                      LATE: 'Late, at work',
                      CHECKED_OUT: 'Checked out',
                      EXPECTED: 'Expected',
                      ABSENT: 'Not checked in',
                      ON_LEAVE: 'On leave',
                      WEEKLY_OFF: 'Weekly off',
                    };

                    return (
                      <tr key={item.assignmentId} className="hover:bg-[#F8FAFC]/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-[#101828]">
                            {emp?.name || 'Employee'}
                          </div>
                          <div className="text-[10px] font-mono text-[#475467]">
                            {emp?.designation || 'Staff'} • {emp?.employeeCode || 'EMP'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-bold text-[#101828]">{item.incharge?.name || 'No shift incharge assigned'}</div>
                          <div className="text-[10px] font-mono text-[#475467]">{item.incharge?.designation || 'Floor manager not set'}</div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-bold font-mono text-[#101828]">
                            {shift?.name}
                          </div>
                          <div className="text-[10px] font-mono text-[#1570EF]">
                            {shift?.startTime} &rarr; {shift?.endTime}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 font-mono font-semibold text-[#101828]">
                          {formatTime(att?.checkInTime)}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[#475467]">
                          {formatTime(att?.checkOutTime)}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-[#475467]">
                          {shift?.gracePeriod || 15} mins
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          <span className={`inline-block px-2.5 py-0.5 text-[9.5px] font-mono rounded font-bold uppercase border ${
                            statusBgMap[att?.status] || 'bg-gray-100 text-gray-700 border-gray-200'
                          }`}>
                            {statusLabelMap[att?.status] || att?.status?.replace('_', ' ')}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SHIFT SWAP OPERATIONS */}
      {activeTab === 'SWAPS' && (
        <div className="space-y-4">
          {/* Swap Status Filter */}
          <div className="bg-white border border-[#E4E7EC] rounded-lg p-3 flex justify-between items-center shadow-2xs">
            <span className="text-xs font-serif font-bold text-[#101828]">
              Shift Exchange Requests ({filteredSwaps.length})
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase text-[#475467]">Filter Status:</span>
              <SearchableSelect
                value={swapFilter}
                onChange={(e) => setSwapFilter(e.target.value)}
                className="px-2.5 py-1 border border-[#E4E7EC] rounded text-xs font-mono focus:outline-none focus:border-[#1570EF] bg-white"
              >
                <option value="ALL">ALL REQUESTS</option>
                <option value="PENDING_MANAGER_APPROVAL">AWAITING APPROVAL</option>
                <option value="PENDING_PEER_ACCEPTANCE">AWAITING PEER</option>
                <option value="APPROVED">APPROVED</option>
                <option value="PEER_REJECTED">PEER REJECTED</option>
                <option value="MANAGER_REJECTED">MANAGER REJECTED</option>
              </SearchableSelect>
            </div>
          </div>

          {swapsLoading ? (
            <div className="p-8 bg-white border border-[#E4E7EC] rounded-lg text-center text-xs font-mono text-[#475467]">
              Loading shift swap requests...
            </div>
          ) : filteredSwaps.length === 0 ? (
            <div className="p-8 bg-white border border-[#E4E7EC] rounded-lg text-center text-xs font-mono text-[#475467]">
              No shift swap requests match this filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredSwaps.map((item) => {
                const reqEmp = item.requesterId;
                const targetEmp = item.targetEmployeeId;
                const reqShift = item.requesterShiftAssignmentId?.shiftTemplateId;
                const targetShift = item.targetShiftAssignmentId?.shiftTemplateId;

                const isPeerTarget = targetEmp?._id === user?.employeeId || targetEmp?.email === user?.email;
                const isManager = ['SUPER_ADMIN', 'COMPANY_ADMIN', 'ADMIN', 'HR', 'MANAGER'].includes(user?.role);

                return (
                  <div
                    key={item._id}
                    className="p-4 bg-white border border-[#E4E7EC] rounded-lg shadow-2xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4"
                  >
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#101828]">
                          {reqEmp?.firstName} {reqEmp?.lastName}{' '}
                          <span className="font-normal font-mono text-[10px] text-[#475467]">
                            ({reqShift?.name || 'Shift'} {reqShift?.startTime}-{reqShift?.endTime})
                          </span>
                        </span>
                        <span className="text-[10px] font-mono text-[#1570EF] font-bold">⇄</span>
                        <span className="text-xs font-bold text-[#101828]">
                          {targetEmp?.firstName} {targetEmp?.lastName}{' '}
                          <span className="font-normal font-mono text-[10px] text-[#475467]">
                            ({targetShift?.name || 'Shift'} {targetShift?.startTime}-{targetShift?.endTime})
                          </span>
                        </span>
                        <span
                          className={`text-[9.5px] font-mono px-2 py-0.5 rounded border uppercase font-semibold ${getStatusBadge(
                            item.status
                          )}`}
                        >
                          {item.status.replace(/_/g, ' ')}
                        </span>
                      </div>

                      <div className="text-[11px] text-[#475467] flex flex-wrap gap-x-4">
                        <span>Swap Date: <strong className="text-[#101828] font-mono">{new Date(item.swapDate).toLocaleDateString()}</strong></span>
                        {item.reason && <span>Reason: <em className="text-[#101828]">"{item.reason}"</em></span>}
                        {item.managerComments && <span>Manager Note: <em className="text-[#1570EF]">"{item.managerComments}"</em></span>}
                      </div>
                    </div>

                    {/* Action Execution Controls */}
                    <div className="flex items-center gap-2 shrink-0">
                      {/* 1. Colleague Peer Action */}
                      {isPeerTarget && item.status === 'PENDING_PEER_ACCEPTANCE' && (
                        <>
                          <button
                            onClick={() => handlePeerResponse(item._id, 'ACCEPT')}
                            disabled={actionLoadingId === item._id}
                            className="px-3 py-1 bg-[#1570EF] hover:bg-[#1570EF] text-white text-[11px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
                          >
                            Accept Peer Swap
                          </button>
                          <button
                            onClick={() => handlePeerResponse(item._id, 'REJECT')}
                            disabled={actionLoadingId === item._id}
                            className="px-3 py-1 bg-[#EE0000] hover:bg-[#C50000] text-white text-[11px] font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
                          >
                            Decline
                          </button>
                        </>
                      )}

                      {/* 2. Manager / Shift Incharge Final Authorization Action */}
                      {isManager && item.status === 'PENDING_MANAGER_APPROVAL' && (
                        <>
                          <button
                            onClick={() => handleManagerApproval(item._id, 'APPROVE')}
                            disabled={actionLoadingId === item._id}
                            className="px-3.5 py-1.5 bg-[#1570EF] hover:bg-[#1570EF] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-xs"
                          >
                            ✓ Authorize Shift Swap
                          </button>
                          <button
                            onClick={() => handleManagerApproval(item._id, 'REJECT')}
                            disabled={actionLoadingId === item._id}
                            className="px-3.5 py-1.5 bg-[#EE0000] hover:bg-[#C50000] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-xs"
                          >
                            ✕ Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

    </div>
  );
}
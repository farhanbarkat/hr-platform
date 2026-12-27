import React, { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

export default function CompanyHelpdeskDesk() {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [ticketDetail, setTicketDetail] = useState(null);
  const [comments, setComments] = useState([]);
  const [agents, setAgents] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  
  // Action states
  const [commentText, setCommentText] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [updating, setUpdating] = useState(false);

  // 1. Fetch Triage Queue (HR / Admin view)
  const fetchTriageQueue = useCallback(async () => {
    try {
      setLoading(true);
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (priorityFilter) params.priority = priorityFilter;

      const res = await apiClient.get('/helpdesk/tickets', { params: { ...params, limit: 100 } });
      const payload = res.data?.data || res.data;
      const list = Array.isArray(payload) ? payload : payload.tickets || [];
      
      setTickets(list);
      if (list.length > 0 && !selectedTicketId) {
        setSelectedTicketId(list[0]._id);
      }
    } catch (err) {
      console.error('Triage queue could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, selectedTicketId]);

  useEffect(() => {
    fetchTriageQueue();
  }, [fetchTriageQueue]);

  useEffect(() => {
    apiClient.get('/helpdesk/agents')
      .then((res) => {
        const payload = res.data?.data || res.data;
        setAgents(Array.isArray(payload) ? payload : []);
      })
      .catch((err) => console.error('Helpdesk agents could not be loaded. Refresh the page and try again.', err));
  }, []);

  // 2. Fetch Ticket Details & Thread Comments
  const fetchTicketDetails = useCallback(async (id) => {
    if (!id) return;
    try {
      setLoadingDetail(true);
      const res = await apiClient.get(`/helpdesk/${id}`);
      const data = res.data?.data || res.data;
      setTicketDetail(data.ticket);
      setComments(data.comments || []);
    } catch (err) {
      console.error('Ticket details could not be loaded. Refresh the page and try again.', err);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedTicketId) {
      fetchTicketDetails(selectedTicketId);
    }
  }, [selectedTicketId, fetchTicketDetails]);

  // 3. Update Ticket Triage (Status, Priority)
  const handleUpdateStatus = async (newStatus) => {
    if (!selectedTicketId) return;
    try {
      setUpdating(true);
      await apiClient.patch(`/helpdesk/tickets/${selectedTicketId}/status`, { status: newStatus });
      fetchTicketDetails(selectedTicketId);
      fetchTriageQueue();
    } catch (err) {
      alert(err.response?.data?.message || 'Ticket status could not be updated. Check the details and try again.');
    } finally {
      setUpdating(false);
    }
  };

  const handleAssign = async (assignedTo) => {
    if (!selectedTicketId) return;
    try {
      setUpdating(true);
      await apiClient.patch(`/helpdesk/tickets/${selectedTicketId}/assign`, { assignedTo: assignedTo || null });
      await fetchTicketDetails(selectedTicketId);
      await fetchTriageQueue();
    } catch (err) {
      alert(err.response?.data?.message || 'The ticket could not be assigned. Choose an agent and try again.');
    } finally {
      setUpdating(false);
    }
  };

  // 4. Add Comment / Internal Note
  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || !selectedTicketId) return;

    try {
      setUpdating(true);
      await apiClient.post(`/helpdesk/tickets/${selectedTicketId}/comments`, {
        body: commentText.trim(),
        isInternalNote: isInternal,
      });
      setCommentText('');
      setIsInternal(false);
      fetchTicketDetails(selectedTicketId);
    } catch (err) {
      alert(err.response?.data?.message || 'The comment could not be posted. Write a message and try again.');
    } finally {
      setUpdating(false);
    }
  };

  const badgeStyles = {
    OPEN: 'bg-[#EE0000]/15 text-[#EE0000] border-[#EE0000]/30',
    IN_PROGRESS: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
    WAITING_ON_USER: 'bg-[#1570EF]/15 text-[#1570EF] border-[#1570EF]/30',
    RESOLVED: 'bg-[#1570EF]/15 text-[#1570EF] border-[#1570EF]/30',
    CLOSED: 'bg-[#475467]/15 text-[#475467] border-[#475467]/30',
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-12">
      {/* Header Bar */}
      <div className="flex justify-between items-center pb-4 border-b border-[#E4E7EC]">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            HR GOVERNANCE // HELPDESK & TRIAGE
          </span>
          <h1 className="text-2xl font-serif font-bold text-[#101828] mt-0.5">
            Helpdesk & Escalation Triage
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Manage employee queries, resolve grievances, assign priorities, and maintain internal audit notes.
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-3 bg-white p-3.5 rounded border border-[#E4E7EC]">
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="text-[#475467]">STATUS:</span>
          {['', 'OPEN', 'IN_PROGRESS', 'WAITING_ON_USER', 'RESOLVED', 'CLOSED'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded cursor-pointer ${
                statusFilter === st ? 'bg-[#101828] text-white font-bold' : 'bg-[#F8FAFC] text-[#475467]'
              }`}
            >
              {st || 'ALL'}
            </button>
          ))}
        </div>
      </div>

      {/* Two-Pane Triage Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Tickets Queue */}
        <div className="lg:col-span-5 bg-white rounded-lg border border-[#E4E7EC] overflow-hidden shadow-2xs">
          <div className="p-3 bg-[#F8FAFC] border-b border-[#E4E7EC] font-mono text-xs font-bold text-[#475467]">
            TRIAGE QUEUE ({tickets.length})
          </div>
          <div className="divide-y divide-[#F2F4F7] max-h-[600px] overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center font-mono text-xs text-[#475467]">Loading triage queue...</div>
            ) : tickets.length === 0 ? (
              <div className="p-8 text-center font-mono text-xs text-[#475467]">No tickets found in queue.</div>
            ) : (
              tickets.map((t) => (
                <div
                  key={t._id}
                  onClick={() => setSelectedTicketId(t._id)}
                  className={`p-4 cursor-pointer transition-colors ${
                    selectedTicketId === t._id ? 'bg-[#EFF4FF] border-l-4 border-[#1570EF]' : 'hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex justify-between items-center text-[10px] font-mono text-[#475467] mb-1">
                    <span>{t.ticketNumber}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase border ${badgeStyles[t.status] || badgeStyles.OPEN}`}>
                      {t.status}
                    </span>
                  </div>
                  <h4 className="font-bold text-xs text-[#101828]">{t.title}</h4>
                  <div className="flex justify-between items-center text-[10px] font-mono text-[#475467] mt-2">
                    <span>Category: {t.category}</span>
                    <span className="font-bold text-[#101828]">{t.priority}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Column: Ticket Inspector & Thread */}
        <div className="lg:col-span-7 bg-white rounded-lg border border-[#E4E7EC] overflow-hidden shadow-2xs flex flex-col h-[650px]">
          {loadingDetail ? (
            <div className="flex-1 flex items-center justify-center font-mono text-xs text-[#475467]">
              Loading ticket details...
            </div>
          ) : ticketDetail ? (
            <>
              {/* Ticket Meta Header */}
              <div className="p-4 bg-[#F8FAFC] border-b border-[#E4E7EC]">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-[#1570EF]">{ticketDetail.ticketNumber}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${badgeStyles[ticketDetail.status]}`}>
                      {ticketDetail.status}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono text-xs">
                    <SearchableSelect
                      disabled={updating}
                      value={ticketDetail.assignedTo?._id || ''}
                      onChange={(e) => handleAssign(e.target.value)}
                      className="max-w-[150px] px-2 py-1 bg-white border border-[#E4E7EC] rounded text-[10px]"
                      aria-label="Assign ticket"
                    >
                      <option value="">Unassigned</option>
                      {agents.map((agent) => (
                        <option key={agent._id} value={agent._id}>
                          {agent.firstName || agent.email} {agent.lastName || ''}
                        </option>
                      ))}
                    </SearchableSelect>
                    <span className="text-[#475467]">Action:</span>
                    <button
                      disabled={updating}
                      onClick={() => handleUpdateStatus('IN_PROGRESS')}
                      className="px-2 py-1 bg-[#F5A623]/10 text-[#F5A623] border border-[#F5A623]/30 rounded text-[10px] font-bold cursor-pointer"
                    >
                      In Progress
                    </button>
                    <button
                      disabled={updating}
                      onClick={() => handleUpdateStatus('RESOLVED')}
                      className="px-2 py-1 bg-[#1570EF]/10 text-[#1570EF] border border-[#1570EF]/30 rounded text-[10px] font-bold cursor-pointer"
                    >
                      Resolve
                    </button>
                  </div>
                </div>
                <h3 className="font-bold text-sm text-[#101828] mt-2">{ticketDetail.title}</h3>
                <p className="text-xs text-[#475467] mt-1">{ticketDetail.description}</p>
              </div>

              {/* Comments Thread */}
              <div className="flex-1 p-4 overflow-y-auto space-y-3 bg-[#F8FAFC]/30">
                <div className="text-center font-mono text-[10px] text-[#475467] my-2">--- Discussion & Audit Trail ---</div>
                {comments.length === 0 ? (
                  <div className="text-center font-mono text-xs text-[#475467] py-6">No comments or notes yet.</div>
                ) : (
                  comments.map((c) => (
                    <div
                      key={c._id}
                      className={`p-3 rounded text-xs border ${
                        c.isInternalNote ? 'bg-[#EFF4FF] border-[#EFF4FF]' : 'bg-white border-[#E4E7EC]'
                      }`}
                    >
                      <div className="flex justify-between items-center text-[10px] font-mono text-[#475467] mb-1">
                        <span className="font-bold text-[#101828]">{c.authorId?.email || 'Staff'}</span>
                        {c.isInternalNote && (
                          <span className="px-1 bg-[#1570EF] text-white rounded text-[9px]">Internal Note</span>
                        )}
                      </div>
                      <p className="text-[#101828]">{c.body}</p>
                    </div>
                  ))
                )}
              </div>

              {/* Comment Box */}
              <form onSubmit={handleAddComment} className="p-3 border-t border-[#E4E7EC] bg-white space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <label className="flex items-center gap-1.5 cursor-pointer text-[#475467]">
                    <input
                      type="checkbox"
                      checked={isInternal}
                      onChange={(e) => setIsInternal(e.target.checked)}
                      className="accent-[#1570EF]"
                    />
                    <span>Mark as Internal Note (Hidden from employee)</span>
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Type a response or resolution note..."
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs font-mono bg-[#F8FAFC] border border-[#E4E7EC] rounded outline-none focus:border-[#1570EF]"
                  />
                  <button
                    type="submit"
                    disabled={updating || !commentText.trim()}
                    className="px-4 py-2 bg-[#101828] hover:bg-[#101828] text-white text-xs font-mono rounded cursor-pointer disabled:opacity-50"
                  >
                    Reply
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center font-mono text-xs text-[#475467]">
              Select a ticket from the queue to triage.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
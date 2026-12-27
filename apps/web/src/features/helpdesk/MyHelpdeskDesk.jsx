import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const CATEGORIES = [
  { value: 'PAYROLL', label: 'Payroll' },
  { value: 'ATTENDANCE', label: 'Attendance' },
  { value: 'LEAVE', label: 'Leave' },
  { value: 'BENEFITS', label: 'Benefits' },
  { value: 'GENERAL_HR', label: 'HR complaint or request' },
  { value: 'IT_SUPPORT', label: 'IT support' },
];

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];

const badgeStyles = {
  OPEN: 'bg-[#EE0000]/15 text-[#EE0000] border-[#EE0000]/30',
  IN_PROGRESS: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
  WAITING_ON_USER: 'bg-[#1570EF]/15 text-[#1570EF] border-[#1570EF]/30',
  RESOLVED: 'bg-[#1570EF]/15 text-[#1570EF] border-[#1570EF]/30',
  CLOSED: 'bg-[#475467]/15 text-[#475467] border-[#475467]/30',
};

const emptyForm = {
  title: '',
  category: 'GENERAL_HR',
  priority: 'MEDIUM',
  description: '',
};

const categoryLabel = (value) => CATEGORIES.find((item) => item.value === value)?.label || value;

export default function MyHelpdeskDesk() {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [ticketDetail, setTicketDetail] = useState(null);
  const [comments, setComments] = useState([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [commentText, setCommentText] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const fetchMyTickets = useCallback(async (preferId) => {
    try {
      setLoading(true);
      const res = await apiClient.get('/helpdesk/my-tickets');
      const payload = res.data?.data || res.data;
      const list = Array.isArray(payload) ? payload : payload?.tickets || [];
      setTickets(list);
      setSelectedTicketId((current) => {
        if (preferId && list.some((ticket) => ticket._id === preferId)) return preferId;
        if (current && list.some((ticket) => ticket._id === current)) return current;
        return list[0]?._id || null;
      });
    } catch (err) {
      setFeedback({ ok: false, text: err.response?.data?.message || 'Your tickets could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchTicketDetails = useCallback(async (id) => {
    if (!id) {
      setTicketDetail(null);
      setComments([]);
      return;
    }
    try {
      setLoadingDetail(true);
      const res = await apiClient.get(`/helpdesk/${id}`);
      const data = res.data?.data || res.data;
      setTicketDetail(data.ticket || null);
      setComments(data.comments || []);
    } catch (err) {
      setFeedback({ ok: false, text: err.response?.data?.message || 'This ticket could not be opened. Refresh the page and try again.' });
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    fetchMyTickets();
  }, [fetchMyTickets]);

  useEffect(() => {
    fetchTicketDetails(selectedTicketId);
  }, [fetchTicketDetails, selectedTicketId]);

  const handleRaise = async (event) => {
    event.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      setFeedback({ ok: false, text: 'Title and details are required.' });
      return;
    }
    try {
      setSaving(true);
      setFeedback(null);
      const res = await apiClient.post('/helpdesk/raise', {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        priority: form.priority,
      });
      const created = res.data?.data || res.data;
      setForm(emptyForm);
      setFormOpen(false);
      setFeedback({ ok: true, text: `Ticket ${created?.ticketNumber || ''} submitted. HR or Help Desk will review it.` });
      await fetchMyTickets(created?._id);
    } catch (err) {
      setFeedback({ ok: false, text: err.response?.data?.message || 'This ticket could not be submitted. Check the details and try again.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReply = async (event) => {
    event.preventDefault();
    if (!selectedTicketId || !commentText.trim()) return;
    try {
      setSaving(true);
      await apiClient.post(`/helpdesk/${selectedTicketId}/comments`, { body: commentText.trim() });
      setCommentText('');
      await fetchTicketDetails(selectedTicketId);
    } catch (err) {
      setFeedback({ ok: false, text: err.response?.data?.message || 'Your reply could not be sent. Write a message and try again.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto font-sans text-[#101828] pb-12">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-4 border-b border-[#E4E7EC]">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            My workplace // helpdesk
          </span>
          <h1 className="text-2xl font-serif font-bold text-[#101828] mt-0.5">My Helpdesk</h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Raise a ticket or complaint, then follow the reply from HR or Help Desk.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFormOpen((open) => !open)}
          className="px-4 py-2 bg-[#1570EF] text-white text-xs font-mono font-bold rounded"
        >
          {formOpen ? 'Close form' : '+ Raise ticket'}
        </button>
      </div>

      {feedback && (
        <div className={`p-3 rounded text-xs border ${feedback.ok ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'}`}>
          {feedback.text}
        </div>
      )}

      {formOpen && (
        <form onSubmit={handleRaise} className="bg-white border border-[#E4E7EC] rounded-lg p-5 space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-mono text-[#475467]">
              Title
              <input
                value={form.title}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                maxLength={200}
                className="mt-1 w-full border border-[#E4E7EC] rounded px-3 py-2 text-xs text-[#101828]"
                placeholder="Short summary of the request or complaint"
              />
            </label>
            <label className="text-xs font-mono text-[#475467]">
              Category
              <SearchableSelect
                value={form.category}
                onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                className="mt-1 w-full border border-[#E4E7EC] rounded px-3 py-2 text-xs text-[#101828] bg-white"
              >
                {CATEGORIES.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </SearchableSelect>
            </label>
            <label className="text-xs font-mono text-[#475467]">
              Priority
              <SearchableSelect
                value={form.priority}
                onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value }))}
                className="mt-1 w-full border border-[#E4E7EC] rounded px-3 py-2 text-xs text-[#101828] bg-white"
              >
                {PRIORITIES.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </SearchableSelect>
            </label>
          </div>
          <label className="block text-xs font-mono text-[#475467]">
            Details
            <textarea
              value={form.description}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              rows={4}
              className="mt-1 w-full border border-[#E4E7EC] rounded px-3 py-2 text-xs text-[#101828]"
              placeholder="Explain what happened and what help you need."
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-[#101828] text-white text-xs font-mono rounded disabled:opacity-50"
          >
            Submit ticket
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white rounded-lg border border-[#E4E7EC] overflow-hidden">
          <div className="p-3 bg-[#F8FAFC] border-b border-[#E4E7EC] font-mono text-xs font-bold text-[#475467]">
            MY TICKETS ({tickets.length})
          </div>
          <div className="divide-y divide-[#F2F4F7] max-h-[600px] overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-[#475467]">Loading your tickets...</div>
            ) : tickets.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#475467]">No tickets yet. Raise one when you need help.</div>
            ) : (
              tickets.map((ticket) => (
                <button
                  key={ticket._id}
                  type="button"
                  onClick={() => setSelectedTicketId(ticket._id)}
                  className={`w-full text-left p-4 ${selectedTicketId === ticket._id ? 'bg-[#EFF4FF] border-l-4 border-[#1570EF]' : 'hover:bg-[#F8FAFC]'}`}
                >
                  <div className="flex justify-between items-center text-[10px] font-mono text-[#475467] mb-1">
                    <span>{ticket.ticketNumber}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border ${badgeStyles[ticket.status] || badgeStyles.OPEN}`}>
                      {ticket.status}
                    </span>
                  </div>
                  <h4 className="font-bold text-xs text-[#101828]">{ticket.title}</h4>
                  <div className="flex justify-between items-center text-[10px] font-mono text-[#475467] mt-2">
                    <span>{categoryLabel(ticket.category)}</span>
                    <span className="font-bold text-[#101828]">{ticket.priority}</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-lg border border-[#E4E7EC] overflow-hidden flex flex-col min-h-[520px]">
          {loadingDetail ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[#475467]">Loading ticket...</div>
          ) : ticketDetail ? (
            <>
              <div className="p-4 bg-[#F8FAFC] border-b border-[#E4E7EC]">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-[#1570EF]">{ticketDetail.ticketNumber}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${badgeStyles[ticketDetail.status] || badgeStyles.OPEN}`}>
                    {ticketDetail.status}
                  </span>
                </div>
                <h3 className="font-bold text-sm text-[#101828] mt-2">{ticketDetail.title}</h3>
                <p className="text-xs text-[#475467] mt-1 whitespace-pre-wrap">{ticketDetail.description}</p>
                {ticketDetail.resolutionNotes && (
                  <p className="text-xs text-[#101828] mt-2">Resolution: {ticketDetail.resolutionNotes}</p>
                )}
              </div>
              <div className="flex-1 p-4 overflow-y-auto space-y-3">
                {comments.length === 0 ? (
                  <div className="text-center text-xs text-[#475467] py-6">No replies yet.</div>
                ) : (
                  comments.map((comment) => (
                    <div key={comment._id} className="p-3 rounded text-xs border bg-white border-[#E4E7EC]">
                      <div className="text-[10px] font-mono text-[#475467] mb-1">
                        {comment.authorId?.firstName || comment.authorId?.email || 'Support'}
                      </div>
                      <p className="text-[#101828]">{comment.body}</p>
                    </div>
                  ))
                )}
              </div>
              {ticketDetail.status !== 'CLOSED' && (
                <form onSubmit={handleReply} className="p-3 border-t border-[#E4E7EC] flex gap-2">
                  <input
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    placeholder="Add more details or reply..."
                    className="flex-1 px-3 py-2 text-xs bg-[#F8FAFC] border border-[#E4E7EC] rounded"
                  />
                  <button
                    type="submit"
                    disabled={saving || !commentText.trim()}
                    className="px-4 py-2 bg-[#101828] text-white text-xs font-mono rounded disabled:opacity-50"
                  >
                    Reply
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-[#475467]">
              Select a ticket to see its status and replies.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

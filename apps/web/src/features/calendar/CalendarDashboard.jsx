import { useState, useEffect } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import EventFormModal from './EventFormModal.jsx';
import EventLinkControls, { EventModeBadge } from './EventLinkControls.jsx';
import { calendarDateIso } from '../../lib/localDate.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function CalendarDashboard() {
  const { hasPermission } = useAuth();
  const canManageCalendar = hasPermission('calendar.manage');
  const [events, setEvents] = useState([]);
  const [timezone, setTimezone] = useState('UTC');
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [editingEvent, setEditingEvent] = useState(null);
  const [formSaving, setFormSaving] = useState(false);

  const fetchEvents = async () => {
    try {
      setLoading(true);
      const res = await apiClient.get('/calendar');
      setEvents(res.data?.data?.events || []);
      setTimezone(res.data?.data?.timezone || 'UTC');
    } catch {
      setFeedback({ type: 'error', text: 'Calendar events could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => fetchEvents(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const handleSaveEvent = async (eventForm) => {
    try {
      setFormSaving(true);
      const payload = { ...eventForm, startDate: calendarDateIso(eventForm.startDate), endDate: calendarDateIso(eventForm.endDate) };
      if (editingEvent) await apiClient.put(`/calendar/${editingEvent._id}`, payload);
      else await apiClient.post('/calendar', payload);
      setFeedback({ type: 'success', text: 'The event was added to the calendar.' });
      setIsModalOpen(false);
      setEditingEvent(null);
      fetchEvents();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Event could not be saved. Check the details and try again.' });
    } finally {
      setFormSaving(false);
    }
  };

  const handleDeleteEvent = async (id) => {
    if (!window.confirm('Are you sure you want to delete this event?')) return;
    try {
      await apiClient.delete(`/calendar/${id}`);
      setFeedback({ type: 'success', text: 'The event was removed from the calendar.' });
      fetchEvents();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Event could not be deleted. Refresh the page and try again.' });
    }
  };

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      {/* Header */}
      <div className="flex justify-between items-center pb-4 border-b border-[#E4E7EC]">
        <div>
          <span className="text-[10px] font-mono tracking-widest text-[#475467] uppercase font-semibold">
            WORKSPACE // COMPANY CALENDAR & HOLIDAYS
          </span>
          <h1 className="text-2xl font-serif font-bold text-[#101828] mt-0.5">
            Schedules & Events
          </h1>
          <p className="text-xs text-[#475467] mt-0.5">
            Timezone: <span className="font-mono font-bold text-[#1570EF]">{timezone}</span>
          </p>
        </div>

        {canManageCalendar && (
        <button
          onClick={() => { setEditingEvent(null); setIsModalOpen(true); }}
          className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-2xs"
        >
          + Add Event / Holiday
        </button>
        )}
      </div>

      {feedback.text && (
        <div className={`p-3 rounded text-xs font-mono border ${
          feedback.type === 'success' ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          {feedback.text}
        </div>
      )}

      {/* Events List Grid */}
      <div className="bg-white border border-[#E4E7EC] rounded-lg p-5 shadow-2xs space-y-4">
        <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-[#475467]">
          UPCOMING EVENTS & HOLIDAYS ({events.length})
        </h3>

        {loading ? (
          <div className="py-12 text-center text-xs font-mono text-[#475467]">
            Loading calendar events...
          </div>
        ) : events.length === 0 ? (
          <div className="py-12 text-center text-xs font-mono text-[#475467]">
            No calendar events scheduled.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {events.map((ev) => (
              <div key={ev._id} onClick={() => { if (canManageCalendar) { setEditingEvent(ev); setIsModalOpen(true); } }} className="p-4 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] space-y-2 flex flex-col justify-between cursor-pointer">
                <div>
                  <div className="flex justify-between items-start">
                    <span className="font-bold text-sm text-[#101828]">{ev.title}</span>
                    <div className="flex items-center gap-1"><span className="text-[9px] font-mono px-2 py-0.5 rounded bg-[#EFF4FF] text-[#1570EF] border border-[#E4E7EC] font-bold">{ev.type}</span><EventModeBadge event={ev} /></div>
                  </div>
                  {ev.description && (
                    <p className="text-xs text-[#475467] mt-1">{ev.description}</p>
                  )}
                  <div className="text-[10px] font-mono text-[#475467] mt-3 space-y-0.5">
                    <div><b>From:</b> {new Date(ev.startDate).toLocaleString()}</div>
                    <div><b>To:</b> {new Date(ev.endDate).toLocaleString()}</div>
                  </div>
                </div>
                <EventLinkControls event={ev} />

                <div className="pt-3 border-t border-[#E4E7EC]/60 flex justify-end">
                  <button
                    onClick={(event) => { event.stopPropagation(); handleDeleteEvent(ev._id); }}
                    className="text-xs font-mono text-[#EE0000] hover:underline cursor-pointer"
                  >
                    Delete Event
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <EventFormModal isOpen={isModalOpen} event={editingEvent} loading={formSaving} onClose={() => { setIsModalOpen(false); setEditingEvent(null); }} onSubmit={handleSaveEvent} />
    </div>
  );
}
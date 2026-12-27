import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import EventFormModal from './EventFormModal.jsx';
import EventLinkControls, { EventModeBadge } from './EventLinkControls.jsx';
import { calendarDateIso } from '../../lib/localDate.js';
import { useAuth } from '../../context/AuthContext.jsx';

const EVENT_STYLES = {
  HOLIDAY: 'border-l-4 border-emerald-600 bg-emerald-50 text-emerald-900',
  MEETING: 'border-l-4 border-[#1570EF] bg-[#EFF4FF] text-[#1570EF]',
  TRAINING: 'border-l-4 border-sky-600 bg-sky-50 text-sky-900',
  DEADLINE: 'border-l-4 border-rose-600 bg-rose-50 text-rose-900',
  OTHER: 'border-l-4 border-slate-500 bg-slate-50 text-slate-800',
};

const pad = (value) => String(value).padStart(2, '0');
const timezoneDateKey = (date, timezone) => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date).reduce((result, part) => {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }
};

const startOfWeek = (date) => {
  const result = new Date(date);
  result.setDate(result.getDate() - result.getDay());
  result.setHours(0, 0, 0, 0);
  return result;
};

export default function CalendarDashboard() {
  const { hasPermission } = useAuth();
  const canManageCalendar = hasPermission('calendar.manage');
  const [events, setEvents] = useState([]);
  const [timezone, setTimezone] = useState('UTC');
  const [view, setView] = useState('month');
  const [period, setPeriod] = useState(() => new Date());
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Event Creation Form State
  const [editingEvent, setEditingEvent] = useState(null);
  const [formSaving, setFormSaving] = useState(false);

  const range = useMemo(() => {
    if (view === 'week') {
      const start = startOfWeek(period);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      return { start, end };
    }
    const start = new Date(period.getFullYear(), period.getMonth(), 1);
    const end = new Date(period.getFullYear(), period.getMonth() + 1, 1);
    return { start, end };
  }, [period, view]);

  const fetchEvents = useCallback(async () => {
    try {
      setLoading(true);
      const response = await apiClient.get('/calendar', {
        params: { start: range.start.toISOString(), end: range.end.toISOString() },
      });
      const payload = response.data?.data || response.data || {};
      setEvents(Array.isArray(payload.events) ? payload.events : (Array.isArray(payload) ? payload : []));
      setTimezone(payload.timezone || 'UTC');
      setFeedback({ type: '', text: '' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Calendar events could not be loaded. Refresh the page and try again.' });
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    const timer = window.setTimeout(() => fetchEvents(), 0);
    return () => window.clearTimeout(timer);
  }, [fetchEvents]);

  const visibleDays = useMemo(() => {
    const days = [];
    const first = view === 'week' ? range.start : new Date(period.getFullYear(), period.getMonth(), 1);
    const count = view === 'week' ? 7 : 42;
    const gridStart = view === 'week' ? first : startOfWeek(first);

    for (let index = 0; index < count; index += 1) {
      const day = new Date(gridStart);
      day.setDate(gridStart.getDate() + index);
      days.push(day);
    }
    return days;
  }, [period, range.start, view]);

  const eventsByDay = useMemo(() => {
    const grouped = new Map();
    visibleDays.forEach((day) => grouped.set(timezoneDateKey(day, timezone), []));
    events.forEach((event) => {
      if (!event.startDate || !event.endDate) return;
      const eventStartKey = timezoneDateKey(new Date(event.startDate), timezone);
      const eventEndKey = timezoneDateKey(new Date(event.endDate), timezone);
      visibleDays.forEach((day) => {
        const dayKey = timezoneDateKey(day, timezone);
        if (eventStartKey <= dayKey && eventEndKey >= dayKey) {
          grouped.get(dayKey)?.push(event);
        }
      });
    });
    return grouped;
  }, [events, timezone, visibleDays]);

  const movePeriod = (amount) => {
    setPeriod((current) => {
      const next = new Date(current);
      if (view === 'week') next.setDate(next.getDate() + amount * 7);
      else next.setMonth(next.getMonth() + amount);
      return next;
    });
  };

  const handleSaveEvent = async (eventForm) => {
    try {
      setFormSaving(true);
      const payload = {
        ...eventForm,
        startDate: calendarDateIso(eventForm.startDate),
        endDate: calendarDateIso(eventForm.endDate),
      };
      if (editingEvent) await apiClient.put(`/calendar/${editingEvent._id}`, payload);
      else await apiClient.post('/calendar', payload);
      setFeedback({ type: 'success', text: editingEvent ? 'Calendar event updated.' : 'Calendar event saved. Staff can see it on the company calendar.' });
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

  const formatEventTime = (event) => {
    if (event.isAllDay) return 'All day';
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: timezone,
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date(event.startDate));
    } catch {
      return '';
    }
  };

  const periodLabel = view === 'week'
    ? `${range.start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${range.end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : period.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto select-none font-sans text-[#101828] pb-24">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between pb-4 border-b border-[#E4E7EC]">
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

        <div className="flex items-center gap-3">
          <div className="flex items-center bg-[#F8FAFC] p-1 rounded border border-[#E4E7EC]">
            <button
              type="button"
              onClick={() => setView('month')}
              className={`px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
                view === 'month' ? 'bg-[#1570EF] text-white shadow-xs' : 'text-[#475467] hover:text-[#101828]'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setView('week')}
              className={`px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
                view === 'week' ? 'bg-[#1570EF] text-white shadow-xs' : 'text-[#475467] hover:text-[#101828]'
              }`}
            >
              Week
            </button>
          </div>

          {canManageCalendar && (
          <button
            onClick={() => { setEditingEvent(null); setIsModalOpen(true); }}
            className="px-4 py-2 bg-[#1570EF] hover:bg-[#175CD3] text-white text-xs font-mono font-bold rounded cursor-pointer transition-colors shadow-xs flex items-center gap-1.5"
          >
            <span>+ Add Event</span>
          </button>
          )}
        </div>
      </div>

      {feedback.text && (
        <div className={`p-3 rounded-md text-xs font-mono border flex items-center justify-between ${
          feedback.type === 'success' ? 'bg-[#EFF4FF] border-[#EFF4FF] text-[#1570EF]' : 'bg-[#F7D4D6] border-[#F7D4D6] text-[#EE0000]'
        }`}>
          <span>{feedback.text}</span>
          <button onClick={() => setFeedback({ type: '', text: '' })} className="font-bold cursor-pointer px-1">&times;</button>
        </div>
      )}

      {/* Calendar Navigation & Grid Container */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden shadow-xs">
        {/* Sub-header Controls */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E4E7EC] bg-[#F8FAFC]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => movePeriod(-1)}
              className="p-1.5 rounded border border-[#E4E7EC] bg-white text-xs font-mono hover:bg-[#F2F4F7] transition-colors cursor-pointer"
              title="Previous"
            >
              &larr;
            </button>
            <button
              type="button"
              onClick={() => setPeriod(new Date())}
              className="px-3 py-1.5 rounded border border-[#E4E7EC] bg-white text-xs font-mono font-bold hover:bg-[#F2F4F7] transition-colors cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => movePeriod(1)}
              className="p-1.5 rounded border border-[#E4E7EC] bg-white text-xs font-mono hover:bg-[#F2F4F7] transition-colors cursor-pointer"
              title="Next"
            >
              &rarr;
            </button>
            <h2 className="ml-3 text-sm font-serif font-bold text-[#101828]">{periodLabel}</h2>
          </div>
          <span className="text-[11px] font-mono text-[#475467] font-semibold bg-white px-2.5 py-1 rounded border border-[#E4E7EC]">
            {events.length} active events
          </span>
        </div>

        {/* Days of Week Header */}
        <div className="grid grid-cols-7 border-b border-[#E4E7EC] bg-[#EFF4FF]/40">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <div key={day} className="py-2.5 text-center text-[10px] font-mono font-bold uppercase tracking-wider text-[#475467]">
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Grid Body */}
        {loading ? (
          <div className="py-20 text-center text-xs font-mono text-[#475467] animate-pulse">
            Loading calendar events...
          </div>
        ) : (
          <div className="grid grid-cols-7 bg-[#E4E7EC] gap-[1px]">
            {visibleDays.map((day) => {
              const outsideMonth = view === 'month' && day.getMonth() !== period.getMonth();
              const dayKey = timezoneDateKey(day, timezone);
              const dayNumber = new Intl.DateTimeFormat(undefined, { timeZone: timezone, day: 'numeric' }).format(day);
              const dayEvents = eventsByDay.get(dayKey) || [];
              const isToday = timezoneDateKey(new Date(), timezone) === dayKey;

              return (
                <div
                  key={dayKey}
                  className={`min-h-[135px] p-2 flex flex-col transition-colors ${
                    outsideMonth ? 'bg-[#F8FAFC]/60 text-[#667085]' : 'bg-white text-[#101828]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      isToday ? 'bg-[#1570EF] text-white' : 'text-[#475467]'
                    }`}>
                      {dayNumber}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[9px] font-mono text-[#475467] bg-[#F8FAFC] px-1 rounded">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 overflow-y-auto max-h-[105px] pr-0.5 custom-scrollbar">
                    {dayEvents.map((event) => (
                      <div
                        key={`${event._id}-${dayKey}`}
                        onClick={() => { if (canManageCalendar) { setEditingEvent(event); setIsModalOpen(true); } }}
                        className={`group relative rounded p-1.5 text-[10px] transition-shadow shadow-3xs cursor-pointer ${EVENT_STYLES[event.type] || EVENT_STYLES.OTHER}`}
                        title={`${event.title}${event.description ? ` - ${event.description}` : ''}`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="font-bold truncate leading-tight">{event.title}</span>
                          <EventModeBadge event={event} />
                          {canManageCalendar && (
                          <button
                            onClick={(clickEvent) => { clickEvent.stopPropagation(); handleDeleteEvent(event._id); }}
                            className="opacity-0 group-hover:opacity-100 text-rose-600 hover:text-rose-800 font-bold transition-opacity cursor-pointer text-xs leading-none"
                            title="Delete event"
                          >
                            &times;
                          </button>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[9px] font-mono opacity-80">
                          <span className="truncate">{formatEventTime(event)}</span>
                          <span className="uppercase text-[8px] font-bold">{event.type}</span>
                        </div>
                        <EventLinkControls event={event} compact />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <EventFormModal isOpen={isModalOpen} event={editingEvent} loading={formSaving} onClose={() => { setIsModalOpen(false); setEditingEvent(null); }} onSubmit={handleSaveEvent} />
    </div>
  );
}
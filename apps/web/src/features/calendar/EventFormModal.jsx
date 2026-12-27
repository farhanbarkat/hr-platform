import { useEffect, useState } from 'react';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const emptyForm = {
  title: '',
  description: '',
  type: 'MEETING',
  startDate: '',
  endDate: '',
  location: '',
  meetingLink: '',
  linkLabel: 'Join Meeting',
  isAllDay: true,
};

const toInputDate = (value) => value ? new Date(value).toISOString().slice(0, 16) : '';

export default function EventFormModal({ isOpen, event, onClose, onSubmit, loading = false }) {
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      setForm(event ? {
        ...emptyForm,
        ...event,
        startDate: toInputDate(event.startDate),
        endDate: toInputDate(event.endDate),
        linkLabel: event.linkLabel || 'Join Meeting',
      } : emptyForm);
      setError('');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [event, isOpen]);

  if (!isOpen) return null;

  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const submit = (submitEvent) => {
    submitEvent.preventDefault();
    if (form.meetingLink && !/^https?:\/\/.+/i.test(form.meetingLink.trim())) {
      setError('Enter a complete URL beginning with http:// or https://.');
      return;
    }
    setError('');
    onSubmit({ ...form, meetingLink: form.meetingLink.trim(), linkLabel: form.linkLabel.trim() || 'Join Event' });
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
    <div className="bg-white border border-[#E4E7EC] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden">
      <div className="flex items-center justify-between px-6 py-4 border-b border-[#E4E7EC] bg-[#F8FAFC]"><div><span className="text-[9px] font-mono uppercase tracking-widest text-[#475467]">SCHEDULE MANAGEMENT</span><h3 className="text-base font-serif font-bold">{event ? 'Edit Calendar Event' : 'Create Calendar Event'}</h3></div><button type="button" onClick={onClose} className="text-xl text-[#475467]">&times;</button></div>
      <form onSubmit={submit} className="p-6 space-y-4 text-xs">
        {error && <div className="p-2.5 rounded bg-[#F7D4D6] border border-[#F7D4D6] text-[#EE0000]">{error}</div>}
        <div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Event Title *</label><input required value={form.title} onChange={(eventChange) => update('title', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2.5 py-2 text-xs" placeholder="e.g. Town Hall / Webinar" /></div>
        <div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Event Category</label><SearchableSelect value={form.type} onChange={(eventChange) => update('type', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2.5 py-2 text-xs bg-white"><option value="HOLIDAY">Holiday</option><option value="MEETING">Meeting</option><option value="TRAINING">Training</option><option value="DEADLINE">Deadline</option><option value="OTHER">Other</option></SearchableSelect></div>
        <div className="grid grid-cols-2 gap-3"><div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Start *</label><input required type="datetime-local" value={form.startDate} onChange={(eventChange) => update('startDate', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2 py-2 text-[11px] font-mono" /></div><div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">End *</label><input required type="datetime-local" value={form.endDate} onChange={(eventChange) => update('endDate', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2 py-2 text-[11px] font-mono" /></div></div>
        <div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Location / Venue</label><input value={form.location} onChange={(eventChange) => update('location', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2.5 py-2 text-xs" placeholder="e.g. Main Auditorium" /></div>
        <div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Meeting / External Link</label><input type="url" value={form.meetingLink} onChange={(eventChange) => update('meetingLink', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2.5 py-2 text-xs" placeholder="https://meet.google.com/... or https://zoom.us/..." /></div>
        {form.meetingLink && <div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Link Button Label</label><input maxLength={40} value={form.linkLabel} onChange={(eventChange) => update('linkLabel', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2.5 py-2 text-xs" placeholder="e.g., Join Google Meet, Register Now" /></div>}
        <div><label className="block mb-1 text-[10px] font-mono uppercase text-[#475467] font-bold">Description / Notes</label><textarea rows="3" value={form.description} onChange={(eventChange) => update('description', eventChange.target.value)} className="w-full border border-[#E4E7EC] rounded px-2.5 py-2 text-xs" /></div>
        <div className="flex justify-end gap-2 pt-3 border-t border-[#E4E7EC]"><button type="button" onClick={onClose} className="px-4 py-2 border border-[#E4E7EC] rounded text-[#475467]">Cancel</button><button disabled={loading} className="px-5 py-2 bg-[#1570EF] text-white rounded font-mono font-bold disabled:opacity-50">{loading ? 'Saving...' : event ? 'Save Changes' : 'Save Event'}</button></div>
      </form>
    </div>
  </div>;
}

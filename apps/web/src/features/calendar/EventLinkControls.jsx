import { useState } from 'react';

export default function EventLinkControls({ event, compact = false }) {
  const [copied, setCopied] = useState(false);
  if (!event?.meetingLink) return null;
  const copy = async (clickEvent) => {
    clickEvent.stopPropagation();
    try {
      await navigator.clipboard.writeText(event.meetingLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  return <div className={`flex items-center gap-1.5 ${compact ? 'mt-1' : 'mt-3'}`}>
    <a href={event.meetingLink} target="_blank" rel="noopener noreferrer" onClick={(clickEvent) => clickEvent.stopPropagation()} className="inline-flex items-center gap-1 rounded bg-[#101828] text-white px-2 py-1 text-[9px] font-bold">{event.linkLabel || 'Join Event'} ↗</a>
    <button type="button" onClick={copy} title={copied ? 'Copied!' : 'Copy link'} className="relative rounded border border-[#E4E7EC] px-2 py-1 text-[9px] text-[#475467]">{copied ? 'Copied!' : 'Copy Link'}</button>
  </div>;
}

export function EventModeBadge({ event }) {
  if (!event?.meetingLink) return null;
  return <span className="rounded-full bg-[#EFF4FF] text-[#175CD3] px-2 py-0.5 text-[8px] font-mono font-bold">{event.location ? 'Virtual / Hybrid' : 'Online'}</span>;
}

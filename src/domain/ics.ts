/** Minimal iCalendar (RFC 5545) import/export for all-day and timed events. */
import type { CalendarEvent } from '@/data/types';

function esc(s: string) {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
function unesc(s: string) {
  return s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}
const ymd = (d: string) => d.replace(/-/g, '');
const RRULE: Record<string, string> = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' };

export function toIcs(events: (CalendarEvent & { id: string })[]): string {
  const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ZONA//Personal Command Center//EN', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid ?? `${e.id}@zona`}`, `DTSTAMP:${now}`);
    if (e.allDay || !e.startTime) {
      lines.push(`DTSTART;VALUE=DATE:${ymd(e.date)}`);
      const end = new Date(Date.parse(`${e.endDate ?? e.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
      lines.push(`DTEND;VALUE=DATE:${ymd(end)}`);
    } else {
      lines.push(`DTSTART:${ymd(e.date)}T${e.startTime.replace(':', '')}00`);
      if (e.endTime) lines.push(`DTEND:${ymd(e.endDate ?? e.date)}T${e.endTime.replace(':', '')}00`);
    }
    if (e.recurrence && RRULE[e.recurrence]) lines.push(`RRULE:FREQ=${RRULE[e.recurrence]}`);
    if (e.recurrence === 'biweekly') lines.push('RRULE:FREQ=WEEKLY;INTERVAL=2');
    lines.push(fold(`SUMMARY:${esc(e.title)}`));
    if (e.location) lines.push(fold(`LOCATION:${esc(e.location)}`));
    if (e.notes) lines.push(fold(`DESCRIPTION:${esc(e.notes)}`));
    lines.push(`CATEGORIES:${e.kind.toUpperCase()}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

/** Parses VEVENTs. Floating/UTC times are imported as local wall-clock times. Limited to 2000 events. */
export function parseIcs(text: string): CalendarEvent[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const events: CalendarEvent[] = [];
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1, 2001);
  for (const block of blocks) {
    const body = block.split('END:VEVENT')[0] ?? '';
    const props = new Map<string, { params: string; value: string }>();
    for (const line of body.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx < 0) continue;
      const [name, ...params] = line.slice(0, idx).split(';');
      if (name && !props.has(name.toUpperCase())) props.set(name.toUpperCase(), { params: params.join(';'), value: line.slice(idx + 1) });
    }
    const start = props.get('DTSTART');
    if (!start) continue;
    const m = start.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    if (!m) continue;
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    const allDay = !m[4];
    const endProp = props.get('DTEND')?.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    let endDate: string | undefined;
    if (endProp) {
      endDate = `${endProp[1]}-${endProp[2]}-${endProp[3]}`;
      if (allDay) endDate = new Date(Date.parse(`${endDate}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
      if (endDate <= date) endDate = undefined;
    }
    const rrule = props.get('RRULE')?.value ?? '';
    const freq = rrule.match(/FREQ=(\w+)/)?.[1];
    const interval = rrule.match(/INTERVAL=(\d+)/)?.[1];
    const recurrence =
      freq === 'WEEKLY' && interval === '2' ? 'biweekly' : freq === 'DAILY' ? 'daily' : freq === 'WEEKLY' ? 'weekly' : freq === 'MONTHLY' ? 'monthly' : freq === 'YEARLY' ? 'yearly' : null;
    events.push({
      title: unesc(props.get('SUMMARY')?.value ?? 'Untitled').slice(0, 200),
      date,
      endDate,
      allDay,
      startTime: allDay ? undefined : `${m[4]}:${m[5]}`,
      endTime: !allDay && endProp?.[4] ? `${endProp[4]}:${endProp[5]}` : undefined,
      kind: 'other',
      location: props.get('LOCATION') ? unesc(props.get('LOCATION')!.value).slice(0, 200) : undefined,
      notes: props.get('DESCRIPTION') ? unesc(props.get('DESCRIPTION')!.value).slice(0, 2000) : undefined,
      recurrence,
      uid: props.get('UID')?.value.slice(0, 200),
    });
  }
  return events;
}

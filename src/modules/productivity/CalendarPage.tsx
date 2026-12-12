import { useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Download, Plus, Upload } from 'lucide-react';
import { cn } from '@/lib/cn';
import { addDays, addMonths, formatDate, formatMonthKey, monthKey, occurrences, parseISO, startOfMonth, startOfWeek, today, weekday } from '@/lib/dates';
import { downloadText } from '@/lib/csv';
import { store, useCollection } from '@/data/store';
import { useSettings } from '@/data/settings';
import type { CalendarEvent, Milestone, Recurring, Shift, Task } from '@/data/types';
import { upcomingRecurring } from '@/domain/finance';
import { parseIcs, toIcs } from '@/domain/ics';
import { RecordDialog } from '@/components/crud/fields';
import { Button, IconButton, PageHeader, Panel, Segmented } from '@/components/ui/primitives';
import { toast } from '@/components/ui/overlay';
import { eventFields, taskFields } from '@/modules/schemas';

type Item = { key: string; date: string; title: string; time?: string; kind: 'event' | 'task' | 'bill' | 'milestone' | 'shift'; id?: string; color: string };
const KIND_COLOR: Record<Item['kind'], string> = { event: 'var(--z-accent)', task: 'var(--z-info)', bill: 'var(--z-warn)', milestone: 'var(--z-pos)', shift: 'var(--z-accent-2)' };

function useCalendarItems(from: string, to: string): Map<string, Item[]> {
  const events = useCollection<CalendarEvent>('events');
  const tasks = useCollection<Task>('tasks');
  const recurring = useCollection<Recurring>('recurring');
  const milestones = useCollection<Milestone>('milestones');
  const shifts = useCollection<Shift>('shifts');
  return useMemo(() => {
    const map = new Map<string, Item[]>();
    const push = (it: Item) => map.set(it.date, [...(map.get(it.date) ?? []), it]);
    for (const e of events) {
      const dates = e.recurrence ? occurrences(e.date, e.recurrence, from, to, null) : e.date >= from && e.date <= to ? [e.date] : [];
      for (const d of dates.slice(0, 400)) push({ key: `${e.id}-${d}`, id: e.id, date: d, title: e.title, time: e.allDay ? undefined : e.startTime, kind: 'event', color: KIND_COLOR.event });
    }
    for (const t of tasks) if (t.due && t.status !== 'done' && t.due >= from && t.due <= to) push({ key: `t-${t.id}`, id: t.id, date: t.due, title: t.title, kind: 'task', color: KIND_COLOR.task });
    for (const u of upcomingRecurring(recurring, from, Math.max(0, (Date.parse(to) - Date.parse(from)) / 86400000))) if (u.kind === 'expense') push({ key: `r-${u.recurringId}-${u.date}`, date: u.date, title: u.name, kind: 'bill', color: KIND_COLOR.bill });
    for (const m of milestones) if (m.dueDate && !m.done && m.dueDate >= from && m.dueDate <= to) push({ key: `m-${m.id}`, date: m.dueDate, title: `◆ ${m.title}`, kind: 'milestone', color: KIND_COLOR.milestone });
    for (const s of shifts) if (s.date >= from && s.date <= to) push({ key: `s-${s.id}`, date: s.date, title: `Shift · ${s.hours}h`, time: s.startTime, kind: 'shift', color: KIND_COLOR.shift });
    for (const list of map.values()) list.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
    return map;
  }, [events, tasks, recurring, milestones, shifts, from, to]);
}

export default function CalendarPage() {
  const settings = useSettings();
  const ref = today();
  const [cursor, setCursor] = useState(startOfMonth(ref));
  const [view, setView] = useState<'month' | 'agenda'>(() => (window.innerWidth < 640 ? 'agenda' : 'month'));
  const [selected, setSelected] = useState(ref);
  const [editing, setEditing] = useState<{ kind: 'event' | 'task'; id: string | null; date?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const events = useCollection<CalendarEvent>('events');

  const gridStart = settings.weekStartsMonday ? startOfWeek(cursor) : addDays(cursor, -weekday(cursor));
  const gridEnd = addDays(gridStart, 41);
  const agendaEnd = addDays(ref, 45);
  const items = useCalendarItems(view === 'month' ? gridStart : ref, view === 'month' ? gridEnd : agendaEnd);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const dow = settings.weekStartsMonday ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const importIcs = async (f: File) => {
    if (f.size > 2 * 1024 * 1024) return toast('File too large (max 2 MB)', { tone: 'error' });
    const parsed = parseIcs(await f.text());
    const existing = new Set(events.map((e) => e.uid).filter(Boolean));
    const fresh = parsed.filter((e) => !e.uid || !existing.has(e.uid));
    store.batch(() => fresh.forEach((e) => store.create('events', e)));
    toast(`Imported ${fresh.length} events`, { tone: 'success', body: parsed.length - fresh.length ? `${parsed.length - fresh.length} already existed.` : undefined });
  };

  const openItem = (it: Item) => {
    if (it.kind === 'event' && it.id) setEditing({ kind: 'event', id: it.id });
    else if (it.kind === 'task' && it.id) setEditing({ kind: 'task', id: it.id });
  };

  return (
    <>
      <PageHeader
        eyebrow="Organize"
        title="Calendar"
        subtitle="Events, task due dates, bills, milestones and shifts in one place."
        actions={
          <>
            <input ref={fileRef} type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => e.target.files?.[0] && void importIcs(e.target.files[0])} />
            <IconButton icon={Upload} label="Import .ics" variant="secondary" onClick={() => fileRef.current?.click()} />
            <IconButton icon={Download} label="Export .ics" variant="secondary" onClick={() => downloadText(`zona-calendar-${ref}.ics`, toIcs(events), 'text/calendar')} />
            <Button variant="primary" icon={Plus} onClick={() => setEditing({ kind: 'event', id: null, date: selected })}>
              Event
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous month" variant="secondary" onClick={() => setCursor(addMonths(cursor, -1))} />
          <span className="min-w-[150px] text-center text-[15px] font-semibold">{formatMonthKey(monthKey(cursor), true)}</span>
          <IconButton icon={ChevronRight} label="Next month" variant="secondary" onClick={() => setCursor(addMonths(cursor, 1))} />
          <Button size="sm" variant="ghost" onClick={() => { setCursor(startOfMonth(ref)); setSelected(ref); }}>
            Today
          </Button>
        </div>
        <Segmented value={view} onChange={setView} options={[{ value: 'month', label: 'Month' }, { value: 'agenda', label: 'Agenda' }]} />
      </div>

      {view === 'month' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <div className="panel overflow-hidden">
            <div className="grid grid-cols-7 border-b border-line text-center text-[11.5px] font-medium text-faint">
              {dow.map((d) => (
                <div key={d} className="py-2">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const list = items.get(d) ?? [];
                const inMonth = d.slice(0, 7) === cursor.slice(0, 7);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelected(d)}
                    onDoubleClick={() => setEditing({ kind: 'event', id: null, date: d })}
                    className={cn('min-h-[64px] border-b border-r border-line p-1.5 text-left align-top transition-colors hover:bg-hover sm:min-h-[96px]', !inMonth && 'bg-base/40 text-faint', selected === d && 'bg-accent-soft')}
                    aria-pressed={selected === d}
                  >
                    <span className="sr-only">{`${formatDate(d)}, ${list.length} ${list.length === 1 ? 'item' : 'items'}: `}</span>
                    <div className={cn('num mb-1 flex h-6 w-6 items-center justify-center rounded-full text-[12px]', d === ref && 'bg-accent font-semibold text-on-accent')}>{parseISO(d).d}</div>
                    <div className="hidden flex-col gap-0.5 sm:flex">
                      {list.slice(0, 3).map((it) => (
                        <span key={it.key} className="truncate rounded px-1 text-[11px] leading-[18px]" style={{ background: `color-mix(in srgb, ${it.color} 13%, transparent)`, color: `color-mix(in srgb, ${it.color} 55%, var(--z-fg))` }}>
                          {it.time ? `${it.time} ` : ''}
                          {it.title}
                        </span>
                      ))}
                      {list.length > 3 ? <span className="px-1 text-[10.5px] text-faint">+{list.length - 3} more</span> : null}
                    </div>
                    <div className="flex gap-0.5 sm:hidden">
                      {list.slice(0, 4).map((it) => (
                        <span key={it.key} className="h-1.5 w-1.5 rounded-full" style={{ background: it.color }} />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          <DayPanel date={selected} items={items.get(selected) ?? []} onOpen={openItem} onAdd={() => setEditing({ kind: 'event', id: null, date: selected })} />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 46 }, (_, i) => addDays(ref, i))
            .filter((d) => items.get(d)?.length)
            .map((d) => (
              <DayPanel key={d} date={d} items={items.get(d)!} onOpen={openItem} />
            ))}
          {![...items.values()].some((l) => l.length) ? <p className="text-sm text-muted">Nothing in the next 45 days.</p> : null}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-3 text-[11.5px] text-faint">
        {Object.entries(KIND_COLOR).map(([k, c]) => (
          <span key={k} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: c }} /> {k}
          </span>
        ))}
        <span>· Double-click a day to add an event</span>
      </div>
      <RecordDialog open={editing?.kind === 'event'} onClose={() => setEditing(null)} collection="events" fields={eventFields} title="Event" recordId={editing?.kind === 'event' ? editing.id : undefined} defaults={{ date: editing?.date ?? ref, allDay: true }} />
      <RecordDialog open={editing?.kind === 'task'} onClose={() => setEditing(null)} collection="tasks" fields={taskFields} title="Task" recordId={editing?.kind === 'task' ? editing.id : undefined} />
    </>
  );
}

function DayPanel({ date, items, onOpen, onAdd }: { date: string; items: Item[]; onOpen: (it: Item) => void; onAdd?: () => void }) {
  return (
    <Panel title={formatDate(date, 'weekday')} subtitle={formatDate(date, 'long')} icon={CalendarDays} padded={false} actions={onAdd ? <IconButton size="xs" icon={Plus} label="Add event" onClick={onAdd} /> : undefined}>
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((it) => (
            <li key={it.key}>
              <button type="button" onClick={() => onOpen(it)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-hover sm:px-5" disabled={it.kind !== 'event' && it.kind !== 'task'}>
                <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: it.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{it.title}</span>
                  <span className="text-[11.5px] capitalize text-faint">
                    {it.kind}
                    {it.time ? ` · ${it.time}` : ''}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 pb-4 text-xs text-faint">Nothing scheduled.</p>
      )}
    </Panel>
  );
}


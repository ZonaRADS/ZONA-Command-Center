import { useMemo, useState } from 'react';
import { Activity, Plus } from 'lucide-react';
import { formatDate, today } from '@/lib/dates';
import { useCollection } from '@/data/store';
import type { Tracker, TrackerEntry, WithId } from '@/data/types';
import { NUMERIC_TYPES, targetProgress, trackerSeries } from '@/domain/trackers';
import { Sparkline } from '@/components/charts';
import { Button, EmptyState, PageHeader, Progress } from '@/components/ui/primitives';
import { navigate } from '@/app/router';
import { TrackerBuilder } from './TrackerBuilder';
import { formatTrackerValue } from './TrackerPage';

export default function TrackersPage() {
  const trackers = useCollection<Tracker>('trackers');
  const entries = useCollection<TrackerEntry>('trackerEntries');
  const [builder, setBuilder] = useState(false);
  const groups = useMemo(() => {
    const m = new Map<string, WithId<Tracker>[]>();
    for (const t of [...trackers].sort((a, b) => a.name.localeCompare(b.name))) m.set(t.workspace || 'General', [...(m.get(t.workspace || 'General') ?? []), t]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [trackers]);

  return (
    <>
      <PageHeader
        eyebrow="Life"
        title="Custom Trackers"
        subtitle="Track anything with your own fields, formulas, targets and charts."
        actions={
          <Button icon={Plus} variant="primary" onClick={() => setBuilder(true)}>
            Tracker
          </Button>
        }
      />
      {!trackers.length ? (
        <EmptyState icon={Activity} title="No trackers yet" body="Build a tracker for anything: a side hustle, reading, a YouTube channel, body measurements. Choose a template or start blank." action={<Button icon={Plus} onClick={() => setBuilder(true)}>Create a tracker</Button>} />
      ) : (
        <div className="grid gap-6">
          {groups.map(([ws, list]) => (
            <section key={ws}>
              <h2 className="eyebrow mb-3">{ws}</h2>
              <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {list.map((t) => (
                  <TrackerCard key={t.id} tracker={t} entries={entries.filter((e) => e.trackerId === t.id)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      <TrackerBuilder open={builder} onClose={() => setBuilder(false)} onSaved={(id) => navigate(`/trackers/${id}`)} />
    </>
  );
}

function TrackerCard({ tracker: t, entries }: { tracker: WithId<Tracker>; entries: WithId<TrackerEntry>[] }) {
  const ref = today();
  const field = t.chartField ?? t.fields.find((f) => NUMERIC_TYPES.includes(f.type))?.key;
  const fieldDef = t.fields.find((f) => f.key === field);
  const series = field ? trackerSeries(t, entries, field, t.chartAgg ?? 'sum', 'day').slice(-30) : [];
  const last = series.at(-1)?.value ?? null;
  const tp = targetProgress(t, entries, ref);
  const latest = [...entries].sort((a, b) => b.date.localeCompare(a.date))[0];
  return (
    <button type="button" onClick={() => navigate(`/trackers/${t.id}`)} className="panel flex flex-col gap-3 p-5 text-left transition-colors hover:border-line-strong">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color ?? 'var(--z-accent)' }} />
          <span className="truncate text-[15px] font-semibold">{t.name}</span>
        </div>
        <span className="text-xs text-faint">{entries.length} entr{entries.length === 1 ? 'y' : 'ies'}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-xs text-muted">{fieldDef?.label ?? t.derived.find((d) => d.key === field)?.label ?? '—'}</div>
          <div className="num text-2xl font-semibold tracking-tight">{last === null ? '—' : formatTrackerValue(last, fieldDef)}</div>
        </div>
        {series.length > 1 ? <Sparkline values={series.map((s) => s.value ?? 0)} color={t.color ?? undefined} width={120} height={40} /> : null}
      </div>
      {tp ? (
        <div>
          <div className="mb-1 flex justify-between text-[11.5px] text-muted">
            <span>Target {tp.periodLabel}</span>
            <span className="num">
              {Math.round(tp.current * 100) / 100} / {tp.target}
            </span>
          </div>
          <Progress value={Math.min(1, tp.ratio)} tone={tp.ratio >= 1 ? 'pos' : 'accent'} />
        </div>
      ) : null}
      <div className="text-[11.5px] text-faint">{latest ? `Last entry ${formatDate(latest.date, 'short')}` : 'No entries yet'}</div>
    </button>
  );
}

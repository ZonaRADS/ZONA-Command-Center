import { useMemo, useState } from 'react';
import { ArrowLeft, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import { formatDate, formatMonthKey, today } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import { toCsv, downloadText } from '@/lib/csv';
import { store, useCollection, useRecord } from '@/data/store';
import type { Tracker, TrackerAgg, TrackerEntry, TrackerField, WithId } from '@/data/types';
import { NUMERIC_TYPES, entryNumbers, targetProgress, trackerSeries } from '@/domain/trackers';
import { AreaChart, BarChart } from '@/components/charts';
import { Badge, Button, EmptyState, IconButton, Kpi, PageHeader, Panel, Progress, Segmented } from '@/components/ui/primitives';
import { Dialog, confirm, toast } from '@/components/ui/overlay';
import { Field, Select } from '@/components/ui/form';
import { FieldInput, type FieldDef } from '@/components/crud/fields';
import { Link, navigate } from '@/app/router';
import { useSettings } from '@/data/settings';
import { AGG_LABELS, TrackerBuilder } from './TrackerBuilder';

export function formatTrackerValue(v: number, f?: TrackerField, currency = 'USD'): string {
  if (f?.type === 'currency') return formatMoney(Math.round(v * 100), { currency });
  if (f?.type === 'percent') return `${Math.round(v * 100) / 100}%`;
  if (f?.type === 'duration') return v >= 60 ? `${(v / 60).toFixed(1)}h` : `${Math.round(v)}m`;
  if (f?.type === 'boolean') return v ? 'Yes' : 'No';
  const n = Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : (Math.round(v * 100) / 100).toLocaleString();
  return f?.unit ? `${n} ${f.unit}` : n;
}

function displayRaw(f: TrackerField, raw: unknown, currency: string): string {
  if (raw === undefined || raw === null || raw === '') return '—';
  if (f.type === 'currency' && typeof raw === 'number') return formatMoney(raw, { currency });
  if (f.type === 'boolean') return raw ? 'Yes' : 'No';
  if (f.type === 'date' && typeof raw === 'string') return formatDate(raw, 'short');
  if (typeof raw === 'number') return formatTrackerValue(raw, { ...f, type: f.type === 'currency' ? 'number' : f.type });
  return String(raw);
}

/** Maps a tracker field to the shared form input types. */
export function toFieldDef(f: TrackerField): FieldDef {
  const base = { key: f.key, label: f.unit ? `${f.label} (${f.unit})` : f.label };
  switch (f.type) {
    case 'currency':
      return { ...base, type: 'money', allowNegative: true };
    case 'percent':
      return { ...base, type: 'number', hint: 'Enter as a percentage, e.g. 42.5' };
    case 'duration':
      return { ...base, label: `${f.label} (minutes)`, type: 'number', min: 0 };
    case 'category':
      return { ...base, type: 'select', options: (f.options ?? []).map((o) => ({ value: o, label: o })) };
    case 'link':
      return { ...base, type: 'url' };
    case 'rating':
      return { ...base, type: 'rating' };
    case 'boolean':
      return { ...base, type: 'boolean' };
    case 'date':
      return { ...base, type: 'date' };
    case 'text':
      return { ...base, type: 'text' };
    default:
      return { ...base, type: 'number' };
  }
}

type Period = 'day' | 'week' | 'month';

export default function TrackerPage({ params }: { params: Record<string, string> }) {
  const id = params.id!;
  const tracker = useRecord<Tracker>('trackers', id);
  const all = useCollection<TrackerEntry>('trackerEntries');
  const entries = useMemo(() => all.filter((e) => e.trackerId === id).sort((a, b) => b.date.localeCompare(a.date)), [all, id]);
  const settings = useSettings();
  const [builder, setBuilder] = useState(false);
  const [entryDialog, setEntryDialog] = useState<string | null | undefined>(undefined);
  const numericKeys = tracker ? [...tracker.fields.filter((f) => NUMERIC_TYPES.includes(f.type)).map((f) => ({ key: f.key, label: f.label })), ...tracker.derived.map((d) => ({ key: d.key, label: d.label }))] : [];
  const [chartKey, setChartKey] = useState<string | null>(null);
  const [agg, setAgg] = useState<TrackerAgg | null>(null);
  const [period, setPeriod] = useState<Period>('day');

  if (!tracker)
    return <EmptyState title="Tracker not found" body="It may have been deleted." action={<Button onClick={() => navigate('/trackers')}>All trackers</Button>} />;

  const key = chartKey ?? tracker.chartField ?? numericKeys[0]?.key;
  const a = agg ?? tracker.chartAgg ?? 'sum';
  const fieldOf = (k: string) => tracker.fields.find((f) => f.key === k);
  const series = key ? trackerSeries(tracker, entries, key, a, period).slice(period === 'day' ? -90 : -24) : [];
  const tp = targetProgress(tracker, entries, today());
  const latestNums = entries[0] ? entryNumbers(tracker, entries[0]) : null;
  const fmtKey = (k: string, v: number | null | undefined) => (v === null || v === undefined ? '—' : formatTrackerValue(v, fieldOf(k), settings.currency));

  const exportCsv = () => {
    const headers = ['date', ...tracker.fields.map((f) => f.key), ...tracker.derived.map((d) => d.key)];
    const rows = [...entries].reverse().map((e) => {
      const n = entryNumbers(tracker, e);
      return [e.date, ...tracker.fields.map((f) => (f.type === 'currency' && typeof e.values[f.key] === 'number' ? (e.values[f.key] as number) / 100 : (e.values[f.key] ?? ''))), ...tracker.derived.map((d) => n[d.key] ?? '')];
    });
    downloadText(`${tracker.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`, toCsv(headers, rows), 'text/csv');
  };

  const chartData = series.map((s) => ({ label: period === 'month' ? formatMonthKey(s.period) : formatDate(s.period, 'short'), values: [s.value ?? 0], tooltip: `${s.period} · ${fmtKey(key!, s.value)}` }));
  const useBars = a === 'sum' || a === 'count';

  return (
    <>
      <Link to="/trackers" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
        <ArrowLeft size={14} /> Trackers
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <span className="h-3 w-3 rounded-full" style={{ background: tracker.color ?? 'var(--z-accent)' }} />
            {tracker.name}
          </span>
        }
        subtitle={`${tracker.workspace} · ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`}
        actions={
          <>
            <IconButton label="Export CSV" icon={Download} variant="secondary" onClick={exportCsv} disabled={!entries.length} />
            <IconButton label="Edit tracker" icon={Pencil} variant="secondary" onClick={() => setBuilder(true)} />
            <IconButton
              label="Delete tracker"
              icon={Trash2}
              variant="secondary"
              onClick={async () => {
                const ok = await confirm({ title: `Delete “${tracker.name}”?`, body: `This removes the tracker and its ${entries.length} entries. Back up first if you might need them.`, danger: true, confirmLabel: 'Delete', typeToConfirm: entries.length > 20 ? 'DELETE' : undefined });
                if (!ok) return;
                store.batch(() => {
                  entries.forEach((e) => store.remove('trackerEntries', e.id));
                  store.remove('trackers', tracker.id);
                });
                navigate('/trackers');
              }}
            />
            <Button icon={Plus} variant="primary" onClick={() => setEntryDialog(null)}>
              Entry
            </Button>
          </>
        }
      />

      {!entries.length ? (
        <EmptyState title="No entries yet" body="Add your first entry. Formulas and charts update automatically." action={<Button icon={Plus} onClick={() => setEntryDialog(null)}>Add entry</Button>} />
      ) : (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {numericKeys.slice(0, tp ? 3 : 4).map((k) => (
              <Kpi key={k.key} label={`Latest ${k.label}`} value={fmtKey(k.key, latestNums?.[k.key])} hint={entries[0] ? formatDate(entries[0].date, 'short') : undefined} />
            ))}
            {tp ? (
              <Kpi label={`Target ${tp.periodLabel}`} value={`${Math.round(tp.current * 100) / 100} / ${tp.target}`}>
                <Progress value={Math.min(1, tp.ratio)} tone={tp.ratio >= 1 ? 'pos' : 'accent'} className="mt-2" />
              </Kpi>
            ) : null}
          </div>

          {key ? (
            <Panel
              title={numericKeys.find((k) => k.key === key)?.label ?? key}
              subtitle={`${AGG_LABELS[a]} per ${period}`}
              actions={
                <div className="flex flex-wrap gap-2">
                  <Select className="w-40" value={key} onChange={(e) => setChartKey(e.target.value)} options={numericKeys.map((k) => ({ value: k.key, label: k.label }))} aria-label="Chart field" />
                  <Select className="w-36" value={a} onChange={(e) => setAgg(e.target.value as TrackerAgg)} options={Object.entries(AGG_LABELS).map(([value, label]) => ({ value, label }))} aria-label="Aggregation" />
                  <Segmented value={period} onChange={setPeriod} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
                </div>
              }
            >
              {useBars ? (
                <BarChart data={chartData} series={[{ key: 'v', label: AGG_LABELS[a], color: tracker.color }]} height={240} formatY={(v) => fmtKey(key, v)} />
              ) : (
                <AreaChart data={series} x={(s) => s.period} series={[{ key: 'v', label: AGG_LABELS[a], color: tracker.color, area: true, value: (s) => s.value }]} height={240} formatY={(v) => fmtKey(key, v)} formatX={(l) => (period === 'month' ? formatMonthKey(l) : formatDate(l, 'short'))} zeroBased={false} />
              )}
            </Panel>
          ) : null}

          <Panel title="Entries" padded={false}>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Entries">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-faint">
                    <th className="px-5 py-2.5 font-medium">Date</th>
                    {tracker.fields.map((f) => (
                      <th key={f.key} className={`px-3 py-2.5 font-medium ${NUMERIC_TYPES.includes(f.type) ? 'text-right' : ''}`}>
                        {f.label}
                      </th>
                    ))}
                    {tracker.derived.map((d) => (
                      <th key={d.key} className="px-3 py-2.5 text-right font-medium">
                        <span className="text-accent">ƒ</span> {d.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {entries.slice(0, 200).map((e) => {
                    const n = entryNumbers(tracker, e);
                    return (
                      <tr key={e.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-hover" onClick={() => setEntryDialog(e.id)}>
                        <td className="whitespace-nowrap px-5 py-2.5">{formatDate(e.date, 'short')}</td>
                        {tracker.fields.map((f) => (
                          <td key={f.key} className={`num whitespace-nowrap px-3 py-2.5 ${NUMERIC_TYPES.includes(f.type) ? 'text-right' : 'text-muted'}`}>
                            {displayRaw(f, e.values[f.key], settings.currency)}
                          </td>
                        ))}
                        {tracker.derived.map((d) => (
                          <td key={d.key} className="num whitespace-nowrap px-3 py-2.5 text-right text-muted">
                            {n[d.key] === null ? '—' : (Math.round(n[d.key]! * 100) / 100).toLocaleString()}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {entries.length > 200 ? <p className="px-5 py-3 text-xs text-faint">Showing the latest 200 of {entries.length}. Export CSV for all entries.</p> : null}
          </Panel>
        </div>
      )}

      <TrackerBuilder open={builder} onClose={() => setBuilder(false)} trackerId={tracker.id} />
      <EntryDialog tracker={tracker} entryId={entryDialog} onClose={() => setEntryDialog(undefined)} />
    </>
  );
}

function EntryDialog({ tracker, entryId, onClose }: { tracker: WithId<Tracker>; entryId: string | null | undefined; onClose: () => void }) {
  const open = entryId !== undefined;
  const existing = entryId ? store.get<TrackerEntry>('trackerEntries', entryId) : undefined;
  const [state, setState] = useState<{ key: string; date: string; values: Record<string, unknown> } | null>(null);
  const k = `${entryId ?? 'new'}`;
  const s = state && state.key === k ? state : { key: k, date: existing?.date ?? today(), values: { ...(existing?.values ?? {}) } };
  const nums = entryNumbers(tracker, { values: s.values });
  const close = () => {
    setState(null);
    onClose();
  };
  const save = () => {
    const values: Record<string, unknown> = {};
    for (const f of tracker.fields) {
      const v = s.values[f.key];
      if (v === undefined || v === null || v === '') continue;
      values[f.key] = f.type === 'text' || f.type === 'link' ? String(v).slice(0, 2000) : v;
    }
    if (!Object.keys(values).length) {
      toast('Enter at least one value', { tone: 'warning' });
      return;
    }
    if (entryId) store.update<TrackerEntry>('trackerEntries', entryId, { date: s.date, values });
    else store.create<TrackerEntry>('trackerEntries', { trackerId: tracker.id, date: s.date, values });
    close();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={entryId ? 'Edit entry' : `New ${tracker.name} entry`}
      footer={
        <>
          {entryId ? (
            <Button
              variant="ghost"
              className="mr-auto text-neg"
              icon={Trash2}
              onClick={() => {
                store.remove('trackerEntries', entryId);
                close();
              }}
            >
              Delete
            </Button>
          ) : null}
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Date" required>
          <FieldInput def={{ key: 'date', label: 'Date', type: 'date' }} value={s.date} onChange={(v) => setState({ ...s, date: (v as string) || today() })} />
        </Field>
        {tracker.fields.map((f) => {
          const def = toFieldDef(f);
          return (
            <Field key={f.key} label={def.type === 'boolean' ? undefined : def.label} hint={def.hint} className={f.type === 'text' ? 'sm:col-span-2' : undefined}>
              {def.type === 'boolean' ? (
                <label className="flex items-center gap-3 pt-6 text-sm">
                  <FieldInput def={def} value={s.values[f.key]} onChange={(v) => setState({ ...s, values: { ...s.values, [f.key]: v } })} />
                  {f.label}
                </label>
              ) : (
                <FieldInput def={def} value={s.values[f.key]} onChange={(v) => setState({ ...s, values: { ...s.values, [f.key]: v } })} />
              )}
            </Field>
          );
        })}
      </div>
      {tracker.derived.length ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {tracker.derived.map((d) => (
            <Badge key={d.key}>
              {d.label}: {nums[d.key] === null ? '—' : Math.round(nums[d.key]! * 100) / 100}
            </Badge>
          ))}
        </div>
      ) : null}
    </Dialog>
  );
}

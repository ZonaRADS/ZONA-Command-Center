import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Copy, Download, Lightbulb, Sparkles, Trophy } from 'lucide-react';
import { addDays, addMonths, formatDate, formatMonthKey, today } from '@/lib/dates';
import { formatPercent } from '@/lib/money';
import { downloadText } from '@/lib/csv';
import { useCollection } from '@/data/store';
import type { Goal, Habit, HabitLog, StudySession, TimeEntry } from '@/data/types';
import { useInsights } from '@/data/hooks';
import { buildReview, reviewToMarkdown, type ReviewMetric, type ReviewPeriod } from '@/domain/review';
import { Badge, Button, Delta, EmptyState, IconButton, PageHeader, Panel, Segmented, type Tone } from '@/components/ui/primitives';
import { Link } from '@/app/router';
import { useFmt, useTab } from '@/modules/common';
import { copyText } from '@/modules/ai/AiPage';

const TABS = ['insights', 'review'] as const;
const SEV_TONE: Record<string, Tone> = { critical: 'neg', warning: 'warn', positive: 'pos', info: 'info' };

export default function InsightsPage() {
  const [tab, setTab] = useTab(TABS, 'insights');
  return (
    <>
      <PageHeader eyebrow="Overview" title="Insights & Reviews" subtitle="Rule-based observations from your data, and periodic reviews you can export.">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'insights', label: 'Insights' }, { value: 'review', label: 'Reviews' }]} />
      </PageHeader>
      {tab === 'insights' ? <InsightsTab /> : <ReviewTab />}
    </>
  );
}

function InsightsTab() {
  const { all } = useInsights();
  const [area, setArea] = useState('all');
  const areas = [...new Set(all.map((i) => i.area))].sort();
  const list = all.filter((i) => area === 'all' || i.area === area);
  if (!all.length) return <EmptyState icon={Lightbulb} title="No insights yet" body="Insights appear as you add data: budgets running over, bills due, goals behind pace, projects going idle, and more. Every insight comes from a fixed rule, not a prediction." />;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-1.5">
        {['all', ...areas].map((a) => (
          <button key={a} type="button" onClick={() => setArea(a)} className={`rounded-full border px-3 py-1 text-xs capitalize transition-colors ${area === a ? 'border-transparent bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg'}`}>
            {a} {a === 'all' ? `· ${all.length}` : `· ${all.filter((i) => i.area === a).length}`}
          </button>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {list.map((i) => (
          <article key={i.key} className="panel flex gap-3 p-4">
            <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${i.severity === 'critical' ? 'bg-neg' : i.severity === 'warning' ? 'bg-warn' : i.severity === 'positive' ? 'bg-pos' : 'bg-info'}`} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-medium">{i.title}</h3>
                <Badge tone={SEV_TONE[i.severity]}>{i.area}</Badge>
              </div>
              {i.body ? <p className="mt-1 text-xs text-muted">{i.body}</p> : null}
              {i.link ? (
                <Link to={i.link} className="mt-2 inline-block text-xs text-accent hover:underline">
                  Open
                </Link>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function ReviewTab() {
  const { data } = useInsights();
  const habits = useCollection<Habit>('habits');
  const habitLogs = useCollection<HabitLog>('habitLogs');
  const timeEntries = useCollection<TimeEntry>('timeEntries');
  const studySessions = useCollection<StudySession>('studySessions');
  const goals = useCollection<Goal>('goals');
  const { money } = useFmt();
  const [period, setPeriod] = useState<ReviewPeriod>('week');
  const [ref, setRef] = useState(today());
  const review = useMemo(() => buildReview(data, { habits, habitLogs, timeEntries, studySessions, goals }, period, ref, money), [data, habits, habitLogs, timeEntries, studySessions, goals, period, ref, money]);

  const fmt = (m: ReviewMetric, v: number | null) => {
    if (v === null) return '—';
    if (m.format === 'money') return money(v);
    if (m.format === 'percent') return formatPercent(v);
    if (m.format === 'hours') return v >= 60 ? `${(v / 60).toFixed(1)}h` : `${v}m`;
    return v.toLocaleString();
  };
  const shift = (dir: -1 | 1) => setRef(period === 'day' ? addDays(ref, dir) : period === 'week' ? addDays(ref, dir * 7) : period === 'month' ? addMonths(ref, dir, 1) : `${Number(ref.slice(0, 4)) + dir}${ref.slice(4)}`);
  const title = period === 'day' ? `Daily review — ${formatDate(review.range.start, 'long')}` : period === 'week' ? `Weekly review — ${formatDate(review.range.start, 'medium')} to ${formatDate(review.range.end, 'medium')}` : period === 'month' ? `Monthly review — ${formatMonthKey(review.label, true)}` : `Annual review — ${review.label}`;
  const md = () => reviewToMarkdown(review, fmt, title);
  const isCurrent = review.range.end >= today();

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={period} onChange={(p) => { setPeriod(p); setRef(today()); }} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} />
          <IconButton label="Previous period" icon={ChevronLeft} variant="secondary" onClick={() => shift(-1)} />
          <IconButton label="Next period" icon={ChevronRight} variant="secondary" onClick={() => shift(1)} disabled={isCurrent} />
          {!isCurrent ? <Button size="sm" variant="ghost" onClick={() => setRef(today())}>Current</Button> : null}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" icon={Copy} onClick={() => copyText(md(), 'Review copied')}>Copy</Button>
          <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadText(`zona-review-${period}-${review.range.start}.md`, md(), 'text/markdown')}>Download</Button>
        </div>
      </div>
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        {review.partial ? <p className="text-xs text-muted">In progress. Figures cover the period up to today.</p> : null}
      </div>
      {!review.sections.length ? (
        <EmptyState icon={Sparkles} title="Nothing recorded for this period" body="Reviews summarize what you've recorded: money, net worth, business, tasks, focus time, habits, learning and goals." compact />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {review.sections.map((s) => (
            <Panel key={s.id} title={s.title}>
              {s.metrics.length ? (
                <dl className="grid grid-cols-2 gap-4">
                  {s.metrics.map((m) => (
                    <div key={m.label}>
                      <dt className="text-xs text-faint">{m.label}</dt>
                      <dd className="num mt-0.5 text-lg font-semibold">{fmt(m, m.value)}</dd>
                      {m.prev !== null && m.value !== null && m.format !== 'percent' && m.prev !== 0 ? (
                        <Delta value={(m.value - m.prev) / Math.abs(m.prev)} inverse={m.inverse} label="vs previous" />
                      ) : m.prev !== null ? (
                        <span className="text-[11px] text-faint">Previous {fmt(m, m.prev)}</span>
                      ) : null}
                    </div>
                  ))}
                </dl>
              ) : null}
              {s.notes.length ? (
                <ul className={`grid gap-1.5 text-sm text-muted ${s.metrics.length ? 'mt-4 border-t border-line pt-3' : ''}`}>
                  {s.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              ) : null}
            </Panel>
          ))}
          {review.wins.length || review.attention.length ? (
            <Panel title="Highlights" className="lg:col-span-2">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-pos"><Trophy size={13} /> Wins</h3>
                  <ul className="grid gap-1 text-sm">{review.wins.length ? review.wins.map((w) => <li key={w}>{w}</li>) : <li className="text-faint">None flagged.</li>}</ul>
                </div>
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-medium text-warn"><AlertTriangle size={13} /> Needs attention</h3>
                  <ul className="grid gap-1 text-sm">{review.attention.length ? review.attention.map((w) => <li key={w}>{w}</li>) : <li className="text-faint">Nothing urgent.</li>}</ul>
                </div>
              </div>
              <p className="mt-3 text-[11px] text-faint">Highlights reflect the current state of your data, not only this period.</p>
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  );
}

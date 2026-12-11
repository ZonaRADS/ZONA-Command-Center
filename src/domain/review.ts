/**
 * Periodic reviews (day / week / month / year). Deterministic summaries of recorded data with comparisons
 * to the previous period. Nothing here is predicted or generated; empty areas are omitted.
 */
import { type DateRange, type ISODate, addDays, addMonths, endOfMonth, inRange, isoDateInTz, startOfMonth, startOfWeek } from '@/lib/dates';
import type { Minor } from '@/lib/money';
import type { Goal, Habit, HabitLog, StudySession, TimeEntry, WithId } from '@/data/types';
import { cashFlow, spendingByCategory } from '@/domain/finance';
import { profitAndLoss } from '@/domain/business';
import { computeNetWorth } from '@/domain/wealth';
import { generateInsights, type InsightData } from '@/domain/insights';
import { goalStatus, habitStats, isScheduled } from '@/domain/work';

export type ReviewPeriod = 'day' | 'week' | 'month' | 'year';

export function reviewRange(period: ReviewPeriod, ref: ISODate): { range: DateRange; prev: DateRange; label: string } {
  if (period === 'day') return { range: { start: ref, end: ref }, prev: { start: addDays(ref, -1), end: addDays(ref, -1) }, label: ref };
  if (period === 'week') {
    const s = startOfWeek(ref);
    return { range: { start: s, end: addDays(s, 6) }, prev: { start: addDays(s, -7), end: addDays(s, -1) }, label: `Week of ${s}` };
  }
  if (period === 'month') {
    const s = startOfMonth(ref);
    const ps = addMonths(s, -1, 1);
    return { range: { start: s, end: endOfMonth(s) }, prev: { start: ps, end: endOfMonth(ps) }, label: s.slice(0, 7) };
  }
  const y = Number(ref.slice(0, 4));
  return { range: { start: `${y}-01-01`, end: `${y}-12-31` }, prev: { start: `${y - 1}-01-01`, end: `${y - 1}-12-31` }, label: String(y) };
}

export type MetricFormat = 'money' | 'percent' | 'hours' | 'count';
export interface ReviewMetric {
  label: string;
  value: number | null;
  prev: number | null;
  format: MetricFormat;
  /** True when a decrease is good (e.g. expenses). */
  inverse?: boolean;
}
export interface ReviewSection {
  id: string;
  title: string;
  metrics: ReviewMetric[];
  notes: string[];
}
export interface Review {
  period: ReviewPeriod;
  range: DateRange;
  prev: DateRange;
  label: string;
  sections: ReviewSection[];
  wins: string[];
  attention: string[];
  /** The range end is after ref: the period is still in progress. */
  partial: boolean;
}

export interface ReviewExtra {
  habits: WithId<Habit>[];
  habitLogs: HabitLog[];
  timeEntries: TimeEntry[];
  studySessions: StudySession[];
  goals: WithId<Goal>[];
}

const sumMinutes = (items: { date: ISODate; minutes: number }[], r: DateRange) => items.filter((i) => inRange(i.date, r)).reduce((s, i) => s + i.minutes, 0);

export function buildReview(d: InsightData, x: ReviewExtra, period: ReviewPeriod, ref: ISODate, money: (m: Minor) => string): Review {
  const { range, prev, label } = reviewRange(period, ref);
  const cappedEnd = range.end > ref ? ref : range.end;
  const sections: ReviewSection[] = [];

  // Finance
  const cf = cashFlow(d.transactions, range);
  const pcf = cashFlow(d.transactions, prev);
  if (cf.income || cf.expenses || pcf.income || pcf.expenses) {
    const cats = new Map(d.categories.map((c) => [c.id, c.name]));
    const top = [...spendingByCategory(d.transactions, range)].sort((a, b) => b[1] - a[1]).slice(0, 3);
    sections.push({
      id: 'finance',
      title: 'Money',
      metrics: [
        { label: 'Income', value: cf.income, prev: pcf.income, format: 'money' },
        { label: 'Spending', value: cf.expenses, prev: pcf.expenses, format: 'money', inverse: true },
        { label: 'Net cash flow', value: cf.net, prev: pcf.net, format: 'money' },
        { label: 'Savings rate', value: cf.savingsRate, prev: pcf.savingsRate, format: 'percent' },
      ],
      notes: top.length ? [`Top spending: ${top.map(([id, v]) => `${cats.get(id) ?? 'Uncategorized'} ${money(v)}`).join(', ')}.`] : [],
    });
  }

  // Net worth (computed from recorded balances at both dates)
  if (d.accounts.length || d.assets.length) {
    const nwEnd = computeNetWorth({ accounts: d.accounts, transactions: d.transactions, assets: d.assets, holdings: d.holdings, investmentTx: d.investmentTx, asOf: cappedEnd }).netWorth;
    const nwStart = computeNetWorth({ accounts: d.accounts, transactions: d.transactions, assets: d.assets, holdings: d.holdings, investmentTx: d.investmentTx, asOf: addDays(range.start, -1) }).netWorth;
    sections.push({
      id: 'wealth',
      title: 'Net worth',
      metrics: [
        { label: 'Net worth at end', value: nwEnd, prev: nwStart, format: 'money' },
        { label: 'Change', value: nwEnd - nwStart, prev: null, format: 'money' },
      ],
      notes: ['Asset values use their current valuations; account balances are reconstructed from transactions.'],
    });
  }

  // Business
  if (d.businesses.length) {
    const pl = profitAndLoss(d.sales, d.bizExpenses, range);
    const ppl = profitAndLoss(d.sales, d.bizExpenses, prev);
    if (pl.orders || ppl.orders || pl.operatingExpenses) {
      sections.push({
        id: 'business',
        title: 'Business',
        metrics: [
          { label: 'Revenue', value: pl.netRevenue, prev: ppl.netRevenue, format: 'money' },
          { label: 'Net profit', value: pl.netProfit, prev: ppl.netProfit, format: 'money' },
          { label: 'Orders', value: pl.orders, prev: ppl.orders, format: 'count' },
          { label: 'Net margin', value: pl.netMargin, prev: ppl.netMargin, format: 'percent' },
        ],
        notes: [],
      });
    }
  }

  // Productivity
  const doneIn = (r: DateRange) => d.tasks.filter((t) => t.status === 'done' && t.completedAt && inRange(isoDateInTz(t.completedAt), r)).length;
  const focus = sumMinutes(x.timeEntries, range);
  const pfocus = sumMinutes(x.timeEntries, prev);
  const habitRate = (r: DateRange) => {
    let scheduled = 0;
    let done = 0;
    const logs = new Set(x.habitLogs.map((l) => `${l.habitId}|${l.date}`));
    for (const h of x.habits.filter((h) => h.active && h.schedule !== 'weekly')) {
      for (let day = r.start; day <= (r.end > ref ? ref : r.end); day = addDays(day, 1)) {
        if (day < h.createdDate || !isScheduled(h, day)) continue;
        scheduled++;
        if (logs.has(`${h.id}|${day}`)) done++;
      }
    }
    return scheduled ? done / scheduled : null;
  };
  const tasksDone = doneIn(range);
  if (tasksDone || focus || x.habits.length || doneIn(prev)) {
    const best = x.habits.filter((h) => h.active).map((h) => ({ h, s: habitStats(h, x.habitLogs, ref) })).sort((a, b) => b.s.current - a.s.current)[0];
    sections.push({
      id: 'productivity',
      title: 'Productivity',
      metrics: [
        { label: 'Tasks completed', value: tasksDone, prev: doneIn(prev), format: 'count' },
        { label: 'Focus time', value: focus, prev: pfocus, format: 'hours' },
        { label: 'Habit completion', value: habitRate(range), prev: habitRate(prev), format: 'percent' },
      ],
      notes: best && best.s.current > 1 ? [`Longest active streak: ${best.h.name}, ${best.s.current} days.`] : [],
    });
  }

  // Learning
  const study = sumMinutes(x.studySessions, range);
  const pstudy = sumMinutes(x.studySessions, prev);
  if (study || pstudy) {
    const assess = x.studySessions.filter((s) => s.kind === 'assessment' && typeof s.score === 'number' && inRange(s.date, range));
    sections.push({
      id: 'learning',
      title: 'Learning',
      metrics: [
        { label: 'Study time', value: study, prev: pstudy, format: 'hours' },
        { label: 'Sessions', value: x.studySessions.filter((s) => inRange(s.date, range)).length, prev: x.studySessions.filter((s) => inRange(s.date, prev)).length, format: 'count' },
      ],
      notes: assess.length ? [`Assessments: ${assess.map((a) => `${a.subject} ${a.score}%`).join(', ')}.`] : [],
    });
  }

  // Goals
  const activeGoals = x.goals.filter((g) => g.status === 'active');
  if (activeGoals.length) {
    sections.push({
      id: 'goals',
      title: 'Goals',
      metrics: [],
      notes: activeGoals.map((g) => {
        const st = goalStatus(g, ref);
        const pace = { done: 'achieved', ahead: 'ahead of pace', on_track: 'on pace', behind: 'behind pace', overdue: 'past its target date', no_deadline: 'no deadline' }[st.pace];
        return `${g.title}: ${Math.round(st.progress * 100)}% (${pace}).`;
      }),
    });
  }

  const insights = generateInsights(d, ref);
  return {
    period,
    range,
    prev,
    label,
    sections,
    wins: insights.filter((i) => i.severity === 'positive').map((i) => i.title),
    attention: insights.filter((i) => i.severity === 'critical' || i.severity === 'warning').map((i) => i.title),
    partial: range.end > ref,
  };
}

export function reviewToMarkdown(r: Review, fmt: (m: ReviewMetric, v: number | null) => string, title: string): string {
  const out: string[] = [`# ${title}`, '', `_${r.range.start} to ${r.range.end}${r.partial ? ' (in progress)' : ''}. Generated by ZONA from recorded data._`, ''];
  for (const s of r.sections) {
    out.push(`## ${s.title}`, '');
    for (const m of s.metrics) out.push(`- **${m.label}:** ${fmt(m, m.value)}${m.prev !== null ? ` (previous: ${fmt(m, m.prev)})` : ''}`);
    for (const n of s.notes) out.push(`- ${n}`);
    out.push('');
  }
  if (r.wins.length) out.push('## Wins', '', ...r.wins.map((w) => `- ${w}`), '');
  if (r.attention.length) out.push('## Needs attention', '', ...r.attention.map((w) => `- ${w}`), '');
  out.push('## Reflection', '', '- What went well:', '- What to change:', '- Focus for next period:', '');
  return out.join('\n');
}

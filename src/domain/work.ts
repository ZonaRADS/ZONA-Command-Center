/** Employment, education and productivity calculations. */
import { type ISODate, addDays, diffDays, startOfWeek, weekday } from '@/lib/dates';
import type { Minor } from '@/lib/money';
import type { Employer, Goal, Habit, HabitLog, Shift, StudySession, Task, WithId } from '@/data/types';

// ── Employment ──────────────────────────────────────────────────────────────

export const PAY_PERIODS_PER_YEAR: Record<Employer['payFrequency'], number> = { weekly: 52, biweekly: 26, semimonthly: 24, monthly: 12 };

/** Splits weekly hours into regular and overtime using the employer's weekly threshold (default 40). */
export function weeklyHours(shifts: Shift[], weekStart: ISODate, threshold = 40) {
  const end = addDays(weekStart, 6);
  const total = shifts.filter((s) => s.date >= weekStart && s.date <= end).reduce((sum, s) => sum + s.hours, 0);
  return { total, regular: Math.min(total, threshold), overtime: Math.max(0, total - threshold) };
}

export interface PaycheckEstimate {
  regularHours: number;
  overtimeHours: number;
  gross: Minor;
  estDeductions: Minor;
  estNet: Minor;
  estimated: true;
}

/** Gross pay for hours. Overtime is computed per calendar week (Mon–Sun). Deductions are a user-provided estimate. */
export function estimatePaycheck(employer: Employer, shifts: Shift[], periodStart: ISODate, periodEnd: ISODate): PaycheckEstimate {
  let regular = 0;
  let overtime = 0;
  if (employer.payType === 'salary') {
    const gross = Math.round(employer.rate / PAY_PERIODS_PER_YEAR[employer.payFrequency]);
    const ded = Math.round(gross * employer.estDeductionRate);
    return { regularHours: 0, overtimeHours: 0, gross, estDeductions: ded, estNet: gross - ded, estimated: true };
  }
  const inPeriod = shifts.filter((s) => s.date >= periodStart && s.date <= periodEnd);
  const weeks = new Map<ISODate, number>();
  for (const s of inPeriod) weeks.set(startOfWeek(s.date), (weeks.get(startOfWeek(s.date)) ?? 0) + s.hours);
  for (const hours of weeks.values()) {
    regular += Math.min(hours, employer.overtimeThresholdWeekly || 40);
    overtime += Math.max(0, hours - (employer.overtimeThresholdWeekly || 40));
  }
  const gross = Math.round(regular * employer.rate + overtime * employer.rate * (employer.overtimeMultiplier || 1.5));
  const ded = Math.round(gross * employer.estDeductionRate);
  return { regularHours: regular, overtimeHours: overtime, gross, estDeductions: ded, estNet: gross - ded, estimated: true };
}

export function overtimePay(rate: Minor, hours: number, multiplier = 1.5): Minor {
  return Math.round(rate * hours * multiplier);
}

/** Annualized gross for an employer, from salary or from average weekly hours. */
export function annualProjection(employer: Employer, avgWeeklyHours: number): Minor {
  if (employer.payType === 'salary') return employer.rate;
  const threshold = employer.overtimeThresholdWeekly || 40;
  const reg = Math.min(avgWeeklyHours, threshold);
  const ot = Math.max(0, avgWeeklyHours - threshold);
  return Math.round((reg * employer.rate + ot * employer.rate * (employer.overtimeMultiplier || 1.5)) * 52);
}

// ── Habits ──────────────────────────────────────────────────────────────────

export function isScheduled(h: Habit, d: ISODate): boolean {
  const dow = weekday(d);
  if (h.schedule === 'daily' || h.schedule === 'weekly') return true;
  if (h.schedule === 'weekdays') return dow >= 1 && dow <= 5;
  return (h.days ?? []).includes(dow);
}

export interface HabitStats {
  current: number;
  best: number;
  last30Rate: number | null;
  doneToday: boolean;
}

/** Streaks count consecutive scheduled days completed; today being unchecked does not break the streak yet. */
export function habitStats(h: WithId<Habit>, logs: HabitLog[], ref: ISODate): HabitStats {
  const done = new Set(logs.filter((l) => l.habitId === h.id).map((l) => l.date));
  if (h.schedule === 'weekly') {
    const target = h.timesPerWeek ?? 1;
    let current = 0;
    let wk = startOfWeek(ref);
    const countWeek = (start: ISODate) => [...Array(7)].filter((_, i) => done.has(addDays(start, i))).length;
    if (countWeek(wk) >= target) current++;
    wk = addDays(wk, -7);
    for (let i = 0; i < 520 && countWeek(wk) >= target; i++, wk = addDays(wk, -7)) current++;
    const last30 = [...Array(30)].filter((_, i) => done.has(addDays(ref, -i))).length;
    return { current, best: current, last30Rate: Math.min(1, last30 / ((30 / 7) * target)), doneToday: done.has(ref) };
  }
  let current = 0;
  let d = done.has(ref) ? ref : addDays(ref, -1);
  for (let i = 0; i < 3650; i++, d = addDays(d, -1)) {
    if (d < h.createdDate) break;
    if (!isScheduled(h, d)) continue;
    if (done.has(d)) current++;
    else break;
  }
  let best = 0;
  let run = 0;
  const sorted = [...done].sort();
  if (sorted.length) {
    for (let cur = sorted[0]!; cur <= ref; cur = addDays(cur, 1)) {
      if (!isScheduled(h, cur)) continue;
      if (done.has(cur)) best = Math.max(best, ++run);
      else run = 0;
    }
  }
  let scheduled = 0;
  let completed = 0;
  for (let i = 0; i < 30; i++) {
    const day = addDays(ref, -i);
    if (day < h.createdDate || !isScheduled(h, day)) continue;
    scheduled++;
    if (done.has(day)) completed++;
  }
  return { current, best: Math.max(best, current), last30Rate: scheduled ? completed / scheduled : null, doneToday: done.has(ref) };
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export const PRIORITY_RANK: Record<Task['priority'], number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function sortTasks<T extends Task>(tasks: T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) ||
      (a.due ?? '9999').localeCompare(b.due ?? '9999') ||
      PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
      (a.order ?? 0) - (b.order ?? 0),
  );
}

export function isOverdue(t: Task, ref: ISODate): boolean {
  return t.status !== 'done' && !!t.due && t.due < ref;
}

// ── Learning ────────────────────────────────────────────────────────────────

export function studyStreak(sessions: StudySession[], ref: ISODate): number {
  const days = new Set(sessions.map((s) => s.date));
  let streak = 0;
  let d = days.has(ref) ? ref : addDays(ref, -1);
  while (days.has(d) && streak < 3650) {
    streak++;
    d = addDays(d, -1);
  }
  return streak;
}

export function minutesBy<T extends { date: ISODate; minutes: number }>(items: T[], key: (t: T) => string, from?: ISODate): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) {
    if (from && it.date < from) continue;
    const k = key(it);
    m.set(k, (m.get(k) ?? 0) + it.minutes);
  }
  return m;
}

export function goalExpectedProgress(startDate: ISODate, targetDate: ISODate | undefined, ref: ISODate): number | null {
  if (!targetDate) return null;
  const total = diffDays(targetDate, startDate);
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, diffDays(ref, startDate) / total));
}

export interface GoalStatus {
  /** 0..1 share of the distance from start to target that has been covered. */
  progress: number;
  /** Expected share by today if progressing linearly to the target date, or null without a target date. */
  expected: number | null;
  pace: 'done' | 'ahead' | 'on_track' | 'behind' | 'no_deadline' | 'overdue';
  remaining: number;
  /** Needed change per 30 days to finish on time, or null. */
  neededPer30: number | null;
}

/** Works for decreasing goals too (e.g. debt down from 10k to 0): progress is measured along start→target. */
export function goalStatus(g: Pick<Goal, 'startValue' | 'currentValue' | 'targetValue' | 'startDate' | 'targetDate' | 'status'>, ref: ISODate, current = g.currentValue): GoalStatus {
  const start = g.startValue ?? 0;
  const span = g.targetValue - start;
  const progress = span === 0 ? (current === g.targetValue ? 1 : 0) : Math.min(1, Math.max(0, (current - start) / span));
  const expected = goalExpectedProgress(g.startDate, g.targetDate, ref);
  const remaining = g.targetValue - current;
  const daysLeft = g.targetDate ? diffDays(g.targetDate, ref) : null;
  const neededPer30 = daysLeft !== null && daysLeft > 0 && progress < 1 ? (remaining / daysLeft) * 30 : null;
  let pace: GoalStatus['pace'];
  if (progress >= 1 || g.status === 'completed') pace = 'done';
  else if (expected === null) pace = 'no_deadline';
  else if (daysLeft !== null && daysLeft < 0) pace = 'overdue';
  else if (progress >= expected + 0.05) pace = 'ahead';
  else if (progress >= expected - 0.05) pace = 'on_track';
  else pace = 'behind';
  return { progress, expected, pace, remaining, neededPer30 };
}

/**
 * Best-effort current pay period. Weekly/biweekly periods end the day before the next payday when one is set
 * (payroll lag varies by employer, so this is labeled an estimate in the UI). Semimonthly uses 1–15 / 16–end,
 * monthly uses the calendar month.
 */
export function currentPayPeriod(e: Pick<Employer, 'payFrequency' | 'nextPayDate'>, ref: ISODate): { start: ISODate; end: ISODate } {
  if (e.payFrequency === 'semimonthly') {
    const day = Number(ref.slice(8, 10));
    const ym = ref.slice(0, 8);
    if (day <= 15) return { start: `${ym}01`, end: `${ym}15` };
    const y = Number(ref.slice(0, 4));
    const m = Number(ref.slice(5, 7));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { start: `${ym}16`, end: `${ym}${String(last).padStart(2, '0')}` };
  }
  if (e.payFrequency === 'monthly') {
    const y = Number(ref.slice(0, 4));
    const m = Number(ref.slice(5, 7));
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { start: `${ref.slice(0, 8)}01`, end: `${ref.slice(0, 8)}${String(last).padStart(2, '0')}` };
  }
  const len = e.payFrequency === 'weekly' ? 7 : 14;
  if (e.nextPayDate) {
    // Walk the anchor so that ref falls inside (end-len, end].
    let end = addDays(e.nextPayDate, -1);
    while (end < ref) end = addDays(end, len);
    while (addDays(end, -len) >= ref) end = addDays(end, -len);
    return { start: addDays(end, -len + 1), end };
  }
  const start = startOfWeek(ref);
  return { start: e.payFrequency === 'weekly' ? start : addDays(start, -7), end: addDays(start, 6) };
}

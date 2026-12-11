/**
 * Deterministic insight engine. Produces observations only from data that exists —
 * every insight carries the numbers it was derived from, and nothing is inferred from gaps.
 */
import type { RobloxGameStats } from '@shared/protocol';
import { type ISODate, addDays, diffDays, formatDate, monthKey, previousRange, rangeFor, relativeDays } from '@/lib/dates';
import { formatMoney, formatNumber, formatPercent } from '@/lib/money';
import type {
  Account,
  Alert,
  AiTool,
  Asset,
  Budget,
  BizExpense,
  Business,
  CalendarEvent,
  Category,
  Certification,
  DocumentRef,
  Goal,
  Holding,
  InvestmentTx,
  Invoice,
  Milestone,
  Project,
  Recurring,
  Sale,
  Settings,
  Task,
  Transaction,
  WithId,
} from '@/data/types';
import { accountBalances, budgetStatus, cashFlow, isLiability, LIQUID_KINDS, upcomingRecurring } from './finance';
import { profitAndLoss } from './business';
import { computeNetWorth, milestoneProgress } from './wealth';
import { goalExpectedProgress } from './work';
import { unusualDecline } from './roblox';

export type Severity = 'critical' | 'warning' | 'info' | 'positive';
export type Area = 'finance' | 'wealth' | 'business' | 'roblox' | 'projects' | 'tasks' | 'calendar' | 'goals' | 'ai' | 'life' | 'system' | 'learning';

export interface Insight {
  key: string;
  severity: Severity;
  area: Area;
  title: string;
  body?: string;
  link?: string;
  date?: ISODate;
  notify?: keyof Settings['notifications'];
}

export interface InsightData {
  settings: Settings;
  accounts: WithId<Account>[];
  transactions: WithId<Transaction>[];
  categories: WithId<Category>[];
  budgets: WithId<Budget>[];
  recurring: WithId<Recurring>[];
  assets: WithId<Asset>[];
  holdings: WithId<Holding>[];
  investmentTx: WithId<InvestmentTx>[];
  businesses: WithId<Business>[];
  sales: WithId<Sale>[];
  bizExpenses: WithId<BizExpense>[];
  invoices: WithId<Invoice>[];
  projects: WithId<Project>[];
  milestones: WithId<Milestone>[];
  tasks: WithId<Task>[];
  events: WithId<CalendarEvent>[];
  goals: WithId<Goal>[];
  aiTools: WithId<AiTool>[];
  documents: WithId<DocumentRef>[];
  certifications: WithId<Certification>[];
  alerts: WithId<Alert>[];
  roblox?: RobloxGameStats[];
}

const SEV_RANK: Record<Severity, number> = { critical: 0, warning: 1, positive: 2, info: 3 };

export function generateInsights(d: InsightData, ref: ISODate, now = Date.now()): Insight[] {
  const out: Insight[] = [];
  const lead = Math.max(1, d.settings.notifications.leadDays || 3);
  const money = (v: number) => formatMoney(v, { currency: d.settings.currency, noCents: Math.abs(v) >= 100000 });
  const catName = (id: string) => d.categories.find((c) => c.id === id)?.name ?? 'Uncategorized';

  // ── Spending vs previous month (same elapsed days) ──
  const mtd = rangeFor('mtd', ref);
  const elapsed = diffDays(ref, mtd.start) + 1;
  const prevStart = addDays(mtd.start, -1).slice(0, 7) + '-01';
  const prevRange = { start: prevStart, end: addDays(prevStart, elapsed - 1) };
  const cur = cashFlow(d.transactions, mtd);
  const prev = cashFlow(d.transactions, prevRange);
  if (prev.expenses > 0 && cur.expenses > 0 && elapsed >= 5) {
    const change = (cur.expenses - prev.expenses) / prev.expenses;
    if (change >= 0.15)
      out.push({
        key: `spend-up-${monthKey(ref)}`,
        severity: change >= 0.35 ? 'warning' : 'info',
        area: 'finance',
        title: `Spending is up ${formatPercent(change, 0)} vs. last month`,
        body: `${money(cur.expenses)} in the first ${elapsed} days, compared with ${money(prev.expenses)} over the same days last month.`,
        link: '/finance',
      });
    else if (change <= -0.15)
      out.push({
        key: `spend-down-${monthKey(ref)}`,
        severity: 'positive',
        area: 'finance',
        title: `Spending is down ${formatPercent(-change, 0)} vs. last month`,
        body: `${money(cur.expenses)} so far versus ${money(prev.expenses)} at this point last month.`,
        link: '/finance',
      });
  }

  // ── Budgets ──
  for (const b of budgetStatus(d.budgets, d.transactions, monthKey(ref))) {
    if (b.state === 'over')
      out.push({ key: `budget-over-${b.budgetId}-${monthKey(ref)}`, severity: 'warning', area: 'finance', title: `${catName(b.categoryId)} budget exceeded`, body: `${money(b.spent)} spent of ${money(b.available)} (${money(-b.remaining)} over).`, link: '/finance?tab=budgets', notify: 'budgets' });
    else if (b.state === 'warning')
      out.push({ key: `budget-warn-${b.budgetId}-${monthKey(ref)}`, severity: 'info', area: 'finance', title: `${catName(b.categoryId)} budget is ${formatPercent(b.ratio, 0)} used`, body: `${money(b.remaining)} left for the rest of the month.`, link: '/finance?tab=budgets', notify: 'budgets' });
  }

  // ── Upcoming bills / subscriptions + cash coverage ──
  const upcoming = upcomingRecurring(d.recurring, ref, 30);
  for (const u of upcoming.filter((x) => x.kind === 'expense' && diffDays(x.date, ref) <= lead)) {
    out.push({
      key: `bill-${u.recurringId}-${u.date}`,
      severity: u.date < ref ? 'warning' : 'info',
      area: 'finance',
      title: u.date < ref ? `${u.name} is overdue` : `${u.name} due ${relativeDays(u.date, ref).toLowerCase()}`,
      body: `${money(u.amount)}${u.isSubscription ? ' subscription' : ''} · ${formatDate(u.date)}`,
      link: '/finance?tab=recurring',
      date: u.date,
      notify: u.isSubscription ? 'renewals' : 'bills',
    });
  }
  for (const r of d.recurring) {
    if (r.isSubscription && r.cancelBy && r.active && diffDays(r.cancelBy, ref) >= 0 && diffDays(r.cancelBy, ref) <= lead + 4)
      out.push({ key: `cancel-${r.id}-${r.cancelBy}`, severity: 'warning', area: 'finance', title: `Decide on ${r.name} before ${formatDate(r.cancelBy, 'short')}`, body: 'You set a cancellation reminder for this subscription.', link: '/finance?tab=recurring', notify: 'renewals' });
  }
  const balances = accountBalances(d.accounts, d.transactions);
  const liquid = d.accounts.filter((a) => LIQUID_KINDS.has(a.kind) && !a.archived).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  const due14 = upcoming.filter((u) => diffDays(u.date, ref) <= 14);
  const out14 = due14.filter((u) => u.kind === 'expense').reduce((s, u) => s + u.amount, 0);
  const in14 = due14.filter((u) => u.kind === 'income').reduce((s, u) => s + u.amount, 0);
  if (d.accounts.length > 0 && out14 > 0 && liquid + in14 < out14)
    out.push({ key: `cash-cover-${ref}`, severity: 'critical', area: 'finance', title: 'Cash may not cover the next 14 days of bills', body: `${money(out14)} scheduled out vs. ${money(liquid)} available plus ${money(in14)} scheduled in. Based only on recurring items you entered.`, link: '/finance', notify: 'bills' });

  // ── Credit utilization ──
  for (const a of d.accounts) {
    if (a.kind !== 'credit_card' || !a.creditLimit || a.archived) continue;
    const util = (balances.get(a.id) ?? 0) / a.creditLimit;
    if (util >= 0.5) out.push({ key: `util-${a.id}-${monthKey(ref)}`, severity: util >= 0.8 ? 'warning' : 'info', area: 'finance', title: `${a.name} utilization is ${formatPercent(util, 0)}`, body: `${money(balances.get(a.id) ?? 0)} of ${money(a.creditLimit)} limit.`, link: '/finance?tab=accounts' });
  }

  // ── Net worth milestones ──
  if (d.accounts.length + d.assets.length + d.holdings.length > 0) {
    const nw = computeNetWorth({ accounts: d.accounts, transactions: d.transactions, assets: d.assets, holdings: d.holdings, investmentTx: d.investmentTx });
    const ms = milestoneProgress(nw.netWorth, d.settings.netWorthMilestones);
    if (ms.next && ms.next.progress >= 0.9)
      out.push({ key: `nw-near-${ms.next.target}`, severity: 'positive', area: 'wealth', title: `${formatPercent(ms.next.progress, 0)} of the way to ${money(ms.next.target)} net worth`, body: `${money(ms.next.target - nw.netWorth)} to go.`, link: '/wealth', notify: 'milestones' });
    const debtAccounts = d.accounts.filter((a) => isLiability(a.kind));
    if (debtAccounts.length && nw.debtToAsset !== null && nw.debtToAsset > 0.6)
      out.push({ key: `dta-${monthKey(ref)}`, severity: 'warning', area: 'wealth', title: `Debt is ${formatPercent(nw.debtToAsset, 0)} of assets`, body: `${money(nw.liabilities)} owed against ${money(nw.assets)} in assets.`, link: '/wealth' });
  }

  // ── Business ──
  const last30 = rangeFor('30d', ref);
  const prev30 = previousRange(last30);
  for (const b of d.businesses.filter((x) => x.status === 'active')) {
    const sales = d.sales.filter((s) => s.businessId === b.id);
    const exp = d.bizExpenses.filter((e) => e.businessId === b.id);
    const nowPl = profitAndLoss(sales, exp, last30, b.taxReserveRate);
    const prevPl = profitAndLoss(sales, exp, prev30, b.taxReserveRate);
    if (prevPl.netProfit > 0 && nowPl.netProfit > prevPl.netProfit * 1.2)
      out.push({ key: `biz-up-${b.id}-${ref}`, severity: 'positive', area: 'business', title: `${b.name} profit up ${formatPercent((nowPl.netProfit - prevPl.netProfit) / prevPl.netProfit, 0)}`, body: `${money(nowPl.netProfit)} in the last 30 days vs. ${money(prevPl.netProfit)} the 30 days before.`, link: '/business', notify: 'business' });
    if (prevPl.netRevenue > 0 && nowPl.netRevenue < prevPl.netRevenue * 0.75)
      out.push({ key: `biz-down-${b.id}-${ref}`, severity: 'warning', area: 'business', title: `${b.name} revenue down ${formatPercent((prevPl.netRevenue - nowPl.netRevenue) / prevPl.netRevenue, 0)}`, body: `${money(nowPl.netRevenue)} in the last 30 days vs. ${money(prevPl.netRevenue)} before.`, link: '/business', notify: 'business' });
    if (b.monthlyRevenueTarget && elapsed >= 10) {
      const mtdPl = profitAndLoss(sales, exp, mtd, b.taxReserveRate);
      const pace = mtdPl.netRevenue / (elapsed / 30);
      if (pace < b.monthlyRevenueTarget * 0.8)
        out.push({ key: `biz-target-${b.id}-${monthKey(ref)}`, severity: 'info', area: 'business', title: `${b.name} is pacing below its revenue target`, body: `On pace for about ${money(Math.round(pace))} vs. a ${money(b.monthlyRevenueTarget)} target (simple linear pace).`, link: '/business', notify: 'business' });
    }
  }
  for (const inv of d.invoices) {
    if (inv.status === 'sent' && inv.dueDate < ref)
      out.push({ key: `inv-overdue-${inv.id}`, severity: 'warning', area: 'business', title: `Invoice ${inv.number} is overdue`, body: `${money(inv.amount)} from ${inv.customer}, due ${formatDate(inv.dueDate)}.`, link: '/business?tab=invoices', notify: 'business' });
  }

  // ── Roblox ──
  for (const g of d.roblox ?? []) {
    if (g.lastOkAt && now - g.lastOkAt > 6 * 3600_000)
      out.push({ key: `rbx-stale-${g.universeId}`, severity: 'warning', area: 'roblox', title: `${g.name} stats are stale`, body: `Last successful update ${Math.round((now - g.lastOkAt) / 3600_000)} hours ago.`, link: `/roblox/${g.universeId}`, notify: 'integrations' });
    if (g.recordPeakAt && now - g.recordPeakAt < 24 * 3600_000 && g.recordPeak > 0)
      out.push({ key: `rbx-record-${g.universeId}-${g.recordPeak}`, severity: 'positive', area: 'roblox', title: `${g.name} reached a new observed record`, body: `${formatNumber(g.recordPeak)} concurrent players observed (sampled peak, not Roblox's exact peak).`, link: `/roblox/${g.universeId}`, notify: 'roblox' });
    if (unusualDecline(g.playing, g.avgWeek))
      out.push({ key: `rbx-drop-${g.universeId}-${ref}`, severity: 'warning', area: 'roblox', title: `${g.name} activity is unusually low`, body: `${formatNumber(g.playing ?? 0)} playing now vs. a 7-day observed average of ${formatNumber(Math.round(g.avgWeek ?? 0))}.`, link: `/roblox/${g.universeId}`, notify: 'roblox' });
  }
  for (const a of d.alerts.filter((x) => !x.dismissed && now - x.createdAt < 7 * 86400_000)) {
    out.push({ key: `alert-${a.id}`, severity: a.severity === 'critical' ? 'critical' : a.severity, area: a.kind.startsWith('roblox') ? 'roblox' : 'system', title: a.title, body: a.body, link: a.universeId ? `/roblox/${a.universeId}` : undefined, notify: a.kind.startsWith('roblox') ? 'roblox' : undefined });
  }

  // ── Projects ──
  for (const p of d.projects.filter((x) => x.status === 'active')) {
    if (p.dueDate) {
      const days = diffDays(p.dueDate, ref);
      if (days < 0) out.push({ key: `proj-late-${p.id}`, severity: 'warning', area: 'projects', title: `${p.name} is past its due date`, body: `Due ${formatDate(p.dueDate)}.`, link: `/projects/${p.id}`, notify: 'deadlines' });
      else if (days <= Math.max(lead, 7)) out.push({ key: `proj-due-${p.id}-${p.dueDate}`, severity: 'info', area: 'projects', title: `${p.name} is due ${relativeDays(p.dueDate, ref).toLowerCase()}`, link: `/projects/${p.id}`, notify: 'deadlines' });
    }
    const related = d.tasks.filter((t) => t.projectId === p.id);
    const lastActivity = Math.max(p._updatedAt ?? 0, ...related.map((t) => t._updatedAt ?? 0));
    if (lastActivity > 0 && now - lastActivity > 14 * 86400_000)
      out.push({ key: `proj-idle-${p.id}-${monthKey(ref)}`, severity: 'info', area: 'projects', title: `No recorded progress on ${p.name} in ${Math.floor((now - lastActivity) / 86400_000)} days`, link: `/projects/${p.id}` });
  }
  for (const m of d.milestones.filter((x) => !x.done && x.dueDate)) {
    const days = diffDays(m.dueDate!, ref);
    if (days >= 0 && days <= lead) out.push({ key: `ms-${m.id}`, severity: 'info', area: 'projects', title: `Milestone "${m.title}" due ${relativeDays(m.dueDate!, ref).toLowerCase()}`, link: `/projects/${m.projectId}`, notify: 'deadlines' });
  }

  // ── Tasks ──
  const open = d.tasks.filter((t) => t.status !== 'done');
  const overdue = open.filter((t) => t.due && t.due < ref);
  if (overdue.length) out.push({ key: `tasks-overdue-${ref}-${overdue.length}`, severity: 'warning', area: 'tasks', title: `${overdue.length} overdue ${overdue.length === 1 ? 'task' : 'tasks'}`, body: overdue.slice(0, 3).map((t) => t.title).join(' · '), link: '/tasks', notify: 'deadlines' });
  const dueToday = open.filter((t) => t.due === ref);
  if (dueToday.length) out.push({ key: `tasks-today-${ref}`, severity: 'info', area: 'tasks', title: `${dueToday.length} ${dueToday.length === 1 ? 'task' : 'tasks'} due today`, body: dueToday.slice(0, 3).map((t) => t.title).join(' · '), link: '/tasks' });

  // ── Calendar ──
  for (const e of d.events.filter((x) => x.date >= ref && diffDays(x.date, ref) <= 1)) {
    out.push({ key: `event-${e.id}-${e.date}`, severity: 'info', area: 'calendar', title: `${e.title} ${e.date === ref ? 'today' : 'tomorrow'}${e.startTime ? ` at ${e.startTime}` : ''}`, link: '/calendar', notify: 'events', date: e.date });
  }

  // ── Goals ──
  for (const g of d.goals.filter((x) => x.status === 'active')) {
    const span = g.targetValue - (g.startValue ?? 0);
    const progress = span !== 0 ? (g.currentValue - (g.startValue ?? 0)) / span : 0;
    const expected = goalExpectedProgress(g.startDate, g.targetDate, ref);
    if (progress >= 1) out.push({ key: `goal-done-${g.id}`, severity: 'positive', area: 'goals', title: `Goal reached: ${g.title}`, body: 'Mark it complete to log it in your history.', link: '/goals', notify: 'goals' });
    else if (progress >= 0.85) out.push({ key: `goal-near-${g.id}`, severity: 'positive', area: 'goals', title: `${g.title} is ${formatPercent(progress, 0)} complete`, link: '/goals', notify: 'goals' });
    else if (expected !== null && expected - progress > 0.2)
      out.push({ key: `goal-behind-${g.id}-${monthKey(ref)}`, severity: 'warning', area: 'goals', title: `${g.title} is behind schedule`, body: `${formatPercent(progress, 0)} complete vs. ${formatPercent(expected, 0)} expected by now (linear schedule).`, link: '/goals', notify: 'goals' });
  }

  // ── AI subscriptions, documents, certifications ──
  for (const t of d.aiTools.filter((x) => x.status !== 'cancelled' && x.renewalDate)) {
    const days = diffDays(t.renewalDate!, ref);
    if (days >= 0 && days <= lead + 2) out.push({ key: `ai-renew-${t.id}-${t.renewalDate}`, severity: 'info', area: 'ai', title: `${t.name} renews ${relativeDays(t.renewalDate!, ref).toLowerCase()}`, body: money(t.cost), link: '/ai', notify: 'renewals' });
  }
  for (const doc of d.documents.filter((x) => x.expires)) {
    const days = diffDays(doc.expires!, ref);
    if (days <= 30) out.push({ key: `doc-exp-${doc.id}-${doc.expires}`, severity: days < 0 ? 'warning' : 'info', area: 'life', title: days < 0 ? `${doc.title} has expired` : `${doc.title} expires ${relativeDays(doc.expires!, ref).toLowerCase()}`, link: '/life?tab=documents', notify: 'renewals' });
  }
  for (const c of d.certifications.filter((x) => x.expires)) {
    const days = diffDays(c.expires!, ref);
    if (days >= 0 && days <= 45) out.push({ key: `cert-${c.id}`, severity: 'info', area: 'learning', title: `${c.name} certification expires ${relativeDays(c.expires!, ref).toLowerCase()}`, link: '/learning' });
  }

  // ── Backups ──
  const last = d.settings.lastBackupAt;
  if (d.transactions.length + d.tasks.length + d.accounts.length > 20 && (!last || now - last > 30 * 86400_000))
    out.push({ key: `backup-${monthKey(ref)}`, severity: 'info', area: 'system', title: last ? 'Your last backup is over 30 days old' : 'You have not created a backup yet', body: 'Download an encrypted backup from Settings → Data.', link: '/settings?tab=data', notify: 'backups' });

  return out.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
}

/** A short natural-language daily briefing built from the same numbers. */
export function dailyBriefing(d: InsightData, ref: ISODate): string[] {
  const lines: string[] = [];
  const money = (v: number) => formatMoney(v, { currency: d.settings.currency, noCents: true });
  const open = d.tasks.filter((t) => t.status !== 'done');
  const today = open.filter((t) => t.due === ref).length;
  const overdue = open.filter((t) => t.due && t.due < ref).length;
  if (open.length) lines.push(`${today} ${today === 1 ? 'task is' : 'tasks are'} due today${overdue ? ` and ${overdue} ${overdue === 1 ? 'is' : 'are'} overdue` : ''}.`);
  const events = d.events.filter((e) => e.date === ref);
  if (events.length) lines.push(`${events.length} calendar ${events.length === 1 ? 'event' : 'events'} today: ${events.slice(0, 2).map((e) => e.title).join(', ')}${events.length > 2 ? '…' : ''}.`);
  const bills = upcomingRecurring(d.recurring, ref, 7).filter((u) => u.kind === 'expense');
  if (bills.length) lines.push(`${bills.length} ${bills.length === 1 ? 'bill' : 'bills'} totaling ${money(bills.reduce((s, b) => s + b.amount, 0))} due in the next 7 days.`);
  const mtd = cashFlow(d.transactions, rangeFor('mtd', ref));
  if (mtd.income || mtd.expenses) lines.push(`Month to date: ${money(mtd.income)} in, ${money(mtd.expenses)} out (${mtd.net >= 0 ? '+' : ''}${money(mtd.net)} net).`);
  const playing = (d.roblox ?? []).reduce((s, g) => s + (g.playing ?? 0), 0);
  if (d.roblox?.length) lines.push(`${formatNumber(playing)} players currently in your tracked Roblox experiences.`);
  return lines;
}

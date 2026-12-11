import { useMemo } from 'react';
import { today } from '@/lib/dates';
import { type InsightData, generateInsights } from '@/domain/insights';
import { useSettings } from './settings';
import { useCollection } from './store';
import { useRobloxSummary } from './remote';
import type {
  Account,
  AiTool,
  Alert,
  Asset,
  BizExpense,
  Budget,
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
  NotificationState,
  Project,
  Recurring,
  Sale,
  Task,
  Transaction,
  RobloxGame,
} from './types';
import { DEFAULT_CATEGORIES } from '@/domain/finance';

/** Categories with built-in defaults (defaults are virtual until the owner edits them). */
export function useCategories(includeArchived = false) {
  const stored = useCollection<Category>('categories');
  return useMemo(() => {
    const ids = new Set(stored.map((c) => c.id));
    return [...stored, ...DEFAULT_CATEGORIES.filter((c) => !ids.has(c.id))].filter((c) => includeArchived || !c.archived);
  }, [stored, includeArchived]);
}

export function useInsightData(): InsightData {
  const settings = useSettings();
  const accounts = useCollection<Account>('accounts');
  const transactions = useCollection<Transaction>('transactions');
  const categories = useCategories();
  const budgets = useCollection<Budget>('budgets');
  const recurring = useCollection<Recurring>('recurring');
  const assets = useCollection<Asset>('assets');
  const holdings = useCollection<Holding>('holdings');
  const investmentTx = useCollection<InvestmentTx>('investmentTx');
  const businesses = useCollection<Business>('businesses');
  const sales = useCollection<Sale>('sales');
  const bizExpenses = useCollection<BizExpense>('bizExpenses');
  const invoices = useCollection<Invoice>('invoices');
  const projects = useCollection<Project>('projects');
  const milestones = useCollection<Milestone>('milestones');
  const tasks = useCollection<Task>('tasks');
  const events = useCollection<CalendarEvent>('events');
  const goals = useCollection<Goal>('goals');
  const aiTools = useCollection<AiTool>('aiTools');
  const documents = useCollection<DocumentRef>('documents');
  const certifications = useCollection<Certification>('certifications');
  const alerts = useCollection<Alert>('alerts');
  const roblox = useRobloxSummary();
  const robloxGames = useCollection<RobloxGame>('robloxGames');
  return useMemo(
    () => ({
      settings,
      accounts,
      transactions,
      categories,
      budgets,
      recurring,
      assets,
      holdings,
      investmentTx,
      businesses,
      sales,
      bizExpenses,
      invoices,
      projects,
      milestones,
      tasks,
      events,
      goals,
      aiTools,
      documents,
      certifications,
      alerts,
      // Insights and the briefing only cover the owner's own games; competitors are shown on the Roblox page.
      roblox: roblox.data?.games.filter((g) => robloxGames.some((r) => r.universeId === g.universeId && r.role === 'owned')),
    }),
    [settings, accounts, transactions, categories, budgets, recurring, assets, holdings, investmentTx, businesses, sales, bizExpenses, invoices, projects, milestones, tasks, events, goals, aiTools, documents, certifications, alerts, roblox.data, robloxGames],
  );
}

export const NOTIF_STATE_ID = 'notification-state';

export function useInsights() {
  const data = useInsightData();
  const state = useCollection<NotificationState>('notificationState').find((s) => s.id === NOTIF_STATE_ID);
  const ref = today(data.settings.timeZone);
  return useMemo(() => {
    const all = generateInsights(data, ref);
    const dismissed = state?.dismissed ?? {};
    const read = state?.read ?? {};
    const enabled = (i: (typeof all)[number]) => !i.notify || data.settings.notifications[i.notify] !== false;
    const active = all.filter((i) => !dismissed[i.key] && enabled(i));
    return { all, active, unread: active.filter((i) => !read[i.key]), data, state };
  }, [data, state, ref]);
}

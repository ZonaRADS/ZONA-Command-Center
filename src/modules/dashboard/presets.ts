import { store, uid } from '@/data/store';
import { updateSettings } from '@/data/settings';
import type { DashboardLayout, DashboardWidget } from '@/data/types';

export const PRESET_LABELS: Record<string, string> = {
  personal: 'Personal overview',
  financial: 'Financial overview',
  wealth: 'Wealth management',
  business: 'Business operations',
  roblox: 'Roblox studio',
  dev: 'Development operations',
  productivity: 'Productivity',
  custom: 'Custom workspace',
};

type W = [string, DashboardWidget['size']];

const PRESETS: Record<string, W[]> = {
  personal: [
    ['briefing', 'lg'],
    ['alerts', 'md'],
    ['net_worth', 'sm'],
    ['cash', 'sm'],
    ['monthly_profit', 'sm'],
    ['roblox_ccu', 'sm'],
    ['net_worth_chart', 'lg'],
    ['upcoming_bills', 'md'],
    ['tasks_today', 'md'],
    ['deadlines', 'md'],
    ['goals', 'md'],
    ['roblox_games', 'lg'],
    ['calendar_upcoming', 'md'],
    ['recent_activity', 'md'],
    ['habits_today', 'md'],
  ],
  financial: [
    ['monthly_income', 'sm'],
    ['monthly_expenses', 'sm'],
    ['monthly_profit', 'sm'],
    ['savings_rate', 'sm'],
    ['cashflow_chart', 'lg'],
    ['spending_categories', 'md'],
    ['budgets', 'md'],
    ['upcoming_bills', 'md'],
    ['accounts', 'md'],
    ['alerts', 'md'],
  ],
  wealth: [
    ['net_worth', 'sm'],
    ['net_worth_growth', 'sm'],
    ['investments_value', 'sm'],
    ['debt', 'sm'],
    ['net_worth_chart', 'lg'],
    ['live_prices', 'md'],
    ['allocation', 'md'],
    ['accounts', 'md'],
    ['goals', 'md'],
  ],
  business: [
    ['biz_revenue_today', 'sm'],
    ['biz_profit', 'sm'],
    ['active_sales', 'sm'],
    ['monthly_profit', 'sm'],
    ['business_chart', 'lg'],
    ['alerts', 'md'],
    ['goals', 'md'],
    ['deadlines', 'md'],
  ],
  roblox: [
    ['roblox_ccu', 'sm'],
    ['roblox_peak', 'sm'],
    ['roblox_revenue', 'sm'],
    ['active_projects', 'sm'],
    ['roblox_games', 'xl'],
    ['deadlines', 'md'],
    ['tasks_today', 'md'],
    ['alerts', 'md'],
  ],
  dev: [
    ['active_projects', 'sm'],
    ['open_tasks', 'sm'],
    ['goal_progress', 'sm'],
    ['roblox_ccu', 'sm'],
    ['deadlines', 'md'],
    ['tasks_today', 'md'],
    ['recent_activity', 'md'],
    ['calendar_upcoming', 'md'],
  ],
  productivity: [
    ['briefing', 'lg'],
    ['open_tasks', 'sm'],
    ['goal_progress', 'sm'],
    ['tasks_today', 'md'],
    ['habits_today', 'md'],
    ['calendar_upcoming', 'md'],
    ['goals', 'md'],
    ['deadlines', 'md'],
  ],
  custom: [['briefing', 'lg']],
};

export function presetWidgets(preset: string): DashboardWidget[] {
  return (PRESETS[preset] ?? PRESETS.personal!).map(([type, size]) => ({ id: uid('w'), type, size }));
}

export function createDashboard(preset: string, activate = true): string {
  const layout: DashboardLayout = { name: PRESET_LABELS[preset] ?? 'Dashboard', preset, widgets: presetWidgets(preset), order: store.list('dashboards').length };
  const id = store.create('dashboards', layout);
  if (activate) updateSettings({ activeDashboardId: id });
  return id;
}

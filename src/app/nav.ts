import {
  Activity,
  BarChart3,
  Bot,
  BookOpen,
  Briefcase,
  CalendarDays,
  CheckSquare,
  Gamepad2,
  Gauge,
  GraduationCap,
  Home,
  Landmark,
  Layers,
  LineChart,
  NotebookPen,
  Repeat,
  Settings,
  Sparkles,
  Target,
  Timer,
  Wallet,
} from 'lucide-react';
import type { IconType } from '@/components/ui/primitives';
import type { DepartmentId } from '@/data/types';

export interface NavItem {
  id: DepartmentId | 'home' | 'settings';
  label: string;
  path: string;
  icon: IconType;
  group: string;
  keywords?: string;
}

export const NAV: NavItem[] = [
  { id: 'home', label: 'Command Center', path: '/', icon: Home, group: 'Overview', keywords: 'dashboard home overview briefing' },
  { id: 'insights', label: 'Insights & Reviews', path: '/insights', icon: Sparkles, group: 'Overview', keywords: 'review weekly monthly annual report' },
  { id: 'finance', label: 'Finance', path: '/finance', icon: Wallet, group: 'Money', keywords: 'transactions accounts budget bills spending income' },
  { id: 'wealth', label: 'Net Worth', path: '/wealth', icon: Landmark, group: 'Money', keywords: 'assets liabilities wealth calculators' },
  { id: 'investments', label: 'Investments', path: '/investments', icon: LineChart, group: 'Money', keywords: 'portfolio stocks crypto etf holdings' },
  { id: 'business', label: 'Business', path: '/business', icon: Briefcase, group: 'Money', keywords: 'sales revenue profit invoices products' },
  { id: 'roblox', label: 'Roblox Studio', path: '/roblox', icon: Gamepad2, group: 'Build', keywords: 'games players ccu devex robux' },
  { id: 'projects', label: 'Projects', path: '/projects', icon: Layers, group: 'Build', keywords: 'development software kanban github' },
  { id: 'ai', label: 'AI Operations', path: '/ai', icon: Bot, group: 'Build', keywords: 'prompts chatgpt claude subscriptions' },
  { id: 'tasks', label: 'Tasks', path: '/tasks', icon: CheckSquare, group: 'Organize', keywords: 'todo today upcoming' },
  { id: 'calendar', label: 'Calendar', path: '/calendar', icon: CalendarDays, group: 'Organize', keywords: 'events schedule ics' },
  { id: 'notes', label: 'Notes', path: '/notes', icon: NotebookPen, group: 'Organize', keywords: 'markdown notes capture' },
  { id: 'goals', label: 'Goals', path: '/goals', icon: Target, group: 'Organize', keywords: 'goals milestones' },
  { id: 'habits', label: 'Habits', path: '/habits', icon: Repeat, group: 'Organize', keywords: 'habits streaks routine' },
  { id: 'time', label: 'Time & Focus', path: '/time', icon: Timer, group: 'Organize', keywords: 'time tracking focus pomodoro' },
  { id: 'career', label: 'Career', path: '/career', icon: BarChart3, group: 'Growth', keywords: 'employment paycheck job applications shifts' },
  { id: 'learning', label: 'Learning', path: '/learning', icon: GraduationCap, group: 'Growth', keywords: 'education courses study skills' },
  { id: 'life', label: 'Life', path: '/life', icon: BookOpen, group: 'Life', keywords: 'inventory documents wellness contacts lists' },
  { id: 'trackers', label: 'Custom Trackers', path: '/trackers', icon: Activity, group: 'Life', keywords: 'custom tracking engine metrics' },
  { id: 'settings', label: 'Settings', path: '/settings', icon: Settings, group: 'System', keywords: 'preferences data backup security integrations' },
];

export const GAUGE_ICON = Gauge;

export function navFor(path: string): NavItem | undefined {
  if (path === '/') return NAV[0];
  return NAV.filter((n) => n.path !== '/').find((n) => path === n.path || path.startsWith(`${n.path}/`));
}

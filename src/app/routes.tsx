import { type ComponentType, type LazyExoticComponent, lazy } from 'react';
import { EmptyState, Button } from '@/components/ui/primitives';
import { Compass } from 'lucide-react';
import { matchPath, navigate, useLocation } from './router';

type Page = LazyExoticComponent<ComponentType<{ params: Record<string, string> }>>;

const page = (loader: () => Promise<{ default: ComponentType<{ params: Record<string, string> }> }>): Page => lazy(loader);

/** Route table. Each department is its own chunk (route-level code splitting). */
const ROUTES: [string, Page][] = [
  ['/', page(() => import('@/modules/dashboard/DashboardPage'))],
  ['/present', page(() => import('@/modules/dashboard/PresentPage'))],
  ['/insights', page(() => import('@/modules/insights/InsightsPage'))],
  ['/finance', page(() => import('@/modules/finance/FinancePage'))],
  ['/wealth', page(() => import('@/modules/wealth/WealthPage'))],
  ['/investments', page(() => import('@/modules/investments/InvestmentsPage'))],
  ['/business', page(() => import('@/modules/business/BusinessPage'))],
  ['/roblox', page(() => import('@/modules/roblox/RobloxPage'))],
  ['/roblox/:universeId', page(() => import('@/modules/roblox/GamePage'))],
  ['/projects', page(() => import('@/modules/projects/ProjectsPage'))],
  ['/projects/:id', page(() => import('@/modules/projects/ProjectPage'))],
  ['/tasks', page(() => import('@/modules/productivity/TasksPage'))],
  ['/calendar', page(() => import('@/modules/productivity/CalendarPage'))],
  ['/notes', page(() => import('@/modules/productivity/NotesPage'))],
  ['/goals', page(() => import('@/modules/productivity/GoalsPage'))],
  ['/habits', page(() => import('@/modules/productivity/HabitsPage'))],
  ['/time', page(() => import('@/modules/productivity/TimePage'))],
  ['/ai', page(() => import('@/modules/ai/AiPage'))],
  ['/career', page(() => import('@/modules/career/CareerPage'))],
  ['/learning', page(() => import('@/modules/learning/LearningPage'))],
  ['/life', page(() => import('@/modules/life/LifePage'))],
  ['/trackers', page(() => import('@/modules/trackers/TrackersPage'))],
  ['/trackers/:id', page(() => import('@/modules/trackers/TrackerPage'))],
  ['/settings', page(() => import('@/modules/settings/SettingsPage'))],
];

export function Outlet() {
  const { path } = useLocation();
  for (const [pattern, Component] of ROUTES) {
    const params = matchPath(pattern, path);
    if (params) return <Component params={params} />;
  }
  return (
    <EmptyState
      icon={Compass}
      title="Page not found"
      body="That page doesn't exist in ZONA."
      action={
        <Button variant="primary" onClick={() => navigate('/')}>
          Back to Command Center
        </Button>
      }
    />
  );
}

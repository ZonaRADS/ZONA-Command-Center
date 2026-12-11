import { useEffect, useState } from 'react';
import { EyeOff, Eye, Maximize, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatDate, today } from '@/lib/dates';
import { useSettings } from '@/data/settings';
import { useNow } from '@/data/remote';
import { Button, IconButton } from '@/components/ui/primitives';
import { navigate } from '@/app/router';
import { Wordmark } from '@/app/Brand';
import { DashProvider, WIDGET_MAP } from './widgets';
import { SIZE_CLASS, orderedWidgets, useActiveDashboard } from './DashboardPage';

/**
 * Presentation mode: a distraction-free, full-screen view of the active dashboard.
 * Sensitive (financial) widgets are hidden by default so the screen can be shown to others.
 */
export default function PresentPage() {
  const settings = useSettings();
  const active = useActiveDashboard();
  const [showSensitive, setShowSensitive] = useState(false);
  const now = useNow(15_000);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) navigate('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const widgets = active ? orderedWidgets(active).filter((w) => showSensitive || !WIDGET_MAP.get(w.type)?.sensitive) : [];
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: settings.timeZone }).format(now);

  return (
    <div className="app-glow min-h-dvh px-4 py-5 sm:px-8 sm:py-8">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Wordmark subtitle={false} />
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="num text-2xl font-semibold tracking-tight text-fg">{time}</div>
            <div className="text-xs text-muted">{formatDate(today(settings.timeZone), 'long')}</div>
          </div>
          <IconButton icon={showSensitive ? EyeOff : Eye} label={showSensitive ? 'Hide financial widgets' : 'Show financial widgets'} variant="secondary" onClick={() => setShowSensitive((v) => !v)} />
          <IconButton
            icon={Maximize}
            label="Full screen"
            variant="secondary"
            className="hidden sm:inline-flex"
            onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {})}
          />
          <Button icon={X} onClick={() => navigate('/')}>
            Exit
          </Button>
        </div>
      </header>
      {!showSensitive ? <p className="mb-4 text-xs text-faint">Financial widgets are hidden for presentation. Use the eye button to show them.</p> : null}
      <DashProvider preset="mtd">
        <div className="grid grid-cols-12 gap-4">
          {widgets.map((w) => {
            const def = WIDGET_MAP.get(w.type);
            if (!def) return null;
            const C = def.Component;
            return (
              <div key={w.id} className={cn('min-w-0 [&>*]:h-full', SIZE_CLASS[w.size])}>
                <C />
              </div>
            );
          })}
        </div>
      </DashProvider>
    </div>
  );
}

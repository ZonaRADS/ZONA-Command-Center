import { BellOff, CheckCheck, ChevronRight, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { store } from '@/data/store';
import { NOTIF_STATE_ID, type useInsights } from '@/data/hooks';
import type { NotificationState } from '@/data/types';
import type { Insight } from '@/domain/insights';
import { Button, EmptyState, IconButton } from '@/components/ui/primitives';
import { Drawer } from '@/components/ui/overlay';
import { navigate } from './router';

export const SEVERITY_STYLE: Record<Insight['severity'], { dot: string; label: string }> = {
  critical: { dot: 'bg-neg', label: 'Critical' },
  warning: { dot: 'bg-warn', label: 'Attention' },
  positive: { dot: 'bg-pos', label: 'Good news' },
  info: { dot: 'bg-info', label: 'Info' },
};

function patchState(mut: (s: NotificationState) => NotificationState) {
  const cur = store.get<NotificationState>('notificationState', NOTIF_STATE_ID);
  const base: NotificationState = { dismissed: cur?.dismissed ?? {}, read: cur?.read ?? {} };
  const next = mut(base);
  // Bound the stored maps so they never grow without limit.
  const trim = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 400));
  store.put('notificationState', NOTIF_STATE_ID, { dismissed: trim(next.dismissed), read: trim(next.read) });
}

export function dismissInsight(key: string) {
  patchState((s) => ({ ...s, dismissed: { ...s.dismissed, [key]: Date.now() } }));
}

export function InsightRow({ i, onOpen, onDismiss, unread }: { i: Insight; onOpen?: () => void; onDismiss?: () => void; unread?: boolean }) {
  return (
    <div className="group relative flex items-start gap-3 px-4 py-3 transition-colors hover:bg-hover">
      <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', SEVERITY_STYLE[i.severity].dot)} role="img" aria-label={SEVERITY_STYLE[i.severity].label} />
      <button type="button" className="min-w-0 flex-1 text-left" onClick={onOpen}>
        <div className={cn('text-[13.5px] leading-snug', unread ? 'font-semibold text-fg' : 'font-medium text-fg/90')}>{i.title}</div>
        {i.body ? <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{i.body}</div> : null}
      </button>
      {onDismiss ? <IconButton label="Dismiss" icon={X} size="xs" onClick={onDismiss} className="opacity-60 group-hover:opacity-100" /> : null}
      {i.link && !onDismiss ? <ChevronRight size={15} className="mt-1 text-faint" /> : null}
    </div>
  );
}

export function NotificationCenter({ open, onClose, insights }: { open: boolean; onClose: () => void; insights: ReturnType<typeof useInsights> }) {
  const read = insights.state?.read ?? {};
  const markAllRead = () => patchState((s) => ({ ...s, read: { ...s.read, ...Object.fromEntries(insights.active.map((i) => [i.key, Date.now()])) } }));
  return (
    <Drawer
      open={open}
      onClose={() => {
        markAllRead();
        onClose();
      }}
      title="Notifications"
      actions={
        insights.active.length ? (
          <Button size="sm" variant="ghost" icon={CheckCheck} onClick={markAllRead}>
            Mark read
          </Button>
        ) : null
      }
    >
      {insights.active.length === 0 ? (
        <EmptyState icon={BellOff} title="You're all caught up" body="Alerts for bills, budgets, deadlines, goals, Roblox records and integrations will appear here." />
      ) : (
        <div className="divide-y divide-line">
          {insights.active.map((i) => (
            <InsightRow
              key={i.key}
              i={i}
              unread={!read[i.key]}
              onOpen={() => {
                patchState((s) => ({ ...s, read: { ...s.read, [i.key]: Date.now() } }));
                if (i.link) {
                  navigate(i.link);
                  onClose();
                }
              }}
              onDismiss={() => dismissInsight(i.key)}
            />
          ))}
        </div>
      )}
      <p className="px-4 py-4 text-[11.5px] leading-relaxed text-faint">
        Notifications are generated on this device from your data whenever ZONA is open. iPhone web apps cannot run in the background, so ZONA does not promise alerts while closed. Configure categories in Settings → Notifications.
      </p>
    </Drawer>
  );
}

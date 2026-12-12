import { type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronsLeft,
  ChevronsRight,
  CloudOff,
  Eye,
  EyeOff,
  LayoutGrid,
  Loader2,
  Moon,
  Plus,
  Search,
  Sun,
  TriangleAlert,
  CheckCircle2,
  FlaskConical,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/dates';
import { getPrefs, setPrefs, updateSettings, usePrefs, useSettings } from '@/data/settings';
import { useSyncStatus, sync } from '@/data/sync';
import { useInsights } from '@/data/hooks';
import { useNow } from '@/data/remote';
import { Button, IconButton, Kbd, Skeleton, Tip } from '@/components/ui/primitives';
import { ConfirmHost, ToastHost } from '@/components/ui/overlay';
import { Link, navigate, useLocation } from './router';
import { NAV, type NavItem, navFor } from './nav';
import { useBoot, leaveDemo } from './session';
import { CommandPalette, openPalette } from './CommandPalette';
import { NotificationCenter } from './NotificationCenter';
import { QuickAddHost, openQuickAdd, QUICK_ADD_ITEMS } from './QuickAdd';
import { Logo, Wordmark } from './Brand';
import { Menu } from '@/components/ui/overlay';
import { Outlet } from './routes';
import { useAutoSnapshot } from '@/modules/wealth/autoSnapshot';
import { ConflictCenter } from './ConflictCenter';

function useEnabledNav(): NavItem[] {
  const settings = useSettings();
  return NAV.filter((n) => n.id === 'home' || n.id === 'settings' || settings.enabledDepartments.includes(n.id));
}

function SyncPill({ compact }: { compact?: boolean }) {
  const s = useSyncStatus();
  const boot = useBoot();
  useNow(30_000);
  if (boot.phase !== 'ready') return null;
  if (boot.mode === 'demo')
    return (
      <Tip content="Demo mode: fictional data kept in memory only. Nothing is saved or synced." side="bottom">
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-warn-soft px-2.5 text-[11.5px] font-semibold text-warn">
          <FlaskConical size={13} /> {compact ? 'Demo' : 'Demo data'}
        </span>
      </Tip>
    );
  if (boot.backend === 'local')
    return (
      <Tip content="No ZONA server is connected. Data is stored only in this browser. Deploy the backend to sync across devices." side="bottom">
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-raised px-2.5 text-[11.5px] font-medium text-muted ring-1 ring-line">
          <CloudOff size={13} /> {compact ? 'Local' : 'This device only'}
        </span>
      </Tip>
    );
  const map = {
    disabled: { icon: CloudOff, label: 'Sync off', cls: 'text-muted' },
    idle: { icon: CheckCircle2, label: s.pending ? `${s.pending} pending` : 'Synced', cls: 'text-pos' },
    syncing: { icon: Loader2, label: 'Syncing', cls: 'text-info' },
    offline: { icon: CloudOff, label: s.pending ? `Offline · ${s.pending} queued` : 'Offline', cls: 'text-warn' },
    error: { icon: TriangleAlert, label: 'Sync error', cls: 'text-neg' },
    auth_required: { icon: TriangleAlert, label: 'Sign in', cls: 'text-neg' },
  }[s.state];
  const Icon = map.icon;
  return (
    <Tip content={<span>{s.lastError ?? (s.lastSyncAt ? `Last synced ${relativeTime(s.lastSyncAt)}` : 'Not synced yet')}{s.conflicts ? ` · ${s.conflicts} conflict(s) need review` : ''}</span>} side="bottom">
      <button
        type="button"
        onClick={() => void sync.syncNow()}
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-raised px-2.5 text-[11.5px] font-medium ring-1 ring-line hover:ring-line-strong"
        aria-label={`Sync status: ${map.label}. Sync now`}
      >
        <Icon size={13} className={cn(map.cls, s.state === 'syncing' && 'animate-spin')} />
        {!compact ? <span className="text-muted">{map.label}</span> : null}
        {s.conflicts ? <span className="rounded-full bg-neg px-1.5 text-[10px] font-bold text-white">{s.conflicts}</span> : null}
      </button>
    </Tip>
  );
}

function Sidebar() {
  const { path } = useLocation();
  const prefs = usePrefs();
  const items = useEnabledNav();
  const collapsed = prefs.sidebarCollapsed;
  const groups = [...new Set(items.map((i) => i.group))];
  const active = navFor(path);
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  // Glide one glowing indicator to the active item (DOM writes only; no re-render).
  useLayoutEffect(() => {
    const nav = navRef.current;
    const ind = indicatorRef.current;
    if (!nav || !ind) return;
    const link = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!link) {
      ind.style.opacity = '0';
      return;
    }
    const top = link.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop;
    ind.style.transform = `translateY(${Math.round(top + 6)}px)`;
    ind.style.opacity = '1';
  }, [active?.id, collapsed, items.length]);
  return (
    <aside
      className={cn(
        'chrome-solid sticky top-0 z-20 hidden h-dvh shrink-0 flex-col border-r border-line/70 transition-[width] duration-300 ease-[var(--ease-out-quint)] lg:flex',
        collapsed ? 'w-[64px]' : 'w-[244px]',
      )}
      aria-label="Primary"
    >
      <span className="glow-line pointer-events-none absolute inset-y-0 right-[-1px] w-px opacity-40 [background:linear-gradient(180deg,transparent,rgb(var(--z-glow-rgb)/0.5)_30%,rgb(var(--z-glow-2-rgb)/0.35)_70%,transparent)]" aria-hidden />
      <div className={cn('flex h-14 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}>
        <Link to="/" className="group flex items-center gap-2.5" aria-label={collapsed ? 'ZONA home' : undefined}>
          <Logo size={26} className="transition-transform duration-500 ease-[var(--ease-spring)] group-hover:rotate-[-8deg] group-hover:scale-110" />
          {!collapsed ? <Wordmark /> : null}
        </Link>
      </div>
      <div className={cn('px-3 pb-2', collapsed && 'px-2')}>
        <button
          type="button"
          onClick={openPalette}
          className={cn('flex h-8 w-full items-center gap-2 rounded-md border border-line bg-surface/60 px-2.5 text-[12.5px] text-faint transition-[border-color,color,box-shadow] duration-200 hover:border-[color-mix(in_srgb,var(--z-accent)_40%,var(--z-line))] hover:text-muted hover:shadow-[0_0_18px_-6px_rgb(var(--z-glow-rgb)/0.5)]', collapsed && 'justify-center px-0')}
          aria-label={collapsed ? 'Search and commands' : undefined}
        >
          <Search size={14} />
          {!collapsed ? (
            <>
              <span className="flex-1 text-left">Search or jump to…</span>
              <Kbd>Ctrl K</Kbd>
            </>
          ) : null}
        </button>
      </div>
      <nav ref={navRef} className="no-scrollbar relative flex-1 overflow-y-auto px-3 pb-4" aria-label="Departments">
        {groups.map((g) => (
          <div key={g} className="mt-3 first:mt-1">
            {!collapsed && g !== 'Overview' ? <div className="eyebrow px-2 pb-1.5 pt-1">{g}</div> : collapsed ? <div className="mx-auto my-2 h-px w-6 bg-line" /> : null}
            <ul className="flex flex-col gap-px">
              {items
                .filter((i) => i.group === g)
                .map((item) => {
                  const isActive = active?.id === item.id;
                  const Icon = item.icon;
                  return (
                    <li key={item.id}>
                      <Link
                        to={item.path}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          'group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-[background,color,box-shadow] duration-200',
                          isActive
                            ? 'bg-[linear-gradient(90deg,rgb(var(--z-glow-rgb)/0.16),rgb(var(--z-glow-rgb)/0.03)_70%,transparent)] text-fg shadow-[inset_0_0_0_1px_rgb(var(--z-glow-rgb)/0.14)]'
                            : 'text-muted hover:bg-hover hover:text-fg',
                          collapsed && 'justify-center px-0',
                        )}
                      >
                        <Icon size={16} className={cn('shrink-0 transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-110', isActive ? 'icon-glow text-accent' : 'text-faint group-hover:text-accent')} aria-hidden />
                        {!collapsed ? <span className="truncate">{item.label}</span> : null}
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
        <span
          ref={indicatorRef}
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 h-5 w-[3px] rounded-r-full bg-accent opacity-0 shadow-[0_0_12px_2px_rgb(var(--z-glow-rgb)/0.7)] transition-[transform,opacity] duration-500 ease-[var(--ease-spring)]"
        />
      </nav>
      <div className={cn('flex items-center border-t border-line/70 p-2', collapsed ? 'flex-col gap-1' : 'gap-1')}>
        <IconButton label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} icon={collapsed ? ChevronsRight : ChevronsLeft} size="sm" onClick={() => setPrefs({ sidebarCollapsed: !collapsed })} />
        {!collapsed ? <div className="flex-1" /> : null}
        <ThemeToggle />
      </div>
    </aside>
  );
}

function ThemeToggle() {
  const settings = useSettings();
  const prefs = usePrefs();
  const current = prefs.appearanceOverride ?? settings.appearance;
  const resolvedDark = current === 'dark' || (current === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <IconButton
      label={resolvedDark ? 'Switch to light mode' : 'Switch to dark mode'}
      icon={resolvedDark ? Sun : Moon}
      size="sm"
      onClick={() => updateSettings({ appearance: resolvedDark ? 'light' : 'dark' })}
    />
  );
}

function Topbar({ onBell, unread }: { onBell: () => void; unread: number }) {
  const prefs = usePrefs();
  const { path } = useLocation();
  const item = navFor(path);
  return (
    <header className="chrome sticky top-0 z-30 hidden h-14 items-center gap-3 px-6 lg:flex">
      <span className="glow-line pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-60" aria-hidden />
      <div className="flex min-w-0 items-center gap-2 text-[13px]">
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-faint">{item?.group ?? 'ZONA'}</span>
        <span className="text-accent/60">/</span>
        <span key={item?.id} className="animate-fade-in truncate font-display font-semibold tracking-[-0.01em] text-fg">{item?.label ?? 'Command Center'}</span>
      </div>
      <div className="flex-1" />
      <SyncPill />
      <Tip content={prefs.privacy ? 'Show values' : 'Hide sensitive values (privacy mode)'} side="bottom">
        <IconButton label="Toggle privacy mode" icon={prefs.privacy ? EyeOff : Eye} onClick={() => setPrefs({ privacy: !prefs.privacy })} variant={prefs.privacy ? 'subtle' : 'ghost'} />
      </Tip>
      <IconButton label="Presentation view" icon={LayoutGrid} onClick={() => navigate('/present')} />
      <IconButton label="Notifications" icon={Bell} onClick={onBell} badge={unread || undefined} />
      <Menu
        trigger={(p) => (
          <Button {...p} variant="primary" size="sm" icon={Plus}>
            New
          </Button>
        )}
        items={QUICK_ADD_ITEMS.map((q) => ({ label: q.label, icon: q.icon, hint: q.hint, onSelect: () => openQuickAdd(q.id) }))}
      />
    </header>
  );
}

function MobileHeader({ onBell, unread }: { onBell: () => void; unread: number }) {
  const prefs = usePrefs();
  const { path } = useLocation();
  const item = navFor(path);
  return (
    <header className="chrome safe-top sticky top-0 z-30 lg:hidden">
      <span className="glow-line pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-50" aria-hidden />
      <div className="flex h-12 items-center gap-1 px-3">
        <Link to="/" className="mr-1 flex items-center gap-2" aria-label="ZONA home">
          <Logo size={24} />
        </Link>
        <span key={item?.id} className="min-w-0 flex-1 animate-fade-in truncate font-display text-[16px] font-semibold tracking-[-0.015em]">{item?.label ?? 'ZONA'}</span>
        <SyncPill compact />
        <IconButton label="Search" icon={Search} onClick={openPalette} />
        <IconButton label="Toggle privacy mode" icon={prefs.privacy ? EyeOff : Eye} onClick={() => setPrefs({ privacy: !prefs.privacy })} />
        <IconButton label="Notifications" icon={Bell} onClick={onBell} badge={unread || undefined} />
      </div>
    </header>
  );
}

function MobileTabBar({ onMore }: { onMore: () => void }) {
  const { path } = useLocation();
  const settings = useSettings();
  const active = navFor(path);
  const tabs = [NAV.find((n) => n.id === 'home')!, ...(['finance', 'roblox', 'tasks'] as const).filter((d) => settings.enabledDepartments.includes(d)).map((d) => NAV.find((n) => n.id === d)!)];
  const isMore = active && !tabs.some((t) => t.id === active.id);
  return (
    <nav className="chrome safe-bottom fixed inset-x-0 bottom-0 z-40 lg:hidden" aria-label="Primary">
      <span className="glow-line pointer-events-none absolute inset-x-0 top-0 h-px opacity-70" aria-hidden />
      <div className="relative mx-auto flex h-[58px] max-w-lg items-stretch">
        {tabs.slice(0, 2).map((t) => (
          <TabLink key={t.id} item={t} active={active?.id === t.id} />
        ))}
        <div className="flex flex-1 items-center justify-center">
          <button
            type="button"
            aria-label="Quick add"
            onClick={() => openQuickAdd()}
            className="btn-primary relative flex h-11 w-11 items-center justify-center rounded-[14px] transition-transform duration-200 ease-[var(--ease-spring)] active:scale-90"
          >
            <Plus size={22} strokeWidth={2.4} className="relative" />
          </button>
        </div>
        {tabs.slice(2, 4).map((t) => (
          <TabLink key={t.id} item={t} active={active?.id === t.id} />
        ))}
        <button type="button" onClick={onMore} className={cn('relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors', isMore ? 'text-accent' : 'text-faint')}>
          {isMore ? <TabGlow /> : null}
          <LayoutGrid size={21} strokeWidth={isMore ? 2.2 : 1.8} className={cn('transition-transform duration-300 ease-[var(--ease-spring)]', isMore && 'icon-glow -translate-y-px')} />
          More
        </button>
      </div>
    </nav>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  const short: Record<string, string> = { home: 'Home', finance: 'Money', roblox: 'Studio', tasks: 'Tasks' };
  return (
    <Link to={item.path} aria-current={active ? 'page' : undefined} className={cn('relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium transition-colors', active ? 'text-accent' : 'text-faint')}>
      {active ? <TabGlow /> : null}
      <Icon size={21} strokeWidth={active ? 2.2 : 1.8} className={cn('transition-transform duration-300 ease-[var(--ease-spring)]', active && 'icon-glow -translate-y-px')} />
      {short[item.id] ?? item.label}
    </Link>
  );
}

/** Glowing bar + light cone above the active mobile tab. */
function TabGlow() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-x-3 top-0 h-full animate-fade-in">
      <span className="absolute inset-x-2 top-0 h-[2px] rounded-b-full bg-accent shadow-[0_0_12px_2px_rgb(var(--z-glow-rgb)/0.7)]" />
      <span className="absolute inset-x-0 top-0 h-8 bg-[radial-gradient(60%_100%_at_50%_0%,rgb(var(--z-glow-rgb)/0.22),transparent)]" />
    </span>
  );
}

function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = useEnabledNav();
  const groups = [...new Set(items.map((i) => i.group))];
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="All departments">
      <div className="absolute inset-0 animate-fade-in bg-black/60 backdrop-blur-[3px]" onClick={onClose} />
      <div className="pop safe-bottom absolute inset-x-0 bottom-0 max-h-[86dvh] animate-sheet overflow-y-auto rounded-t-[22px] px-4 pb-6 pt-2">
        <span className="glow-line pointer-events-none absolute inset-x-6 top-0 h-px" aria-hidden />
        <div className="mb-3 flex justify-center">
          <span className="h-[5px] w-10 rounded-full bg-line-strong" />
        </div>
        {groups.map((g) => (
          <div key={g} className="mb-4">
            <div className="eyebrow mb-2 px-1">{g}</div>
            <div className="grid grid-cols-4 gap-2">
              {items
                .filter((i) => i.group === g)
                .map((i) => {
                  const Icon = i.icon;
                  return (
                    <Link key={i.id} to={i.path} onClick={onClose} className="flex flex-col items-center gap-1.5 rounded-xl px-1 py-2.5 text-center transition-transform active:scale-95 active:bg-press">
                      <span className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[linear-gradient(160deg,rgb(var(--z-glow-rgb)/0.16),var(--z-raised)_60%)] text-accent shadow-[inset_0_0_0_1px_rgb(var(--z-glow-rgb)/0.18),0_6px_18px_-10px_rgb(var(--z-glow-rgb)/0.8)]">
                        <Icon size={20} />
                      </span>
                      <span className="line-clamp-2 text-[11px] font-medium leading-tight text-muted">{i.label}</span>
                    </Link>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DemoBanner() {
  const boot = useBoot();
  if (boot.phase !== 'ready' || boot.mode !== 'demo') return null;
  return (
    <div className="flex items-center justify-center gap-3 border-b border-[color-mix(in_srgb,var(--z-warn)_25%,transparent)] bg-warn-soft px-4 py-1.5 text-[12px] text-warn">
      <FlaskConical size={13} />
      <span>
        <strong className="font-semibold">Demo mode.</strong> Everything you see is fictional and isolated from your real data.
      </span>
      <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => void leaveDemo()}>
        Exit demo
      </button>
    </div>
  );
}

export function Shell() {
  useAutoSnapshot();
  const [bell, setBell] = useState(false);
  const [more, setMore] = useState(false);
  const insights = useInsights();
  const { path } = useLocation();
  const presentation = path === '/present';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openPalette();
      } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'n') openQuickAdd();
        else if (e.key === '/') {
          e.preventDefault();
          openPalette();
        } else if (e.key === '.') setPrefs({ privacy: !getPrefs().privacy });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (presentation) {
    return (
      <Main>
        <Outlet />
      </Main>
    );
  }

  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-black">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        <Topbar onBell={() => setBell(true)} unread={insights.unread.length} />
        <MobileHeader onBell={() => setBell(true)} unread={insights.unread.length} />
        <main id="main" className="mx-auto w-full max-w-[1480px] flex-1 px-4 pb-[calc(84px+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pb-12">
          <PageTransition>
            <Main>
              <Outlet />
            </Main>
          </PageTransition>
        </main>
      </div>
      <MobileTabBar onMore={() => setMore(true)} />
      <MoreSheet open={more} onClose={() => setMore(false)} />
      <NotificationCenter open={bell} onClose={() => setBell(false)} insights={insights} />
      <CommandPalette />
      <QuickAddHost />
      <ConflictCenter />
      <ConfirmHost />
      <ToastHost />
    </div>
  );
}

/**
 * Re-keys the page (and its Suspense boundary) on route change so it plays the entrance choreography
 * (see `.page-enter`). Keying outside Suspense means the previous page unmounts immediately instead of
 * being kept hidden while the next page's code loads.
 */
function PageTransition({ children }: { children: ReactNode }) {
  const { path } = useLocation();
  return (
    <div key={path} className="page-enter">
      {children}
    </div>
  );
}

function Main({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageSkeleton />}>{children}</Suspense>;
}

export function PageSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[112px] rounded-[14px]" />
        ))}
      </div>
      <Skeleton className="h-[300px] rounded-[14px]" />
    </div>
  );
}


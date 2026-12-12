import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, CornerDownLeft, Eye, FileText, Moon, Plus, RefreshCw, Search } from 'lucide-react';
import type { CollectionName } from '@shared/protocol';
import { cn } from '@/lib/cn';
import { store } from '@/data/store';
import { getPrefs, setPrefs, updateSettings, getSettings } from '@/data/settings';
import { sync } from '@/data/sync';
import type { IconType } from '@/components/ui/primitives';
import { NAV } from './nav';
import { navigate } from './router';
import { QUICK_ADD_ITEMS, openQuickAdd } from './QuickAdd';

let isOpen = false;
const listeners = new Set<() => void>();
export function openPalette() {
  isOpen = true;
  listeners.forEach((f) => f());
}
function closePalette() {
  isOpen = false;
  listeners.forEach((f) => f());
}

interface Cmd {
  id: string;
  label: string;
  group: string;
  icon: IconType;
  hint?: string;
  keywords?: string;
  run: () => void;
}

/** Collections searched by the global search, with their display field and destination. */
const SEARCHABLE: { c: CollectionName; field: string; label: string; to: (id: string) => string }[] = [
  { c: 'tasks', field: 'title', label: 'Task', to: () => '/tasks' },
  { c: 'projects', field: 'name', label: 'Project', to: (id) => `/projects/${id}` },
  { c: 'notes', field: 'title', label: 'Note', to: (id) => `/notes?id=${id}` },
  { c: 'transactions', field: 'payee', label: 'Transaction', to: () => '/finance?tab=transactions' },
  { c: 'accounts', field: 'name', label: 'Account', to: () => '/finance?tab=accounts' },
  { c: 'businesses', field: 'name', label: 'Business', to: (id) => `/business?b=${id}` },
  { c: 'robloxGames', field: 'name', label: 'Roblox game', to: (id) => `/roblox/${store.get<{ universeId: number }>('robloxGames', id)?.universeId ?? ''}` },
  { c: 'goals', field: 'title', label: 'Goal', to: () => '/goals' },
  { c: 'prompts', field: 'title', label: 'Prompt', to: () => '/ai?tab=prompts' },
  { c: 'events', field: 'title', label: 'Event', to: () => '/calendar' },
  { c: 'assets', field: 'name', label: 'Asset', to: () => '/wealth?tab=assets' },
  { c: 'documents', field: 'title', label: 'Document', to: () => '/life?tab=documents' },
  { c: 'contacts', field: 'name', label: 'Contact', to: () => '/life?tab=contacts' },
  { c: 'trackers', field: 'name', label: 'Tracker', to: (id) => `/trackers/${id}` },
  { c: 'courses', field: 'title', label: 'Course', to: () => '/learning' },
  { c: 'holdings', field: 'symbol', label: 'Holding', to: () => '/investments' },
];

function score(text: string, q: string): number {
  const t = text.toLowerCase();
  if (t.startsWith(q)) return 3;
  if (t.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  if (t.includes(q)) return 1;
  // Subsequence match ("fin" → "Finance")
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 0.5 : 0;
}

export function CommandPalette() {
  const open = useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => isOpen,
  );
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const commands: Cmd[] = useMemo(
    () => [
      ...NAV.map((n) => ({ id: `nav-${n.id}`, label: n.label, group: 'Go to', icon: n.icon, keywords: n.keywords, run: () => navigate(n.path) })),
      ...QUICK_ADD_ITEMS.map((a) => ({ id: `add-${a.id}`, label: `New ${a.label.toLowerCase()}`, group: 'Create', icon: a.icon ?? Plus, run: () => openQuickAdd(a.id) })),
      { id: 'privacy', label: 'Toggle privacy mode', group: 'Actions', icon: Eye, hint: '.', run: () => setPrefs({ privacy: !getPrefs().privacy }) },
      { id: 'theme', label: 'Toggle light / dark', group: 'Actions', icon: Moon, run: () => updateSettings({ appearance: getSettings().appearance === 'light' ? 'dark' : 'light' }) },
      { id: 'sync', label: 'Sync now', group: 'Actions', icon: RefreshCw, run: () => void sync.syncNow() },
      { id: 'backup', label: 'Create backup', group: 'Actions', icon: FileText, keywords: 'export download data', run: () => navigate('/settings?tab=data') },
    ],
    [],
  );

  const results = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return commands.filter((c) => c.group !== 'Create' || ['add-transaction', 'add-task', 'add-note'].includes(c.id));
    const cmdHits = commands
      .map((c) => ({ c, s: Math.max(score(c.label, query), c.keywords ? score(c.keywords, query) * 0.8 : 0) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.c);
    const recordHits: Cmd[] = [];
    if (query.length >= 2) {
      for (const s of SEARCHABLE) {
        for (const r of store.list<Record<string, unknown>>(s.c)) {
          const text = String(r[s.field] ?? '');
          if (text && text.toLowerCase().includes(query)) {
            recordHits.push({ id: `${s.c}-${r.id}`, label: text, group: 'Records', icon: ArrowRight, hint: s.label, run: () => navigate(s.to(r.id)) });
            if (recordHits.length >= 30) break;
          }
        }
        if (recordHits.length >= 30) break;
      }
    }
    return [...cmdHits.slice(0, 12), ...recordHits];
  }, [q, commands]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!open) return null;
  const groups = [...new Set(results.map((r) => r.group))];
  let idx = -1;

  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center px-3 pt-[max(12px,env(safe-area-inset-top))] sm:pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="absolute inset-0 animate-fade-in bg-[radial-gradient(100%_80%_at_50%_0%,rgb(var(--z-glow-rgb)/0.14),rgb(4_3_8/0.7)_60%)] backdrop-blur-[4px]" onClick={closePalette} />
      <div className="pop relative flex max-h-[min(560px,80dvh)] w-full max-w-[620px] animate-pop flex-col overflow-hidden">
        <span className="glow-line pointer-events-none absolute inset-x-10 top-0 h-px" aria-hidden />
        <div className="flex h-[52px] items-center gap-3 border-b border-line px-4">
          <Search size={17} className="icon-glow text-accent" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search records, jump to a department, or run a command…"
            className="h-full flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
            aria-label="Command search"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={`palette-${sel}`}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closePalette();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(results.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter' && results[sel]) {
                closePalette();
                results[sel]!.run();
              }
            }}
          />
          <kbd className="kbd">Esc</kbd>
        </div>
        <div ref={listRef} id="palette-list" role="listbox" className="flex-1 overflow-y-auto p-1.5">
          {results.length === 0 ? <div className="px-3 py-10 text-center text-[13px] text-faint">No results for “{q}”</div> : null}
          {groups.map((g) => (
            <div key={g} className="mb-1">
              <div className="eyebrow px-2.5 pb-1 pt-2">{g}</div>
              {results
                .filter((r) => r.group === g)
                .map((r) => {
                  idx++;
                  const i = idx;
                  const Icon = r.icon;
                  return (
                    <button
                      key={r.id}
                      id={`palette-${i}`}
                      data-idx={i}
                      role="option"
                      aria-selected={sel === i}
                      type="button"
                      onMouseMove={() => setSel(i)}
                      onClick={() => {
                        closePalette();
                        r.run();
                      }}
                      className={cn(
                        'relative flex h-10 w-full items-center gap-3 rounded-md px-2.5 text-left text-[13.5px] transition-colors duration-100',
                        sel === i ? 'bg-[linear-gradient(90deg,rgb(var(--z-glow-rgb)/0.16),rgb(var(--z-glow-rgb)/0.03))] text-fg shadow-[inset_0_0_0_1px_rgb(var(--z-glow-rgb)/0.16)]' : 'text-muted',
                      )}
                    >
                      <Icon size={16} className={sel === i ? 'icon-glow text-accent' : 'text-faint'} />
                      <span className="flex-1 truncate">{r.label}</span>
                      {r.hint ? <span className="text-[11.5px] text-faint">{r.hint}</span> : null}
                      {sel === i ? <CornerDownLeft size={13} className="text-faint" /> : null}
                    </button>
                  );
                })}
            </div>
          ))}
        </div>
        <div className="hidden items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-faint sm:flex">
          <span className="flex items-center gap-1">
            <kbd className="kbd">↑</kbd>
            <kbd className="kbd">↓</kbd> navigate
          </span>
          <span className="flex items-center gap-1">
            <kbd className="kbd">↵</kbd> open
          </span>
          <span className="flex items-center gap-1">
            <kbd className="kbd">N</kbd> quick add
          </span>
          <span className="flex items-center gap-1">
            <kbd className="kbd">.</kbd> privacy
          </span>
        </div>
      </div>
    </div>
  );
}

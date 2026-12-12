import { type DragEvent, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, LayoutGrid, Maximize2, MonitorPlay, Pencil, Pin, PinOff, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { RANGE_LABELS, type RangePreset, formatDate, greetingFor, today } from '@/lib/dates';
import { store, uid, useCollection } from '@/data/store';
import { updateSettings, useSettings } from '@/data/settings';
import type { DashboardLayout, DashboardWidget, WithId } from '@/data/types';
import { Badge, Button, IconButton } from '@/components/ui/primitives';
import { Dialog, Menu, confirm, toast } from '@/components/ui/overlay';
import { Input, Select } from '@/components/ui/form';
import { navigate } from '@/app/router';
import { DashProvider, WIDGETS, WIDGET_MAP, type WidgetDef } from './widgets';
import { PRESET_LABELS, createDashboard, presetWidgets } from './presets';

const RANGE_KEY = 'zona.dash.range';
const RANGES: RangePreset[] = ['today', '7d', '30d', 'mtd', 'last_month', '90d', 'ytd', '12m', 'all'];

export const SIZE_CLASS: Record<DashboardWidget['size'], string> = {
  sm: 'col-span-6 md:col-span-4 xl:col-span-3',
  md: 'col-span-12 md:col-span-6 xl:col-span-4',
  lg: 'col-span-12 xl:col-span-8',
  xl: 'col-span-12',
};
const SIZE_LABEL: Record<DashboardWidget['size'], string> = { sm: 'Small', md: 'Medium', lg: 'Large', xl: 'Full width' };


export function orderedWidgets(layout: DashboardLayout) {
  // Pinned widgets float to the top, otherwise saved order is kept.
  return [...layout.widgets.filter((w) => w.pinned), ...layout.widgets.filter((w) => !w.pinned)];
}

export function useActiveDashboard(): WithId<DashboardLayout> | undefined {
  const settings = useSettings();
  const dashboards = useCollection<DashboardLayout>('dashboards');
  return dashboards.find((d) => d.id === settings.activeDashboardId) ?? [...dashboards].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))[0];
}

export default function DashboardPage() {
  const settings = useSettings();
  const dashboards = useCollection<DashboardLayout>('dashboards');
  const active = useActiveDashboard();
  const [range, setRange] = useState<RangePreset>(() => (localStorage.getItem(RANGE_KEY) as RangePreset | null) ?? 'mtd');
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  // Always have at least one dashboard (e.g. if onboarding was skipped or all were deleted).
  useEffect(() => {
    if (dashboards.length === 0) createDashboard('personal', true);
  }, [dashboards.length]);

  useEffect(() => {
    localStorage.setItem(RANGE_KEY, range);
  }, [range]);

  const widgets = useMemo(() => (active ? orderedWidgets(active) : []), [active]);

  if (!active) return null;

  const save = (patch: Partial<DashboardLayout>) => store.update('dashboards', active.id, patch);
  const setWidgets = (next: DashboardWidget[]) => save({ widgets: next });
  const patchWidget = (id: string, patch: Partial<DashboardWidget>) => setWidgets(active.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  const move = (id: string, dir: -1 | 1) => {
    const list = orderedWidgets(active);
    const i = list.findIndex((w) => w.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    setWidgets(list);
  };
  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const list = orderedWidgets(active);
    const from = list.findIndex((w) => w.id === dragId);
    const to = list.findIndex((w) => w.id === targetId);
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item!);
    setWidgets(list);
    setDragId(null);
  };

  const switchItems = [
    ...[...dashboards]
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((d) => ({ label: d.name, icon: d.id === active.id ? Check : LayoutGrid, onSelect: () => updateSettings({ activeDashboardId: d.id }) })),
    'separator' as const,
    ...Object.entries(PRESET_LABELS).map(([key, label]) => ({
      label: `New: ${label}`,
      icon: Plus,
      onSelect: () => {
        createDashboard(key, true);
        toast(`Created “${label}”`, { tone: 'success' });
      },
    })),
  ];

  return (
    <DashProvider preset={range}>
      <div className="mb-5 flex flex-col gap-4 sm:mb-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="eyebrow mb-1.5 flex items-center gap-2">
              <span className="live-dot h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_8px_rgb(var(--z-glow-rgb)/0.9)]" aria-hidden />
              {formatDate(today(settings.timeZone), 'long')}
            </div>
            <h1 className="text-gradient text-[26px] font-bold leading-tight text-fg sm:text-[34px]">
              {greetingFor(settings.timeZone)}, {settings.displayName || 'Zona'}
            </h1>
            <div className="mt-1.5 flex items-center gap-2">
              <Menu
                align="start"
                header="Dashboards"
                items={switchItems}
                trigger={(p) => (
                  <button type="button" {...p} className="inline-flex items-center gap-1 rounded-md text-[13.5px] font-medium text-muted hover:text-fg">
                    {active.name}
                    <ChevronDown size={14} aria-hidden />
                  </button>
                )}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Date range" value={range} onChange={(e) => setRange(e.target.value as RangePreset)} className="h-9 w-auto min-w-[150px]" options={RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
            {editing ? (
              <>
                <Button icon={Plus} onClick={() => setAdding(true)}>
                  Add widget
                </Button>
                <Menu
                  items={[
                    { label: 'Rename dashboard', icon: Pencil, onSelect: () => setRenaming(true) },
                    {
                      label: 'Duplicate dashboard',
                      icon: Copy,
                      onSelect: () => {
                        const id = store.create('dashboards', { ...active, id: undefined, name: `${active.name} copy`, widgets: active.widgets.map((w) => ({ ...w, id: uid('w') })), order: dashboards.length });
                        updateSettings({ activeDashboardId: id });
                      },
                    },
                    {
                      label: 'Reset to preset',
                      icon: RotateCcw,
                      onSelect: async () => {
                        if (await confirm({ title: 'Reset this dashboard?', body: `Widgets return to the “${PRESET_LABELS[active.preset] ?? 'default'}” layout. Your data is not affected.`, confirmLabel: 'Reset' })) setWidgets(presetWidgets(active.preset));
                      },
                    },
                    'separator',
                    {
                      label: 'Delete dashboard',
                      icon: Trash2,
                      danger: true,
                      disabled: dashboards.length <= 1,
                      onSelect: async () => {
                        if (await confirm({ title: `Delete “${active.name}”?`, body: 'Only the layout is deleted. No financial or project data is affected.', confirmLabel: 'Delete', danger: true })) {
                          store.remove('dashboards', active.id);
                          updateSettings({ activeDashboardId: dashboards.find((d) => d.id !== active.id)?.id });
                        }
                      },
                    },
                  ]}
                  trigger={(p) => <IconButton {...p} icon={Pencil} label="Dashboard options" variant="secondary" />}
                />
                <Button variant="primary" icon={Check} onClick={() => setEditing(false)}>
                  Done
                </Button>
              </>
            ) : (
              <>
                <IconButton icon={MonitorPlay} label="Presentation mode" variant="secondary" onClick={() => navigate('/present')} className="hidden sm:inline-flex" />
                <Button icon={LayoutGrid} onClick={() => setEditing(true)}>
                  Customize
                </Button>
              </>
            )}
          </div>
        </div>
        {editing ? (
          <div className="rounded-lg border border-dashed border-accent/40 bg-accent/5 px-4 py-2.5 text-[12.5px] text-muted">
            Customizing <span className="font-medium text-fg">{active.name}</span>. Drag widgets to reorder (desktop), or use the arrows. Changes save automatically and sync to your other devices.
          </div>
        ) : null}
      </div>

      {widgets.length === 0 ? (
        <div className="panel flex flex-col items-center gap-3 px-6 py-14 text-center">
          <LayoutGrid className="text-faint" size={28} aria-hidden />
          <p className="text-sm text-muted">This dashboard has no widgets.</p>
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setEditing(true);
              setAdding(true);
            }}
          >
            Add widgets
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-12 gap-3 sm:gap-4">
          {widgets.map((w, idx) => {
            const def = WIDGET_MAP.get(w.type);
            if (!def || (def.sensitive && !settings.sensitiveOnDashboard && !editing)) return null;
            const Component = def.Component;
            return (
              <div
                key={w.id}
                className={cn('relative min-w-0 animate-rise [&>*]:h-full', SIZE_CLASS[w.size], editing && 'rounded-[14px] ring-1 ring-accent/30', dragId === w.id && 'opacity-50')}
                style={{ animationDelay: `${Math.min(idx, 12) * 25}ms` }}
                draggable={editing}
                onDragStart={(e: DragEvent) => {
                  e.dataTransfer.effectAllowed = 'move';
                  setDragId(w.id);
                }}
                onDragOver={(e) => editing && e.preventDefault()}
                onDrop={() => dropOn(w.id)}
                onDragEnd={() => setDragId(null)}
              >
                {editing ? <WidgetToolbar w={w} def={def} first={idx === 0} last={idx === widgets.length - 1} onMove={move} onPatch={patchWidget} onRemove={(id) => setWidgets(active.widgets.filter((x) => x.id !== id))} /> : null}
                <div className={cn(editing && 'pointer-events-none select-none')}>
                  <Component />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AddWidgetDialog
        open={adding}
        onClose={() => setAdding(false)}
        present={new Set(active.widgets.map((w) => w.type))}
        onAdd={(def) => {
          setWidgets([...active.widgets, { id: uid('w'), type: def.type, size: def.sizes[0]! }]);
          toast(`Added ${def.title}`, { tone: 'success' });
        }}
      />
      <RenameDialog open={renaming} onClose={() => setRenaming(false)} name={active.name} onSave={(name) => save({ name })} />
    </DashProvider>
  );
}

function WidgetToolbar({
  w,
  def,
  first,
  last,
  onMove,
  onPatch,
  onRemove,
}: {
  w: DashboardWidget;
  def: WidgetDef;
  first: boolean;
  last: boolean;
  onMove: (id: string, dir: -1 | 1) => void;
  onPatch: (id: string, p: Partial<DashboardWidget>) => void;
  onRemove: (id: string) => void;
}) {
  const nextSize = () => {
    const i = def.sizes.indexOf(w.size);
    onPatch(w.id, { size: def.sizes[(i + 1) % def.sizes.length]! });
  };
  return (
    <div className="absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-lg border border-line bg-raised p-0.5 shadow-lg">
      <IconButton size="xs" icon={ArrowUp} label="Move earlier" disabled={first} onClick={() => onMove(w.id, -1)} />
      <IconButton size="xs" icon={ArrowDown} label="Move later" disabled={last} onClick={() => onMove(w.id, 1)} />
      {def.sizes.length > 1 ? <IconButton size="xs" icon={Maximize2} label={`Size: ${SIZE_LABEL[w.size]} (change)`} onClick={nextSize} /> : null}
      <IconButton size="xs" icon={w.pinned ? PinOff : Pin} label={w.pinned ? 'Unpin' : 'Pin to top'} onClick={() => onPatch(w.id, { pinned: !w.pinned })} />
      <IconButton size="xs" icon={X} label={`Remove ${def.title}`} onClick={() => onRemove(w.id)} />
    </div>
  );
}

function AddWidgetDialog({ open, onClose, present, onAdd }: { open: boolean; onClose: () => void; present: Set<string>; onAdd: (d: WidgetDef) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, WidgetDef[]>();
    for (const w of WIDGETS) map.set(w.group, [...(map.get(w.group) ?? []), w]);
    return [...map.entries()];
  }, []);
  return (
    <Dialog open={open} onClose={onClose} title="Add widget" size="lg">
      <div className="flex flex-col gap-5">
        {groups.map(([group, defs]) => (
          <div key={group}>
            <div className="eyebrow mb-2">{group}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {defs.map((d) => (
                <button
                  key={d.type}
                  type="button"
                  onClick={() => onAdd(d)}
                  className="flex items-center justify-between gap-3 rounded-lg border border-line bg-base px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-raised"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-fg">{d.title}</span>
                    <span className="text-[11.5px] text-faint">{d.sizes.map((s) => SIZE_LABEL[s]).join(' · ')}</span>
                  </span>
                  {present.has(d.type) ? <Badge tone="neutral">Added</Badge> : <Plus size={15} className="text-accent" aria-hidden />}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function RenameDialog({ open, onClose, name, onSave }: { open: boolean; onClose: () => void; name: string; onSave: (n: string) => void }) {
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name, open]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Rename dashboard"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!value.trim()}
            onClick={() => {
              onSave(value.trim().slice(0, 60));
              onClose();
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <Input value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} aria-label="Dashboard name" autoFocus />
    </Dialog>
  );
}

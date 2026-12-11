import { useMemo, useState } from 'react';
import { CalendarHeart, CheckSquare, FileText, HeartPulse, ListChecks, Package, Plus, Trash2, Users, Wrench, X } from 'lucide-react';
import { addDays, diffDays, formatDate, today } from '@/lib/dates';
import { cn } from '@/lib/cn';
import { parseMoney } from '@/lib/money';
import { store, uid, useCollection } from '@/data/store';
import type { Asset, Contact, DocumentRef, ListDoc, Maintenance, Wellness, WithId } from '@/data/types';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { AreaChart } from '@/components/charts';
import { Badge, Button, EmptyState, IconButton, Kpi, Money, Notice, PageHeader, Panel, Tabs } from '@/components/ui/primitives';
import { Input, Select } from '@/components/ui/form';
import { confirm } from '@/components/ui/overlay';
import { ASSET_CLASS_LABELS, assetFields, contactFields, documentFields, maintenanceFields, wellnessFields } from '@/modules/schemas';
import { useTab } from '@/modules/common';

const TABS = ['overview', 'inventory', 'documents', 'wellness', 'contacts', 'lists', 'maintenance'] as const;

/** Next occurrence (on or after ref) of an annual date such as a birthday. Feb 29 falls back to Feb 28. */
export function nextAnnual(date: string, ref: string): string {
  const md = date.slice(5);
  const y = Number(ref.slice(0, 4));
  const fix = (yr: number) => {
    const leap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
    return md === '02-29' && !leap ? `${yr}-02-28` : `${yr}-${md}`;
  };
  const thisYear = fix(y);
  return thisYear >= ref ? thisYear : fix(y + 1);
}

export default function LifePage() {
  const [tab, setTab] = useTab(TABS, 'overview');
  return (
    <>
      <PageHeader eyebrow="Life" title="Life" subtitle="Inventory, document references, wellness, contacts, lists and maintenance.">
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: t[0]!.toUpperCase() + t.slice(1) }))} />
      </PageHeader>
      {tab === 'overview' ? <Overview /> : tab === 'inventory' ? <InventoryTab /> : tab === 'documents' ? <DocumentsTab /> : tab === 'wellness' ? <WellnessTab /> : tab === 'contacts' ? <ContactsTab /> : tab === 'lists' ? <ListsTab /> : <MaintenanceTab />}
    </>
  );
}

interface Upcoming {
  date: string;
  title: string;
  kind: string;
  tone: 'info' | 'warn' | 'neg' | 'accent';
}

function Overview() {
  const contacts = useCollection<Contact>('contacts');
  const docs = useCollection<DocumentRef>('documents');
  const maint = useCollection<Maintenance>('maintenance');
  const assets = useCollection<Asset>('assets');
  const wellness = useCollection<Wellness>('wellness');
  const ref = today();
  const horizon = addDays(ref, 60);
  const items: Upcoming[] = [
    ...contacts.filter((c) => c.birthday).map((c) => ({ date: nextAnnual(c.birthday!, ref), title: `${c.name}'s birthday`, kind: 'Birthday', tone: 'accent' as const })),
    ...docs.filter((d) => d.expires).map((d) => ({ date: d.expires!, title: `${d.title} expires`, kind: 'Document', tone: d.expires! < ref ? ('neg' as const) : ('warn' as const) })),
    ...docs.filter((d) => d.importantDate && d.importantDate >= ref).map((d) => ({ date: d.importantDate!, title: d.title, kind: 'Document date', tone: 'info' as const })),
    ...maint.filter((m) => m.nextDue).map((m) => ({ date: m.nextDue!, title: m.title, kind: 'Maintenance', tone: m.nextDue! < ref ? ('neg' as const) : ('warn' as const) })),
    ...assets.filter((a) => a.warrantyUntil && a.status === 'owned').map((a) => ({ date: a.warrantyUntil!, title: `${a.name} warranty ends`, kind: 'Warranty', tone: 'info' as const })),
  ]
    .filter((i) => i.date <= horizon && i.date >= addDays(ref, -30))
    .sort((a, b) => a.date.localeCompare(b.date));
  const w14 = wellness.filter((w) => w.date > addDays(ref, -14));
  const avg = (k: keyof Wellness) => {
    const v = w14.map((w) => w[k]).filter((x): x is number => typeof x === 'number');
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const sleep = avg('sleepHours');
  const mood = avg('mood');
  const exercise = w14.reduce((s, w) => s + (w.exerciseMin ?? 0), 0);
  const owned = assets.filter((a) => a.status === 'owned');

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Avg sleep (14d)" value={sleep === null ? '—' : `${sleep.toFixed(1)}h`} />
        <Kpi label="Exercise (14d)" value={`${exercise} min`} />
        <Kpi label="Avg mood (14d)" value={mood === null ? '—' : `${mood.toFixed(1)} / 5`} />
        <Kpi label="Items in inventory" value={String(owned.length)} hint={<Money value={owned.reduce((s, a) => s + a.value, 0)} />} />
      </div>
      <Panel title="Coming up" subtitle="Next 60 days (and anything overdue)" padded={false} icon={CalendarHeart}>
        {items.length ? (
          <ul>
            {items.map((i, k) => (
              <li key={k} className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 last:border-0">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{i.title}</div>
                  <div className="text-xs text-faint">{i.kind}</div>
                </div>
                <Badge tone={i.tone}>{i.date < ref ? `${diffDays(ref, i.date)}d overdue` : i.date === ref ? 'Today' : `${formatDate(i.date, 'short')} · ${diffDays(i.date, ref)}d`}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-faint">Nothing coming up. Birthdays, document expirations, maintenance and warranties appear here.</p>
        )}
      </Panel>
    </div>
  );
}

function InventoryTab() {
  const columns: Column<Asset>[] = [
    { key: 'name', label: 'Item', render: (a) => <div><div className="font-medium">{a.name}</div><div className="text-xs text-faint">{ASSET_CLASS_LABELS[a.assetClass as keyof typeof ASSET_CLASS_LABELS] ?? a.assetClass}{a.location ? ` · ${a.location}` : ''}</div></div>, sortValue: (a) => a.name },
    { key: 'value', label: 'Value', align: 'right', render: (a) => <Money value={a.value} />, sortValue: (a) => a.value },
    { key: 'purchaseDate', label: 'Purchased', render: (a) => (a.purchaseDate ? formatDate(a.purchaseDate, 'short') : '—'), sortValue: (a) => a.purchaseDate ?? '', hideOnMobile: true },
    { key: 'warrantyUntil', label: 'Warranty', render: (a) => (a.warrantyUntil ? formatDate(a.warrantyUntil, 'short') : '—'), sortValue: (a) => a.warrantyUntil ?? '', hideOnMobile: true },
    { key: 'status', label: 'Status', render: (a) => <Badge tone={a.status === 'owned' ? 'pos' : 'neutral'}>{a.status}</Badge>, hideOnMobile: true },
  ];
  return (
    <div className="grid gap-3">
      <p className="text-xs text-muted">Inventory shares records with Net Worth assets. Items marked “include in net worth” count toward your net worth.</p>
      <CollectionView<Asset> collection="assets" title="Item" plural="Inventory" fields={assetFields} columns={columns} search={(a) => `${a.name} ${a.location ?? ''} ${a.serial ?? ''}`} emptyIcon={Package} emptyBody="Track possessions with value, purchase details, warranty and location." mobileRow={(a) => ({ title: a.name, subtitle: a.location, right: <Money value={a.value} /> })} />
    </div>
  );
}

function DocumentsTab() {
  const ref = today();
  const columns: Column<DocumentRef>[] = [
    { key: 'title', label: 'Document', render: (d) => <div><div className="font-medium">{d.title}</div><div className="text-xs text-faint">{d.category}</div></div>, sortValue: (d) => d.title },
    { key: 'expires', label: 'Expires', render: (d) => (d.expires ? <span className={d.expires < ref ? 'text-neg' : d.expires < addDays(ref, 60) ? 'text-warn' : ''}>{formatDate(d.expires, 'short')}</span> : '—'), sortValue: (d) => d.expires ?? '9999' },
    { key: 'link', label: 'Link', render: (d) => (d.link ? <a href={d.link} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline" onClick={(e) => e.stopPropagation()}>Open</a> : '—'), hideOnMobile: true },
  ];
  return (
    <div className="grid gap-3">
      <Notice tone="warn">ZONA stores document references only, never files. Do not record passwords, recovery codes, or identity numbers here.</Notice>
      <CollectionView<DocumentRef> collection="documents" title="Document" plural="Documents" fields={documentFields} columns={columns} search={(d) => `${d.title} ${d.category} ${(d.tags ?? []).join(' ')}`} emptyIcon={FileText} emptyBody="Keep track of where important documents live and when they expire." mobileRow={(d) => ({ title: d.title, subtitle: d.category, right: d.expires ? formatDate(d.expires, 'short') : undefined })} />
    </div>
  );
}

function WellnessTab() {
  const wellness = useCollection<Wellness>('wellness');
  const ref = today();
  const series = useMemo(() => [...Array(30)].map((_, i) => {
    const d = addDays(ref, i - 29);
    const w = wellness.find((x) => x.date === d);
    return { date: d, sleep: w?.sleepHours ?? null, mood: w?.mood ?? null };
  }), [wellness, ref]);
  const columns: Column<Wellness>[] = [
    { key: 'date', label: 'Date', render: (w) => formatDate(w.date, 'short'), sortValue: (w) => w.date },
    { key: 'sleepHours', label: 'Sleep', align: 'right', render: (w) => (w.sleepHours !== undefined ? `${w.sleepHours}h` : '—'), sortValue: (w) => w.sleepHours ?? 0 },
    { key: 'exerciseMin', label: 'Exercise', align: 'right', render: (w) => (w.exerciseMin !== undefined ? `${w.exerciseMin}m` : '—'), sortValue: (w) => w.exerciseMin ?? 0 },
    { key: 'mood', label: 'Mood', align: 'right', render: (w) => (w.mood ? `${w.mood}/5` : '—'), sortValue: (w) => w.mood ?? 0 },
    { key: 'weight', label: 'Weight', align: 'right', render: (w) => w.weight ?? '—', hideOnMobile: true },
  ];
  return (
    <div className="grid gap-4">
      {wellness.length ? (
        <Panel title="Sleep" subtitle="Hours per night, last 30 days">
          <AreaChart data={series.filter((s) => s.sleep !== null)} x={(s) => s.date} series={[{ key: 'sleep', label: 'Sleep', area: true, value: (s) => s.sleep }]} formatX={(l) => formatDate(l, 'short')} height={180} formatY={(v) => `${v.toFixed(0)}h`} />
        </Panel>
      ) : null}
      <CollectionView<Wellness> collection="wellness" title="Entry" plural="Wellness log" fields={wellnessFields} columns={columns} defaultSort={{ key: 'date', dir: 'desc' }} emptyIcon={HeartPulse} emptyBody="Log sleep, exercise, mood and weight. This is a personal journal, not medical advice." mobileRow={(w) => ({ title: formatDate(w.date, 'medium'), subtitle: [w.sleepHours !== undefined ? `${w.sleepHours}h sleep` : null, w.exerciseMin ? `${w.exerciseMin}m exercise` : null].filter(Boolean).join(' · '), right: w.mood ? `${w.mood}/5` : undefined })} />
    </div>
  );
}

function ContactsTab() {
  const ref = today();
  const columns: Column<Contact>[] = [
    { key: 'name', label: 'Name', render: (c) => <div><div className="font-medium">{c.name}</div><div className="text-xs text-faint">{c.relation ?? ''}</div></div>, sortValue: (c) => c.name },
    { key: 'email', label: 'Email', render: (c) => c.email ?? '—', hideOnMobile: true },
    { key: 'phone', label: 'Phone', render: (c) => c.phone ?? '—', hideOnMobile: true },
    { key: 'birthday', label: 'Next birthday', render: (c) => (c.birthday ? formatDate(nextAnnual(c.birthday, ref), 'short') : '—'), sortValue: (c) => (c.birthday ? nextAnnual(c.birthday, ref) : '9999') },
  ];
  return <CollectionView<Contact> collection="contacts" title="Contact" plural="Contacts" fields={contactFields} columns={columns} search={(c) => `${c.name} ${c.relation ?? ''} ${c.email ?? ''}`} emptyIcon={Users} emptyBody="Keep important contacts and birthdays." mobileRow={(c) => ({ title: c.name, subtitle: c.relation, right: c.birthday ? formatDate(nextAnnual(c.birthday, ref), 'short') : undefined })} />;
}

const LIST_KINDS: Record<ListDoc['kind'], string> = { checklist: 'Checklist', shopping: 'Shopping', wishlist: 'Wishlist', travel: 'Travel', purchase: 'Purchase plan' };

function ListsTab() {
  const lists = useCollection<ListDoc>('lists');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ListDoc['kind']>('checklist');
  const create = () => {
    if (!name.trim()) return;
    store.create<ListDoc>('lists', { name: name.trim(), kind, items: [] });
    setName('');
  };
  return (
    <div className="grid gap-4">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); create(); }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New list name" className="max-w-xs" aria-label="New list name" />
        <Select value={kind} onChange={(e) => setKind(e.target.value as ListDoc['kind'])} options={Object.entries(LIST_KINDS).map(([value, label]) => ({ value, label }))} aria-label="List type" className="w-auto" />
        <Button type="submit" icon={Plus} disabled={!name.trim()}>Create list</Button>
      </form>
      {lists.length ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {lists.map((l) => <ListCard key={l.id} list={l} />)}
        </div>
      ) : (
        <EmptyState icon={ListChecks} title="No lists yet" body="Create checklists, shopping lists, wishlists, travel lists or purchase plans with prices." compact />
      )}
    </div>
  );
}

function ListCard({ list: l }: { list: WithId<ListDoc> }) {
  const [text, setText] = useState('');
  const withPrice = l.kind === 'purchase' || l.kind === 'wishlist' || l.kind === 'shopping';
  const setItems = (items: ListDoc['items']) => store.update<ListDoc>('lists', l.id, { items });
  const add = () => {
    const t = text.trim();
    if (!t) return;
    // "Monitor $549" → price parsed from a trailing amount for lists that track prices.
    const m = withPrice ? t.match(/^(.*?)\s+\$?(\d+(?:[.,]\d{1,2})?)$/) : null;
    const price = m ? parseMoney(m[2]!) : null;
    setItems([...l.items, { id: uid(), text: m && price !== null ? m[1]! : t, done: false, ...(m && price !== null ? { price } : {}) }]);
    setText('');
  };
  const remaining = l.items.filter((i) => !i.done);
  const total = remaining.reduce((s, i) => s + (i.price ?? 0), 0);
  return (
    <Panel
      title={l.name}
      subtitle={`${LIST_KINDS[l.kind]} · ${remaining.length} open`}
      padded={false}
      actions={
        <IconButton
          label="Delete list"
          icon={Trash2}
          size="sm"
          onClick={async () => {
            if (await confirm({ title: `Delete “${l.name}”?`, danger: true, confirmLabel: 'Delete' })) store.remove('lists', l.id);
          }}
        />
      }
    >
      <ul>
        {l.items.map((i) => (
          <li key={i.id} className="group flex items-center gap-3 border-b border-line px-5 py-2.5 last:border-0">
            <input type="checkbox" checked={i.done} onChange={() => setItems(l.items.map((x) => (x.id === i.id ? { ...x, done: !x.done } : x)))} className="h-4 w-4 accent-[var(--z-accent)]" aria-label={i.text} />
            <span className={cn('flex-1 text-sm', i.done && 'text-faint line-through')}>{i.text}</span>
            {i.price !== undefined ? <span className="num text-xs text-muted"><Money value={i.price} /></span> : null}
            <button type="button" aria-label={`Remove ${i.text}`} onClick={() => setItems(l.items.filter((x) => x.id !== i.id))} className="text-faint opacity-0 transition-opacity hover:text-neg focus-visible:opacity-100 group-hover:opacity-100">
              <X size={14} />
            </button>
          </li>
        ))}
      </ul>
      <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={withPrice ? 'Add item (e.g. Monitor 549)' : 'Add item'} aria-label={`Add item to ${l.name}`} />
        <IconButton type="submit" label="Add item" icon={Plus} variant="secondary" />
      </form>
      {withPrice && total ? (
        <div className="flex justify-between border-t border-line px-5 py-2.5 text-sm">
          <span className="text-muted">Remaining total</span>
          <span className="num font-medium"><Money value={total} /></span>
        </div>
      ) : null}
      {l.items.some((i) => i.done) ? (
        <div className="border-t border-line px-3 py-2">
          <Button size="xs" variant="ghost" icon={CheckSquare} onClick={() => setItems(l.items.filter((i) => !i.done))}>Clear completed</Button>
        </div>
      ) : null}
    </Panel>
  );
}

function MaintenanceTab() {
  const assets = useCollection<Asset>('assets');
  const aName = useMemo(() => new Map(assets.map((a) => [a.id, a.name])), [assets]);
  const ref = today();
  const columns: Column<Maintenance>[] = [
    { key: 'title', label: 'Service', render: (m) => <div><div className="font-medium">{m.title}</div><div className="text-xs text-faint">{m.assetId ? (aName.get(m.assetId) ?? '') : ''}</div></div>, sortValue: (m) => m.title },
    { key: 'date', label: 'Done', render: (m) => formatDate(m.date, 'short'), sortValue: (m) => m.date },
    { key: 'nextDue', label: 'Next due', render: (m) => (m.nextDue ? <span className={m.nextDue < ref ? 'text-neg' : m.nextDue < addDays(ref, 30) ? 'text-warn' : ''}>{formatDate(m.nextDue, 'short')}</span> : '—'), sortValue: (m) => m.nextDue ?? '9999' },
    { key: 'cost', label: 'Cost', align: 'right', render: (m) => (m.cost !== undefined ? <Money value={m.cost} /> : '—'), sortValue: (m) => m.cost ?? 0, hideOnMobile: true },
    { key: 'mileage', label: 'Mileage', align: 'right', render: (m) => m.mileage?.toLocaleString() ?? '—', hideOnMobile: true },
  ];
  return <CollectionView<Maintenance> collection="maintenance" title="Service record" plural="Maintenance" fields={maintenanceFields} columns={columns} defaultSort={{ key: 'nextDue', dir: 'asc' }} emptyIcon={Wrench} emptyBody="Track vehicle and home maintenance with costs and next due dates." mobileRow={(m) => ({ title: m.title, subtitle: formatDate(m.date, 'short'), right: m.nextDue ? `Due ${formatDate(m.nextDue, 'short')}` : undefined })} />;
}

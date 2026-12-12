import { type ReactNode, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Download, MoreHorizontal, Plus, Search, Upload } from 'lucide-react';
import type { CollectionName } from '@shared/protocol';
import { cn } from '@/lib/cn';
import { downloadText, normalizeDate, parseCsv, toCsv } from '@/lib/csv';
import { parseMoney, toMajor } from '@/lib/money';
import { today } from '@/lib/dates';
import { store, useCollection } from '@/data/store';
import type { WithId } from '@/data/types';
import { Button, EmptyState, IconButton, type IconType } from '@/components/ui/primitives';
import { Dialog, Menu, toast } from '@/components/ui/overlay';
import { Select } from '@/components/ui/form';
import { type FieldDef, RecordDialog, type RecordDialogProps, clean, defaultsFor } from './fields';

export interface Column<T> {
  key: string;
  label: string;
  render?: (r: WithId<T>) => ReactNode;
  sortValue?: (r: WithId<T>) => string | number | null | undefined;
  csv?: (r: WithId<T>) => unknown;
  align?: 'left' | 'right';
  className?: string;
  hideOnMobile?: boolean;
}

export interface FilterDef<T> {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  get: (r: WithId<T>) => string | undefined;
}

export interface CollectionViewProps<T> {
  collection: CollectionName;
  title: string; // singular, e.g. "Asset"
  plural: string;
  fields: FieldDef[];
  columns: Column<T>[];
  search?: (r: WithId<T>) => string;
  filters?: FilterDef<T>[];
  scope?: (r: WithId<T>) => boolean;
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  mobileRow?: (r: WithId<T>) => { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; leading?: ReactNode };
  emptyIcon?: IconType;
  emptyBody?: ReactNode;
  defaults?: Record<string, unknown>;
  dialog?: Partial<Pick<RecordDialogProps, 'beforeSave' | 'extraValidate' | 'children' | 'size'>>;
  toolbar?: ReactNode;
  csv?: boolean;
  pageSize?: number;
  onRowClick?: (r: WithId<T>) => void;
  hideAdd?: boolean;
  compactEmpty?: boolean;
}

export function CollectionView<T>(props: CollectionViewProps<T>) {
  const { collection, title, plural, fields, columns, search, filters = [], scope, defaultSort, mobileRow, emptyIcon, emptyBody, defaults, dialog, toolbar, csv = true, pageSize = 50, onRowClick, hideAdd, compactEmpty } = props;
  const rows = useCollection<T>(collection);
  const [query, setQuery] = useState('');
  const [filterVals, setFilterVals] = useState<Record<string, string>>({});
  const [sort, setSort] = useState(defaultSort ?? { key: columns[0]?.key ?? 'id', dir: 'asc' as const });
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [importOpen, setImportOpen] = useState(false);

  const scoped = useMemo(() => (scope ? rows.filter(scope) : rows), [rows, scope]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = scoped;
    if (q && search) list = list.filter((r) => search(r).toLowerCase().includes(q));
    for (const f of filters) {
      const v = filterVals[f.key];
      if (v) list = list.filter((r) => f.get(r) === v);
    }
    const col = columns.find((c) => c.key === sort.key);
    const getter = col?.sortValue ?? ((r: WithId<T>) => (r as Record<string, unknown>)[sort.key] as string | number | undefined);
    return [...list].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (av === bv) return 0;
      if (av === undefined || av === null) return 1;
      if (bv === undefined || bv === null) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [scoped, query, search, filters, filterVals, sort, columns]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(page * pageSize, page * pageSize + pageSize);

  const exportCsv = () => {
    const headers = columns.map((c) => c.label);
    const data = filtered.map((r) => columns.map((c) => (c.csv ? c.csv(r) : c.sortValue ? c.sortValue(r) : (r as Record<string, unknown>)[c.key])));
    downloadText(`zona-${plural.toLowerCase().replace(/\s+/g, '-')}-${today()}.csv`, toCsv(headers, data), 'text/csv');
    toast(`Exported ${filtered.length} ${plural.toLowerCase()}`);
  };

  const open = (r: WithId<T>) => (onRowClick ? onRowClick(r) : setEditing(r.id));

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {search ? (
          <div className="relative min-w-[180px] flex-1 sm:max-w-[320px]">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
            <input
              className="field pl-8"
              placeholder={`Search ${plural.toLowerCase()}…`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              aria-label={`Search ${plural}`}
            />
          </div>
        ) : null}
        {filters.map((f) => (
          <Select
            key={f.key}
            aria-label={f.label}
            className="w-auto min-w-[130px]"
            value={filterVals[f.key] ?? ''}
            onChange={(e) => {
              setFilterVals({ ...filterVals, [f.key]: e.target.value });
              setPage(0);
            }}
            options={f.options}
            placeholder={`All ${f.label.toLowerCase()}`}
          />
        ))}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          {csv ? (
            <Menu
              trigger={(p) => <IconButton {...p} label="More actions" icon={MoreHorizontal} variant="secondary" />}
              items={[
                { label: 'Export CSV', icon: Download, onSelect: exportCsv, disabled: filtered.length === 0 },
                { label: 'Import CSV', icon: Upload, onSelect: () => setImportOpen(true) },
              ]}
            />
          ) : null}
          {!hideAdd ? (
            <Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>
              <span className="hidden sm:inline">Add {title.toLowerCase()}</span>
              <span className="sm:hidden">Add</span>
            </Button>
          ) : null}
        </div>
      </div>

      {scoped.length === 0 ? (
        <div className="panel-flat border-dashed">
          <EmptyState
            compact={compactEmpty}
            icon={emptyIcon}
            title={`No ${plural.toLowerCase()} yet`}
            body={emptyBody}
            action={
              !hideAdd ? (
                <Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>
                  Add {title.toLowerCase()}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="panel-flat">
          <EmptyState compact title="Nothing matches" body="Try a different search or clear the filters." />
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="panel-flat hidden overflow-hidden md:block">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Records">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    {columns.map((c) => {
                      const active = sort.key === c.key;
                      return (
                        <th key={c.key} scope="col" className={cn('h-9 whitespace-nowrap px-3 font-medium text-faint first:pl-4 last:pr-4', c.align === 'right' ? 'text-right' : 'text-left')} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                          <button
                            type="button"
                            className={cn('inline-flex items-center gap-1 text-[11.5px] uppercase tracking-[0.04em] hover:text-fg', active && 'text-muted')}
                            onClick={() => setSort({ key: c.key, dir: active && sort.dir === 'asc' ? 'desc' : 'asc' })}
                          >
                            {c.label}
                            {active ? sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} /> : null}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((r) => (
                    <tr key={r.id} onClick={() => open(r)} className="group cursor-pointer border-b border-line/60 transition-[background,box-shadow] duration-200 last:border-0 hover:bg-hover hover:shadow-[inset_2px_0_0_var(--z-accent)]">
                      {columns.map((c) => (
                        <td key={c.key} className={cn('h-11 max-w-[320px] truncate px-3 first:pl-4 last:pr-4', c.align === 'right' && 'num text-right', c.className)}>
                          {c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {/* Mobile list */}
          <ul className="panel-flat divide-y divide-line overflow-hidden md:hidden">
            {visible.map((r) => {
              const m = mobileRow?.(r) ?? { title: columns[0]?.render?.(r) ?? String((r as Record<string, unknown>)[columns[0]?.key ?? 'id']) };
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => open(r)} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-left active:bg-press">
                    {m.leading}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium text-fg">{m.title}</div>
                      {m.subtitle ? <div className="mt-0.5 truncate text-xs text-muted">{m.subtitle}</div> : null}
                    </div>
                    {m.right ? <div className="num shrink-0 text-right text-[13.5px] font-medium">{m.right}</div> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {pages > 1 ? (
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="num">
                {page * pageSize + 1}–{Math.min(filtered.length, (page + 1) * pageSize)} of {filtered.length}
              </span>
              <div className="flex gap-1">
                <IconButton label="Previous page" icon={ChevronLeft} size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)} />
                <IconButton label="Next page" icon={ChevronRight} size="sm" variant="secondary" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} />
              </div>
            </div>
          ) : (
            <div className="num text-xs text-faint">
              {filtered.length} {filtered.length === 1 ? title.toLowerCase() : plural.toLowerCase()}
            </div>
          )}
        </>
      )}

      <RecordDialog
        open={editing !== undefined}
        onClose={() => setEditing(undefined)}
        collection={collection}
        fields={fields}
        title={title}
        recordId={editing}
        defaults={defaults}
        {...dialog}
      />
      <CsvImportDialog open={importOpen} onClose={() => setImportOpen(false)} collection={collection} fields={fields} plural={plural} defaults={defaults} />
    </div>
  );
}

/** Generic CSV import: maps CSV headers to record fields, previews, then creates records in one batch. */
export function CsvImportDialog({ open, onClose, collection, fields, plural, defaults }: { open: boolean; onClose: () => void; collection: CollectionName; fields: FieldDef[]; plural: string; defaults?: Record<string, unknown> }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const importable = fields.filter((f) => f.type !== 'ref' && f.type !== 'color');

  const onFile = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      toast('File too large (max 5 MB)', { tone: 'error' });
      return;
    }
    const parsed = parseCsv(await file.text()).slice(0, 10001);
    setRows(parsed);
    const headers = (parsed[0] ?? []).map((h) => h.trim().toLowerCase());
    const auto: Record<string, number> = {};
    for (const f of importable) {
      const idx = headers.findIndex((h) => h === f.label.toLowerCase() || h === f.key.toLowerCase());
      if (idx >= 0) auto[f.key] = idx;
    }
    setMapping(auto);
  };

  const convert = (f: FieldDef, raw: string | undefined): unknown => {
    const s = (raw ?? '').trim();
    if (!s) return undefined;
    switch (f.type) {
      case 'money':
        return parseMoney(s) ?? undefined;
      case 'number':
      case 'rating':
        return Number.isFinite(Number(s)) ? Number(s) : undefined;
      case 'percent': {
        const n = Number(s.replace('%', ''));
        return Number.isFinite(n) ? (s.includes('%') || n > 1 ? n / 100 : n) : undefined;
      }
      case 'date':
        return normalizeDate(s) ?? undefined;
      case 'boolean':
        return /^(true|yes|1|y)$/i.test(s);
      case 'tags':
        return s.split(/[;|]/).map((t) => t.trim()).filter(Boolean);
      case 'select':
        return f.options?.find((o) => o.value.toLowerCase() === s.toLowerCase() || o.label.toLowerCase() === s.toLowerCase())?.value;
      default:
        return s;
    }
  };

  const records = rows.slice(1).map((r) => {
    const data: Record<string, unknown> = defaultsFor(fields, defaults);
    for (const [key, idx] of Object.entries(mapping)) {
      const f = fields.find((x) => x.key === key)!;
      const v = convert(f, r[idx]);
      if (v !== undefined) data[key] = v;
    }
    return clean(data);
  });
  const valid = records.filter((d) => fields.filter((f) => f.required && f.type !== 'ref').every((f) => d[f.key] !== undefined && d[f.key] !== ''));

  const run = () => {
    store.batch(() => valid.forEach((d) => store.create(collection, d)));
    toast(`Imported ${valid.length} ${plural.toLowerCase()}`);
    setRows([]);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Import ${plural.toLowerCase()} from CSV`}
      description="Map your CSV columns to fields. Nothing is saved until you confirm."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={valid.length === 0} onClick={run}>
            Import {valid.length || ''} {plural.toLowerCase()}
          </Button>
        </>
      }
    >
      <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
      {rows.length === 0 ? (
        <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong px-6 py-10 text-center hover:bg-hover">
          <Upload size={20} className="text-accent" />
          <span className="text-[13.5px] font-medium">Choose a CSV file</span>
          <span className="text-xs text-muted">Up to 10,000 rows. First row must contain headers.</span>
        </button>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {importable.map((f) => (
              <label key={f.key} className="flex flex-col gap-1 text-xs text-muted">
                {f.label}
                {f.required ? ' *' : ''}
                <Select
                  value={mapping[f.key] !== undefined ? String(mapping[f.key]) : ''}
                  onChange={(e) => {
                    const next = { ...mapping };
                    if (e.target.value === '') delete next[f.key];
                    else next[f.key] = Number(e.target.value);
                    setMapping(next);
                  }}
                  options={(rows[0] ?? []).map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))}
                  placeholder="— skip —"
                />
              </label>
            ))}
          </div>
          <div className="text-xs text-muted">
            <span className="num font-medium text-fg">{valid.length}</span> of {records.length} rows are valid
            {records.length !== valid.length ? ' (rows missing required fields will be skipped)' : ''}.
          </div>
          <div className="overflow-x-auto rounded-md border border-line" tabIndex={0} role="region" aria-label="Preview">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-line text-left text-faint">
                  {Object.keys(mapping).map((k) => (
                    <th key={k} className="px-2 py-1.5 font-medium">
                      {fields.find((f) => f.key === k)?.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {valid.slice(0, 5).map((r, i) => (
                  <tr key={i} className="border-b border-line/60 last:border-0">
                    {Object.keys(mapping).map((k) => {
                      const f = fields.find((x) => x.key === k)!;
                      const v = r[k];
                      return (
                        <td key={k} className="max-w-[160px] truncate px-2 py-1.5">
                          {f.type === 'money' && typeof v === 'number' ? toMajor(v).toFixed(2) : Array.isArray(v) ? v.join(', ') : String(v ?? '')}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Dialog>
  );
}

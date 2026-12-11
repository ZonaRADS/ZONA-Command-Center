import { useMemo, useState } from 'react';
import { Bot, Copy, Download, FileText, History, Pencil, Plus, Sparkles, Star } from 'lucide-react';
import { diffDays, formatDate, formatDateTime, monthlyFactor, today, CADENCE_LABELS } from '@/lib/dates';
import { cn } from '@/lib/cn';
import { downloadText } from '@/lib/csv';
import { store, useCollection } from '@/data/store';
import type { AiSession, AiTool, DevLogEntry, Milestone, Project, Prompt, Release, Task, WithId } from '@/data/types';
import { buildHandoff, fillTemplate, templateVariables } from '@/domain/handoff';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, IconButton, Kpi, Money, PageHeader, Panel, Tabs } from '@/components/ui/primitives';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { toast } from '@/components/ui/overlay';
import { Markdown } from '@/components/markdown/Markdown';
import { aiSessionFields, aiToolFields, promptFields } from '@/modules/schemas';
import { useFmt, useTab } from '@/modules/common';

const TABS = ['tools', 'prompts', 'sessions', 'handoff'] as const;
const MAX_VERSIONS = 20;

export async function copyText(text: string, what = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(what, { tone: 'success' });
  } catch {
    toast('Clipboard unavailable', { tone: 'error', body: 'Your browser blocked clipboard access. Select the text and copy manually.' });
  }
}

export default function AiPage() {
  const [tab, setTab] = useTab(TABS, 'tools');
  return (
    <>
      <PageHeader eyebrow="Build" title="AI Operations" subtitle="Tools and subscriptions, a versioned prompt library, session logs and project handoffs.">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'tools', label: 'Tools' },
            { value: 'prompts', label: 'Prompt library' },
            { value: 'sessions', label: 'Sessions' },
            { value: 'handoff', label: 'Handoff' },
          ]}
        />
      </PageHeader>
      {tab === 'tools' ? <ToolsTab /> : tab === 'prompts' ? <PromptsTab /> : tab === 'sessions' ? <SessionsTab /> : <HandoffTab />}
    </>
  );
}

function ToolsTab() {
  const tools = useCollection<AiTool>('aiTools');
  const { money } = useFmt();
  const ref = today();
  const active = tools.filter((t) => t.status !== 'cancelled');
  const monthly = Math.round(active.reduce((s, t) => s + t.cost * monthlyFactor(t.cadence), 0));
  const renewing = active.filter((t) => t.renewalDate && diffDays(t.renewalDate, ref) >= 0 && diffDays(t.renewalDate, ref) <= 14);
  const columns: Column<AiTool>[] = [
    { key: 'name', label: 'Tool', render: (t) => <div><div className="font-medium text-fg">{t.name}</div><div className="text-xs text-faint">{t.vendor}{t.plan ? ` · ${t.plan}` : ''}</div></div>, sortValue: (t) => t.name },
    { key: 'status', label: 'Status', render: (t) => <Badge tone={t.status === 'active' ? 'pos' : t.status === 'trial' ? 'warn' : 'neutral'}>{t.status}</Badge> },
    { key: 'cost', label: 'Cost', align: 'right', render: (t) => <span className="num"><Money value={t.cost} /> <span className="text-faint">/ {CADENCE_LABELS[t.cadence].toLowerCase()}</span></span>, sortValue: (t) => t.cost * monthlyFactor(t.cadence) },
    { key: 'renewalDate', label: 'Renews', render: (t) => (t.renewalDate ? formatDate(t.renewalDate, 'short') : '—'), sortValue: (t) => t.renewalDate ?? '9999', hideOnMobile: true },
    { key: 'responsibilities', label: 'Responsibilities', render: (t) => <span className="line-clamp-1 text-muted">{t.responsibilities ?? ''}</span>, hideOnMobile: true },
  ];
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label="Monthly AI spend" value={money(monthly)} hint={`${active.length} active tool${active.length === 1 ? '' : 's'}`} />
        <Kpi label="Annualized" value={money(monthly * 12)} />
        <Kpi label="Renewing in 14 days" value={String(renewing.length)} hint={renewing.map((t) => t.name).join(', ') || 'None'} className="col-span-2 md:col-span-1" />
      </div>
      {tools.some((t) => t.status === 'trial') ? <p className="text-xs text-warn">Trials can convert to paid plans. Check renewal dates before they lapse.</p> : null}
      <CollectionView<AiTool>
        collection="aiTools"
        title="Tool"
        plural="AI tools"
        fields={aiToolFields}
        columns={columns}
        search={(t) => `${t.name} ${t.vendor} ${t.responsibilities ?? ''}`}
        defaultSort={{ key: 'cost', dir: 'desc' }}
        emptyIcon={Bot}
        emptyBody="Add the AI assistants and subscriptions you use, what they cost and what each is responsible for."
        mobileRow={(t) => ({ title: t.name, subtitle: `${t.vendor} · ${t.status}`, right: <Money value={t.cost} /> })}
      />
    </div>
  );
}

function PromptsTab() {
  const prompts = useCollection<Prompt>('prompts');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [edit, setEdit] = useState<string | null | undefined>(undefined);
  const cats = [...new Set(prompts.map((p) => p.category))].sort();
  const list = prompts
    .filter((p) => (!cat || p.category === cat) && (!q || `${p.title} ${p.body} ${(p.tags ?? []).join(' ')}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.title.localeCompare(b.title));
  const current = prompts.find((p) => p.id === sel) ?? list[0];

  const beforeSave = (data: Record<string, unknown>, existing?: Record<string, unknown>) => {
    const prev = existing as Prompt | undefined;
    if (prev && prev.body !== data.body) {
      const versions = [{ body: prev.body, at: Date.now() }, ...(prev.versions ?? [])].slice(0, MAX_VERSIONS);
      return { ...data, versions };
    }
    return data;
  };

  if (!prompts.length)
    return (
      <>
        <EmptyState icon={Sparkles} title="No prompts saved" body="Save prompts you reuse. Edits keep earlier versions, and templates can use {{variables}} that you fill in before copying." action={<Button icon={Plus} onClick={() => setEdit(null)}>Add prompt</Button>} />
        <RecordDialog open={edit !== undefined} onClose={() => setEdit(undefined)} collection="prompts" fields={promptFields} title="New prompt" recordId={edit} beforeSave={beforeSave} size="lg" />
      </>
    );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <aside className="panel flex min-h-[50vh] flex-col">
        <div className="grid gap-2 border-b border-line p-3">
          <div className="flex gap-2">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search prompts…" aria-label="Search prompts" />
            <IconButton label="New prompt" icon={Plus} variant="secondary" onClick={() => setEdit(null)} />
          </div>
          <Select value={cat} onChange={(e) => setCat(e.target.value)} options={cats.map((c) => ({ value: c, label: c }))} placeholder="All categories" aria-label="Category" />
        </div>
        <ul className="flex-1 overflow-y-auto">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setSel(p.id)} className={cn('flex w-full flex-col gap-0.5 border-b border-line px-4 py-3 text-left hover:bg-hover', current?.id === p.id && 'bg-hover')}>
                <span className="flex items-center gap-1.5 text-sm font-medium text-fg">
                  {p.favorite ? <Star size={12} className="fill-warn text-warn" aria-label="Favorite" /> : null}
                  {p.title}
                </span>
                <span className="text-xs text-faint">
                  {p.category}
                  {p.isTemplate ? ' · template' : ''}
                  {p.versions?.length ? ` · v${p.versions.length + 1}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>
      {current ? <PromptDetail key={current.id} prompt={current} onEdit={() => setEdit(current.id)} /> : null}
      <RecordDialog open={edit !== undefined} onClose={() => setEdit(undefined)} collection="prompts" fields={promptFields} title={edit ? 'Edit prompt' : 'New prompt'} recordId={edit} beforeSave={beforeSave} size="lg" onSaved={(id) => setSel(id)} />
    </div>
  );
}

function PromptDetail({ prompt: p, onEdit }: { prompt: WithId<Prompt>; onEdit: () => void }) {
  const vars = p.isTemplate ? templateVariables(p.body) : [];
  const [values, setValues] = useState<Record<string, string>>({});
  const [showVersions, setShowVersions] = useState(false);
  const filled = vars.length ? fillTemplate(p.body, values) : p.body;
  return (
    <Panel
      title={p.title}
      subtitle={`${p.category}${p.tags?.length ? ` · ${p.tags.join(', ')}` : ''}`}
      actions={
        <div className="flex gap-1">
          <IconButton label={p.favorite ? 'Unfavorite' : 'Favorite'} icon={Star} onClick={() => store.update<Prompt>('prompts', p.id, { favorite: !p.favorite })} className={p.favorite ? 'text-warn' : undefined} />
          <IconButton label="Edit prompt" icon={Pencil} onClick={onEdit} />
          <Button size="sm" variant="primary" icon={Copy} onClick={() => copyText(filled, 'Prompt copied')}>
            Copy
          </Button>
        </div>
      }
    >
      {vars.length ? (
        <div className="mb-4 grid gap-3 rounded-xl border border-line bg-raised/40 p-4 sm:grid-cols-2">
          {vars.map((v) => (
            <Field key={v} label={v}>
              <Input value={values[v] ?? ''} onChange={(e) => setValues({ ...values, [v]: e.target.value })} placeholder={`Value for {{${v}}}`} />
            </Field>
          ))}
        </div>
      ) : null}
      <pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-canvas p-4 font-mono text-[12.5px] leading-relaxed text-fg">{filled}</pre>
      {p.versions?.length ? (
        <div className="mt-4">
          <Button size="sm" variant="ghost" icon={History} onClick={() => setShowVersions(!showVersions)}>
            {showVersions ? 'Hide' : 'Show'} {p.versions.length} earlier version{p.versions.length === 1 ? '' : 's'}
          </Button>
          {showVersions ? (
            <ul className="mt-2 grid gap-2">
              {p.versions.map((v, i) => (
                <li key={v.at} className="rounded-xl border border-line p-3">
                  <div className="mb-2 flex items-center justify-between text-xs text-faint">
                    <span>v{p.versions!.length - i} · replaced {formatDateTime(v.at)}</span>
                    <span className="flex gap-1">
                      <Button size="xs" variant="ghost" onClick={() => copyText(v.body)}>
                        Copy
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          const versions = [{ body: p.body, at: Date.now() }, ...p.versions!.filter((_, j) => j !== i)].slice(0, MAX_VERSIONS);
                          store.update<Prompt>('prompts', p.id, { body: v.body, versions });
                          toast('Version restored', { tone: 'success' });
                        }}
                      >
                        Restore
                      </Button>
                    </span>
                  </div>
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[12px] text-muted">{v.body}</pre>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

function SessionsTab() {
  const sessions = useCollection<AiSession>('aiSessions');
  const projects = useCollection<Project>('projects');
  const pName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const rated = sessions.filter((s) => s.quality);
  const avgQ = rated.length ? rated.reduce((s, x) => s + (x.quality ?? 0), 0) / rated.length : null;
  const byTool = new Map<string, number>();
  sessions.forEach((s) => byTool.set(s.tool, (byTool.get(s.tool) ?? 0) + 1));
  const columns: Column<AiSession>[] = [
    { key: 'date', label: 'Date', render: (s) => formatDate(s.date, 'short'), sortValue: (s) => s.date },
    { key: 'tool', label: 'Assistant', render: (s) => s.tool },
    { key: 'summary', label: 'What was done', render: (s) => <span className="line-clamp-2">{s.summary}</span> },
    { key: 'projectId', label: 'Project', render: (s) => (s.projectId ? (pName.get(s.projectId) ?? '—') : '—'), hideOnMobile: true },
    { key: 'quality', label: 'Quality', render: (s) => (s.quality ? `${s.quality}/5` : '—'), sortValue: (s) => s.quality ?? 0, align: 'right', hideOnMobile: true },
  ];
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label="Sessions logged" value={String(sessions.length)} />
        <Kpi label="Average quality" value={avgQ === null ? '—' : `${avgQ.toFixed(1)} / 5`} hint={`${rated.length} rated`} />
        <Kpi label="Most used" value={[...byTool].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—'} className="col-span-2 md:col-span-1" />
      </div>
      <CollectionView<AiSession>
        collection="aiSessions"
        title="Session"
        plural="AI sessions"
        fields={aiSessionFields}
        columns={columns}
        defaultSort={{ key: 'date', dir: 'desc' }}
        search={(s) => `${s.tool} ${s.summary} ${s.deliverable ?? ''}`}
        emptyIcon={History}
        emptyBody="Log what each AI session produced, rate it, and note how to improve the workflow next time."
        mobileRow={(s) => ({ title: s.summary, subtitle: `${formatDate(s.date, 'short')} · ${s.tool}`, right: s.quality ? `${s.quality}/5` : undefined })}
      />
    </div>
  );
}

function HandoffTab() {
  const projects = useCollection<Project>('projects');
  const tasks = useCollection<Task>('tasks');
  const milestones = useCollection<Milestone>('milestones');
  const releases = useCollection<Release>('releases');
  const log = useCollection<DevLogEntry>('devLog');
  const sessions = useCollection<AiSession>('aiSessions');
  const [pid, setPid] = useState('');
  const [view, setView] = useState<'preview' | 'raw'>('preview');
  const project = projects.find((p) => p.id === pid) ?? projects.find((p) => p.status === 'active') ?? projects[0];
  const doc = project ? buildHandoff({ project, tasks, milestones, releases, log, sessions, generatedOn: today() }) : '';
  if (!projects.length) return <EmptyState icon={FileText} title="No projects yet" body="Create a project first. The handoff collects its tasks, milestones, decisions and AI sessions into one Markdown document you can paste into a new AI conversation." />;
  return (
    <Panel
      title="Project handoff"
      subtitle="A Markdown context document built only from what you've recorded."
      actions={
        <div className="flex flex-wrap gap-2">
          <Select value={project?.id ?? ''} onChange={(e) => setPid(e.target.value)} options={projects.map((p) => ({ value: p.id, label: p.name }))} aria-label="Project" />
          <Button size="sm" variant="secondary" onClick={() => setView(view === 'preview' ? 'raw' : 'preview')}>
            {view === 'preview' ? 'Raw' : 'Preview'}
          </Button>
          <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadText(`handoff-${(project?.name ?? 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`, doc, 'text/markdown')}>
            Download
          </Button>
          <Button size="sm" variant="primary" icon={Copy} onClick={() => copyText(doc, 'Handoff copied')}>
            Copy
          </Button>
        </div>
      }
    >
      {view === 'preview' ? (
        <div className="max-h-[65vh] overflow-auto rounded-xl bg-canvas p-5">
          <Markdown source={doc} />
        </div>
      ) : (
        <Textarea value={doc} readOnly rows={24} className="font-mono text-[12.5px]" aria-label="Handoff Markdown" />
      )}
    </Panel>
  );
}

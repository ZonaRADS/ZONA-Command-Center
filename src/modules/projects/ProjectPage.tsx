import { useMemo, useState } from 'react';
import { ArrowLeft, BookOpen, CheckCircle2, Circle, ExternalLink, GitBranch, GitCommit, GitPullRequest, Pencil, Rocket, ScrollText, Timer } from 'lucide-react';
import { formatDate, relativeDays, relativeTime, today } from '@/lib/dates';
import { formatPercent } from '@/lib/money';
import { store, useCollection, useRecord } from '@/data/store';
import { api } from '@/data/api';
import { useRemote } from '@/data/remote';
import { useBoot } from '@/app/session';
import type { DevLogEntry, Milestone, Note, Project, Release, Task, TimeEntry } from '@/data/types';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, Kpi, Money, Notice, Panel, Progress, Tabs } from '@/components/ui/primitives';
import { Link, navigate } from '@/app/router';
import { PROJECT_STATUS, devLogFields, milestoneFields, projectFields, releaseFields, timeEntryFields } from '@/modules/schemas';
import { useTab } from '@/modules/common';
import { TaskBoard } from '@/modules/productivity/TaskBoard';
import { HEALTH_BADGE, projectHealth } from './ProjectsPage';

const TABS = ['board', 'milestones', 'releases', 'log', 'time', 'repo'] as const;
const LABELS = { board: 'Board', milestones: 'Milestones', releases: 'Releases', log: 'Decisions & risks', time: 'Time', repo: 'Repository' };

export default function ProjectPage({ params }: { params: Record<string, string> }) {
  const id = params.id!;
  const p = useRecord<Project>('projects', id);
  const tasks = useCollection<Task>('tasks');
  const milestones = useCollection<Milestone>('milestones');
  const log = useCollection<DevLogEntry>('devLog');
  const time = useCollection<TimeEntry>('timeEntries');
  const notes = useCollection<Note>('notes').filter((n) => n.projectId === id);
  const [tab, setTab] = useTab(TABS, 'board');
  const [editing, setEditing] = useState(false);
  const ref = today();
  const h = useMemo(() => (p ? projectHealth(p, tasks, milestones, log, time, ref) : null), [p, tasks, milestones, log, time, ref]);
  const projectTasks = useMemo(() => tasks.filter((t) => t.projectId === id), [tasks, id]);

  if (!p || !h) return <EmptyState title="Project not found" action={<Button onClick={() => navigate('/projects')}>All projects</Button>} />;
  const expenses = log.filter((l) => l.projectId === id && l.kind === 'expense').reduce((s, l) => s + (l.amount ?? 0), 0);

  return (
    <>
      <Link to="/projects" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
        <ArrowLeft size={14} /> Projects
      </Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="h-6 w-1.5 rounded-full" style={{ background: p.color || 'var(--z-accent)' }} />
            <h1 className="text-[24px] font-semibold tracking-[-0.025em]">{p.name}</h1>
            <Badge tone={p.status === 'active' ? 'accent' : p.status === 'shipped' ? 'pos' : 'neutral'}>{PROJECT_STATUS[p.status]}</Badge>
            {HEALTH_BADGE[h.state].label ? <Badge tone={HEALTH_BADGE[h.state].tone} dot>{HEALTH_BADGE[h.state].label}</Badge> : null}
          </div>
          {p.description ? <p className="mt-1 max-w-3xl text-[13.5px] text-muted">{p.description}</p> : null}
          {p.stack?.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {p.stack.map((s) => (
                <Badge key={s}>{s}</Badge>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {p.repo && /^https:\/\//.test(p.repo) ? (
            <a href={p.repo} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-[13px] font-medium hover:bg-hover">
              <GitBranch size={14} /> Repo
            </a>
          ) : null}
          {p.docsUrl && /^https:\/\//.test(p.docsUrl) ? (
            <a href={p.docsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-[13px] font-medium hover:bg-hover">
              <BookOpen size={14} /> Docs
            </a>
          ) : null}
          {p.universeId ? (
            <Button onClick={() => navigate(`/roblox/${p.universeId}`)}>Game stats</Button>
          ) : null}
          <Button icon={Pencil} onClick={() => setEditing(true)}>
            Edit
          </Button>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi label="Progress" value={formatPercent(h.progress, 0)} hint={`${h.done} of ${h.total} tasks done`}>
          <Progress value={h.progress} className="mt-1" />
        </Kpi>
        <Kpi label="Next milestone" value={<span className="text-[17px]">{h.nextMilestone?.title ?? '—'}</span>} hint={h.nextMilestone?.dueDate ? `${formatDate(h.nextMilestone.dueDate, 'short')} · ${relativeDays(h.nextMilestone.dueDate, ref)}` : undefined} />
        <Kpi label="Overdue / blockers" value={`${h.overdue} / ${h.blockers}`} tone={h.overdue || h.blockers ? 'neg' : undefined} hint={p.dueDate ? `Target ${formatDate(p.dueDate, 'short')}` : 'No target date'} />
        <Kpi label="Time (30 days)" value={`${(h.minutes30 / 60).toFixed(1)}h`} hint={expenses || p.budget ? <>Spent <Money value={expenses} noCents />{p.budget ? <> of <Money value={p.budget} noCents /></> : null}</> : h.lastActivity ? `Last activity ${relativeDays(h.lastActivity, ref)}` : undefined} />
      </div>

      <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: LABELS[t], count: t === 'board' ? projectTasks.filter((x) => x.status !== 'done').length : undefined }))} className="mb-4" />
      <div key={tab} className="animate-fade-in">
        {tab === 'board' && <TaskBoard tasks={projectTasks} projectId={id} />}
        {tab === 'milestones' && <Milestones projectId={id} />}
        {tab === 'releases' && <Releases projectId={id} />}
        {tab === 'log' && <DevLog projectId={id} />}
        {tab === 'time' && <TimeTab projectId={id} />}
        {tab === 'repo' && <RepoPanel repo={p.repo} />}
      </div>

      {notes.length ? (
        <Panel title="Linked notes" icon={ScrollText} className="mt-4" padded={false}>
          <ul className="divide-y divide-line">
            {notes.map((n) => (
              <li key={n.id}>
                <Link to={`/notes?note=${n.id}`} className="block px-4 py-2.5 text-[13px] hover:bg-hover sm:px-5">
                  {n.title}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
      <RecordDialog open={editing} onClose={() => setEditing(false)} collection="projects" fields={projectFields} title="Project" recordId={id} onSaved={() => undefined} />
    </>
  );
}

function Milestones({ projectId }: { projectId: string }) {
  const fields = useMemo(() => milestoneFields(projectId), [projectId]);
  const ref = today();
  const columns: Column<Milestone>[] = [
    {
      key: 'title',
      label: 'Milestone',
      render: (m) => (
        <span className="inline-flex items-center gap-2">
          <button
            type="button"
            aria-label={m.done ? 'Mark not done' : 'Mark done'}
            onClick={(e) => {
              e.stopPropagation();
              store.update<Milestone>('milestones', (m as Milestone & { id: string }).id, { done: !m.done, doneDate: !m.done ? ref : undefined });
            }}
          >
            {m.done ? <CheckCircle2 size={16} className="text-pos" /> : <Circle size={16} className="text-faint" />}
          </button>
          <span className={m.done ? 'text-muted line-through' : 'font-medium'}>{m.title}</span>
        </span>
      ),
    },
    { key: 'dueDate', label: 'Due', render: (m) => (m.dueDate ? <span className={!m.done && m.dueDate < ref ? 'text-neg' : 'text-muted'}>{formatDate(m.dueDate, 'short')}</span> : '—'), sortValue: (m) => m.dueDate ?? '9999' },
    { key: 'done', label: 'Status', render: (m) => <Badge tone={m.done ? 'pos' : m.dueDate && m.dueDate < ref ? 'neg' : 'neutral'}>{m.done ? `Done ${m.doneDate ? formatDate(m.doneDate, 'short') : ''}` : m.dueDate && m.dueDate < ref ? 'Late' : 'Open'}</Badge> },
  ];
  return <CollectionView<Milestone> collection="milestones" title="Milestone" plural="Milestones" fields={fields} columns={columns} scope={(m) => m.projectId === projectId} defaults={{ projectId }} defaultSort={{ key: 'dueDate', dir: 'asc' }} csv={false} compactEmpty emptyIcon={CheckCircle2} emptyBody="Break the project into milestones with due dates." mobileRow={(m) => ({ title: m.title, subtitle: m.dueDate ? formatDate(m.dueDate, 'short') : undefined, right: m.done ? <Badge tone="pos">Done</Badge> : null })} />;
}

function Releases({ projectId }: { projectId: string }) {
  const fields = useMemo(() => releaseFields(projectId), [projectId]);
  const columns: Column<Release>[] = [
    { key: 'version', label: 'Version', render: (r) => <span className="font-semibold">{r.version}</span> },
    { key: 'date', label: 'Date', render: (r) => formatDate(r.date, 'short'), sortValue: (r) => r.date },
    { key: 'notes', label: 'Notes', render: (r) => <span className="line-clamp-1 text-muted">{r.notes}</span>, hideOnMobile: true },
  ];
  return <CollectionView<Release> collection="releases" title="Release" plural="Releases" fields={fields} columns={columns} scope={(r) => r.projectId === projectId} defaults={{ projectId }} defaultSort={{ key: 'date', dir: 'desc' }} compactEmpty emptyIcon={Rocket} emptyBody="Record versions you ship with release notes." mobileRow={(r) => ({ title: r.version, subtitle: formatDate(r.date, 'short') })} />;
}

function DevLog({ projectId }: { projectId: string }) {
  const fields = useMemo(() => devLogFields(projectId), [projectId]);
  const tone = { decision: 'info', risk: 'warn', blocker: 'neg', dependency: 'neutral', expense: 'accent', log: 'neutral' } as const;
  const columns: Column<DevLogEntry>[] = [
    { key: 'date', label: 'Date', render: (l) => <span className="text-muted">{formatDate(l.date, 'short')}</span>, sortValue: (l) => l.date },
    { key: 'kind', label: 'Type', render: (l) => <Badge tone={tone[l.kind]}>{l.kind}</Badge> },
    { key: 'title', label: 'Title', render: (l) => <div><div className="font-medium">{l.title}</div>{l.body ? <div className="line-clamp-1 text-xs text-faint">{l.body}</div> : null}</div> },
    { key: 'status', label: 'Status', render: (l) => (l.kind === 'expense' ? <Money value={l.amount} /> : <Badge tone={l.status === 'open' ? (l.kind === 'blocker' ? 'neg' : 'warn') : 'pos'}>{l.status}</Badge>) },
  ];
  return (
    <CollectionView<DevLogEntry>
      collection="devLog"
      title="Log entry"
      plural="Decision log"
      fields={fields}
      columns={columns}
      scope={(l) => l.projectId === projectId}
      defaults={{ projectId }}
      defaultSort={{ key: 'date', dir: 'desc' }}
      search={(l) => `${l.title} ${l.body ?? ''}`}
      filters={[{ key: 'k', label: 'Types', options: Object.keys(tone).map((k) => ({ value: k, label: k })), get: (l) => l.kind }]}
      compactEmpty
      emptyIcon={ScrollText}
      emptyBody="Technical decisions, risks, blockers, dependencies, expenses and a running log."
      mobileRow={(l) => ({ title: l.title, subtitle: `${l.kind} · ${formatDate(l.date, 'short')}`, right: <Badge tone={tone[l.kind]}>{l.status}</Badge> })}
    />
  );
}

function TimeTab({ projectId }: { projectId: string }) {
  const columns: Column<TimeEntry>[] = [
    { key: 'date', label: 'Date', render: (e) => formatDate(e.date, 'short'), sortValue: (e) => e.date },
    { key: 'kind', label: 'Type', render: (e) => <Badge>{e.kind}</Badge> },
    { key: 'note', label: 'Note', render: (e) => <span className="text-muted">{e.note}</span>, hideOnMobile: true },
    { key: 'minutes', label: 'Time', align: 'right', render: (e) => `${(e.minutes / 60).toFixed(1)}h` },
  ];
  return <CollectionView<TimeEntry> collection="timeEntries" title="Time entry" plural="Time entries" fields={timeEntryFields} columns={columns} scope={(e) => e.projectId === projectId} defaults={{ projectId }} defaultSort={{ key: 'date', dir: 'desc' }} compactEmpty emptyIcon={Timer} emptyBody="Log time or run the focus timer (Time & Focus) on this project." mobileRow={(e) => ({ title: e.note || e.kind, subtitle: formatDate(e.date, 'short'), right: `${(e.minutes / 60).toFixed(1)}h` })} />;
}

interface GhRepo {
  fullName: string;
  url: string;
  pushedAt: string;
  openIssues: number;
  commits: { sha: string; url: string; message?: string; date: string }[];
  pulls: { number: number; title: string; url: string; draft: boolean }[];
  latestRun: { name: string; status: string; conclusion: string | null; url: string; at: string } | null;
  latestRelease: { tag: string; at: string; url: string } | null;
}

function RepoPanel({ repo }: { repo?: string }) {
  const boot = useBoot();
  const cloud = boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'cloud';
  const { data, error, loading } = useRemote<{ details: GhRepo[]; cachedAt: number }>(cloud && repo ? 'github:overview' : null, () => api.get('/api/github/overview', 20000), { ttl: 600_000 });
  const match = repo ? data?.details.find((d) => repo.toLowerCase().includes(d.fullName.toLowerCase())) : undefined;
  if (!repo) return <Notice tone="info">Add a GitHub repository URL to this project (Edit) to see commits, pull requests, CI status and releases here.</Notice>;
  if (!cloud) return <Notice tone="info">Repository activity is fetched by your backend with a read-only GitHub token. Deploy the backend and set GITHUB_TOKEN to enable it.</Notice>;
  if (loading && !data) return <div className="skeleton h-40 rounded-xl" />;
  if (error) return <Notice tone="warn">GitHub: {error}. Check that GITHUB_TOKEN is set and valid.</Notice>;
  if (!match) return <Notice tone="info">This repository isn’t among the repos the backend reads. Add it to GITHUB_REPOS (owner/name, comma-separated).</Notice>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title={match.fullName} icon={GitBranch} subtitle={`Last push ${relativeTime(Date.parse(match.pushedAt))} · ${match.openIssues} open issues`} actions={<a href={match.url} target="_blank" rel="noopener noreferrer" className="text-muted hover:text-fg" aria-label="Open on GitHub"><ExternalLink size={15} /></a>}>
        <div className="flex flex-col gap-2 text-[13px]">
          {match.latestRun ? (
            <div className="flex items-center justify-between">
              <span className="text-muted">CI · {match.latestRun.name}</span>
              <Badge tone={match.latestRun.conclusion === 'success' ? 'pos' : match.latestRun.conclusion === 'failure' ? 'neg' : 'warn'}>{match.latestRun.conclusion ?? match.latestRun.status}</Badge>
            </div>
          ) : null}
          {match.latestRelease ? (
            <div className="flex items-center justify-between">
              <span className="text-muted">Latest release</span>
              <span>{match.latestRelease.tag} · {formatDate(match.latestRelease.at.slice(0, 10), 'short')}</span>
            </div>
          ) : null}
          <div className="eyebrow mt-2">Recent commits</div>
          {match.commits.map((c) => (
            <a key={c.sha} href={c.url} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2 hover:text-accent">
              <GitCommit size={14} className="mt-0.5 shrink-0 text-faint" />
              <span className="min-w-0 flex-1 truncate">{c.message}</span>
              <span className="shrink-0 text-xs text-faint">{relativeTime(Date.parse(c.date))}</span>
            </a>
          ))}
        </div>
      </Panel>
      <Panel title="Open pull requests" icon={GitPullRequest}>
        {match.pulls.length ? (
          <ul className="flex flex-col gap-2 text-[13px]">
            {match.pulls.map((pr) => (
              <li key={pr.number}>
                <a href={pr.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
                  #{pr.number} {pr.title} {pr.draft ? <Badge>draft</Badge> : null}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact title="No open pull requests" />
        )}
        <p className="mt-3 text-xs text-faint">Cached up to 10 minutes. Read-only: ZONA never writes to GitHub.</p>
      </Panel>
    </div>
  );
}

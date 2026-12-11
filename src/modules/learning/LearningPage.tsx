import { useMemo } from 'react';
import { Award, BookOpen, CheckCircle2, Flame, GraduationCap, Target } from 'lucide-react';
import { addDays, formatDate, today } from '@/lib/dates';
import { store, useCollection } from '@/data/store';
import type { Certification, Course, Skill, StudySession, WithId } from '@/data/types';
import { minutesBy, studyStreak } from '@/domain/work';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { BarChart, BarList } from '@/components/charts';
import { Badge, Button, EmptyState, Kpi, PageHeader, Panel, Progress, Tabs } from '@/components/ui/primitives';
import { confirm, toast } from '@/components/ui/overlay';
import { certificationFields, courseFields, skillFields, studySessionFields } from '@/modules/schemas';
import { useTab } from '@/modules/common';
import { fmtHours } from '@/modules/productivity/TimePage';

const TABS = ['overview', 'courses', 'sessions', 'skills', 'certifications'] as const;

export default function LearningPage() {
  const [tab, setTab] = useTab(TABS, 'overview');
  return (
    <>
      <PageHeader eyebrow="Growth" title="Learning" subtitle="Courses, study time, skills with evidence, and certifications.">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'overview', label: 'Overview' },
            { value: 'courses', label: 'Courses' },
            { value: 'sessions', label: 'Study log' },
            { value: 'skills', label: 'Skills' },
            { value: 'certifications', label: 'Certifications' },
          ]}
        />
      </PageHeader>
      {tab === 'overview' ? <Overview onTab={setTab} /> : tab === 'courses' ? <CoursesTab /> : tab === 'sessions' ? <SessionsTab /> : tab === 'skills' ? <SkillsTab /> : <CertsTab />}
    </>
  );
}

function Overview({ onTab }: { onTab: (t: (typeof TABS)[number]) => void }) {
  const courses = useCollection<Course>('courses');
  const sessions = useCollection<StudySession>('studySessions');
  const skills = useCollection<Skill>('skills');
  const ref = today();
  const streak = studyStreak(sessions, ref);
  const week = sessions.filter((s) => s.date > addDays(ref, -7)).reduce((a, s) => a + s.minutes, 0);
  const month = sessions.filter((s) => s.date > addDays(ref, -30));
  const bySubject = [...minutesBy(month, (s) => s.subject)].sort((a, b) => b[1] - a[1]);
  const active = courses.filter((c) => c.status === 'active');
  const assessments = sessions.filter((s) => s.kind === 'assessment' && typeof s.score === 'number').sort((a, b) => b.date.localeCompare(a.date));
  const days = [...Array(14)].map((_, i) => {
    const d = addDays(ref, i - 13);
    const m = sessions.filter((s) => s.date === d).reduce((a, s) => a + s.minutes, 0);
    return { label: formatDate(d, 'short'), values: [m], tooltip: `${formatDate(d)} · ${fmtHours(m)}` };
  });

  if (!courses.length && !sessions.length && !skills.length)
    return <EmptyState icon={GraduationCap} title="Start your learning log" body="Add a course, log study sessions, or list skills with target levels. Skills are only marked mastered when you confirm them with evidence." action={<Button onClick={() => onTab('courses')}>Add a course</Button>} />;

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Study streak" value={`${streak} day${streak === 1 ? '' : 's'}`} icon={Flame} />
        <Kpi label="Last 7 days" value={fmtHours(week)} />
        <Kpi label="Active courses" value={String(active.length)} />
        <Kpi label="Skills at target" value={`${skills.filter((s) => s.level >= s.target).length} / ${skills.length}`} hint={`${skills.filter((s) => s.mastered).length} confirmed mastered`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel title="Study time" subtitle="Minutes per day, last 14 days">
          <BarChart data={days} series={[{ key: 'm', label: 'Minutes' }]} height={200} formatY={(v) => `${Math.round(v)}m`} />
        </Panel>
        <Panel title="By subject" subtitle="Last 30 days">
          {bySubject.length ? <BarList items={bySubject.map(([label, value]) => ({ label, value }))} format={fmtHours} /> : <p className="text-sm text-faint">No sessions in the last 30 days.</p>}
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Active courses" padded={false}>
          {active.length ? (
            <ul>
              {active.map((c) => (
                <li key={c.id} className="border-b border-line px-5 py-3 last:border-0">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{c.title}</span>
                    <span className="num text-xs text-muted">{c.progress}%</span>
                  </div>
                  <Progress value={c.progress / 100} />
                  <div className="mt-1 text-[11.5px] text-faint">{[c.provider, c.subject].filter(Boolean).join(' · ')}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-faint">No courses in progress.</p>
          )}
        </Panel>
        <Panel title="Recent assessments" padded={false}>
          {assessments.length ? (
            <ul>
              {assessments.slice(0, 6).map((s) => (
                <li key={s.id} className="flex items-center justify-between border-b border-line px-5 py-3 text-sm last:border-0">
                  <span>
                    {s.subject}
                    <span className="ml-2 text-xs text-faint">{formatDate(s.date, 'short')}</span>
                  </span>
                  <Badge tone={(s.score ?? 0) >= 80 ? 'pos' : (s.score ?? 0) >= 60 ? 'warn' : 'neg'}>{s.score}%</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-4 text-sm text-faint">Log a study session with type “Assessment” and a score to track results here.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

function CoursesTab() {
  const columns: Column<Course>[] = [
    { key: 'title', label: 'Course', render: (c) => <div><div className="font-medium">{c.title}</div><div className="text-xs text-faint">{[c.provider, c.subject].filter(Boolean).join(' · ')}</div></div>, sortValue: (c) => c.title },
    { key: 'status', label: 'Status', render: (c) => <Badge tone={c.status === 'completed' ? 'pos' : c.status === 'active' ? 'info' : 'neutral'}>{c.status}</Badge> },
    { key: 'progress', label: 'Progress', render: (c) => <div className="flex min-w-28 items-center gap-2"><Progress value={c.progress / 100} className="flex-1" /><span className="num text-xs text-muted">{c.progress}%</span></div>, sortValue: (c) => c.progress },
  ];
  return (
    <CollectionView<Course>
      collection="courses"
      title="Course"
      plural="Courses"
      fields={courseFields}
      columns={columns}
      search={(c) => `${c.title} ${c.provider ?? ''} ${c.subject}`}
      filters={[{ key: 'status', label: 'Status', options: [{ value: 'planned', label: 'Planned' }, { value: 'active', label: 'In progress' }, { value: 'completed', label: 'Completed' }, { value: 'dropped', label: 'Dropped' }], get: (c) => c.status }]}
      emptyIcon={BookOpen}
      emptyBody="Track courses with progress and learning objectives."
      dialog={{ beforeSave: (d) => (d.status === 'completed' ? { ...d, progress: 100, finishDate: d.finishDate ?? today() } : d) }}
      mobileRow={(c) => ({ title: c.title, subtitle: c.subject, right: `${c.progress}%` })}
    />
  );
}

function SessionsTab() {
  const courses = useCollection<Course>('courses');
  const cName = useMemo(() => new Map(courses.map((c) => [c.id, c.title])), [courses]);
  const columns: Column<StudySession>[] = [
    { key: 'date', label: 'Date', render: (s) => formatDate(s.date, 'short'), sortValue: (s) => s.date },
    { key: 'subject', label: 'Subject', render: (s) => s.subject },
    { key: 'kind', label: 'Type', render: (s) => s.kind, hideOnMobile: true },
    { key: 'minutes', label: 'Time', align: 'right', render: (s) => fmtHours(s.minutes), sortValue: (s) => s.minutes },
    { key: 'course', label: 'Course', render: (s) => (s.courseId ? (cName.get(s.courseId) ?? '—') : '—'), hideOnMobile: true },
    { key: 'score', label: 'Score', align: 'right', render: (s) => (typeof s.score === 'number' ? `${s.score}%` : ''), hideOnMobile: true },
  ];
  return (
    <CollectionView<StudySession>
      collection="studySessions"
      title="Study session"
      plural="Study sessions"
      fields={studySessionFields}
      columns={columns}
      defaultSort={{ key: 'date', dir: 'desc' }}
      search={(s) => `${s.subject} ${s.notes ?? ''}`}
      emptyIcon={BookOpen}
      emptyBody="Log study, practice, project work and assessments."
      mobileRow={(s) => ({ title: s.subject, subtitle: `${formatDate(s.date, 'short')} · ${s.kind}`, right: fmtHours(s.minutes) })}
    />
  );
}

function SkillsTab() {
  const columns: Column<Skill>[] = [
    { key: 'name', label: 'Skill', render: (s) => <div><div className="font-medium">{s.name}</div><div className="text-xs text-faint">{s.subject}</div></div>, sortValue: (s) => s.name },
    { key: 'level', label: 'Level', render: (s) => <LevelDots level={s.level} target={s.target} />, sortValue: (s) => s.level },
    { key: 'mastered', label: 'Mastery', render: (s) => <MasteryCell skill={s} />, sortValue: (s) => (s.mastered ? 1 : 0) },
    { key: 'gaps', label: 'Known gaps', render: (s) => <span className="line-clamp-1 text-muted">{s.gaps ?? ''}</span>, hideOnMobile: true },
  ];
  return (
    <div className="grid gap-3">
      <p className="text-xs text-muted">Levels are self-assessed. A skill is only marked mastered when you confirm it and have recorded evidence such as projects or assessment results.</p>
      <CollectionView<Skill>
        collection="skills"
        title="Skill"
        plural="Skills"
        fields={skillFields}
        columns={columns}
        search={(s) => `${s.name} ${s.subject}`}
        emptyIcon={Target}
        emptyBody="List skills with a current and target level, and record the evidence behind each."
        defaults={{ mastered: false }}
        dialog={{
          beforeSave: (d, existing) => {
            const prev = existing as Skill | undefined;
            const level = d.level as number;
            const history = [...(prev?.history ?? [])];
            if (!prev || prev.level !== level) history.push({ date: today(), level });
            // Lowering the level below target or removing evidence withdraws a previous mastery confirmation.
            const mastered = !!prev?.mastered && level >= (d.target as number) && !!(d.evidence as string | undefined)?.trim();
            return { ...d, history: history.slice(-50), mastered };
          },
        }}
        mobileRow={(s) => ({ title: s.name, subtitle: s.subject, right: <LevelDots level={s.level} target={s.target} /> })}
      />
    </div>
  );
}

function LevelDots({ level, target }: { level: number; target: number }) {
  return (
    <span className="flex items-center gap-1" aria-label={`Level ${level} of 5, target ${target}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`h-2 w-2 rounded-full ${i <= level ? 'bg-accent' : i <= target ? 'bg-accent/25 ring-1 ring-accent/40' : 'bg-raised'}`} />
      ))}
    </span>
  );
}

function MasteryCell({ skill: s }: { skill: WithId<Skill> }) {
  if (s.mastered) return <Badge tone="pos" dot>Mastered</Badge>;
  const ready = s.level >= s.target && !!s.evidence?.trim();
  if (!ready) return <span className="text-xs text-faint">{s.evidence?.trim() ? 'Below target' : 'Needs evidence'}</span>;
  return (
    <Button
      size="xs"
      variant="secondary"
      icon={CheckCircle2}
      onClick={async (e) => {
        e.stopPropagation();
        const ok = await confirm({ title: `Confirm mastery of ${s.name}?`, body: <div className="grid gap-2 text-sm"><p>Recorded evidence:</p><p className="rounded-lg bg-raised p-3 text-muted">{s.evidence}</p><p>Only confirm if this evidence genuinely demonstrates independent competence.</p></div>, confirmLabel: 'Confirm mastery' });
        if (ok) {
          store.update<Skill>('skills', s.id, { mastered: true });
          toast('Mastery confirmed', { tone: 'success' });
        }
      }}
    >
      Confirm mastery
    </Button>
  );
}

function CertsTab() {
  const ref = today();
  const columns: Column<Certification>[] = [
    { key: 'name', label: 'Certification', render: (c) => <div><div className="font-medium">{c.name}</div><div className="text-xs text-faint">{c.issuer}</div></div>, sortValue: (c) => c.name },
    { key: 'date', label: 'Earned', render: (c) => (c.date ? formatDate(c.date, 'short') : '—'), sortValue: (c) => c.date ?? '' },
    { key: 'expires', label: 'Expires', render: (c) => (c.expires ? <span className={c.expires < ref ? 'text-neg' : c.expires < addDays(ref, 60) ? 'text-warn' : ''}>{formatDate(c.expires, 'short')}</span> : 'Never'), sortValue: (c) => c.expires ?? '9999' },
  ];
  return <CollectionView<Certification> collection="certifications" title="Certification" plural="Certifications" fields={certificationFields} columns={columns} emptyIcon={Award} emptyBody="Record certifications with expiry dates so renewals don't slip." mobileRow={(c) => ({ title: c.name, subtitle: c.issuer, right: c.expires ? formatDate(c.expires, 'short') : undefined })} />;
}

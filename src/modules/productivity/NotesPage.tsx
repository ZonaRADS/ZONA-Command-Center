import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Eye, FileText, Folder, NotebookPen, Pencil, Pin, PinOff, Plus, Search, Star, Trash2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { relativeTime } from '@/lib/dates';
import { store, useCollection } from '@/data/store';
import type { Note, Project } from '@/data/types';
import { Markdown } from '@/components/markdown/Markdown';
import { Button, EmptyState, IconButton, PageHeader } from '@/components/ui/primitives';
import { confirm } from '@/components/ui/overlay';
import { Input, Select, TagsInput, Textarea } from '@/components/ui/form';
import { setQuery, useLocation } from '@/app/router';

export default function NotesPage() {
  const notes = useCollection<Note>('notes');
  const projects = useCollection<Project>('projects');
  const { query } = useLocation();
  const selectedId = query.get('note');
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState('');
  const folders = useMemo(() => [...new Set(notes.map((n) => n.folder).filter(Boolean))].sort() as string[], [notes]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return notes
      .filter((n) => (!folder || n.folder === folder) && (!s || `${n.title} ${n.body} ${(n.tags ?? []).join(' ')}`.toLowerCase().includes(s)))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b._updatedAt ?? 0) - (a._updatedAt ?? 0));
  }, [notes, q, folder]);
  const selected = notes.find((n) => n.id === selectedId);

  const create = () => {
    const id = store.create<Note>('notes', { title: 'Untitled note', body: '', folder: folder || undefined });
    setQuery({ note: id });
  };

  return (
    <>
      <PageHeader
        eyebrow="Organize"
        title="Notes"
        subtitle="Markdown notes, linked to projects. Rendered safely — no scripts or embedded HTML."
        actions={
          <Button variant="primary" icon={Plus} onClick={create}>
            Note
          </Button>
        }
      />
      {!notes.length ? (
        <EmptyState icon={NotebookPen} title="No notes yet" body="Capture ideas, meeting notes, documentation and checklists. Use Markdown for headings, lists, checkboxes, code and links." action={<Button variant="primary" icon={Plus} onClick={create}>New note</Button>} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <aside className={cn('panel flex min-h-[60vh] flex-col', selected && 'hidden lg:flex')}>
            <div className="flex flex-col gap-2 border-b border-line p-3">
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
                <input className="field pl-8" placeholder="Search notes…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />
              </div>
              {folders.length ? <Select value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="All folders" options={folders.map((f) => ({ value: f, label: f }))} aria-label="Folder" /> : null}
            </div>
            <ul className="flex-1 divide-y divide-line overflow-y-auto">
              {list.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => setQuery({ note: n.id })} className={cn('flex w-full flex-col gap-0.5 px-4 py-3 text-left hover:bg-hover', n.id === selectedId && 'bg-accent-soft')}>
                    <span className="flex items-center gap-1.5 truncate text-[13.5px] font-medium">
                      {n.pinned ? <Pin size={12} className="shrink-0 text-accent" /> : null}
                      {n.favorite ? <Star size={12} className="shrink-0 text-warn" /> : null}
                      <span className="truncate">{n.title || 'Untitled'}</span>
                    </span>
                    <span className="line-clamp-2 text-xs text-faint">{noteSnippet(n.body) || 'Empty note'}</span>
                    <span className="text-[11px] text-faint">
                      {n.folder ? (
                        <span className="mr-2 inline-flex items-center gap-1">
                          <Folder size={10} />
                          {n.folder}
                        </span>
                      ) : null}
                      {n._updatedAt ? relativeTime(n._updatedAt) : ''}
                    </span>
                  </button>
                </li>
              ))}
              {!list.length ? <li className="p-4 text-sm text-faint">No matching notes.</li> : null}
            </ul>
          </aside>
          {selected ? <Editor key={selected.id} note={selected} projects={projects} /> : <div className="panel hidden items-center justify-center p-10 text-sm text-faint lg:flex">Select a note</div>}
        </div>
      )}
    </>
  );
}

function Editor({ note, projects }: { note: Note & { id: string }; projects: (Project & { id: string })[] }) {
  const [mode, setMode] = useState<'edit' | 'preview'>(note.body ? 'preview' : 'edit');
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced autosave so typing doesn't create a sync operation per keystroke.
  useEffect(() => {
    if (title === note.title && body === note.body) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => store.update<Note>('notes', note.id, { title: title.slice(0, 200), body: body.slice(0, 60_000) }), 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [title, body]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTask = (lineIndex: number) => {
    const lines = body.split('\n');
    const l = lines[lineIndex];
    if (l === undefined) return;
    lines[lineIndex] = l.replace(/\[( |x|X)\]/, (m) => (m === '[ ]' ? '[x]' : '[ ]'));
    setBody(lines.join('\n'));
  };

  return (
    <section className="panel flex min-h-[60vh] flex-col">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <IconButton icon={ArrowLeft} label="Back to list" className="lg:hidden" onClick={() => setQuery({ note: null })} />
        <div className="flex-1" />
        <IconButton icon={note.pinned ? PinOff : Pin} label={note.pinned ? 'Unpin' : 'Pin'} onClick={() => store.update<Note>('notes', note.id, { pinned: !note.pinned })} />
        <IconButton icon={Star} label={note.favorite ? 'Unfavorite' : 'Favorite'} className={note.favorite ? 'text-warn' : ''} onClick={() => store.update<Note>('notes', note.id, { favorite: !note.favorite })} />
        <IconButton icon={mode === 'edit' ? Eye : Pencil} label={mode === 'edit' ? 'Preview' : 'Edit'} onClick={() => setMode(mode === 'edit' ? 'preview' : 'edit')} />
        <IconButton
          icon={Trash2}
          label="Delete note"
          onClick={async () => {
            if (await confirm({ title: 'Delete this note?', confirmLabel: 'Delete', danger: true })) {
              store.remove('notes', note.id);
              setQuery({ note: null });
            }
          }}
        />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-6">
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full bg-transparent text-[22px] font-semibold tracking-tight outline-none placeholder:text-faint" placeholder="Title" aria-label="Note title" maxLength={200} />
        <div className="grid gap-2 sm:grid-cols-3">
          <Input defaultValue={note.folder ?? ''} placeholder="Folder" aria-label="Folder" onBlur={(e) => store.update<Note>('notes', note.id, { folder: e.target.value.trim() || undefined })} />
          <Select value={note.projectId ?? ''} onChange={(e) => store.update<Note>('notes', note.id, { projectId: e.target.value || undefined })} placeholder="No project" options={projects.map((p) => ({ value: p.id, label: p.name }))} aria-label="Project" />
          <TagsInput value={note.tags ?? []} onChange={(tags) => store.update<Note>('notes', note.id, { tags })} />
        </div>
        {mode === 'edit' ? (
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="min-h-[50vh] flex-1 font-mono text-[13px] leading-relaxed" placeholder={'# Heading\n\n- [ ] A checklist item\n- **Bold**, *italic*, `code`, [link](https://example.com)'} aria-label="Note content" />
        ) : body.trim() ? (
          <div className="flex-1">
            <Markdown source={body} onToggleTask={toggleTask} />
          </div>
        ) : (
          <button type="button" onClick={() => setMode('edit')} className="flex flex-1 flex-col items-center justify-center gap-2 text-faint">
            <FileText size={22} /> Empty note — click to write
          </button>
        )}
      </div>
    </section>
  );
}

/** Plain-text preview: strips markdown markers at line starts and inline emphasis, keeps words intact. */
export function noteSnippet(body: string): string {
  return body
    .split('\n')
    .map((l) => l.replace(/^\s*(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+\.\s+)/, '').replace(/[*_`]+/g, '').trim())
    .filter(Boolean)
    .join(' · ')
    .slice(0, 160);
}

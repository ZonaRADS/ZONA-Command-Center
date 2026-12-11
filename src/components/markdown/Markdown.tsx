import { Fragment, type ReactNode } from 'react';

/**
 * Small, safe Markdown renderer. It builds React elements directly (no HTML strings, no
 * dangerouslySetInnerHTML), so user content can never inject markup or scripts.
 * Supports: headings, paragraphs, bullet/numbered lists, task lists, quotes, fenced code,
 * horizontal rules, `code`, **bold**, *italic*, ~~strike~~ and [links](https://…).
 */
export function Markdown({ source, onToggleTask }: { source: string; onToggleTask?: (lineIndex: number) => void }) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (/^```/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i]!)) buf.push(lines[i++]!);
      i++;
      out.push(
        <pre key={key++} className="my-3 overflow-x-auto rounded-lg bg-base p-3 text-[12.5px] ring-1 ring-line">
          <code>{buf.join('\n')}</code>
        </pre>,
      );
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1]!.length;
      const cls = ['mt-5 mb-2 text-[20px] font-semibold', 'mt-4 mb-2 text-[17px] font-semibold', 'mt-3 mb-1.5 text-[15px] font-semibold', 'mt-3 mb-1 text-[13.5px] font-semibold uppercase tracking-wide text-muted'][level - 1];
      const Tag = (['h2', 'h3', 'h4', 'h5'] as const)[level - 1]!;
      out.push(
        <Tag key={key++} className={cls}>
          {inline(h[2]!)}
        </Tag>,
      );
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push(<hr key={key++} className="my-4 border-line" />);
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i]!)) buf.push(lines[i++]!.replace(/^>\s?/, ''));
      out.push(
        <blockquote key={key++} className="my-3 border-l-2 border-accent/60 pl-3 text-muted">
          {buf.map((b, j) => (
            <p key={j}>{inline(b)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: ReactNode[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i]!)) {
        const raw = lines[i]!.replace(/^\s*([-*+]|\d+\.)\s+/, '');
        const task = raw.match(/^\[( |x|X)\]\s+(.*)$/);
        const idx = i;
        items.push(
          <li key={i} className={task ? 'flex list-none items-start gap-2 -ml-5' : ''}>
            {task ? (
              <>
                <input type="checkbox" className="mt-1 h-3.5 w-3.5 accent-[var(--z-accent)]" checked={task[1] !== ' '} readOnly={!onToggleTask} onChange={() => onToggleTask?.(idx)} aria-label="Toggle item" />
                <span className={task[1] !== ' ' ? 'text-muted line-through' : ''}>{inline(task[2]!)}</span>
              </>
            ) : (
              inline(raw)
            )}
          </li>,
        );
        i++;
      }
      out.push(ordered ? <ol key={key++} className="my-2 list-decimal space-y-1 pl-5">{items}</ol> : <ul key={key++} className="my-2 list-disc space-y-1 pl-5">{items}</ul>);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,4}\s|```|>|\s*([-*+]|\d+\.)\s+|-{3,}\s*$)/.test(lines[i]!)) buf.push(lines[i++]!);
    out.push(
      <p key={key++} className="my-2 leading-relaxed">
        {buf.map((b, j) => (
          <Fragment key={j}>
            {j > 0 ? <br /> : null}
            {inline(b)}
          </Fragment>
        ))}
      </p>,
    );
  }
  return <div className="text-[14px] text-fg">{out}</div>;
}

const TOKEN = /(`[^`]+`)|(\*\*[^*]+\*\*)|(~~[^~]+~~)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/g;

function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(TOKEN)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push(text.slice(last, idx));
    const t = m[0];
    if (m[1]) parts.push(<code key={k++} className="rounded bg-base px-1 py-0.5 text-[12.5px] ring-1 ring-line">{t.slice(1, -1)}</code>);
    else if (m[2]) parts.push(<strong key={k++}>{inline(t.slice(2, -2))}</strong>);
    else if (m[3]) parts.push(<s key={k++}>{inline(t.slice(2, -2))}</s>);
    else if (m[4]) parts.push(<em key={k++}>{inline(t.slice(1, -1))}</em>);
    else if (m[5]) {
      const lm = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/)!;
      const href = lm[2]!;
      // Only http(s) and mailto links are rendered as links; anything else (javascript:, data:) stays text.
      if (/^(https?:\/\/|mailto:)/i.test(href)) {
        parts.push(
          <a key={k++} href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline-offset-2 hover:underline">
            {lm[1]}
          </a>,
        );
      } else parts.push(t);
    }
    last = idx + t.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

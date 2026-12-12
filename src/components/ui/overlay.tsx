import { type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button, IconButton, type IconType } from './primitives';

/**
 * Accessible modal built on the native <dialog> element (focus trap, Esc, inert background).
 * On phones it renders as a bottom sheet with a drag handle and swipe-to-dismiss.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [dragY, setDragY] = useState(0);
  const start = useRef<number | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      setDragY(0);
    } else if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  const width = { sm: 'sm:max-w-[420px]', md: 'sm:max-w-[560px]', lg: 'sm:max-w-[760px]', xl: 'sm:max-w-[1040px]' }[size];

  return (
    <dialog
      ref={ref}
      aria-label={typeof title === 'string' ? title : undefined}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'pop m-0 flex max-h-[92dvh] w-full max-w-none flex-col overflow-hidden p-0 text-fg open:animate-sheet',
        'fixed inset-x-0 bottom-0 top-auto rounded-b-none rounded-t-[22px] border-t border-line',
        'sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[86dvh] sm:rounded-xl sm:border-0 sm:open:animate-pop',
        width,
        !open && 'hidden',
        className,
      )}
      style={dragY > 0 ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined}
    >
      {open ? (
        <>
          <span className="glow-line pointer-events-none absolute inset-x-10 top-0 z-10 h-px" aria-hidden />
          <div
            className="flex shrink-0 touch-none justify-center pb-1 pt-2.5 sm:hidden"
            onTouchStart={(e) => (start.current = e.touches[0]?.clientY ?? null)}
            onTouchMove={(e) => {
              if (start.current === null) return;
              setDragY(Math.max(0, (e.touches[0]?.clientY ?? 0) - start.current));
            }}
            onTouchEnd={() => {
              if (dragY > 110) onClose();
              setDragY(0);
              start.current = null;
            }}
          >
            <span className="h-[5px] w-10 rounded-full bg-line-strong" />
          </div>
          {(title || description) && (
            <header className="flex shrink-0 items-start gap-3 px-5 pb-3 pt-2 sm:pt-5">
              <div className="min-w-0 flex-1">
                {title ? <h2 className="text-[16px] font-semibold tracking-[-0.015em]">{title}</h2> : null}
                {description ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p> : null}
              </div>
              <IconButton label="Close" icon={X} size="sm" onClick={onClose} className="-mr-1 -mt-1 hidden sm:inline-flex" />
            </header>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">{children}</div>
          {footer ? (
            <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/60 px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          ) : (
            <div className="shrink-0 pb-[env(safe-area-inset-bottom)]" />
          )}
        </>
      ) : null}
    </dialog>
  );
}

// ── Confirm (promise-based) ─────────────────────────────────────────────────
interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** Require typing this word to confirm (destructive actions). */
  typeToConfirm?: string;
}
let confirmState: (ConfirmOptions & { resolve: (v: boolean) => void }) | null = null;
const confirmListeners = new Set<() => void>();
export function confirm(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    confirmState = { ...opts, resolve };
    confirmListeners.forEach((f) => f());
  });
}
export function ConfirmHost() {
  const state = useSyncExternalStore(
    (f) => {
      confirmListeners.add(f);
      return () => confirmListeners.delete(f);
    },
    () => confirmState,
  );
  const [typed, setTyped] = useState('');
  const close = (v: boolean) => {
    state?.resolve(v);
    confirmState = null;
    setTyped('');
    confirmListeners.forEach((f) => f());
  };
  const blocked = !!state?.typeToConfirm && typed !== state.typeToConfirm;
  return (
    <Dialog
      open={!!state}
      onClose={() => close(false)}
      size="sm"
      title={state?.title}
      footer={
        <>
          <Button variant="ghost" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button variant={state?.danger ? 'danger' : 'primary'} disabled={blocked} onClick={() => close(true)}>
            {state?.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      {state?.body ? <div className="text-[13.5px] leading-relaxed text-muted">{state.body}</div> : null}
      {state?.typeToConfirm ? (
        <label className="mt-4 block text-xs text-muted">
          Type <span className="font-mono text-fg">{state.typeToConfirm}</span> to confirm
          <input className="field mt-1.5" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
        </label>
      ) : null}
    </Dialog>
  );
}

// ── Toasts ──────────────────────────────────────────────────────────────────
type ToastTone = 'info' | 'success' | 'error' | 'warning';
interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
}
let toasts: ToastItem[] = [];
let toastSeq = 0;
const toastListeners = new Set<() => void>();
function emitToasts() {
  toastListeners.forEach((f) => f());
}
export function toast(title: string, opts: { tone?: ToastTone; body?: string; action?: ToastItem['action']; duration?: number } = {}) {
  const id = ++toastSeq;
  toasts = [...toasts.slice(-3), { id, tone: opts.tone ?? 'success', title, body: opts.body, action: opts.action }];
  emitToasts();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emitToasts();
  }, opts.duration ?? 4200);
}
export function ToastHost() {
  const items = useSyncExternalStore(
    (f) => {
      toastListeners.add(f);
      return () => toastListeners.delete(f);
    },
    () => toasts,
  );
  const icons: Record<ToastTone, IconType> = { info: Info, success: CheckCircle2, error: XCircle, warning: AlertTriangle };
  const colors: Record<ToastTone, string> = { info: 'text-info', success: 'text-pos', error: 'text-neg', warning: 'text-warn' };
  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[100] flex flex-col items-center gap-2 px-4 md:bottom-6 md:right-6 md:left-auto md:items-end"
    >
      {items.map((t) => {
        const Icon = icons[t.tone];
        return (
          <div key={t.id} className="pop pointer-events-auto relative flex w-full max-w-[380px] animate-pop items-start gap-3 overflow-hidden px-3.5 py-3">
            <span className="glow-line pointer-events-none absolute inset-x-6 top-0 h-px" aria-hidden />
            <Icon size={17} className={cn('mt-px shrink-0', colors[t.tone])} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-fg">{t.title}</div>
              {t.body ? <div className="mt-0.5 text-xs text-muted">{t.body}</div> : null}
            </div>
            {t.action ? (
              <button
                type="button"
                className="shrink-0 text-xs font-semibold text-accent hover:underline"
                onClick={() => {
                  t.action!.run();
                  toasts = toasts.filter((x) => x.id !== t.id);
                  emitToasts();
                }}
              >
                {t.action.label}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

// ── Menu / popover ──────────────────────────────────────────────────────────
export interface MenuItem {
  label: string;
  icon?: IconType;
  onSelect: () => void;
  danger?: boolean;
  hint?: string;
  disabled?: boolean;
}

export function Menu({
  trigger,
  items,
  align = 'end',
  header,
}: {
  trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
  items: (MenuItem | 'separator')[];
  align?: 'start' | 'end';
  header?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const btns = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
        const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'ArrowDown' ? (idx + 1) % btns.length : (idx - 1 + btns.length) % btns.length;
        btns[next]?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    setTimeout(() => listRef.current?.querySelector<HTMLButtonElement>('button')?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  return (
    <div ref={wrap} className="relative inline-flex">
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open ? (
        <div
          ref={listRef}
          role="menu"
          className={cn('pop absolute top-full z-50 mt-1.5 min-w-[200px] animate-pop p-1', align === 'end' ? 'right-0' : 'left-0')}
        >
          {header ? <div className="px-2.5 pb-1.5 pt-1">{header}</div> : null}
          {items.map((it, i) =>
            it === 'separator' ? (
              <div key={`sep-${i}`} className="my-1 h-px bg-line" />
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  close();
                  it.onSelect();
                }}
                className={cn(
                  'flex h-8 w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13px] outline-none transition-colors disabled:opacity-40',
                  it.danger ? 'text-neg hover:bg-neg-soft focus:bg-neg-soft' : 'group/mi text-fg hover:bg-accent-soft focus:bg-accent-soft',
                )}
              >
                {it.icon ? <it.icon size={15} className={it.danger ? '' : 'text-muted transition-colors group-hover/mi:text-accent group-focus/mi:text-accent'} aria-hidden /> : null}
                <span className="flex-1 truncate">{it.label}</span>
                {it.hint ? <span className="text-[11px] text-faint">{it.hint}</span> : null}
              </button>
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Right-side drawer on desktop, bottom sheet on mobile. */
export function Drawer({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d?.addEventListener('cancel', onCancel);
    return () => d?.removeEventListener('cancel', onCancel);
  }, [onClose]);
  return (
    <dialog
      ref={ref}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cn(
        'pop m-0 flex max-h-none max-w-none flex-col p-0 text-fg',
        'fixed inset-x-0 bottom-0 top-auto h-[85dvh] w-full rounded-t-[22px] open:animate-sheet',
        'md:inset-y-2 md:left-auto md:right-2 md:h-auto md:w-[420px] md:rounded-xl md:open:animate-pop',
        !open && 'hidden',
      )}
    >
      {open ? (
        <>
          <span className="glow-line pointer-events-none absolute inset-x-10 top-0 z-10 h-px" aria-hidden />
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-4">
            <h2 className="flex-1 text-[15px] font-semibold">{title}</h2>
            {actions}
            <IconButton label="Close" icon={X} size="sm" onClick={onClose} />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">{children}</div>
        </>
      ) : null}
    </dialog>
  );
}

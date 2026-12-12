import { type ButtonHTMLAttributes, type ComponentType, type ReactNode, createContext, forwardRef, useContext, useEffect, useId, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatMoney, formatPercent, type MoneyFormatOptions } from '@/lib/money';
import { usePrefs, useSettings } from '@/data/settings';

export type IconType = ComponentType<{ size?: number; className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>;

// ── Buttons ─────────────────────────────────────────────────────────────────
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
type Size = 'xs' | 'sm' | 'md' | 'lg';

const variants: Record<Variant, string> = {
  primary: 'btn-primary font-semibold hover:brightness-105 active:brightness-95',
  secondary:
    'bg-raised/80 text-fg border border-line hover:border-[color-mix(in_srgb,var(--z-accent)_35%,var(--z-line))] hover:bg-overlay hover:shadow-[0_0_20px_-8px_rgb(var(--z-glow-rgb)/0.55)] active:bg-press',
  ghost: 'text-muted hover:text-fg hover:bg-hover active:bg-press',
  subtle: 'bg-accent-soft text-accent hover:bg-[color-mix(in_srgb,var(--z-accent)_18%,transparent)] hover:shadow-[0_0_18px_-6px_rgb(var(--z-glow-rgb)/0.5)]',
  danger: 'bg-neg-soft text-neg border border-[color-mix(in_srgb,var(--z-neg)_25%,transparent)] hover:bg-[color-mix(in_srgb,var(--z-neg)_18%,transparent)]',
};
const sizes: Record<Size, string> = {
  xs: 'h-7 px-2 text-xs gap-1 rounded-sm',
  sm: 'h-8 px-2.5 text-[13px] gap-1.5 rounded-md',
  md: 'h-9 px-3.5 text-[13.5px] gap-2 rounded-md',
  lg: 'h-11 px-5 text-[15px] gap-2 rounded-lg',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: IconType;
  iconRight?: IconType;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconRight: IconRight, loading, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-medium transition-[background,border-color,color,filter,transform,box-shadow] duration-200 ease-[var(--ease-out-quint)] active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner size={size === 'lg' ? 16 : 14} /> : Icon ? <Icon size={size === 'xs' ? 13 : size === 'lg' ? 17 : 15} aria-hidden /> : null}
      {children}
      {IconRight ? <IconRight size={14} aria-hidden /> : null}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, Omit<ButtonProps, 'children'> & { label: string; icon: IconType; badge?: number | boolean }>(
  function IconButton({ label, icon: Icon, size = 'md', variant = 'ghost', className, badge, ...rest }, ref) {
    const dim = { xs: 'h-7 w-7', sm: 'h-8 w-8', md: 'h-9 w-9', lg: 'h-11 w-11' }[size];
    const count = typeof badge === 'number' ? (badge > 9 ? '9+' : String(badge)) : '';
    return (
      <button
        ref={ref}
        type="button"
        aria-label={count ? `${label} ${count}` : label}
        title={label}
        className={cn(
          'relative inline-flex shrink-0 items-center justify-center rounded-md transition-colors duration-150 active:scale-95 disabled:opacity-40',
          variants[variant],
          dim,
          className,
        )}
        {...rest}
      >
        <Icon size={size === 'xs' ? 14 : size === 'lg' ? 20 : 17} aria-hidden />
        {badge ? (
          <span className="absolute right-1 top-1 flex h-[15px] min-w-[15px] animate-pop items-center justify-center rounded-full bg-accent px-1 text-[9.5px] font-bold text-on-accent shadow-[0_0_10px_rgb(var(--z-glow-rgb)/0.8)] ring-2 ring-base">
            {count}
          </span>
        ) : null}
      </button>
    );
  },
);

export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cn('animate-spin', className)} aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
  );
}

// ── Surfaces ────────────────────────────────────────────────────────────────
export function Panel({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  icon: Icon,
  footer,
  padded = true,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
  icon?: IconType;
  footer?: ReactNode;
  padded?: boolean;
}) {
  return (
    <section className={cn('panel flex min-w-0 flex-col', className)}>
      {(title || actions) && (
        <header className="flex min-h-[52px] items-center gap-3 px-4 pt-3.5 sm:px-5">
          {Icon ? (
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-[linear-gradient(160deg,rgb(var(--z-glow-rgb)/0.14),var(--z-raised)_65%)] text-accent shadow-[inset_0_0_0_1px_rgb(var(--z-glow-rgb)/0.16)]">
              <Icon size={15} aria-hidden />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            {title ? <h2 className="truncate text-[14px] font-semibold tracking-[-0.01em] text-fg">{title}</h2> : null}
            {subtitle ? <p className="truncate text-xs text-faint">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
        </header>
      )}
      <div className={cn('min-w-0 flex-1', padded && 'density-pad px-4 pb-4 pt-3 sm:px-5 sm:pb-5', bodyClassName)}>{children}</div>
      {footer ? <footer className="border-t border-line px-4 py-2.5 sm:px-5">{footer}</footer> : null}
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-4 sm:mb-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow ? (
            <div className="eyebrow mb-1.5 flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_8px_rgb(var(--z-glow-rgb)/0.9)]" aria-hidden />
              {eyebrow}
            </div>
          ) : null}
          <h1 className="text-gradient text-[25px] font-bold leading-tight text-fg sm:text-[30px]">{title}</h1>
          {subtitle ? <p className="mt-1 text-[13.5px] text-muted">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

// ── Data display ────────────────────────────────────────────────────────────
export function Sensitive({ children, className }: { children: ReactNode; className?: string }) {
  const { privacy } = usePrefs();
  return (
    <span className={cn(privacy && 'privacy-blur', className)} aria-hidden={privacy || undefined}>
      {privacy ? '••••••' : children}
    </span>
  );
}

// ── Count-up ────────────────────────────────────────────────────────────────
/** Inside a KPI tile, numbers roll up to their value on mount and when they change. */
const CountUpContext = createContext(false);

function motionReduced(): boolean {
  if (typeof window === 'undefined') return true;
  return document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Eased tween toward `target`; returns `target` itself when disabled or under reduced motion. */
export function useCountUp(target: number | null | undefined, enabled = true, duration = 900): number | null | undefined {
  const active = enabled && typeof target === 'number' && Number.isFinite(target);
  const [shown, setShown] = useState<{ v: number; to: number | null }>({ v: 0, to: null });
  const from = useRef(0);
  useEffect(() => {
    if (!active || motionReduced()) return;
    const to = target as number;
    const start = from.current;
    if (start === to) return;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      const k = Math.min(1, (now - t0) / duration);
      const e = 1 - Math.pow(1 - k, 4);
      const v = start + (to - start) * e;
      from.current = v;
      setShown({ v, to: k >= 1 ? to : null });
      if (k < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [active, target, duration]);
  if (!active || motionReduced() || shown.to === target) return target;
  return Math.round(shown.v);
}

export function Money({
  value,
  className,
  colored,
  ...opts
}: { value: number | null | undefined; className?: string; colored?: boolean } & MoneyFormatOptions) {
  const settings = useSettings();
  const { privacy } = usePrefs();
  const countUp = useContext(CountUpContext);
  const animated = useCountUp(value, countUp && !privacy);
  const text = formatMoney(animated, { currency: settings.currency, ...opts });
  return (
    <span
      className={cn(
        'num',
        colored && value !== null && value !== undefined && (value > 0 ? 'text-pos' : value < 0 ? 'text-neg' : ''),
        privacy && 'privacy-blur',
        className,
      )}
      aria-label={privacy ? 'Hidden value' : undefined}
    >
      {privacy ? '$•••••' : text}
    </span>
  );
}

export function Delta({ value, inverse, className, label }: { value: number | null | undefined; inverse?: boolean; className?: string; label?: string }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className={cn('text-xs text-faint', className)}>—</span>;
  const good = inverse ? value < 0 : value > 0;
  const flat = Math.abs(value) < 0.0005;
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        'num inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-[11.5px] font-medium',
        flat ? 'bg-raised text-muted' : good ? 'bg-pos-soft text-pos' : 'bg-neg-soft text-neg',
        className,
      )}
    >
      <Icon size={12} aria-hidden strokeWidth={2.4} />
      {formatPercent(Math.abs(value), 1)}
      {label ? <span className="ml-1 font-normal opacity-80">{label}</span> : null}
    </span>
  );
}

export function Kpi({
  label,
  value,
  delta,
  deltaInverse,
  hint,
  icon: Icon,
  tone,
  children,
  className,
  estimated,
}: {
  label: ReactNode;
  value: ReactNode;
  delta?: number | null;
  deltaInverse?: boolean;
  hint?: ReactNode;
  icon?: IconType;
  tone?: 'accent' | 'pos' | 'neg' | 'warn' | 'info';
  children?: ReactNode;
  className?: string;
  estimated?: boolean;
}) {
  const toneCls = { accent: 'text-accent', pos: 'text-pos', neg: 'text-neg', warn: 'text-warn', info: 'text-info' };
  const toneVar = { accent: 'var(--z-accent)', pos: 'var(--z-pos)', neg: 'var(--z-neg)', warn: 'var(--z-warn)', info: 'var(--z-info)' };
  const beam = tone ? toneVar[tone] : 'var(--z-accent)';
  return (
    <div className={cn('panel group/kpi density-pad flex min-w-0 flex-col gap-2 overflow-hidden p-4 sm:p-5', className)}>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-5 top-0 h-px opacity-70 transition-opacity duration-300 group-hover/kpi:opacity-100"
        style={{ background: `linear-gradient(90deg, transparent, ${beam}, transparent)` }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -top-10 left-1/2 h-20 w-3/4 -translate-x-1/2 rounded-full opacity-[0.10] blur-2xl transition-opacity duration-500 group-hover/kpi:opacity-20"
        style={{ background: beam }}
      />
      <div className="flex items-center gap-2">
        {Icon ? (
          <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-current/10', tone ? toneCls[tone] : 'text-accent')}>
            <Icon size={13} aria-hidden />
          </span>
        ) : null}
        <span className="truncate text-[12.5px] font-medium text-muted">{label}</span>
        {estimated ? <Badge tone="neutral" className="ml-auto">Estimate</Badge> : null}
      </div>
      <div className="num truncate font-display text-[26px] font-semibold leading-none tracking-[-0.035em] text-fg sm:text-[30px]">
        <CountUpContext.Provider value={true}>
          <KpiValue value={value} />
        </CountUpContext.Provider>
      </div>
      {(delta !== undefined || hint) && (
        <div className="flex min-w-0 items-center gap-2 text-xs text-faint">
          {delta !== undefined ? <Delta value={delta} inverse={deltaInverse} /> : null}
          {hint ? <span className="truncate">{hint}</span> : null}
        </div>
      )}
      {children}
    </div>
  );
}

/** Plain numbers (or integer strings like "1,663") roll up; anything else renders as-is. */
function KpiValue({ value }: { value: ReactNode }) {
  const { privacy } = usePrefs();
  const numeric = typeof value === 'number' ? value : typeof value === 'string' && /^-?\d{1,3}(,\d{3})*$|^-?\d+$/.test(value) ? Number(value.replace(/,/g, '')) : null;
  const shown = useCountUp(numeric, numeric !== null && !privacy);
  if (numeric === null || shown === null || shown === undefined) return <>{value}</>;
  return <>{shown.toLocaleString('en-US')}</>;
}

const badgeTones = {
  neutral: 'bg-raised text-muted ring-line',
  accent: 'bg-accent-soft text-accent ring-transparent',
  pos: 'bg-pos-soft text-pos ring-transparent',
  neg: 'bg-neg-soft text-neg ring-transparent',
  warn: 'bg-warn-soft text-warn ring-transparent',
  info: 'bg-info-soft text-info ring-transparent',
};
export type Tone = keyof typeof badgeTones;

export function Badge({ children, tone = 'neutral', className, dot }: { children: ReactNode; tone?: Tone; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-medium ring-1 ring-inset', badgeTones[tone], className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

export function Dot({ color, className }: { color?: string; className?: string }) {
  return <span className={cn('inline-block h-2 w-2 shrink-0 rounded-full', className)} style={{ background: color ?? 'var(--z-faint)' }} />;
}

export function Progress({ value, tone = 'accent', className, label, height = 6 }: { value: number; tone?: Tone | 'auto'; className?: string; label?: string; height?: number }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const resolved = tone === 'auto' ? (value > 1 ? 'neg' : value >= 0.85 ? 'warn' : 'pos') : tone;
  const color = { neutral: 'var(--z-muted)', accent: 'var(--z-accent)', pos: 'var(--z-pos)', neg: 'var(--z-neg)', warn: 'var(--z-warn)', info: 'var(--z-info)' }[resolved];
  return (
    <div
      className={cn('w-full overflow-hidden rounded-full bg-raised', className)}
      style={{ height }}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v * 100)}
      aria-label={label ?? 'Progress'}
    >
      <div
        className="grow-x relative h-full overflow-hidden rounded-full transition-[width] duration-700 ease-[var(--ease-out-quint)]"
        style={{ width: `${v * 100}%`, background: `linear-gradient(90deg, color-mix(in srgb, ${color} 55%, transparent), ${color})`, boxShadow: `0 0 10px -1px color-mix(in srgb, ${color} 70%, transparent)` }}
      />
    </div>
  );
}

export function Ring({ value, size = 44, stroke = 5, color = 'var(--z-accent)', children }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90 overflow-visible" aria-hidden style={{ filter: `drop-shadow(0 0 4px color-mix(in srgb, ${color} 55%, transparent))` }}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--z-raised)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          style={{ transition: 'stroke-dashoffset 700ms var(--ease-out-quint)' }}
        />
      </svg>
      {children ? <div className="absolute inset-0 flex items-center justify-center">{children}</div> : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} aria-hidden />;
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
  className,
  compact,
}: {
  icon?: IconType;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'gap-2 px-4 py-6' : 'gap-3 px-6 py-12', className)}>
      {Icon ? (
        <div className="relative mb-1">
          <div className="absolute inset-0 animate-glow-pulse rounded-2xl bg-accent blur-xl [--glow-o:0.3]" />
          <div className="relative flex h-11 w-11 animate-float items-center justify-center rounded-xl border border-[rgb(var(--z-glow-rgb)/0.25)] bg-[linear-gradient(160deg,rgb(var(--z-glow-rgb)/0.18),var(--z-raised)_70%)] text-accent shadow-[var(--z-shadow)]">
            <Icon size={20} aria-hidden />
          </div>
        </div>
      ) : null}
      <div className="text-[14px] font-semibold text-fg">{title}</div>
      {body ? <p className="max-w-sm text-[13px] leading-relaxed text-muted">{body}</p> : null}
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Tip({ content, children, side = 'top' }: { content: ReactNode; children: ReactNode; side?: 'top' | 'bottom' }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => (timer = setTimeout(() => setOpen(true), 250))}
      onMouseLeave={() => {
        clearTimeout(timer);
        setOpen(false);
      }}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open ? (
        <span
          role="tooltip"
          id={id}
          className={cn(
            'pop pointer-events-none absolute left-1/2 z-50 w-max max-w-[260px] -translate-x-1/2 animate-pop px-2.5 py-1.5 text-xs leading-snug text-fg',
            side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
          )}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}

// ── Navigation controls ─────────────────────────────────────────────────────
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'sm',
  className,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; icon?: IconType }[];
  size?: 'xs' | 'sm';
  className?: string;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('inline-flex shrink-0 self-start rounded-md border border-line bg-base/70 p-0.5', className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-[7px] font-medium transition-all duration-150',
              size === 'xs' ? 'h-6 px-2 text-[11.5px]' : 'h-7 px-2.5 text-[12.5px]',
              active
                ? 'bg-[linear-gradient(180deg,rgb(var(--z-glow-rgb)/0.2),rgb(var(--z-glow-rgb)/0.08))] text-fg shadow-[0_0_14px_-4px_rgb(var(--z-glow-rgb)/0.6)] ring-1 ring-[rgb(var(--z-glow-rgb)/0.35)]'
                : 'text-muted hover:text-fg',
            )}
          >
            {Icon ? <Icon size={13} aria-hidden /> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  tabs: { value: T; label: ReactNode; count?: number }[];
  className?: string;
}) {
  return (
    <div className={cn('no-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0', className)}>
      <div role="tablist" className="flex w-max gap-1 border-b border-line">
        {tabs.map((t) => {
          const active = t.value === value;
          return (
            <button
              key={t.value}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => onChange(t.value)}
              className={cn(
                'relative -mb-px flex h-10 items-center gap-1.5 whitespace-nowrap px-3 text-[13px] font-medium transition-colors',
                active ? 'text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {t.label}
              {t.count !== undefined ? <span className="num rounded-full bg-raised px-1.5 text-[10.5px] text-muted">{t.count}</span> : null}
              <span
                className={cn(
                  'absolute inset-x-2 bottom-0 h-[2px] origin-center rounded-full bg-accent shadow-[0_0_10px_1px_rgb(var(--z-glow-rgb)/0.75)] transition-[opacity,transform] duration-300 ease-[var(--ease-out-quint)]',
                  active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-0',
                )}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      {label ? (
        <label htmlFor={id} className="min-w-0 cursor-pointer">
          <div className="text-[13.5px] font-medium text-fg">{label}</div>
          {description ? <div className="mt-0.5 text-xs leading-relaxed text-muted">{description}</div> : null}
        </label>
      ) : null}
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50',
          checked ? 'bg-accent shadow-[0_0_14px_-2px_rgb(var(--z-glow-rgb)/0.75)]' : 'bg-line-strong',
        )}
      >
        <span
          className={cn(
            'absolute left-0 top-[3px] h-4 w-4 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)] transition-transform duration-200 ease-[var(--ease-out-quint)]',
            checked ? 'translate-x-[19px]' : 'translate-x-[3px]',
          )}
        />
      </button>
    </div>
  );
}

export function StatRow({ label, value, hint, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-2', className)}>
      <span className="min-w-0 truncate text-[13px] text-muted">{label}</span>
      <span className="flex shrink-0 items-center gap-2 text-right">
        {hint ? <span className="text-xs text-faint">{hint}</span> : null}
        <span className="num text-[13.5px] font-medium text-fg">{value}</span>
      </span>
    </div>
  );
}

/** Vertical label/value pair for metric grids. */
export function Stat({ label, value, hint, className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0 rounded-lg bg-base/50 px-3 py-2.5 ring-1 ring-line transition-shadow duration-300 hover:ring-[rgb(var(--z-glow-rgb)/0.25)]', className)}>
      <div className="truncate text-[11.5px] font-medium text-faint">{label}</div>
      <div className="num mt-0.5 truncate text-[15px] font-semibold text-fg">{value}</div>
      {hint ? <div className="mt-0.5 truncate text-[11px] text-faint">{hint}</div> : null}
    </div>
  );
}

export function Notice({ tone = 'info', icon: Icon, children, className }: { tone?: Tone; icon?: IconType; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start gap-2.5 rounded-md px-3 py-2.5 text-[12.5px] leading-relaxed ring-1 ring-inset', badgeTones[tone], className)}>
      {Icon ? <Icon size={15} className="mt-0.5 shrink-0" aria-hidden /> : null}
      <div className="min-w-0 text-fg/90">{children}</div>
    </div>
  );
}

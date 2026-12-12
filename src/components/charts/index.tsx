/**
 * Lightweight SVG charts (no charting dependency). Responsive via ResizeObserver,
 * keyboard/touch accessible tooltips, theme-aware colors, reduced work per frame.
 */
import { type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { usePrefs } from '@/data/settings';

export const SERIES_COLORS = ['var(--z-accent)', 'var(--z-accent-2)', 'var(--z-info)', 'var(--z-pos)', 'var(--z-warn)', 'var(--z-accent-3)', '#94a3b8'];

/** Soft neon glow for chart strokes (an SVG filter so it renders the same in Safari). */
function GlowFilter({ id, std = 3 }: { id: string; std?: number }) {
  return (
    <filter id={id} x="-10%" y="-40%" width="120%" height="180%">
      <feGaussianBlur in="SourceGraphic" stdDeviation={std} result="blur" />
      <feComponentTransfer in="blur" result="glow">
        <feFuncA type="linear" slope={0.7} />
      </feComponentTransfer>
      <feMerge>
        <feMergeNode in="glow" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  );
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      setWidth((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (min === max) {
    if (min === 0) return [0, 1];
    return min > 0 ? [0, min] : [min, 0];
  }
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2 && ticks.length < 12; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

export interface Series {
  key: string;
  label: string;
  color?: string;
  dashed?: boolean;
  area?: boolean;
}

export interface AreaChartProps<T> {
  data: T[];
  x: (d: T) => string;
  series: (Series & { value: (d: T) => number | null })[];
  height?: number;
  formatY?: (v: number) => string;
  formatX?: (label: string, i: number) => string;
  formatTooltipX?: (label: string) => string;
  sensitive?: boolean;
  className?: string;
  zeroBased?: boolean;
  emptyLabel?: ReactNode;
  markers?: { index: number; label: string }[];
}

export function AreaChart<T>({
  data,
  x,
  series,
  height = 220,
  formatY = (v) => String(v),
  formatX = (l) => l,
  formatTooltipX,
  sensitive,
  className,
  zeroBased = true,
  emptyLabel = 'No data for this period yet',
}: AreaChartProps<T>) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const { privacy } = usePrefs();
  const gid = useId().replace(/:/g, '');
  const pad = { top: 12, right: 8, bottom: 24, left: 52 };
  const w = Math.max(0, width - pad.left - pad.right);
  const h = height - pad.top - pad.bottom;

  const { ticks, yMin, yMax, paths } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series)
      for (const d of data) {
        const v = s.value(d);
        if (v === null || !Number.isFinite(v)) continue;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    if (!Number.isFinite(lo)) {
      lo = 0;
      hi = 1;
    }
    if (zeroBased) {
      lo = Math.min(0, lo);
      hi = Math.max(0, hi);
    } else {
      const padding = (hi - lo) * 0.1 || Math.abs(hi) * 0.1 || 1;
      lo -= padding;
      hi += padding;
    }
    const t = niceTicks(lo, hi, 4);
    const yMin = t[0]!;
    const yMax = t[t.length - 1]!;
    const sx = (i: number) => (data.length <= 1 ? w / 2 : (i / (data.length - 1)) * w);
    const sy = (v: number) => h - ((v - yMin) / (yMax - yMin || 1)) * h;
    const paths = series.map((s) => {
      let line = '';
      let started = false;
      const pts: [number, number][] = [];
      data.forEach((d, i) => {
        const v = s.value(d);
        if (v === null || !Number.isFinite(v)) {
          started = false;
          return;
        }
        const px = sx(i);
        const py = sy(v);
        pts.push([px, py]);
        line += `${started ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`;
        started = true;
      });
      const area = pts.length > 1 ? `${line}L${pts[pts.length - 1]![0].toFixed(1)},${sy(Math.max(yMin, 0)).toFixed(1)}L${pts[0]![0].toFixed(1)},${sy(Math.max(yMin, 0)).toFixed(1)}Z` : '';
      return { line, area, pts };
    });
    return { ticks: t, yMin, yMax, paths };
  }, [data, series, w, h, zeroBased]);

  const sy = (v: number) => h - ((v - yMin) / (yMax - yMin || 1)) * h;
  const hasData = data.length > 0 && paths.some((p) => p.pts.length > 0);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(w / 72))));

  const onMove = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || data.length === 0) return;
    const rel = clientX - rect.left - pad.left;
    const idx = data.length <= 1 ? 0 : Math.round((rel / w) * (data.length - 1));
    setHover(Math.max(0, Math.min(data.length - 1, idx)));
  };

  const hoverX = hover === null ? 0 : data.length <= 1 ? w / 2 : (hover / (data.length - 1)) * w;
  const hidden = sensitive && privacy;

  return (
    <div ref={ref} className={cn('relative w-full select-none', className)} style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`Chart of ${series.map((s) => s.label).join(', ')}`}
          onMouseMove={(e) => onMove(e.clientX)}
          onMouseLeave={() => setHover(null)}
          onTouchStart={(e) => onMove(e.touches[0]!.clientX)}
          onTouchMove={(e) => onMove(e.touches[0]!.clientX)}
          onTouchEnd={() => setTimeout(() => setHover(null), 1500)}
          className={cn(hidden && 'privacy-blur')}
        >
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`${gid}-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color ?? SERIES_COLORS[i]} stopOpacity={0.34} />
                <stop offset="55%" stopColor={s.color ?? SERIES_COLORS[i]} stopOpacity={0.08} />
                <stop offset="100%" stopColor={s.color ?? SERIES_COLORS[i]} stopOpacity={0} />
              </linearGradient>
            ))}
            <GlowFilter id={`${gid}-glow`} />
          </defs>
          <g transform={`translate(${pad.left},${pad.top})`}>
            {ticks.map((t) => (
              <g key={t} transform={`translate(0,${sy(t)})`}>
                <line x1={0} x2={w} stroke="var(--z-grid)" strokeDasharray={t === 0 ? undefined : '2 4'} />
                <text x={-10} dy="0.32em" textAnchor="end" className="num fill-[var(--z-faint)] text-[10.5px]">
                  {hidden ? '•••' : formatY(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) =>
              i % labelEvery === 0 ? (
                <text
                  key={i}
                  x={data.length <= 1 ? w / 2 : (i / (data.length - 1)) * w}
                  y={h + 17}
                  textAnchor={i === 0 && data.length > 1 ? 'start' : 'middle'}
                  className="fill-[var(--z-faint)] text-[10.5px]"
                >
                  {formatX(x(d), i)}
                </text>
              ) : null,
            )}
            {hasData &&
              series.map((s, i) => (
                <g key={s.key}>
                  {s.area !== false && paths[i]!.area ? <path className="chart-area" d={paths[i]!.area} fill={`url(#${gid}-${i})`} /> : null}
                  <path
                    className={s.dashed ? undefined : 'chart-line'}
                    pathLength={s.dashed ? undefined : 1}
                    d={paths[i]!.line}
                    fill="none"
                    stroke={s.color ?? SERIES_COLORS[i]}
                    strokeWidth={i === 0 ? 2 : 1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    strokeDasharray={s.dashed ? '4 4' : undefined}
                    filter={i === 0 && !s.dashed ? `url(#${gid}-glow)` : undefined}
                    style={{ animationDelay: `${i * 120}ms` }}
                  />
                  {paths[i]!.pts.length === 1 ? <circle cx={paths[i]!.pts[0]![0]} cy={paths[i]!.pts[0]![1]} r={3} fill={s.color ?? SERIES_COLORS[i]} /> : null}
                  {i === 0 && paths[i]!.pts.length > 1 && hover === null ? (
                    <circle className="animate-fade-in" cx={paths[i]!.pts[paths[i]!.pts.length - 1]![0]} cy={paths[i]!.pts[paths[i]!.pts.length - 1]![1]} r={3.5} fill={s.color ?? SERIES_COLORS[i]} filter={`url(#${gid}-glow)`} />
                  ) : null}
                </g>
              ))}
            {hover !== null && hasData ? (
              <g>
                <line x1={hoverX} x2={hoverX} y1={0} y2={h} stroke="var(--z-accent)" strokeOpacity={0.5} strokeDasharray="3 3" />
                {series.map((s, i) => {
                  const v = s.value(data[hover]!);
                  if (v === null || !Number.isFinite(v)) return null;
                  return <circle key={s.key} cx={hoverX} cy={sy(v)} r={4} fill="var(--z-surface)" stroke={s.color ?? SERIES_COLORS[i]} strokeWidth={2} filter={`url(#${gid}-glow)`} />;
                })}
              </g>
            ) : null}
          </g>
        </svg>
      )}
      {!hasData && width > 0 ? <div className="absolute inset-0 flex items-center justify-center pl-12 text-xs text-faint">{emptyLabel}</div> : null}
      {hover !== null && hasData && !hidden ? (
        <div
          className="pop pointer-events-none absolute top-1 z-10 min-w-[140px] px-3 py-2 text-xs"
          style={{ left: Math.min(Math.max(pad.left + hoverX - 70, 0), Math.max(0, width - 170)) }}
        >
          <div className="mb-1 font-medium text-muted">{formatTooltipX ? formatTooltipX(x(data[hover]!)) : x(data[hover]!)}</div>
          {series.map((s, i) => {
            const v = s.value(data[hover]!);
            return (
              <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color ?? SERIES_COLORS[i] }} />
                  {s.label}
                </span>
                <span className="num font-semibold text-fg">{v === null || !Number.isFinite(v) ? '—' : formatY(v)}</span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export interface BarDatum {
  label: string;
  values: number[];
  tooltip?: string;
}

export function BarChart({
  data,
  series,
  height = 200,
  formatY = (v) => String(v),
  stacked,
  sensitive,
  className,
  colorBySign,
}: {
  data: BarDatum[];
  series: Series[];
  height?: number;
  formatY?: (v: number) => string;
  stacked?: boolean;
  sensitive?: boolean;
  className?: string;
  colorBySign?: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const { privacy } = usePrefs();
  const pad = { top: 10, right: 6, bottom: 24, left: 52 };
  const w = Math.max(0, width - pad.left - pad.right);
  const h = height - pad.top - pad.bottom;
  let lo = 0;
  let hi = 0;
  for (const d of data) {
    if (stacked) {
      hi = Math.max(hi, d.values.filter((v) => v > 0).reduce((a, b) => a + b, 0));
      lo = Math.min(lo, d.values.filter((v) => v < 0).reduce((a, b) => a + b, 0));
    } else
      for (const v of d.values) {
        hi = Math.max(hi, v);
        lo = Math.min(lo, v);
      }
  }
  const ticks = niceTicks(lo, hi || 1, 4);
  const yMin = ticks[0]!;
  const yMax = ticks[ticks.length - 1]!;
  const sy = (v: number) => h - ((v - yMin) / (yMax - yMin || 1)) * h;
  const band = data.length ? w / data.length : 0;
  const groupW = Math.min(band * 0.68, 46);
  const barW = stacked ? groupW : groupW / Math.max(1, series.length);
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(w / 56))));
  const hidden = sensitive && privacy;
  const bid = useId().replace(/:/g, '');
  const palette = colorBySign ? ['var(--z-pos)', 'var(--z-neg)'] : series.map((s, si) => s.color ?? SERIES_COLORS[si]!);
  const gradFor = (color: string | undefined) => `url(#${bid}-g${Math.max(0, palette.indexOf(color ?? ""))})`;

  return (
    <div ref={ref} className={cn('relative w-full select-none', className)} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Bar chart of ${series.map((s) => s.label).join(', ')}`} className={cn(hidden && 'privacy-blur')} onMouseLeave={() => setHover(null)}>
          <defs>
            {palette.map((c, ci) => (
              <linearGradient key={ci} id={`${bid}-g${ci}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={c} stopOpacity={1} />
                <stop offset="100%" stopColor={c} stopOpacity={0.45} />
              </linearGradient>
            ))}
          </defs>
          <g transform={`translate(${pad.left},${pad.top})`}>
            {ticks.map((t) => (
              <g key={t} transform={`translate(0,${sy(t)})`}>
                <line x1={0} x2={w} stroke="var(--z-grid)" strokeDasharray={t === 0 ? undefined : '2 4'} />
                <text x={-10} dy="0.32em" textAnchor="end" className="num fill-[var(--z-faint)] text-[10.5px]">
                  {hidden ? '•••' : formatY(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = i * band + band / 2;
              let posAcc = 0;
              let negAcc = 0;
              return (
                <g key={i} onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)}>
                  <rect x={i * band} y={0} width={band} height={h} fill={hover === i ? 'var(--z-hover)' : 'transparent'} rx={4} />
                  {d.values.map((v, si) => {
                    const color = colorBySign ? (v >= 0 ? 'var(--z-pos)' : 'var(--z-neg)') : (series[si]?.color ?? SERIES_COLORS[si]);
                    let y0: number;
                    let y1: number;
                    if (stacked) {
                      if (v >= 0) {
                        y0 = posAcc;
                        posAcc += v;
                        y1 = posAcc;
                      } else {
                        y0 = negAcc;
                        negAcc += v;
                        y1 = negAcc;
                      }
                    } else {
                      y0 = 0;
                      y1 = v;
                    }
                    const top = sy(Math.max(y0, y1));
                    const bh = Math.max(v === 0 ? 0 : 1.5, Math.abs(sy(y0) - sy(y1)));
                    const bx = stacked ? cx - barW / 2 : cx - groupW / 2 + si * barW;
                    return (
                      <rect
                        key={si}
                        className={cn('chart-bar transition-opacity duration-200', v < 0 && 'neg')}
                        style={{ animationDelay: `${Math.min(i, 24) * 22}ms` }}
                        x={bx + (stacked ? 0 : 1)}
                        y={top}
                        width={Math.max(1, barW - (stacked ? 0 : 2))}
                        height={bh}
                        rx={Math.min(4, barW / 3)}
                        fill={gradFor(color)}
                        opacity={hover === null || hover === i ? 1 : 0.45}
                      />
                    );
                  })}
                  {i % labelEvery === 0 ? (
                    <text x={cx} y={h + 17} textAnchor="middle" className="fill-[var(--z-faint)] text-[10.5px]">
                      {d.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        </svg>
      )}
      {hover !== null && data[hover] && !hidden ? (
        <div className="pop pointer-events-none absolute top-0 z-10 min-w-[140px] px-3 py-2 text-xs" style={{ left: Math.min(Math.max(pad.left + hover * band + band / 2 - 70, 0), Math.max(0, width - 170)) }}>
          <div className="mb-1 font-medium text-muted">{data[hover]!.tooltip ?? data[hover]!.label}</div>
          {series.map((s, si) => (
            <div key={s.key} className="flex items-center justify-between gap-4 py-0.5">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="h-2 w-2 rounded-full" style={{ background: s.color ?? SERIES_COLORS[si] }} />
                {s.label}
              </span>
              <span className="num font-semibold text-fg">{formatY(data[hover]!.values[si] ?? 0)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Donut({
  data,
  size = 160,
  thickness = 16,
  center,
  sensitive,
}: {
  data: { label: string; value: number; color?: string }[];
  size?: number;
  thickness?: number;
  center?: ReactNode;
  sensitive?: boolean;
}) {
  const { privacy } = usePrefs();
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  const gap = data.length > 1 ? 2 : 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className={cn('donut-in -rotate-90 overflow-visible', sensitive && privacy && 'privacy-blur')} role="img" aria-label="Distribution chart">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--z-raised)" strokeWidth={thickness} />
        {total > 0 &&
          data.map((d, i) => {
            const len = (Math.max(0, d.value) / total) * c;
            const dash = Math.max(0, len - gap);
            const el = (
              <circle
                key={d.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={d.color ?? SERIES_COLORS[i % SERIES_COLORS.length]}
                strokeWidth={hover === i ? thickness + 4 : thickness}
                strokeDasharray={`${dash} ${c - dash}`}
                strokeDashoffset={-acc}
                strokeLinecap={data.length > 1 && dash > thickness ? 'butt' : undefined}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                style={{ transition: 'stroke-width 200ms var(--ease-out-quint), filter 200ms', filter: hover === i ? `drop-shadow(0 0 6px ${d.color ?? SERIES_COLORS[i % SERIES_COLORS.length]})` : undefined }}
              />
            );
            acc += len;
            return el;
          })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {hover !== null && data[hover] && !(sensitive && privacy) ? (
          <>
            <div className="max-w-[70%] truncate text-[11px] text-muted">{data[hover]!.label}</div>
            <div className="num text-sm font-semibold">{total ? `${((Math.max(0, data[hover]!.value) / total) * 100).toFixed(1)}%` : ''}</div>
          </>
        ) : (
          center
        )}
      </div>
    </div>
  );
}

export function Sparkline({ values, color = 'var(--z-accent)', height = 32, width = 96, className }: { values: number[]; color?: string; height?: number; width?: number; className?: string }) {
  const gid = useId().replace(/:/g, '');
  if (values.length < 2) return <div style={{ width, height }} className={className} />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const sx = (i: number) => (i / (values.length - 1)) * width;
  const sy = (v: number) => height - 2 - ((v - lo) / (hi - lo || 1)) * (height - 4);
  const d = values.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join('');
  return (
    <svg width={width} height={height} className={className} aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.3} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
        <GlowFilter id={`${gid}-glow`} std={2} />
      </defs>
      <path className="chart-area" d={`${d}L${width},${height}L0,${height}Z`} fill={`url(#${gid})`} />
      <path className="chart-line" pathLength={1} d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" filter={`url(#${gid}-glow)`} />
    </svg>
  );
}

export function Legend({ items }: { items: { label: string; color?: string; value?: ReactNode }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
      {items.map((it, i) => (
        <span key={it.label} className="flex items-center gap-1.5 text-xs text-muted">
          <span className="h-2 w-2 rounded-full" style={{ background: it.color ?? SERIES_COLORS[i] }} />
          {it.label}
          {it.value !== undefined ? <span className="num font-medium text-fg">{it.value}</span> : null}
        </span>
      ))}
    </div>
  );
}

/** Horizontal bars — ideal for category breakdowns on mobile. */
export function BarList({ items, format, sensitive, max: maxOverride }: { items: { label: string; value: number; color?: string; hint?: ReactNode }[]; format: (v: number) => string; sensitive?: boolean; max?: number }) {
  const { privacy } = usePrefs();
  const max = maxOverride ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((it, i) => (
        <li key={it.label} className="min-w-0">
          <div className="mb-1 flex items-center justify-between gap-3 text-[12.5px]">
            <span className="flex min-w-0 items-center gap-2 truncate text-fg">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: it.color ?? SERIES_COLORS[i % SERIES_COLORS.length], boxShadow: `0 0 6px ${it.color ?? SERIES_COLORS[i % SERIES_COLORS.length]}` }} />
              <span className="truncate">{it.label}</span>
              {it.hint ? <span className="text-faint">{it.hint}</span> : null}
            </span>
            <span className={cn('num shrink-0 font-medium', sensitive && privacy && 'privacy-blur')}>{sensitive && privacy ? '•••' : format(it.value)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-raised">
            <div
              className="grow-x h-full rounded-full"
              style={{
                width: `${Math.max(0, Math.min(1, it.value / max)) * 100}%`,
                background: `linear-gradient(90deg, color-mix(in srgb, ${it.color ?? SERIES_COLORS[i % SERIES_COLORS.length]} 50%, transparent), ${it.color ?? SERIES_COLORS[i % SERIES_COLORS.length]})`,
                boxShadow: `0 0 8px -1px color-mix(in srgb, ${it.color ?? SERIES_COLORS[i % SERIES_COLORS.length]} 60%, transparent)`,
                animationDelay: `${Math.min(i, 10) * 40}ms`,
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

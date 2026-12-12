import { useId } from 'react';
import { cn } from '@/lib/cn';

/**
 * ZONA mark: a precise "Z" built from two horizontal bars and a diagonal blade inside a
 * softened square — an aperture/command-key motif, rendered in a holographic pink-to-lavender
 * gradient on deep plum. Original artwork.
 */
export function Logo({ size = 28, className, glow }: { size?: number; className?: string; glow?: boolean }) {
  const id = useId().replace(/:/g, '');
  const mark = (
    <svg width={size} height={size} viewBox="0 0 64 64" className={glow ? 'relative' : className} role="img" aria-label="ZONA">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#2A1027" />
          <stop offset="1" stopColor="#0E0915" />
        </linearGradient>
        <linearGradient id={`${id}-z`} x1="14" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE0F0" />
          <stop offset="0.45" stopColor="#FF9FD2" />
          <stop offset="1" stopColor="#B9A4FF" />
        </linearGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFB3DC" stopOpacity="0.7" />
          <stop offset="0.5" stopColor="#FFB3DC" stopOpacity="0.08" />
          <stop offset="1" stopColor="#B9A4FF" stopOpacity="0.55" />
        </linearGradient>
        <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="16" fill={`url(#${id}-bg)`} />
      <rect x="1.5" y="1.5" width="61" height="61" rx="15.5" fill="none" stroke={`url(#${id}-edge)`} />
      <path d="M17 17.5h30v6.2L26.6 40.3H47v6.2H17v-6.2L37.4 23.7H17z" fill={`url(#${id}-z)`} filter={`url(#${id}-glow)`} />
      <circle cx="47" cy="17.5" r="2.6" fill="#8BE9FF" />
    </svg>
  );
  if (!glow) return mark;
  return (
    <span className={cn('relative inline-flex', className)} style={{ width: size, height: size }}>
      <span className="absolute -inset-[3px] animate-spin-slow rounded-[30%] bg-[conic-gradient(from_0deg,transparent,rgb(255_159_210/0.9),transparent_35%,rgb(185_164_255/0.8),transparent_70%)] opacity-80 blur-[2px]" aria-hidden />
      <span className="absolute inset-0 rounded-[26%] bg-canvas" aria-hidden />
      {mark}
    </span>
  );
}

export function Wordmark({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <span className="flex flex-col leading-none">
      <span className="text-gradient font-display text-[16px] font-bold tracking-[0.28em]">ZONA</span>
      {subtitle ? <span className="mt-1 whitespace-nowrap font-mono text-[9px] font-medium uppercase tracking-[0.2em] text-faint">Command Center</span> : null}
    </span>
  );
}

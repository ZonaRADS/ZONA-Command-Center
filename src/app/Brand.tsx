import { useId } from 'react';

/**
 * ZONA mark: a precise "Z" built from two horizontal bars and a diagonal blade inside a
 * softened square — an aperture/command-key motif. Original artwork.
 */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} role="img" aria-label="ZONA">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1E1A33" />
          <stop offset="1" stopColor="#0F1220" />
        </linearGradient>
        <linearGradient id={`${id}-z`} x1="14" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
          <stop stopColor="#C4B5FD" />
          <stop offset="0.55" stopColor="#A78BFA" />
          <stop offset="1" stopColor="#60A5FA" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="62" height="62" rx="16" fill={`url(#${id}-bg)`} />
      <rect x="1.5" y="1.5" width="61" height="61" rx="15.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.09" />
      <path d="M17 17.5h30v6.2L26.6 40.3H47v6.2H17v-6.2L37.4 23.7H17z" fill={`url(#${id}-z)`} />
      <circle cx="47" cy="17.5" r="2.6" fill="#34D399" />
    </svg>
  );
}

export function Wordmark({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <span className="flex flex-col leading-none">
      <span className="text-[15px] font-semibold tracking-[0.22em] text-fg">ZONA</span>
      {subtitle ? <span className="mt-1 whitespace-nowrap text-[9.5px] font-medium uppercase tracking-[0.12em] text-faint">Command Center</span> : null}
    </span>
  );
}

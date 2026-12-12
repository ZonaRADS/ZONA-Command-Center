import { Logo } from './Brand';

export function LaunchScreen() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6" aria-busy="true" aria-label="Loading ZONA">
      <div className="relative">
        <div className="absolute -inset-6 animate-glow-pulse rounded-full bg-[radial-gradient(closest-side,rgb(var(--z-glow-rgb)/0.45),transparent)]" />
        <Logo size={64} glow />
      </div>
      <div className="text-center">
        <div className="text-gradient font-display text-[17px] font-bold tracking-[0.42em]">ZONA</div>
        <div className="mt-2 font-mono text-[10px] font-medium uppercase tracking-[0.24em] text-faint">Personal Command Center</div>
      </div>
      <div className="relative h-px w-40 overflow-hidden bg-line">
        <span className="absolute inset-y-0 left-0 w-full animate-[beam_1.4s_var(--ease-out-quint)_infinite] bg-[linear-gradient(90deg,transparent,var(--z-accent),transparent)]" />
      </div>
    </div>
  );
}

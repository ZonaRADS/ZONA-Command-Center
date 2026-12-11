import { Logo } from './Brand';

export function LaunchScreen() {
  return (
    <div className="app-glow flex min-h-dvh flex-col items-center justify-center gap-5" aria-busy="true" aria-label="Loading ZONA">
      <div className="relative">
        <div className="absolute inset-0 animate-pulse rounded-3xl bg-accent opacity-25 blur-2xl" />
        <Logo size={64} className="relative" />
      </div>
      <div className="text-center">
        <div className="text-[15px] font-semibold tracking-[0.3em] text-fg">ZONA</div>
        <div className="mt-1.5 text-[10.5px] font-medium uppercase tracking-[0.18em] text-faint">Personal Command Center</div>
      </div>
    </div>
  );
}

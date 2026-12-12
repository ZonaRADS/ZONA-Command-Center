import { useState } from 'react';
import { ArrowRight, FlaskConical, Lock, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { Logo } from './Brand';
import { enterDemo, enterReal } from './session';

export function Welcome() {
  const [busy, setBusy] = useState<'real' | 'demo' | null>(null);
  return (
    <div className="flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-[440px] animate-rise">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo size={60} glow />
          <h1 className="mt-7 text-[30px] font-bold tracking-[-0.035em]">
            Welcome to <span className="text-gradient text-glow">ZONA</span>
          </h1>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">Your personal command center for money, businesses, Roblox studios, projects and life — owned entirely by you.</p>
        </div>
        <div className="panel p-2">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => {
              setBusy('real');
              void enterReal();
            }}
            className="group flex w-full items-center gap-4 rounded-[11px] p-4 text-left transition-colors hover:bg-hover"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Lock size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-semibold">Open my command center</span>
              <span className="mt-0.5 block text-[12.5px] text-muted">Starts empty. Only data you enter or import.</span>
            </span>
            <ArrowRight size={18} className="text-faint transition-transform group-hover:translate-x-0.5" />
          </button>
          <div className="mx-4 h-px bg-line" />
          <button
            type="button"
            disabled={!!busy}
            onClick={() => {
              setBusy('demo');
              void enterDemo();
            }}
            className="group flex w-full items-center gap-4 rounded-[11px] p-4 text-left transition-colors hover:bg-hover"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-warn-soft text-warn">
              <FlaskConical size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14.5px] font-semibold">Explore the demo</span>
              <span className="mt-0.5 block text-[12.5px] text-muted">Fictional data, kept in memory, never mixed with yours.</span>
            </span>
            <ArrowRight size={18} className="text-faint transition-transform group-hover:translate-x-0.5" />
          </button>
        </div>
        <ul className="mt-6 grid grid-cols-3 gap-3 text-center text-[11.5px] text-faint">
          <li className="flex flex-col items-center gap-1.5">
            <ShieldCheck size={16} className="text-muted" /> Owner-only passkeys
          </li>
          <li className="flex flex-col items-center gap-1.5">
            <RefreshCw size={16} className="text-muted" /> Syncs Windows ↔ iPhone
          </li>
          <li className="flex flex-col items-center gap-1.5">
            <Smartphone size={16} className="text-muted" /> Installable, works offline
          </li>
        </ul>
        {busy ? (
          <div className="mt-6 flex justify-center">
            <Button variant="ghost" loading>
              Opening…
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

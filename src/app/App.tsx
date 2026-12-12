import { Suspense, lazy, useEffect } from 'react';
import { getPrefs, usePrefs, useSettings } from '@/data/settings';
import { useBoot, boot } from './session';
import { LaunchScreen } from './LaunchScreen';
import { Welcome } from './Welcome';
import { Backdrop } from './Backdrop';
import { installPointerSpotlight } from './effects';

// The app shell is fetched in parallel with boot for returning users (see loadShell), and never
// blocks the first-run welcome screen.
export const loadShell = () => import('./Shell');
const Shell = lazy(() => loadShell().then((m) => ({ default: m.Shell })));
if (getPrefs().mode) void loadShell();

// First-run and sign-in screens (and the WebAuthn library) are only downloaded when needed.
const AuthScreen = lazy(() => import('./AuthScreen').then((m) => ({ default: m.AuthScreen })));
const Onboarding = lazy(() => import('./Onboarding').then((m) => ({ default: m.Onboarding })));

/** Applies theme, density and motion preferences to <html>. */
function useAppearance() {
  const settings = useSettings();
  const prefs = usePrefs();
  useEffect(() => {
    const mode = prefs.appearanceOverride ?? settings.appearance;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      try {
        // Read by /boot.js on the next launch so the first paint uses the right theme.
        localStorage.setItem('zona.theme', mode);
      } catch {
        /* storage unavailable */
      }
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#06050a' : '#faf5f9');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.appearance, prefs.appearanceOverride]);
  useEffect(() => {
    document.documentElement.dataset.density = prefs.density;
    document.documentElement.dataset.motion = prefs.reducedMotion === 'reduce' ? 'reduce' : '';
  }, [prefs.density, prefs.reducedMotion]);
}

export function App() {
  const state = useBoot();
  const settings = useSettings();
  useAppearance();
  useEffect(() => installPointerSpotlight(), []);

  useEffect(() => {
    void boot();
    const onAuth = () => void boot();
    window.addEventListener('zona:auth-required', onAuth);
    return () => window.removeEventListener('zona:auth-required', onAuth);
  }, []);

  const screen =
    state.phase === 'loading' ? null : state.phase === 'welcome' ? <Welcome /> : state.phase === 'auth' ? <AuthScreen setupRequired={state.setupRequired} message={state.message} /> : state.mode === 'real' && !settings.onboarded ? <Onboarding /> : null;
  return (
    <>
      <Backdrop />
      {state.phase === 'loading' ? <LaunchScreen /> : <Suspense fallback={<LaunchScreen />}>{screen ?? <Shell />}</Suspense>}
    </>
  );
}

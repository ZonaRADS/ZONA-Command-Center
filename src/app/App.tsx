import { useEffect } from 'react';
import { usePrefs, useSettings } from '@/data/settings';
import { useBoot, boot } from './session';
import { Shell } from './Shell';
import { Welcome } from './Welcome';
import { AuthScreen } from './AuthScreen';
import { Onboarding } from './Onboarding';
import { LaunchScreen } from './LaunchScreen';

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
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b0d12' : '#f3f4f7');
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

  useEffect(() => {
    void boot();
    const onAuth = () => void boot();
    window.addEventListener('zona:auth-required', onAuth);
    return () => window.removeEventListener('zona:auth-required', onAuth);
  }, []);

  if (state.phase === 'loading') return <LaunchScreen />;
  if (state.phase === 'welcome') return <Welcome />;
  if (state.phase === 'auth') return <AuthScreen setupRequired={state.setupRequired} message={state.message} />;
  if (state.mode === 'real' && !settings.onboarded) return <Onboarding />;
  return <Shell />;
}

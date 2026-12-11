import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import { App } from '@/app/App';
import { toast } from '@/components/ui/overlay';
import { store } from '@/data/store';

// Write any debounced changes to IndexedDB before the page is hidden, reloaded or closed
// (iOS may suspend a home-screen app at any moment after it leaves the foreground).
addEventListener('pagehide', () => void store.flush());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void store.flush();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Service worker: production only. It caches the static app shell, never API data.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        const promptUpdate = (worker: ServiceWorker) =>
          toast('Update available', {
            body: 'A new version of ZONA is ready.',
            duration: 60_000,
            tone: 'info',
            action: { label: 'Reload', run: () => worker.postMessage('skip-waiting') },
          });
        if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          w?.addEventListener('statechange', () => {
            if (w.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(w);
          });
        });
        // Check for updates when the app returns to the foreground.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update().catch(() => {});
        });
      })
      .catch(() => {
        /* offline shell unavailable; app still works online */
      });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  });
}

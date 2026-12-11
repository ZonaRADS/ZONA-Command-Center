import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Generates /sw.js at build time.
 *
 * Caching policy (see SECURITY.md):
 *  - Precaches the static app shell only: index.html, hashed JS/CSS, Latin fonts, icons, manifest.
 *  - Never intercepts /api/*: private data is never stored by the service worker.
 *  - Navigations: network first, falling back to the cached shell when offline.
 *  - Hashed /assets/*: cache first (immutable file names).
 *  - Cache name includes a hash of the precache list, so each deploy installs a fresh cache
 *    and old caches are deleted on activate.
 */
export function serviceWorkerPlugin(): Plugin {
  return {
    name: 'zona-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => {
        if (f.endsWith('.map')) return false;
        if (f.endsWith('.woff2')) return /latin/.test(f) && !/ext/.test(f);
        return /\.(js|css|html)$/.test(f);
      });
      const publicDir = join(process.cwd(), 'public');
      const fromPublic = walk(publicDir)
        .map((p) => relative(publicDir, p).split('\\').join('/'))
        .filter((f) => f !== '_headers' && !f.endsWith('.svg') || f === 'favicon.svg' || f === 'icons/icon.svg');
      const files = ['/', ...[...built, ...fromPublic].filter((f) => f !== 'index.html').map((f) => `/${f}`)].sort();
      const version = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(version, files) });
    },
  };
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function swSource(version: string, files: string[]): string {
  return `/* ZONA service worker — generated at build time. Do not edit. */
const VERSION = ${JSON.stringify(version)};
const CACHE = 'zona-shell-' + VERSION;
const PRECACHE = ${JSON.stringify(files)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('zona-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Private API responses are never cached or intercepted.
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.open(CACHE).then((c) => c.match('/')).then((r) => r || Response.error()))
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match(req).then((hit) => {
          if (hit) return hit;
          return fetch(req).then((res) => {
            if (res.ok && res.type === 'basic') cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
  }
});
`;
}

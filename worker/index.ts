/**
 * ZONA Worker entry point.
 *
 * Static assets (the PWA shell) are served directly by Workers Static Assets and contain no
 * private data. Every `/api/*` request runs this Worker first (see wrangler.jsonc) and, except
 * for the health check and the auth handshake, requires an owner session.
 */
import { handleAuth, requireAuth } from './auth';
import { type Env, HttpError, errorResponse, json } from './http';
import { handleIntegrations } from './integrations';
import { collect, handleRoblox, housekeeping } from './roblox';
import { handleSync } from './sync';

export type { Env };

/** CSRF defence for state-changing requests: same-origin check + custom header (cookies are also SameSite=Strict). */
function checkCsrf(request: Request, env: Env): void {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  if (request.headers.get('x-zona-request') !== '1') throw new HttpError(403, 'csrf_header_missing');
  const origin = request.headers.get('origin');
  if (origin) {
    const expected = env.APP_ORIGIN ?? new URL(request.url).origin;
    if (origin !== expected && origin !== new URL(request.url).origin) throw new HttpError(403, 'cross_origin_rejected');
  }
}

export async function handleApi(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'OPTIONS') {
    // No CORS: the API is same-origin only. Pre-flights are refused.
    return new Response(null, { status: 403 });
  }

  if (path === '/api/health') {
    return json({ ok: true, service: 'zona', time: Date.now() });
  }

  checkCsrf(request, env);

  if (path.startsWith('/api/auth/')) return handleAuth(env, request, path);

  // Everything below is private.
  await requireAuth(env, request);

  if (path.startsWith('/api/sync/')) return handleSync(env, request, path);
  if (path.startsWith('/api/roblox/')) return handleRoblox(env, request, path);
  if (path === '/api/integrations' || path.startsWith('/api/github/') || path.startsWith('/api/prices/')) {
    return handleIntegrations(env, request, path);
  }
  throw new HttpError(404, 'not_found');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env);
      } catch (err) {
        return errorResponse(err);
      }
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        try {
          await collect(env);
          if (new Date(controller.scheduledTime).getUTCMinutes() < 5) await housekeeping(env);
        } catch (err) {
          console.error('cron_failed', err instanceof Error ? err.name : 'unknown');
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

/** Same-origin JSON API client with CSRF header, timeouts and typed errors. */

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}
export class AuthRequiredError extends ApiError {
  constructor() {
    super(401, 'unauthenticated', 'Sign in required');
  }
}
export class NetworkError extends Error {}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'manual',
      headers: { accept: 'application/json', 'x-zona-request': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw new NetworkError('Network unavailable');
  } finally {
    clearTimeout(timer);
  }
  if (res.type === 'opaqueredirect' || res.status === 401) throw new AuthRequiredError();
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    // Static hosting without the Worker (e.g. `vite preview`) answers API paths with HTML.
    throw new ApiError(res.status === 200 ? 404 : res.status, 'no_backend', 'Backend not available');
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message);
  return data;
}

export const api = {
  get: <T>(path: string, timeoutMs?: number) => request<T>('GET', path, undefined, timeoutMs),
  post: <T>(path: string, body: unknown = {}, timeoutMs?: number) => request<T>('POST', path, body, timeoutMs),
};

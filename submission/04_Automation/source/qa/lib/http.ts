// Minimal HTTP client for black-box API tests. Retries 429 (global throttle) so that
// throttling never masks a functional result; it is tested separately.
import { logStep, logWarn } from './log.ts';

export const API = process.env.QA_API_URL ?? 'http://localhost:3001/api/v1';
export const ROOT = API.replace(/\/api\/v1$/, '');

export const CREDS = {
  viewer: { email: 'viewer@finpilot.test', password: 'Viewer#2026' },
  admin: { email: 'admin@finpilot.test', password: 'Admin#2026' },
} as const;

export interface Res<T = any> { status: number; body: T; headers: Headers }

export async function call<T = any>(
  path: string,
  init: RequestInit & { token?: string; json?: unknown } = {},
  retry429 = true,
): Promise<Res<T>> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  let body = init.body;
  if (init.json !== undefined) { headers.set('content-type', 'application/json'); body = JSON.stringify(init.json); }
  const url = path.startsWith('http') ? path : `${API}${path}`;
  const method = init.method ?? 'GET';
  for (let attempt = 0; attempt < 6; attempt++) {
    logStep(`${method} ${path}${attempt ? ` (retry ${attempt})` : ''}`);
    const r = await fetch(url, { ...init, headers, body });
    if (r.status === 429 && retry429) {
      const wait = Number(r.headers.get('retry-after') ?? r.headers.get('x-ratelimit-reset-global') ?? 30);
      logWarn(`${method} ${path} throttled (429) - waiting ${wait + 1}s before retrying`);
      await new Promise((ok) => setTimeout(ok, (wait + 1) * 1000));
      continue;
    }
    const text = await r.text();
    let parsed: any = text;
    try { parsed = JSON.parse(text); } catch { /* non-JSON body */ }
    if (r.status >= 500) logWarn(`${method} ${path} -> ${r.status}`);
    return { status: r.status, body: parsed, headers: r.headers };
  }
  throw new Error(`still throttled: ${path}`);
}

const cache: Record<string, string> = {};
export async function login(role: keyof typeof CREDS): Promise<string> {
  if (cache[role]) {
    logStep(`login: reusing cached ${role} token`);
    return cache[role];
  }
  logStep(`login: authenticating as ${role}`);
  const r = await call('/auth/login', { method: 'POST', json: CREDS[role] });
  if (r.status !== 200) throw new Error(`login ${role} failed: ${r.status}`);
  return (cache[role] = r.body.accessToken);
}

export function csvFile(name: string, content: string): FormData {
  const fd = new FormData();
  fd.append('file', new Blob([content], { type: 'text/csv' }), name);
  return fd;
}

export const HEADER = 'transaction_id,account_id,instrument_id,transaction_type,trade_date,quantity,price,amount,status';
export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

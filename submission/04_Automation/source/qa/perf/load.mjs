// FinPilot load probe. Usage: node perf/load.mjs <scenario> [durationSec] [rps]
//   steady : constant-rate mix of read endpoints (stays under the 100 req/min throttle unless rps raised)
//   burst  : N concurrent requests at once, records status mix and recovery after the throttle window
// Writes raw per-request samples + summary JSON to reports/perf-<scenario>-<ts>.json
import fs from 'node:fs';
const API = process.env.QA_API_URL ?? 'http://127.0.0.1:3001/api/v1';   // IPv4: one throttle bucket per route
const [scenario = 'steady', dur = '60', rps = '1.5'] = process.argv.slice(2);
fs.mkdirSync('reports/logs', { recursive: true });
const log = (msg) => {
  console.log(`[load +${process.uptime().toFixed(1)}s] ${msg}`);
  fs.appendFileSync('reports/logs/perf.log', `${new Date().toISOString()} [${scenario}] ${msg}\n`);
};
log(`scenario=${scenario} duration=${dur}s target=${rps} rps against ${API}`);
const login = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'viewer@finpilot.test', password: 'Viewer#2026' }) }).then((r) => r.json());
log('logged in, warming up the request mix');
const H = { Authorization: `Bearer ${login.accessToken}` };
const ids = Array.from({ length: 120 }, (_, i) => `C${String(i + 1).padStart(4, '0')}`);
const mix = [
  () => `/customers?page=${1 + Math.floor(Math.random() * 6)}`,
  () => `/customers/${ids[Math.floor(Math.random() * 120)]}/portfolio`,
  () => `/customers/${ids[Math.floor(Math.random() * 120)]}/goals`,
  () => `/customers/${ids[Math.floor(Math.random() * 120)]}/transactions?page=1&limit=50`,
  () => `/customers?search=Mumbai`,
];
const samples = [];
async function one(path) {
  const t0 = performance.now();
  try { const r = await fetch(API + path, { headers: H }); await r.arrayBuffer();
    samples.push({ t: Date.now(), path: path.split('?')[0].replace(/C\d{4}/, ':id'), status: r.status, ms: performance.now() - t0 }); }
  catch (e) { samples.push({ t: Date.now(), path, status: 0, ms: performance.now() - t0, err: String(e) }); }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : null; };
if (scenario === 'steady') {
  log(`steady: sending one request every ${(1000 / Number(rps)).toFixed(0)}ms for ${dur}s`);
  const end = Date.now() + Number(dur) * 1000; const gap = 1000 / Number(rps); const inflight = [];
  while (Date.now() < end) { inflight.push(one(mix[Math.floor(Math.random() * mix.length)]())); await new Promise((r) => setTimeout(r, gap)); }
  await Promise.all(inflight);
  log(`steady: done, ${samples.length} requests sent`);
} else if (scenario === 'ramp') {
  // closed-loop virtual users, stages of `dur` seconds each: 5 -> 10 -> 20 VUs (P2)
  for (const vus of [5, 10, 20]) {
    log(`ramp: stage vu${vus} - ${vus} virtual users for ${dur}s`);
    const end = Date.now() + Number(dur) * 1000; const stage = `vu${vus}`;
    await Promise.all(Array.from({ length: vus }, async () => {
      while (Date.now() < end) { const n = samples.length; await one(mix[Math.floor(Math.random() * mix.length)]()); samples[n] && (samples[samples.length - 1].stage = stage); }
    }));
    log(`ramp: stage vu${vus} done, ${samples.length} requests sent so far`);
  }
} else if (scenario === 'burst') {
  const n = Number(dur);
  log(`burst: firing ${n} requests at once`);
  await Promise.all(Array.from({ length: n }, (_, i) => one(mix[i % mix.length]())));
  log('burst: fired, polling for recovery after the throttle window');
  const rec = []; // recovery: poll until a 200 comes back after the window resets
  const t0 = Date.now();
  while (Date.now() - t0 < 75_000) { const r = await fetch(`${API}/customers?limit=1`, { headers: H }); rec.push({ dt: Date.now() - t0, s: r.status }); if (r.status === 200) break; await new Promise((ok) => setTimeout(ok, 2000)); }
  samples.push({ recovery: rec });
}
const ok = samples.filter((s) => s.status === 200);
const byPath = {};
for (const s of samples.filter((x) => x.path)) (byPath[s.path] ??= []).push(s);
const summary = {
  scenario, durationSec: dur, targetRps: rps, at: new Date().toISOString(), total: samples.filter((s) => s.path).length,
  statusCounts: samples.filter((s) => s.path).reduce((m, s) => ((m[s.status] = (m[s.status] ?? 0) + 1), m), {}),
  latencyMs200: { p50: q(ok.map((s) => s.ms), 0.5), p95: q(ok.map((s) => s.ms), 0.95), p99: q(ok.map((s) => s.ms), 0.99), max: q(ok.map((s) => s.ms), 1) },
  perEndpoint: Object.fromEntries(Object.entries(byPath).map(([k, v]) => [k, { n: v.length, p95: q(v.filter((s) => s.status === 200).map((s) => s.ms), 0.95), non200: v.filter((s) => s.status !== 200).length }])),
  recovery: samples.find((s) => s.recovery)?.recovery,
  stages: Object.fromEntries(['vu5', 'vu10', 'vu20'].map((st) => { const v = samples.filter((s) => s.stage === st); const o = v.filter((s) => s.status === 200);
    return [st, { n: v.length, ok: o.length, r429: v.filter((s) => s.status === 429).length, r5xx: v.filter((s) => s.status >= 500).length, p50: q(o.map((s) => s.ms), 0.5), p95: q(o.map((s) => s.ms), 0.95), p99: q(o.map((s) => s.ms), 0.99) }]; }).filter(([, v]) => v.n)),
};
log('writing summary + raw samples to disk');
fs.mkdirSync('reports', { recursive: true });
const f = `reports/perf-${scenario}-${Date.now()}.json`;
fs.writeFileSync(f, JSON.stringify({ summary, samples }, null, 1));
console.log(JSON.stringify(summary, null, 1)); console.log('raw:', f);

// Client for the Rased agent server (ES-rased backend). Opt-in.
//
// Locally the agent is reached at ./api/ on the page's own origin (scripts/serve.py --api
// proxies it). On GitHub Pages it is the hosted agent named in CONFIG.AGENT_API, the only other
// host the page's CSP allows; with it empty, nothing is probed and the page stays on-device.
// The on-device analysis never depends on it.
//
// What is sent: the observation bundle (photo statistics, the box, and the depth result in
// relative units and pixels; no centimetres, no image), plus, only if the user ticks it, a
// 768 px copy with faces and plates blurred. The access code is kept for this tab only
// (sessionStorage), sent as a header to the agent, and cleared by «تسجيل خروج» or a 401.
// When the server's model is external (Gemini), the page asks first and sends the answer as
// consent.external_llm; the server enforces it and keeps everything local without a yes.

import { CONFIG } from './config.js';
import { scanBlock } from './plausibility.js';
import { isPending } from './suggestion.js';

const QS = new URLSearchParams(location.search);
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
// On the presenter's machine and through a tunnel the agent is same-origin (serve.py --api);
// on GitHub Pages it is the hosted agent in CONFIG.AGENT_API (allowed by the page's CSP).
const LOCAL = LOCAL_HOSTS.includes(location.hostname) || location.hostname.endsWith('.trycloudflare.com');
const API = !LOCAL && CONFIG.AGENT_API ? new URL(CONFIG.AGENT_API) : new URL('../api/', import.meta.url);

// The access code: asked only when an agent feature needs it and kept for this browser tab only
// (sessionStorage: it goes when the tab is closed; THREAT_MODEL F7, security audit 2026-12-03), never
// in localStorage, the address or a log; removed by «تسجيل خروج», «احذف بياناتي» or a 401.
// Storage can be unavailable (private mode): then memory only. A copy an older version left in
// localStorage is removed when the page loads.
const CODE_KEY = 'rased.agentCode';
try { localStorage.removeItem(CODE_KEY); } catch { /* storage unavailable */ }
const store = {
  get() { try { return sessionStorage.getItem(CODE_KEY); } catch { return null; } },
  set(v) { try { if (v) sessionStorage.setItem(CODE_KEY, v); else sessionStorage.removeItem(CODE_KEY); } catch { /* memory only */ } },
};
const valid = (c) => (typeof c === 'string' && c.trim().length >= 8 && c.trim().length <= 200 && !/\s/.test(c.trim()) ? c.trim() : null);
let code = valid(store.get());
const codeListeners = new Set();
export function setCode(c) {
  code = valid(c);
  store.set(code);
  for (const fn of codeListeners) { try { fn(!!code); } catch { /* ignore */ } }
}
export function hasCode() { return !!code; }
export function clearCode() { setCode(null); }
/** Subscribe to "a code is saved / not saved"; returns an unsubscribe function. */
export function onCodeChange(fn) { codeListeners.add(fn); return () => codeListeners.delete(fn); }

/** Codes are never taken from the address: an old «#code=…» link is removed unused. */
export function dropCodeFromAddress() {
  if (!/(?:^|[#&])code=/.test(location.hash)) return false;
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}

/** Only where a backend can exist: local, a quick tunnel, the hosted agent, or ?agent=1. */
function mayProbe() {
  if (QS.get('agent') === '0' || QS.has('demo')) return false;
  return QS.get('agent') === '1' || LOCAL || !!CONFIG.AGENT_API;
}

let healthPromise = null;
/** Resolves to the server's health object, or null when there is no agent server. */
export function agentHealth() {
  if (!healthPromise) {
    healthPromise = !mayProbe() ? Promise.resolve(null)
      : fetch(new URL('health', API), { cache: 'no-store', credentials: 'omit' })
        .then((r) => (r.ok ? r.json() : null)).then((h) => (h?.ok ? h : null)).catch(() => null);
  }
  return healthPromise;
}

export class AgentError extends Error {
  constructor(status, body) { super(body?.error || `http_${status}`); this.status = status; this.body = body || {}; }
  get messageAr() { return this.body.message_ar || 'تعذّر الاتصال بخادم الوكيل. النتيجة على جهازك باقية كما هي.'; }
}

async function post(path, body, extraHeaders = {}) {
  const res = await fetch(new URL(path, API), {
    method: 'POST', credentials: 'omit', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(code ? { 'X-Rased-Code': code } : {}), ...extraHeaders },
    body: JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw new AgentError(res.status, data);
  return data;
}

async function get(path) {
  const res = await fetch(new URL(path, API), { credentials: 'omit', cache: 'no-store', headers: code ? { 'X-Rased-Code': code } : {} });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw new AgentError(res.status, data);
  return data;
}

export const analyzeWithAgent = (bundle) => post('agent/analyze', bundle, QS.get('scenario') ? { 'X-Rased-Scenario': QS.get('scenario') } : {});
export const sendReport = (report) => post('reports', report);
export const fetchCases = () => get('cases');
export const sendCloseout = (c) => post('closeout', c);
/** The repair-verification loop: a case record with its audit chain (the server re-hashes the chain). */
export const sendCase = (record, chain) => post('repair-cases', { record, chain });
export const fetchRepairCases = () => get('repair-cases');

const round = (v, d = 4) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

/**
 * The observation bundle (schema rased.observation/1) from the page state after the
 * on-device analysis. Relative units and pixels only.
 */
export function buildBundle(s, { waterSuspect = false, image = null, consentExternal = false, twin = null } = {}) {
  const r = s.result, q = s.quality;
  const exposure = q.checks.find((c) => c.id === 'exposure');
  const p = s.photo;
  const cx = r.box.x + r.box.w / 2, cy = r.box.y + r.box.h / 2;
  const b = {
    schema: 'rased.observation/1',
    // public_sample: a published CPRID frame. Local demo photos (demo_local/) are demo data but
    // not public, so the server never passes their results to an external model.
    photo: { w: p.width, h: p.height, sha256: s.sha256 || null, source: s.demo ? 'demo' : s.sensor ? 'camera' : 'file', demo: !!s.demo, public_sample: s.demo?.kind === 'cprid' },
    quality: { mean: round(q.mean, 2), clip_share: round(exposure?.value ?? 0, 4), sharpness: round(q.sharpness, 2) },
    sensor: s.sensor ? { pitch_deg: round(s.sensor.pitchDeg, 2) } : null,
    // an unconfirmed detector suggestion is never sent as a detection (js/suggestion.js)
    detection: s.box && !isPending(s) ? { box: [s.box.x, s.box.y, s.box.w, s.box.h].map((v) => round(v, 1)), source: s.boxSource || 'user', score: round(s.boxScore ?? null, 3) } : null,
    // No depth model on the device (licence fix F1): the depth block is null, and the server's measuring tools
    // return an unmeasured region or refuse (no_depth_run).
    depth: r.noDepth ? null : {
      weak_signal: !!r.weakSignal, snr: round(Math.min(r.snr, 1e6), 3), view_angle_deg: round(r.viewAngleDeg, 2),
      rel_p95: round(r.relStats.p95, 6), rel_mean: round(Math.min(r.relStats.mean, r.relStats.p95), 6), rel_sum: round(r.relStats.sum, 3),
      mask_px: r.maskCount, rect_length_px: round(r.rectPx.length, 2), rect_width_px: round(Math.min(r.rectPx.width, r.rectPx.length), 2),
      axis: r.axis.map((v) => round(v, 6)), plane_inliers: r.plane.inliers, plane_total: r.plane.total,
      backend: '', flags: (r.flags || []).slice(0, 20),
      // Bird's-eye factors of the winning candidate (js/rectify.js), units of camera height.
      ground: s.recalc?.ground ? {
        theta_deg: s.recalc.ground.thetaDeg.map((v) => round(v, 3)), ray_cos: round(s.recalc.ground.rayCos, 6),
        length: s.recalc.ground.length.map((v) => round(v, 6)), width: s.recalc.ground.width.map((v) => round(v, 6)),
        area: s.recalc.ground.area.map((v) => round(v, 8)), rel_area: s.recalc.ground.relArea.map((v) => round(v, 10)),
      } : null,
    },
    // Recalculation outcome: the depth statistics above are the winner's; a hidden floor makes
    // the depth a lower bound (the server checks the view is shallow before accepting it).
    recalc: s.recalc?.on ? { strategy: s.recalc.winner, lower_bound: !!s.recalc.lowerBound } : null,
    camera: { focal_px: round(s.scale.focalPx, 2), offset_px: [round(cx - p.width / 2, 2), round(cy - p.height / 2, 2)] },
    water_suspect: !!waterSuspect,
    // Inspector-confirmed classes (js/surface.js); the server applies the same rules.
    surface: { void: !!s.surface?.void, in_patch: !!s.surface?.inPatch },
    consent: { external_llm: consentExternal === true },
    // An imported 3D scan's measured numbers (js/plausibility.js scanBlock), or null for a photo only. The agent's two
    // measuring tools (estimate_depth, measure_geometry) run only when this is present.
    scan: scanBlock(s.scanMeasure),
  };
  if (image) b.image = image;
  // Digital twin link (js/twin.js twinLinkFor): an asset id or a public post's neighbourhood;
  // the GPS position itself is never sent.
  if (twin) b.twin = twin;
  return b;
}

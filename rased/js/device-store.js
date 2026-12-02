// Reports saved on this device (the inspector's own history), and the close-out log.
// Small JSON in localStorage; every access is guarded because storage can be unavailable
// (private mode, blocked site data). Nothing here is sent anywhere by itself: sending goes
// through the outbox (js/outbox.js).

import { PRELIM_SEVERITY_AR } from './plausibility.js';

const KEYS = { reports: 'rased.reports.v1', closeouts: 'rased.closeouts.v1' };

// A report saved before 2026-12-02 kept the photo's severity in `severity`. Only the inspector's choice counts now
// (js/plausibility.js countedSeverity): the photo value moves to `photo_severity`, labelled a first estimate.
function normalize(r) {
  if (!r || typeof r !== 'object' || 'inspector_severity' in r) return r;
  return { ...r, severity: null, inspector_severity: null,
    photo_severity: r.severity ? { top: r.severity, band: null, reason: null, label_ar: PRELIM_SEVERITY_AR } : null };
}

function read(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(-300))); return true; } catch { return false; }
}

export const myReports = () => read(KEYS.reports).map(normalize);
export function saveMyReport(r) { const a = myReports().filter((x) => x.id !== r.id); a.push(r); return write(KEYS.reports, a); }
export function patchMyReport(id, patch) { write(KEYS.reports, myReports().map((x) => (x.id === id ? { ...x, ...patch } : x))); }

// Report-card thumbnails (JPEG data URLs, ~60 KB each) for the link on the SAHOOD risk map;
// only the last few are kept so the page's storage quota is never at risk.
const CARDS = 'rased.cards.v1', MAX_CARDS = 8;
export function saveCard(id, dataUrl) {
  try {
    const m = JSON.parse(localStorage.getItem(CARDS) || '{}');
    m[id] = { t: Date.now(), u: dataUrl };
    const keep = Object.entries(m).sort((a, b) => b[1].t - a[1].t).slice(0, MAX_CARDS);
    localStorage.setItem(CARDS, JSON.stringify(Object.fromEntries(keep)));
    return true;
  } catch { return false; }
}
export function getCard(id) {
  try { return JSON.parse(localStorage.getItem(CARDS) || '{}')[id]?.u || null; } catch { return null; }
}

export const closeoutLog = () => read(KEYS.closeouts);
export function logCloseout(c) { const a = closeoutLog(); a.push(c); return write(KEYS.closeouts, a); }

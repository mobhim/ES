// Queued sending: reports and close-outs wait in IndexedDB until the device is online and the
// Rased server is reachable with an access code. Nothing is sent without the server (on GitHub
// Pages there is none, so items simply stay on the device).
import * as agentApi from './agent-client.js';
import { patchMyReport } from './device-store.js';
import { savedReportIds, staleOutboxKeys } from './device-privacy.js';

const DB = 'rased', STORE = 'outbox';

function db() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) { reject(new Error('no_indexeddb')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'key' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  });
}

/** kind: 'report' | 'closeout'. Re-queuing the same key replaces the earlier item. */
export async function enqueue(kind, key, body) {
  await tx('readwrite', (s) => s.put({ key: `${kind}:${key}`, kind, body, queued_at: new Date().toISOString(), tries: 0 }));
  return pending();
}

export async function pending() {
  try { return await tx('readonly', (s) => s.getAll()); } catch { return []; }
}

/** «احذف بياناتي» empties the queue (keys = null); the retention purge removes the given keys. */
export async function forget(keys = null) {
  try {
    if (keys === null) await tx('readwrite', (s) => s.clear());
    else for (const k of keys) await tx('readwrite', (s) => s.delete(k));
  } catch { /* no IndexedDB: nothing is queued */ }
}

/** Remove queued items whose report is no longer on this device or that are older than the retention limit. */
export async function prune() {
  let ids;
  try { ids = savedReportIds(localStorage); } catch { return 0; }
  const stale = staleOutboxKeys(await pending(), ids);
  if (stale.length) await forget(stale);
  return stale.length;
}

const SEND = { report: agentApi.sendReport, closeout: agentApi.sendCloseout };

/**
 * Try to send everything. Returns {sent, kept, dropped, reason}. Items the server refuses for
 * good (4xx other than 401/408/429) are dropped from the queue but stay saved on the device.
 */
export async function flush() {
  await prune(); // a deleted or expired case is never sent
  const items = await pending();
  const res = { sent: 0, kept: items.length, dropped: [], reason: null };
  if (!items.length) return res;
  if (!navigator.onLine) { res.reason = 'offline'; return res; }
  if (!(await agentApi.agentHealth())) { res.reason = 'no_server'; return res; }
  if (!agentApi.hasCode()) { res.reason = 'no_code'; return res; }
  for (const it of items) {
    try {
      await SEND[it.kind](it.body);
      await tx('readwrite', (s) => s.delete(it.key));
      if (it.kind === 'report') patchMyReport(it.body.id, { sent: true });
      res.sent++;
    } catch (e) {
      if (e instanceof agentApi.AgentError && ![401, 408, 429].includes(e.status) && e.status < 500) {
        await tx('readwrite', (s) => s.delete(it.key));
        res.dropped.push({ key: it.key, status: e.status, message_ar: e.messageAr });
      } else {
        res.reason = e instanceof agentApi.AgentError ? e.body.error || `http_${e.status}` : 'network';
        if (e.status === 401) agentApi.setCode(null);
        break;
      }
    }
  }
  res.kept = (await pending()).length;
  return res;
}

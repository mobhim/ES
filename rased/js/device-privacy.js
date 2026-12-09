// Minimum privacy before any field day (audit F-21): what Rased keeps, where, for how long, and a button that deletes it.
// Everything a case holds (photo-derived numbers, the location the inspector confirmed, the names typed, the audit chain)
// stays in this browser's storage on this device. Nothing is sent to a server unless the inspector sends it, and the
// server refuses real cases while ALLOW_REAL_DATA is off. Pure functions take the storage objects as arguments so the
// tests can run them on a stand-in.

/** Local retention: cases older than this are deleted from the device when Rased opens. A policy setting for the
 *  Amanah's data-protection officer to approve, not a legal figure. */
export const RETENTION_DAYS = 90;

/** Every key Rased writes on the device. */
export const DATA_KEYS = ['rased.reports.v1', 'rased.closeouts.v1', 'rased.cards.v1', 'rased.caserecords.v1', 'rased.audit.v1',
  'rased.inspector.v1', 'rased.twin.repairs.v1', 'rased.agentCode', 'rased.iosHintDismissed'];
// 'rased.agentCode' is in both lists: it now lives in this tab's sessionStorage, and an older version kept it in localStorage
export const SESSION_KEYS = ['sahood.dispatch.v1', 'rased.agentCode'];

const readJ = (s, k, fb) => { try { const v = JSON.parse(s.getItem(k) || ''); return v ?? fb; } catch { return fb; } };
const writeJ = (s, k, v) => { try { s.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

/**
 * Delete every case older than `days` (by its creation time) with everything linked to it: the saved report, its card
 * thumbnail, its case record, its audit chain and its close-out entries. Returns how many cases were deleted.
 */
export function purgeOld(store, now = Date.now(), days = RETENTION_DAYS) {
  const cut = now - days * 86400000;
  const old = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) && t < cut; };
  const gone = new Set();
  const reps = readJ(store, 'rased.reports.v1', null);
  if (Array.isArray(reps)) {
    const keep = reps.filter((r) => { if (old(r.created_at)) { gone.add(r.id); return false; } return true; });
    if (keep.length !== reps.length) writeJ(store, 'rased.reports.v1', keep);
  }
  // a key is rewritten only when something in it is deleted: a fresh device gets no new keys
  const prune = (key, drop) => {
    const m = readJ(store, key, null);
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    let n = 0;
    for (const [id, v] of Object.entries(m)) if (drop(id, v)) { delete m[id]; n++; }
    if (n) writeJ(store, key, m);
  };
  prune('rased.caserecords.v1', (id, c) => { const d = gone.has(id) || old(c?.created_at); if (d) gone.add(id); return d; });
  prune('rased.audit.v1', (id, ch) => { const d = gone.has(id) || (Array.isArray(ch) && ch.length > 0 && old(ch[0].at)); if (d) gone.add(id); return d; });
  prune('rased.cards.v1', (id, c) => gone.has(id) || (c?.t && c.t < cut));
  const co = readJ(store, 'rased.closeouts.v1', null);
  if (Array.isArray(co)) {
    const keep = co.filter((c) => !gone.has(c.report_id) && !old(c.created_at));
    if (keep.length !== co.length) writeJ(store, 'rased.closeouts.v1', keep);
  }
  return gone.size;
}

/** Ids of the reports still saved on this device (rased.reports.v1). */
export function savedReportIds(store) {
  const reps = readJ(store, 'rased.reports.v1', []);
  return new Set(Array.isArray(reps) ? reps.map((r) => r?.id).filter(Boolean) : []);
}

/**
 * The outbox (IndexedDB «rased»/«outbox», js/outbox.js) holds a copy of each report waiting to be sent. An item goes
 * when its report is no longer saved on this device (deleted, or purged by the retention limit) or when it has waited
 * longer than the retention limit itself: a deleted case must never be sent later. Returns the keys to delete.
 */
export function staleOutboxKeys(items, liveIds, now = Date.now(), days = RETENTION_DAYS) {
  const cut = now - days * 86400000;
  return (items || []).filter((it) => {
    const id = it?.kind === 'closeout' ? it?.body?.report_id : it?.body?.id;
    const t = Date.parse(it?.queued_at || '');
    return !liveIds.has(id) || !Number.isFinite(t) || t < cut;
  }).map((it) => it.key);
}

/** «احذف بياناتي من هذا الجهاز»: every key Rased writes, in local and session storage. Returns the keys removed.
 *  The caller also empties the outbox (js/outbox.js forget) and drops the access code held in memory. */
export function deleteAll(store, session) {
  const out = [];
  for (const k of DATA_KEYS) { try { if (store.getItem(k) != null) { store.removeItem(k); out.push(k); } } catch { /* storage unavailable */ } }
  for (const k of SESSION_KEYS) { try { if (session && session.getItem(k) != null) { session.removeItem(k); out.push(k); } } catch { /* storage unavailable */ } }
  return out;
}

/**
 * Did the photo file carry EXIF, and GPS inside it? Reads the JPEG APP1 «Exif» segment and its IFD0 for the GPS pointer
 * (tag 0x8825). Only to tell the inspector what was removed: Rased never reads or keeps these values, because the photo
 * is redrawn as pixels only (js/capture.js). PNG/WebP: reported as no EXIF read.
 */
export function exifInfo(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head || []);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return { exif: false, gps: false };
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1], len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xda || len < 2) break;
    if (marker === 0xe1 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66) {
      const t = i + 10, le = b[t] === 0x49;
      const u16 = (o) => (le ? b[t + o] | (b[t + o + 1] << 8) : (b[t + o] << 8) | b[t + o + 1]);
      const u32 = (o) => (le ? (b[t + o] | (b[t + o + 1] << 8) | (b[t + o + 2] << 16)) + b[t + o + 3] * 16777216
        : b[t + o] * 16777216 + ((b[t + o + 1] << 16) | (b[t + o + 2] << 8) | b[t + o + 3]));
      let gps = false;
      const ifd = u32(4), n = t + ifd + 2 <= b.length ? u16(ifd) : 0;
      for (let k = 0; k < n && t + ifd + 2 + k * 12 + 2 <= b.length; k++) if (u16(ifd + 2 + k * 12) === 0x8825) gps = true;
      return { exif: true, gps };
    }
    i += 2 + len;
  }
  return { exif: false, gps: false };
}

export const NOTICE_AR = {
  title: 'الخصوصية في راصد',
  items: [
    'ما يُجمع: صورة الحفرة، والموقع الذي تؤكده أنت بزر «موقعي»، والأسماء التي تكتبها (اسم المفتّش، المقاول، أمر العمل).',
    'أين يُحفظ: في متصفح هذا الجهاز فقط. لا يُرسل شيء إلى خادم إلا إذا أرسلته أنت، والخادم يرفض الحالات الحقيقية ما دام وضع البيانات الحقيقية موقوفًا.',
    'الصورة: تُعاد رسمًا بالبكسلات فقط، فتُزال بيانات EXIF كلها (الموقع والكاميرا والوقت) قبل أي معالجة، ولا يُحفظ من الموقع إلا ما تؤكده.',
    'الطمس: تُطمس الوجوه واللوحات والنصوص تلقائيًا قدر الإمكان قبل التصدير، وتراجع الصورة وتطمس يدويًا ما فات.',
    'وكيل التحليل: يستلم أرقامًا من الصورة لا الصورة ولا إحداثياتك؛ وإن أضفت موقعك لهذه الصورة يستلم معرّف مقطع الطريق الأقرب إليه (فيعرف الشارع والحي). والنموذج الخارجي لا يُستعمل إلا مع صور منشورة وبموافقتك.',
    'الخريطة: حين تفتح خريطة راصد أو خريطة المخاطر تُطلب صورها من OpenStreetMap وEsri وبوابة الأحساء الجغرافية، والعرض يتمركز حول بلاغاتك المحفوظة، فيعرف مزوّد الصور المنطقة وعنوان IP جهازك.',
    `مدة الحفظ: تُحذف الحالات تلقائيًا من هذا الجهاز بعد ${RETENTION_DAYS} يومًا من إنشائها (إعداد سياسة يعتمده مسؤول حماية البيانات في الأمانة)، ولك حذف كل شيء الآن بالزر أدناه.`,
    'أوامر العمل من الأمانة (حين تتوفر): الإحداثيات تُخزَّن بخمس منازل عشرية وتُعرض وتُصدَّر بثلاث (نحو 100 م)، ومعرّف المقاول مستعار لا اسم.',
    'قبل أي يوم ميداني: موافقة مكتوبة من الجهة المالكة للموقع ومن كل شخص قد يظهر في الصور (docs/FIELD_VALIDATION.md).',
  ],
};

export function noticeHtml(esc = (s) => s) {
  return `<details class="rv-privacy" id="privacyNotice"><summary>${esc(NOTICE_AR.title)}</summary>
    <ul>${NOTICE_AR.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    <p><button type="button" class="btn" id="deleteMyData">احذف بياناتي من هذا الجهاز</button> <span class="muted small" role="status" id="deleteMyDataMsg"></span></p></details>`;
}

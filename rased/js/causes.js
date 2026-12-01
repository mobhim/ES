// Probable-cause card for a road segment or a neighbourhood. Rule-based and transparent; never a verdict.
// The same logic as ES-rased backend/rased/twin/causes.py (parity-tested through tests/fixtures/causes-parity.json).
//
// Two sources, kept apart in the evidence: the neighbourhood's card from the open data (data/real/causes-940.json,
// built by ES-rased scripts/forecast/build_causes.py) and the segment's own evidence from Rased reports with a real
// location (twin-engine.js rootCauses). Confidence is 'low' or 'medium' only: 'high' needs a field inspection or a
// repair record. Water is named only when the neighbourhood's 940 reports include the flooding subcategory.

export const CAUSE_AR = { excavation_reinstatement: 'إعادة السفلتة بعد حفريات الخدمات', recurrence_after_repair: 'تكرار الضرر بعد الإصلاح',
  water_drainage: 'مياه وأمطار وتصريف', heavy_traffic: 'حمل مروري ثقيل', unknown: 'غير معروف' };
export const CONF_AR = { low: 'منخفضة', medium: 'متوسطة' };
export const NEEDS = {
  excavation_reinstatement: ['موقع وتاريخ إعادة السفلتة لكل تصريح حفر', 'فحص سطح الطريق بعد الردم', 'إحداثيات البلاغات'],
  recurrence_after_repair: ['سجل الإصلاحات: أين ومتى ومن نفّذ', 'حالات راصد بصورة قبل الإصلاح وبعده في الموضع نفسه'],
  water_drainage: ['خريطة شبكة التصريف ونقاط تجمع المياه', 'مواقع البلاغات وتواريخها مقابل أيام المطر'],
  heavy_traffic: ['عدّ مروري ونسبة الشاحنات على طرق الحي'],
  unknown: ['إحداثيات البلاغات', 'سجل الصيانة', 'فحص ميداني'],
};
export const NEEDS_RECORDS = [
  { key: 'material_quality', ar: 'جودة المواد', status_ar: 'تحتاج سجلات الصيانة' },
  { key: 'contractor_performance', ar: 'أداء المقاول', status_ar: 'تحتاج سجلات الصيانة' },
];
const ORDER = ['excavation_reinstatement', 'water_drainage', 'recurrence_after_repair', 'heavy_traffic', 'unknown'];
export const DISCLAIMER_AR = 'سبب محتمل من قواعد معلنة، وليس تشخيصًا. لا يُعتمد سبب إلا بفحص ميداني أو سجل إصلاح.';
const SEGMENT_MAP = { failed_repair: ['recurrence_after_repair', 'medium'], excavation: ['excavation_reinstatement', 'low'], traffic: ['heavy_traffic', 'low'] };
const SEG_AR = 'على المقطع', HOOD_AR = 'على مستوى الحي';

/** rootCauses: twin-engine rootCauses(...) of a segment, or null for a neighbourhood-only card.
    hoodCard: one entry of causes-940.json `hoods_list`, or null when the neighbourhood is not in the 940 files. */
export function probableCause(rootCauses, hoodCard) {
  const acc = new Map();
  const add = (key, conf, ev, level, needs = null) => {
    if (!acc.has(key)) acc.set(key, { key, conf: 'low', evidence: [] });
    const c = acc.get(key);
    if (needs && needs.length) c.needs = needs;
    if (conf === 'medium') c.conf = 'medium';
    for (const e of ev) c.evidence.push({ level, level_ar: level === 'segment' ? SEG_AR : HOOD_AR, source: e.source ?? null, ar: e.ar, ...(e.ids && e.ids.length ? { ids: e.ids } : {}) });
  };
  const hoodKeys = new Set();
  for (const c of hoodCard?.causes || []) if (c.key !== 'unknown') { hoodKeys.add(c.key); add(c.key, c.conf, c.evidence, 'hood', c.needs); }
  for (const x of rootCauses || []) {
    if (SEGMENT_MAP[x.key]) add(SEGMENT_MAP[x.key][0], SEGMENT_MAP[x.key][1], x.evidence, 'segment');
    else if (x.key === 'water' || x.key === 'subsurface') {
      if (hoodKeys.has('water_drainage')) add('water_drainage', 'low', x.evidence, 'segment');
      else if (x.key === 'subsurface' && hoodKeys.has('excavation_reinstatement')) add('excavation_reinstatement', 'low', x.evidence, 'segment');
      else if (x.key === 'subsurface') add('unknown', 'low', x.evidence, 'segment');
    }
  }
  if (!acc.size) add('unknown', 'low', [{ source: 'بلاغات 940 وتصاريح الحفريات وبلاغات راصد', ar: 'لا دليل كافٍ على سبب بعينه' }], rootCauses == null ? 'hood' : 'segment');
  const causes = [...acc.values()].sort((a, b) => (a.conf !== 'medium') - (b.conf !== 'medium') || ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  for (const c of causes) { c.ar = CAUSE_AR[c.key]; c.conf_ar = CONF_AR[c.conf]; c.needs = c.needs && c.needs.length ? c.needs : NEEDS[c.key]; }
  const top = causes[0];
  return { available: true, kind: 'rule_based', probable: top.key, probable_ar: top.ar, confidence: top.conf, confidence_ar: top.conf_ar, causes,
    hood_in_open_data: hoodCard != null,
    hood: hoodCard ? { m: hoodCard.m, h: hoodCard.h, road_h1_2026: hoodCard.road_h1_2026 } : null, needs_records: NEEDS_RECORDS, disclaimer_ar: DISCLAIMER_AR };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The card as HTML: each cause with its confidence, evidence (and its level) and the data needed to confirm it. */
export function cardHtml(pc, periodAr = '') {
  return `<p class="pc-top"><b>${esc(pc.probable_ar)}</b> <span class="pc-conf c-${pc.confidence}">ثقة ${esc(pc.confidence_ar)}</span></p>
    <ol class="pc-list">${pc.causes.map((c) => `<li data-key="${c.key}"><p class="pc-h"><b>${esc(c.ar)}</b> <span class="pc-conf c-${c.conf}">ثقة ${esc(c.conf_ar)}</span></p>
      <ul class="pc-ev">${c.evidence.map((e) => `<li><span class="pc-lv">${esc(e.level_ar)}</span> ${esc(e.ar)}${e.ids ? ` <span dir="ltr">(${e.ids.map(esc).join(', ')})</span>` : ''} <span class="pc-src">— ${esc(e.source)}</span></li>`).join('')}</ul>
      <p class="pc-need"><span>يلزم للتأكيد:</span> ${c.needs.map(esc).join('، ')}.</p></li>`).join('')}</ol>
    <ul class="pc-wait">${(pc.needs_records || []).map((x) => `<li data-key="${x.key}"><b>${esc(x.ar)}</b> <span class="pc-conf c-wait">${esc(x.status_ar)}</span></li>`).join('')}</ul>
    <p class="pc-note">${esc(pc.disclaimer_ar)}${periodAr ? ` الفترة: ${esc(periodAr)}.` : ''}${pc.hood_in_open_data ? '' : ' هذا الحي غير مطابق في بلاغات 940 المفتوحة، فلا دليل على مستوى الحي.'}</p>`;
}

let docPromise = null;
/** data/real/causes-940.json, loaded once (a failed load is retried on the next call). */
export function loadCauses() {
  docPromise ||= fetch(new URL('../../data/real/causes-940.json', import.meta.url), { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(`causes ${r.status}`); return r.json(); })
    .catch((e) => { docPromise = null; throw e; });
  return docPromise;
}

/** The neighbourhood card of a twin asset (by municipality key and OSM neighbourhood name), or null. */
export function hoodCardOf(doc, muni, hood) {
  const i = doc && muni && hood ? doc.twin_hoods[`${muni}|${hood}`] : undefined;
  return i == null ? null : doc.hoods_list[i];
}

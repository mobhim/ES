// Real data only, across the SAHOOD page. Imported by rased/nav-link.js right after the page's own
// scripts. It fills each section with real open data, builds the home screen's proof, strengths and
// guide from it, and removes from the page every panel that has no real content (the platform's
// locked code still writes into some of them at load, so their markup stays in index.html and the
// nodes are removed here). Until it has run, the containers it fills stay hidden (a static rule in
// index.html: `:not(.sh-done)`), so nothing simulated is ever shown.
//
// Sources: window.MODEL.open_data (Amanah 940 reports and excavation permits, national open data
// platform), window.MODEL.network (OpenStreetMap), Rased reports with a real GPS location on this
// device. The risk map's own layers (the twin, neighbourhoods) come from js/twin-map.js.

const MD = (typeof window !== 'undefined' && window.MODEL) || {}, O = MD.open_data || null;
const $ = (s, r = document) => r.querySelector(s);
const NF = new Intl.NumberFormat('en-US');
const fmt = (v) => (v == null ? '—' : NF.format(Math.round(v)));
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SRC = 'المنصة الوطنية للبيانات المفتوحة — أمانة الأحساء';
const ODURL = 'https://open.data.gov.sa/ar/datasets?q=%D8%A3%D9%85%D8%A7%D9%86%D8%A9%20%D8%A7%D9%84%D8%A3%D8%AD%D8%B3%D8%A7%D8%A1';
const done = (el) => el && el.classList.add('sh-done');
/** Panels with no real content are deleted from the page, not hidden. */
const drop = (el) => el?.remove();
/** Arabic count noun: 1 بلاغ، 2 بلاغان، 3–10 بلاغات، 11+ بلاغًا. */
export const reportsAr = (n) => (n === 1 ? 'بلاغ' : n === 2 ? 'بلاغان' : n >= 3 && n <= 10 ? 'بلاغات' : 'بلاغًا');
const cite = `<p class="am-cite">المصدر: <a class="more" href="${ODURL}" target="_blank" rel="noopener">${SRC}</a>.</p>`;

const Q = O ? O.quarters : [], QA = O ? O.quarters_ar : [];
const LF = O ? Q.indexOf(O.last_full_quarter) : -1;              // last complete quarter (2026-q2)
const XI = O ? O.exc_quarters.indexOf(Q[LF]) : -1;
const MUNIS = O ? Object.entries(O.munis).filter(([, v]) => v.road.reduce((a, b) => a + b, 0) >= 500) : [];
const excQ = (i) => (O ? Object.values(O.munis).reduce((s, v) => s + (v.exc[i] || 0), 0) : 0);
const sum = (a) => a.reduce((s, x) => s + x, 0);

function css() {
  if ($('link[data-sh-real]')) return Promise.resolve();
  return new Promise((ok) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = new URL('../css/real-page.css', import.meta.url).href; l.dataset.shReal = '';
    l.onload = l.onerror = ok; document.head.append(l);
  });
}

/** «مصدر بيانات هذه الشاشة» chips, real sources only. */
function srcline(view, items) {
  const v = $(`#v-${view}`); if (!v || v.querySelector(':scope > .srcline')) return;
  const d = document.createElement('div'); d.className = 'srcline';
  d.innerHTML = '<span>مصدر بيانات هذه الشاشة:</span>' + items.map((t) => `<span class="s real"><i></i>${t}</span>`).join('');
  v.prepend(d);
}
const S_ROADS = 'الشبكة: OpenStreetMap', S_940 = 'البلاغات والحفريات: البيانات المفتوحة للأمانة';

function hist(values, color) {
  const m = Math.max(1, ...values);
  return `<div class="hist" style="--hc:${color}" aria-hidden="true">${values.map((x) => `<i style="height:${Math.max(3, (x / m) * 34)}px"></i>`).join('')}</div>`;
}
function fig(label, value, unit, delta, values) {
  return `<div class="fig"><dt>${label}</dt><dd><span>${value}</span><small>${unit}</small></dd>${values ? hist(values, 'var(--sh-data-actual, var(--rail))') : '<div></div>'}<div class="delta">${delta}</div></div>`;
}
const yoy = (arr, i) => { const p = pct(arr[i], arr[i - 4]); return p == null ? '' : `${p >= 0 ? 'أعلى' : 'أقل'} بـ ${Math.abs(p)}% من ${QA[i - 4]}`; };

// ---------------------------------------------------------------- home: why SAHOOD, strengths, guide
/** The three proof cards: each a real number with its source. */
export function proofCards(o) {
  const all = sum(o.reports_by_quarter), road = sum(o.road_by_quarter), e = o.excavation_vs_reports;
  return [
    { n: fmt(all), unit: 'بلاغ', t: `بلاغات 940 من البيانات المفتوحة حلّلناها، منها ${fmt(road)} للطرق والأرصفة، في 7 أرباع من يناير 2025.`, src: SRC },
    { n: `${e.ratio}×`, unit: 'بلاغات طرق', t: `في أكثر الأحياء حفريات (أعلى 20% من ${fmt(e.hoods)} حيًا) ${fmt(e.road_per_hood_top20_exc)} بلاغ طرق للحي، مقابل ${fmt(e.road_per_hood_rest)} في بقية الأحياء. ارتباط لا سببية.`, src: `${SRC}: بلاغات 940 وتصاريح الحفريات` },
    { n: '1', unit: 'صورة جوال', t: 'يقيس راصد الحفرة من صورة واحدة بنطاق صادق (أدنى–أعلى)، ويُخفي ما لا تكفي له الصورة، ويكتب وكيل Azure التقرير.', src: 'راصد الحفر في صاهود؛ حد العمق 30 سم من Iowa DOT 2212' },
  ];
}
function home() {
  const hero = $('#hero'); if (!hero || !O || $('.sh-home')) return;
  drop($('#heroN'));
  const box = document.createElement('div');
  box.className = 'sh-home';
  const cards = proofCards(O);
  box.innerHTML = `
    <section class="sec sh-why" aria-labelledby="shWhyH"><h2 id="shWhyH">لماذا صاهود؟</h2>
      <div class="sh-proof">${cards.map((c) => `<div class="sh-card"><p class="sh-num"><b>${c.n}</b><span>${c.unit}</span></p><p>${c.t}</p><p class="sh-src">المصدر: ${esc(c.src)}</p></div>`).join('')}</div></section>
    <section class="sec sh-strengths" aria-labelledby="shStrH"><h2 id="shStrH">ثلاث نقاط قوة</h2>
      <ol class="sh-list">
        <li><b>أولويات من بيانات حقيقية</b><span>الأحياء والبلديات مرتبة ببلاغات 940 الحقيقية، والطرق بأهميتها من OpenStreetMap، على خريطة واحدة.</span></li>
        <li><b>راصد: قياس من صورة ومعالجة للسبب</b><span>يقيس الحفرة من صورة جوال بنطاق صادق، ويقترح المعالجة المناسبة لسببها، ويكتب التقرير.</span></li>
        <li><b>محاسبة المقاول</b><span>يعلّم راصد الضرر «داخل ترقيع سابق»، فيُنسب إلى المقاول عبر سجل الإصلاح، ويُسجَّل إغلاقه بقياسه الفعلي.</span></li>
      </ol></section>
    <section class="sec sh-guide" aria-labelledby="shGuideH"><h2 id="shGuideH">كيف تستخدمه</h2>
      <ol class="sh-steps">
        <li><span class="sh-i">1</span><b>الأولويات</b><span>أين تتكرر بلاغات الطرق، حيًا حيًا.</span><a class="more" href="#map">خريطة المخاطر</a></li>
        <li><span class="sh-i">2</span><b>تسجيل الحالة</b><span>صوّر الحفرة بالجوال، يقيسها راصد ويكتب التقرير.</span><a class="more" href="#rased">راصد الحفر</a></li>
        <li><span class="sh-i">3</span><b>المتابعة</b><span>بطاقة التقرير، ثم إغلاق الإصلاح بقياسه الفعلي.</span><a class="more" href="#rased" data-sh-sub="closeout">الإغلاق في راصد</a></li>
      </ol></section>`;
  hero.after(box);
  box.addEventListener('click', (e) => {
    const a = e.target.closest('[data-sh-sub]');
    if (a && window.__rasedOpenSub) { e.preventDefault(); window.__rasedOpenSub(a.dataset.shSub); }
  });
}

// ---------------------------------------------------------------- overview (real figures)
function overview() {
  if (!O) return;
  const road = O.road_by_quarter, all = O.reports_by_quarter, full = road.slice(0, LF + 1);
  const excs = O.exc_quarters.map((_, i) => excQ(i));
  const pot = O.road_subtypes_2026['اصلاح الحفر و صيانة المطبات'] || 0;
  const road26 = Q.reduce((s, q, i) => s + (q.startsWith('2026') ? road[i] : 0), 0);
  $('#figs').innerHTML = [
    fig(`بلاغات الطرق والأرصفة، ${QA[LF]}`, fmt(road[LF]), 'بلاغاً', yoy(road, LF), full),
    fig(`كل بلاغات 940، ${QA[LF]}`, fmt(all[LF]), 'بلاغاً', yoy(all, LF), all.slice(0, LF + 1)),
    fig(`تصاريح الحفريات، ${QA[LF]}`, fmt(excs[XI]), 'تصريحاً', XI >= 4 ? `${pct(excs[XI], excs[XI - 4]) >= 0 ? 'أعلى' : 'أقل'} بـ ${Math.abs(pct(excs[XI], excs[XI - 4]))}% من ${QA[XI - 4]}` : '', excs),
    fig('إصلاح الحفر وصيانة المطبات، 2026', fmt(pot), 'بلاغاً', `من ${fmt(road26)} بلاغ طرق في 2026 (الربع الثالث ناقص)`, null),
  ].join('');
  done($('#figs'));
  const m = Math.max(...road);
  const arc = $('#arc1');
  arc.innerHTML = `<div class="sh-qchart" role="img" aria-label="بلاغات الطرق والأرصفة حسب الربع">${road.map((n, i) =>
    `<div class="sh-q${i === LF ? ' on' : ''}${Q[i] === O.partial ? ' partial' : ''}"><b>${fmt(n)}</b><i style="--h:${Math.max(4, (n / m) * 100)}%"></i><span>${QA[i].replace(' (ناقص)', '')}</span></div>`).join('')}</div>
    <div class="sh-sr"><table><caption>بلاغات الطرق والأرصفة حسب الربع</caption><tbody>${road.map((n, i) => `<tr><th scope="row">${QA[i]}</th><td>${fmt(n)}</td></tr>`).join('')}</tbody></table></div>`;
  done(arc);
  const leg = arc.parentElement.querySelector('.legend');
  if (leg) leg.innerHTML = '<span><i class="sh-k"></i>ربع مكتمل</span><span><i class="sh-k on"></i>آخر ربع مكتمل</span><span><i class="sh-k partial"></i>منشور ناقصًا</span>';
  $('#topAlerts').innerHTML = O.hoods_rising.slice(0, 5).map((h) => `<li><span class="t">${esc(h.h)}</span><span class="m">${esc(h.m)} · متوسط أرباعه السابقة ${fmt(h.mean)}</span><span class="v">${fmt(h.last)}<small>بلاغ طرق في ${QA[LF]}</small></span></li>`).join('');
  done($('#topAlerts'));
  const mx = Math.max(...MUNIS.map(([, v]) => sum(v.road)));
  $('#topDist').innerHTML = MUNIS.map(([n, v]) => `<div class="fb sh-fb" style="--w:${(sum(v.road) / mx) * 100}%;--c:var(--sh-data-actual, var(--rail))"><span>${esc(n)} <span class="sh-dim">${fmt(sum(v.exc))} تصريح حفر</span></span><i></i><b>${fmt(sum(v.road))}</b></div>`).join('');
  done($('#topDist'));
  drop($('#pciSec')); // pavement condition: no real data
  srcline('overview', [S_ROADS, S_940]);
}

// ---------------------------------------------------------------- risk map: the platform's simulated layers removed
function purgeMap() {
  const LMap = typeof LM !== 'undefined' ? LM : null; // eslint-disable-line no-undef
  if (LMap && window.L) {
    const kill = [];
    LMap.eachLayer((l) => {
      if (l instanceof L.Polyline && !String(l.options.pane || '').startsWith('twin')) kill.push(l); // simulated risk lines
      if (l instanceof L.Canvas && !String(l.options.pane || '').startsWith('twin')) kill.push(l);
    });
    kill.forEach((l) => LMap.removeLayer(l));
    try { if (typeof LLow !== 'undefined' && LLow) { LLow.clearLayers(); LMap.removeLayer(LLow); LLow = null; } } catch { /* not defined */ } // eslint-disable-line no-undef, no-global-assign
    try { if (typeof LG !== 'undefined' && LG) LG.clearLayers(); } catch { /* not defined */ } // eslint-disable-line no-undef
  }
  drop($('#mapChips'));
  drop($('.am-real'));
  const leg = $('#mapNote')?.parentElement;
  if (leg) { [...leg.children].forEach((c) => { if (c.id !== 'mapNote') c.remove(); }); }
  if ($('#mapNote')) $('#mapNote').textContent = 'خطوط الطرق وحدود الأحياء من OpenStreetMap، وبلاغات 940 من البيانات المفتوحة للأمانة على مستوى الحي. مفتاح الألوان في لوحة «التوأم الرقمي» على الخريطة.';
}

let dpMuni = 'الهفوف';
function dp() {
  const box = $('#dp'); if (!box || !O) return;
  const v = O.munis[dpMuni]; if (!v) return;
  const api = window.__twinMap, layer = api?.layer?.();
  const hoods = api ? api.hoodsOf(dpMuni) : [];
  const unm = layer ? layer.unmatched.filter((h) => h.muni === dpMuni) : [];
  const road = v.road, mx = Math.max(1, ...road);
  const m = O.hood_match;
  box.innerHTML = `<div class="head-row"><h3>${esc(dpMuni)}</h3><span class="sev s-low">بيانات مفتوحة</span></div>
    <div class="sh-munis" role="group" aria-label="البلدية">${MUNIS.map(([n]) => `<button type="button" class="chip" aria-pressed="${n === dpMuni}" data-muni="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    <div class="kv"><div><b>${fmt(road[LF])}</b>بلاغ طرق، ${QA[LF]}</div><div><b>${fmt(v.exc[XI])}</b>تصريح حفر في الربع</div><div><b>${fmt(sum(v.exc_km))}</b>كم حفر منذ 2025</div></div>
    <div class="sh-mini" role="img" aria-label="بلاغات الطرق في ${esc(dpMuni)} حسب الربع">${road.map((n, i) => `<div class="sh-q${i === LF ? ' on' : ''}${Q[i] === O.partial ? ' partial' : ''}" title="${QA[i]}: ${fmt(n)}"><i style="--h:${Math.max(4, (n / mx) * 100)}%"></i><span>${Q[i].replace(/^20(\d\d)-q(\d)$/, 'ر$2 $1')}</span></div>`).join('')}</div>
    <p class="sh-scope">البلاغات على مستوى الحي — البيانات المفتوحة لا تتضمن إحداثيات. لا تُوزَّع على الشوارع.</p>
    ${api && hoods.length ? `<h4>الأحياء على الخريطة</h4><ul class="rows sh-hoods">${hoods.slice(0, 8).map((h) => `<li><button type="button" class="sh-link t" data-hood="${h.k}">${esc(h.name)}</button><span class="m">${h.kind === 'polygon' ? 'حدود من OpenStreetMap' : 'نقطة من OpenStreetMap (بلا حدود)'}</span><span class="v">${fmt(h.road[LF])}<small>${QA[LF]}</small></span></li>`).join('')}</ul>` : ''}
    ${unm.length ? `<details class="sh-more"><summary>أحياء بلا حدود في OpenStreetMap: ${fmt(unm.length)} حيًا، ${fmt(unm.reduce((s, h) => s + sum(h.road), 0))} بلاغ طرق</summary><ul class="sh-plain">${unm.slice(0, 25).map((h) => `<li>${esc(h.name940)} <span class="sh-dim">${fmt(h.road[LF])} في ${QA[LF]}</span></li>`).join('')}</ul>${unm.length > 25 ? '<p class="sh-dim">والقائمة تعرض أعلى 25.</p>' : ''}</details>` : ''}
    <p class="am-cite">المصدر: <a class="more" href="${ODURL}" target="_blank" rel="noopener">${SRC}</a>. طابقنا ${fmt(m.hoods_matched)} حيًا من ${fmt(m.hoods_940)} بحدود أو مواقع OpenStreetMap (${Math.round(m.rate_reports * 100)}% من بلاغات الطرق المسجّلة بحي).</p>`;
  done(box);
}
function wireDp() {
  const box = $('#dp'); if (!box) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-muni]'); if (b) { dpMuni = b.dataset.muni; dp(); return; }
    const h = e.target.closest('[data-hood]'); if (h && window.__twinMap) window.__twinMap.openHood(Number(h.dataset.hood));
  });
  addEventListener('twinmap:ready', dp);
}

// ---------------------------------------------------------------- alerts: real neighbourhood signals only
function alerts() {
  const v = $('#v-alerts'); if (!v || !O) return;
  const first = v.querySelector(':scope > .sec');
  const anchor = first?.previousElementSibling || v.querySelector('.lede');
  drop(first);                                   // the platform's simulated alert table
  drop($('#volT')?.closest('.cols'));            // volunteer tasks + the planned community-reports card
  if (v.querySelector('.sh-alerts')) return;
  const rows = O.hoods_rising.map((h) => `<tr><td><b style="font-weight:500">${esc(h.h)}</b></td><td>${esc(h.m)}</td><td class="sh-n">${fmt(h.last)}</td><td class="sh-n">${fmt(h.mean)}</td><td class="sh-n">+${fmt(h.last - h.mean)}</td><td class="sh-n">${h.exc_last == null ? '—' : fmt(h.exc_last)}</td><td>${h.osm ? '<a class="more" href="#map">على الخريطة</a>' : '<span class="sh-dim">بلا حدود في OSM</span>'}</td></tr>`).join('');
  const box = document.createElement('div');
  box.className = 'sh-alerts';
  box.innerHTML = `<div class="sec"><h2>أحياء ارتفعت بلاغات طرقها في ${QA[LF]}</h2>
      <p class="sub">بلاغات 940 «الطرق والأرصفة» في كل حي مقارنة بمتوسط أرباعه السابقة (من ${QA[0]}). أعلى ${O.hoods_rising.length} زيادة بين الأحياء التي متوسطها 10 بلاغات فأكثر. البلاغات على مستوى الحي — البيانات المفتوحة لا تتضمن إحداثيات.</p>
      <div class="tw"><table style="min-width:560px"><thead><tr><th>الحي</th><th>البلدية</th><th>${QA[LF]}</th><th>متوسط سابق</th><th>الزيادة</th><th>تصاريح حفر في الربع</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${cite}</div>`;
  anchor.after(box);
  srcline('alerts', [S_940]);
}

// ---------------------------------------------------------------- root causes: real report types
function causes() {
  if (!O) return;
  drop($('#cChips'));
  drop($('#cPat')?.closest('.sec')); // factor weights and patterns: no real data
  $('#cTitle').textContent = 'أنواع بلاغات الطرق في 2026';
  const sub = $('#cTitle').nextElementSibling; if (sub) sub.textContent = 'بلاغات 940 «الطرق والأرصفة» في 2026 حسب التصنيف التخصصي (الربع الثالث منشور ناقصًا). ما يقوله المبلّغ، لا السبب الجذري.';
  const st = Object.entries(O.road_subtypes_2026);
  const top = st.slice(0, 8), rest = st.slice(8).reduce((s, [, n]) => s + n, 0);
  const rows = rest ? [...top, ['أنواع أخرى', rest]] : top, mx = Math.max(...rows.map(([, n]) => n));
  $('#cBars').innerHTML = rows.map(([k, n]) => `<div class="fb sh-fb" style="--w:${(n / mx) * 100}%;--c:var(--sh-data-actual, var(--rail))"><span>${esc(k)}</span><i></i><b>${fmt(n)}</b></div>`).join('') + cite;
  done($('#cBars'));
  const cols = $('#cBars')?.closest('.cols'); if (cols) cols.classList.add('sh-one');
  srcline('causes', [S_940]);
}

// ---------------------------------------------------------------- model: real tests only
function model() {
  const h = $('#simHead');
  if (h) {
    for (let x = $('#mFigs')?.nextElementSibling; x && x.classList.contains('cols');) { const n = x.nextElementSibling; drop(x); x = n; }
    drop($('#mFigs')); drop(h); // the segment model has no real data
  }
  const real = '<span class="sev s-low">حقيقية</span>';
  if ($('#mFour')) {
    $('#mFour').innerHTML = [
      ['1. الجغرافية: الشوارع والأحياء', 'OpenStreetMap، ومستكشف الأحساء الجغرافي (الأمانة)', `${real} ${fmt(MD.network?.segments)} مقطعًا بطول ${fmt(MD.network?.km)} كم، و${fmt(O?.hood_match?.hoods_polygon)} حيًا بحدود من OpenStreetMap.`, 'طبقة محاور الشوارع وحدود الأحياء كاملة من الأمانة.'],
      ['2. البلاغات', 'بلاغات 940، المنصة الوطنية للبيانات المفتوحة', `${real} ${fmt(sum(O?.road_by_quarter || []))} بلاغ طرق في 7 أرباع، على مستوى الحي لأن الملفات بلا إحداثيات.`, 'البلاغات بإحداثياتها (القالب data/templates/reports.csv).'],
    ].map((r) => `<tr><td><b style="font-weight:500">${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
    done($('#mFour'));
  }
  if ($('#mSrc')) {
    $('#mSrc').innerHTML = [
      ['شبكة الطرق ومقاطعها', `${real} OpenStreetMap، ${MD.network?.osm_time || ''}`, 'نظم المعلومات الجغرافية في الأمانة', `${fmt(MD.network?.segments)} مقطعًا، ${fmt(MD.network?.km)} كم`],
      ['الطقس: الحرارة والأمطار يوميًا', `${real} Open-Meteo، أرشيف ERA5`, 'المركز الوطني للأرصاد، محطة الأحساء', `${fmt(MD.weather?.days)} يومًا`],
      ['ارتفاع كل مقطع', `${real} Copernicus DEM 90m عبر Open-Meteo`, 'المسح الطبوغرافي في الأمانة', `${fmt(MD.geo?.elev_n)} مقطعًا`],
      ['بلاغات 940 وتصاريح الحفريات', `${real} المنصة الوطنية للبيانات المفتوحة`, 'تطبيق بلدي ومركز 940 بإحداثيات', `${fmt(sum(O?.reports_by_quarter || []))} بلاغًا، ${fmt(O?.excavation_total?.permits)} تصريحًا`],
    ].map((r) => `<tr><td><b style="font-weight:500">${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
    done($('#mSrc'));
  }
  if ($('#mSup')) {
    const ok = '<span class="sev s-low">منفَّذ</span>';
    $('#mSup').innerHTML = [
      ['شبكة الطرق الحقيقية والتوأم الرقمي', ok, `${fmt(MD.network?.segments)} مقطعًا بأهمية كل منها على <a class="more" href="#map">الخريطة</a>.`],
      ['بلاغات 940 حسب الحي', ok, `${fmt(O?.hood_match?.hoods_matched)} حيًا على الخريطة، والبقية في قائمة البلدية.`],
      ['ترتيب الأحياء للربع القادم', ok, 'متوسط الأرباع السابقة، مختبَر على بيانات حقيقية في الأعلى.'],
      ['رؤية حاسوبية لقياس الحفرة', ok, '<a class="more" href="#rased">راصد الحفر</a> يقيس الحفرة من صورة الجوال على الجهاز.'],
    ].map((r) => `<tr><td><b style="font-weight:500">${r[0]}</b></td><td style="white-space:nowrap">${r[1]}</td><td>${r[2]}</td></tr>`).join('');
    done($('#mSup'));
  }
  // planned («مخطط») rows have no real content: removed from the page
  document.querySelectorAll('#v-model tr').forEach((tr) => { if ([...tr.querySelectorAll('.sev.s-high')].some((s) => s.textContent.trim() === 'مخطط')) tr.remove(); });
  srcline('model', [S_ROADS, S_940, 'الطقس: Open-Meteo']);
}

function about() { srcline('about', [S_ROADS, S_940]); }

// ---------------------------------------------------------------- run
export async function run() {
  await css();
  const steps = [home, overview, purgeMap, dp, wireDp, alerts, causes, model, about];
  for (const f of steps) { try { f(); } catch (e) { console.warn('real-page', f.name, e); } }
  for (const s of ['#arc2', '#aBody', '#volT', '#cPat', '#cChips', '#mFigs', '#mCmp', '#mLift', '#mImp', '#mCm', '#mapChips']) done($(s));
  document.documentElement.classList.add('sh-real');
  window.__shReal = { dp, purgeMap, ready: true };
}
if (typeof document !== 'undefined') run();

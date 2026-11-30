// Real data only, across the SAHOOD page. index.html's locked code (nav, route, pill, VIEWS and the
// motion functions) is not edited: its simulated inputs are gone (data/model_output.js now holds real
// figures only and the demo constants are empty), and this module, imported by rased/nav-link.js right
// after the page's scripts, fills each section with real open data or «لا تتوفر بيانات بعد» and what
// data would fill it. Until it has, the containers it fills stay hidden (a static rule in index.html:
// `:not(.sh-done)`), so nothing simulated is ever shown.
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
const NO = 'لا تتوفر بيانات بعد';
const SRC = 'المنصة الوطنية للبيانات المفتوحة — أمانة الأحساء';
const ODURL = 'https://open.data.gov.sa/ar/datasets?q=%D8%A3%D9%85%D8%A7%D9%86%D8%A9%20%D8%A7%D9%84%D8%A3%D8%AD%D8%B3%D8%A7%D8%A1';
const done = (el) => el && el.classList.add('sh-done');
// the page's own CSS sets display on some of these (.filters, .chip rows), so hidden alone is not enough
const hide = (el) => { if (el) { el.hidden = true; el.style.display = 'none'; } };
/** Arabic count noun: 1 بلاغ، 2 بلاغان، 3–10 بلاغات، 11+ بلاغًا. */
export const reportsAr = (n) => (n === 1 ? 'بلاغ' : n === 2 ? 'بلاغان' : n >= 3 && n <= 10 ? 'بلاغات' : 'بلاغًا');
const cite = `<p class="am-cite">المصدر: <a class="more" href="${ODURL}" target="_blank" rel="noopener">${SRC}</a>.</p>`;
const none = (what) => `<div class="empty sh-empty"><b>${NO}</b>${esc(what)}</div>`;

const Q = O ? O.quarters : [], QA = O ? O.quarters_ar : [];
const LF = O ? Q.indexOf(O.last_full_quarter) : -1;              // last complete quarter (2026-q2)
const XI = O ? O.exc_quarters.indexOf(Q[LF]) : -1;
const MUNIS = O ? Object.entries(O.munis).filter(([, v]) => v.road.reduce((a, b) => a + b, 0) >= 500) : [];
const excQ = (i) => (O ? Object.values(O.munis).reduce((s, v) => s + (v.exc[i] || 0), 0) : 0);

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
const S_ROADS = 'الشبكة: OpenStreetMap', S_940 = 'البلاغات والحفريات: البيانات المفتوحة للأمانة', S_NONE = 'لا بيانات حقيقية بعد لهذه الشاشة';

function hist(values, color) {
  const m = Math.max(1, ...values);
  return `<div class="hist" style="--hc:${color}" aria-hidden="true">${values.map((x) => `<i style="height:${Math.max(3, (x / m) * 34)}px"></i>`).join('')}</div>`;
}
function fig(label, value, unit, delta, values) {
  return `<div class="fig"><dt>${label}</dt><dd><span>${value}</span><small>${unit}</small></dd>${values ? hist(values, 'var(--sh-data-actual, var(--rail))') : '<div></div>'}<div class="delta">${delta}</div></div>`;
}
const yoy = (arr, i) => { const p = pct(arr[i], arr[i - 4]); return p == null ? '' : `${p >= 0 ? 'أعلى' : 'أقل'} بـ ${Math.abs(p)}% من ${QA[i - 4]}`; };

// ---------------------------------------------------------------- overview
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

  // quarterly road reports (the 12-week forecast needs reports with coordinates: none yet)
  const m = Math.max(...road);
  const arc = $('#arc1');
  arc.innerHTML = `<div class="sh-qchart" role="img" aria-label="بلاغات الطرق والأرصفة حسب الربع">${road.map((n, i) =>
    `<div class="sh-q${i === LF ? ' on' : ''}${Q[i] === O.partial ? ' partial' : ''}"><b>${fmt(n)}</b><i style="--h:${Math.max(4, (n / m) * 100)}%"></i><span>${QA[i].replace(' (ناقص)', '')}</span></div>`).join('')}</div>
    <table class="sh-sr"><caption>بلاغات الطرق والأرصفة حسب الربع</caption><tbody>${road.map((n, i) => `<tr><th scope="row">${QA[i]}</th><td>${fmt(n)}</td></tr>`).join('')}</tbody></table>`;
  done(arc);
  const leg = arc.parentElement.querySelector('.legend');
  if (leg) leg.innerHTML = '<span><i class="sh-k"></i>ربع مكتمل</span><span><i class="sh-k on"></i>آخر ربع مكتمل</span><span><i class="sh-k partial"></i>منشور ناقصًا</span>';

  const rising = O.hoods_rising.slice(0, 5);
  $('#topAlerts').innerHTML = rising.map((h) => `<li><span class="t">${esc(h.h)}</span><span class="m">${esc(h.m)} · متوسط أرباعه السابقة ${fmt(h.mean)}</span><span class="v">${fmt(h.last)}<small>بلاغ طرق في ${QA[LF]}</small></span></li>`).join('');
  done($('#topAlerts'));
  const mx = Math.max(...MUNIS.map(([, v]) => v.road.reduce((a, b) => a + b, 0)));
  $('#topDist').innerHTML = MUNIS.map(([n, v]) => { const t = v.road.reduce((a, b) => a + b, 0);
    return `<div class="fb sh-fb" style="--w:${(t / mx) * 100}%;--c:var(--sh-data-actual, var(--rail))"><span>${esc(n)} <span class="sh-dim">${fmt(v.exc.reduce((a, b) => a + b, 0))} تصريح حفر</span></span><i></i><b>${fmt(t)}</b></div>`; }).join('');
  done($('#topDist'));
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
  hide($('#mapChips')); done($('#mapChips'));
  hide($('.am-real'));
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
    <div class="kv"><div><b>${fmt(road[LF])}</b>بلاغ طرق، ${QA[LF]}</div><div><b>${fmt(v.exc[XI])}</b>تصريح حفر في الربع</div><div><b>${fmt(v.exc_km.reduce((a, b) => a + b, 0))}</b>كم حفر منذ 2025</div></div>
    <div class="sh-mini" role="img" aria-label="بلاغات الطرق في ${esc(dpMuni)} حسب الربع">${road.map((n, i) => `<div class="sh-q${i === LF ? ' on' : ''}${Q[i] === O.partial ? ' partial' : ''}" title="${QA[i]}: ${fmt(n)}"><i style="--h:${Math.max(4, (n / mx) * 100)}%"></i><span>${Q[i].replace(/^20(\d\d)-q(\d)$/, 'ر$2 $1')}</span></div>`).join('')}</div>
    <p class="sh-scope">البلاغات على مستوى الحي — البيانات المفتوحة لا تتضمن إحداثيات. لا تُوزَّع على الشوارع.</p>
    <h4>الأحياء على الخريطة</h4>
    ${api ? (hoods.length ? `<ul class="rows sh-hoods">${hoods.slice(0, 8).map((h) => `<li><button type="button" class="sh-link t" data-hood="${h.k}">${esc(h.name)}</button><span class="m">${h.kind === 'polygon' ? 'حدود من OpenStreetMap' : 'نقطة من OpenStreetMap (بلا حدود)'}</span><span class="v">${fmt(h.road[LF])}<small>${QA[LF]}</small></span></li>`).join('')}</ul>`
      : `<p class="sh-none"><b>${NO}</b> — لا حي في هذه البلدية له حدود أو موقع في OpenStreetMap يطابق اسمه في البلاغات.</p>`) : '<p class="sh-none">تُحمَّل أحياء التوأم الرقمي…</p>'}
    ${unm.length ? `<details class="sh-more"><summary>أحياء بلا حدود في OpenStreetMap: ${fmt(unm.length)} حيًا، ${fmt(unm.reduce((s, h) => s + h.road.reduce((a, b) => a + b, 0), 0))} بلاغ طرق</summary><ul class="sh-plain">${unm.slice(0, 25).map((h) => `<li>${esc(h.name940)} <span class="sh-dim">${fmt(h.road[LF])} في ${QA[LF]}</span></li>`).join('')}</ul>${unm.length > 25 ? `<p class="sh-dim">والقائمة تعرض أعلى 25.</p>` : ''}</details>` : ''}
    <h4>مؤشر الخطورة وحالة الرصف</h4><p class="sh-none"><b>${NO}</b> — تحتاج مسح حالة الرصف (ASTM D6433) وبلاغات بإحداثيات لكل مقطع.</p>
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

// ---------------------------------------------------------------- alerts: real neighbourhood signals; segment alerts need coordinates
function deviceGps() {
  try { const a = JSON.parse(localStorage.getItem('rased.reports.v1') || '[]'); return Array.isArray(a) ? a.filter((r) => r.location_source === 'gps' && !r.demo_location).length : 0; } catch { return 0; }
}
function alerts() {
  const v = $('#v-alerts'); if (!v || !O) return;
  const first = v.querySelector(':scope > .sec'); hide(first);
  const vol = $('#volT')?.closest('.sec'); hide(vol);
  done($('#arc2')); done($('#aBody')); done($('#volT'));
  if (v.querySelector('.sh-alerts')) return;
  const rows = O.hoods_rising.map((h) => `<tr><td><b style="font-weight:500">${esc(h.h)}</b></td><td>${esc(h.m)}</td><td class="sh-n">${fmt(h.last)}</td><td class="sh-n">${fmt(h.mean)}</td><td class="sh-n">+${fmt(h.last - h.mean)}</td><td class="sh-n">${h.exc_last == null ? '—' : fmt(h.exc_last)}</td><td>${h.osm ? '<a class="more" href="#map">على الخريطة</a>' : '<span class="sh-dim">بلا حدود في OSM</span>'}</td></tr>`).join('');
  const n = deviceGps();
  const box = document.createElement('div');
  box.className = 'sh-alerts';
  box.innerHTML = `<div class="sec"><h2>أحياء ارتفعت بلاغات طرقها في ${QA[LF]}</h2>
      <p class="sub">بلاغات 940 «الطرق والأرصفة» في كل حي مقارنة بمتوسط أرباعه السابقة (من ${QA[0]}). أعلى ${O.hoods_rising.length} زيادة بين الأحياء التي متوسطها 10 بلاغات فأكثر. البلاغات على مستوى الحي — البيانات المفتوحة لا تتضمن إحداثيات.</p>
      <div class="tw"><table style="min-width:560px"><thead><tr><th>الحي</th><th>البلدية</th><th>${QA[LF]}</th><th>متوسط سابق</th><th>الزيادة</th><th>تصاريح حفر في الربع</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      ${cite}</div>
    <div class="sec" style="margin-top:18px"><h2>تنبيهات على مستوى المقطع</h2>
      ${none('التنبيه لكل مقطع يحتاج بلاغات بإحداثياتها: ملف بلاغات 940 بأعمدة latitude وlongitude (القالب data/templates/reports.csv)، أو بلاغات راصد بموقع GPS حقيقي على المقطع.')}
      <p class="sh-dev">${n ? `على هذا الجهاز ${fmt(n)} ${reportsAr(n)} من راصد بموقع حقيقي، وتظهر على <a class="more" href="#map">خريطة المخاطر</a> وفي التوأم الرقمي.` : 'لا بلاغات من راصد بموقع حقيقي على هذا الجهاز بعد.'} <a class="more" href="#rased">افتح راصد الحفر</a></p></div>`;
  first.after(box);
  srcline('alerts', [S_940]);
}

// ---------------------------------------------------------------- root causes: real report types; factor weights need data
function causes() {
  if (!O) return;
  hide($('#cChips')); done($('#cChips'));
  $('#cTitle').textContent = 'أنواع بلاغات الطرق في 2026';
  const sub = $('#cTitle').nextElementSibling; if (sub) sub.textContent = 'بلاغات 940 «الطرق والأرصفة» في 2026 حسب التصنيف التخصصي (الربع الثالث منشور ناقصًا). ما يقوله المبلّغ، لا السبب الجذري.';
  const st = Object.entries(O.road_subtypes_2026);
  const top = st.slice(0, 8), rest = st.slice(8).reduce((s, [, n]) => s + n, 0);
  const rows = rest ? [...top, ['أنواع أخرى', rest]] : top, mx = Math.max(...rows.map(([, n]) => n));
  $('#cBars').innerHTML = rows.map(([k, n]) => `<div class="fb sh-fb" style="--w:${(n / mx) * 100}%;--c:var(--sh-data-actual, var(--rail))"><span>${esc(k)}</span><i></i><b>${fmt(n)}</b></div>`).join('') + cite;
  done($('#cBars'));
  const h = $('#cPat')?.closest('.sec')?.querySelector('h2'); if (h) h.textContent = 'أوزان العوامل والأنماط المتكررة';
  const ps = $('#cPat')?.previousElementSibling; if (ps && ps.classList.contains('sub')) ps.textContent = 'كم يسهم كل عامل في الأعطال المتكررة، وأي الأنماط تتكرر.';
  $('#cPat').innerHTML = `<li class="sh-li">${none('تحتاج سجل الصيانة وأوامر العمل، ومسح حالة الرصف، وبلاغات بإحداثيات. ما يتوفر اليوم حقيقيًا: علاقة الحفريات ببلاغات الطرق حسب الحي في الجدول أدناه.')}</li>`;
  done($('#cPat'));
  srcline('causes', [S_940]);
}

// ---------------------------------------------------------------- contractors, materials, recommendations: no real data yet
function contractors() {
  const v = $('#v-contractors'); if (!v) return;
  const tbl = $('#kBody')?.closest('.sec'); hide(tbl); hide($('#survSec')); done($('#kBody'));
  hide($('#kCsv')?.parentElement);
  if (!v.querySelector('.sh-contr')) {
    const d = document.createElement('div'); d.className = 'sec sh-contr';
    d.innerHTML = `<h2>تقييم المقاولين</h2>${none('يحتاج سجل أوامر العمل والإصلاح لكل مقاول من الأمانة (القالب data/templates/contractors.csv): المقاول، والموقع، وتاريخ الإصلاح ونوعه، ثم يُقاس صمود كل إصلاح ببلاغات بعده.')}
      <p class="sh-dev">في التوأم الرقمي يُنسب الضرر لمقاول فقط عبر سجل إصلاح حقيقي يسمّيه وبلاغ «داخل ترقيع سابق» من راصد. <a class="more" href="#rased">افتح راصد الحفر</a></p>`;
    tbl.before(d);
  }
  srcline('contractors', [S_NONE]);
}
function recs() {
  const v = $('#v-recs'); if (!v) return;
  [...v.querySelectorAll(':scope > .sec')].forEach(hide); done($('#rBody'));
  if (!v.querySelector('.sh-recs')) {
    const d = document.createElement('div'); d.className = 'sec sh-recs';
    d.innerHTML = `<h2>الإجراءات الوقائية مرتبة حسب العائد</h2>${none('ترتيب الإجراءات وعائدها بالريال يحتاج أسعار عقود الأمانة (unit_rates)، وتكلفة الإصلاح بعد العطل، وبلاغات بإحداثيات تحدد المقاطع. لا تُعرض أرقام عائد قبل ذلك.')}
      <p class="am-cite">رقم منشور للمقارنة: قدّرت الأمانة العائد الاقتصادي المباشر لجهود التطوع في 2025 بـ 42,195,085 ريالاً (التقرير السنوي 2025). ميزانية الأمانة في <a class="more" href="#about">عن المنظومة</a>.</p>`;
    v.querySelector('.lede').after(d);
  }
  srcline('recs', [S_NONE]);
}

// ---------------------------------------------------------------- model: the real tests stay; the segment model has no real data yet
function model() {
  const h = $('#simHead');
  if (h) {
    h.textContent = 'النموذج على مستوى المقطع';
    hide($('#mFigs')); done($('#mFigs'));
    const cols = [];
    for (let x = $('#mFigs')?.nextElementSibling; x && x.classList.contains('cols'); x = x.nextElementSibling) cols.push(x);
    cols.forEach(hide);
    ['#mCmp', '#mLift', '#mImp', '#mCm'].forEach((s) => done($(s)));
    if (!$('.sh-model')) {
      const d = document.createElement('div'); d.className = 'sec sh-model'; d.style.marginTop = '10px';
      d.innerHTML = `${none('نموذج التنبؤ لكل مقطع يحتاج بلاغات بإحداثياتها ومسح حالة الرصف. المتاح حقيقيًا اليوم: الاختبار على مستوى المنطقة والحي في الأقسام أعلاه.')}`;
      h.after(d);
    }
  }
  const real = '<span class="sev s-low">حقيقية</span>', wait = '<span class="sev s-high">بانتظار البيانات</span>';
  if ($('#mFour')) {
    $('#mFour').innerHTML = [
      ['1. الجغرافية: الشوارع والأحياء', 'OpenStreetMap، ومستكشف الأحساء الجغرافي (الأمانة)', `${real} ${fmt(MD.network?.segments)} مقطعًا بطول ${fmt(MD.network?.km)} كم، و${fmt(O?.hood_match?.hoods_polygon)} حيًا بحدود من OpenStreetMap.`, 'طبقة محاور الشوارع وحدود الأحياء كاملة من الأمانة.'],
      ['2. البلاغات', 'بلاغات 940، المنصة الوطنية للبيانات المفتوحة', `${real} ${fmt(O?.road_by_quarter?.reduce((a, b) => a + b, 0))} بلاغ طرق في 7 أرباع، على مستوى الحي لأن الملفات بلا إحداثيات.`, 'البلاغات بإحداثياتها (القالب data/templates/reports.csv).'],
      ['3. المقاولون والصيانة', 'الأمانة: إدارة العقود والتشغيل', `${wait} ${NO}.`, 'سجل أوامر العمل والإصلاح (القالب data/templates/contractors.csv).'],
      ['4. المواد', 'الأمانة والمختبرات', `${wait} ${NO}.`, 'نوع الخلطة والأساس والمورّد ونتائج الفحص (القالب data/templates/materials.csv).'],
    ].map((r) => `<tr><td><b style="font-weight:500">${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
    done($('#mFour'));
  }
  if ($('#mSrc')) {
    $('#mSrc').innerHTML = [
      ['شبكة الطرق ومقاطعها', `${real} OpenStreetMap، ${MD.network?.osm_time || ''}`, 'نظم المعلومات الجغرافية في الأمانة', `${fmt(MD.network?.segments)} مقطعًا، ${fmt(MD.network?.km)} كم`],
      ['الطقس: الحرارة والأمطار يوميًا', `${real} Open-Meteo، أرشيف ERA5`, 'المركز الوطني للأرصاد، محطة الأحساء', `${fmt(MD.weather?.days)} يومًا`],
      ['ارتفاع كل مقطع', `${real} Copernicus DEM 90m عبر Open-Meteo`, 'المسح الطبوغرافي في الأمانة', `${fmt(MD.geo?.elev_n)} مقطعًا`],
      ['بلاغات 940 وتصاريح الحفريات', `${real} المنصة الوطنية للبيانات المفتوحة`, 'تطبيق بلدي ومركز 940 بإحداثيات', `${fmt(O?.reports_by_quarter?.reduce((a, b) => a + b, 0))} بلاغًا، ${fmt(O?.excavation_total?.permits)} تصريحًا`],
      ['حالة الرصف PCI', wait, 'مسح حالة الرصف وفق ASTM D6433', NO],
      ['سجلات الصيانة وأوامر العمل', wait, 'إدارة التشغيل والصيانة', NO],
      ['عقود وأداء المقاولين', wait, 'إدارة العقود والمشتريات', NO],
      ['منسوب المياه الجوفية والحمل المروري', wait, 'المؤسسة العامة للري، وإدارة المرور', NO],
    ].map((r) => `<tr><td><b style="font-weight:500">${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('');
    done($('#mSrc'));
  }
  if ($('#mSup')) {
    const ok = '<span class="sev s-low">منفَّذ</span>', plan = '<span class="sev s-high">مخطط</span>';
    $('#mSup').innerHTML = [
      ['شبكة الطرق الحقيقية والتوأم الرقمي', ok, `${fmt(MD.network?.segments)} مقطعًا بأهمية كل منها على <a class="more" href="#map">الخريطة</a>.`],
      ['بلاغات 940 حسب الحي', ok, `${fmt(O?.hood_match?.hoods_matched)} حيًا على الخريطة، والبقية في قائمة البلدية.`],
      ['ترتيب الأحياء للربع القادم', ok, 'متوسط الأرباع السابقة، مختبَر على بيانات حقيقية في الأعلى.'],
      ['تنبؤ لكل مقطع، وPCI، وصمود الإصلاح، وأمثلية أوامر العمل', plan, `${NO}: تحتاج بلاغات بإحداثيات وسجلات صيانة.`],
      ['رؤية حاسوبية لكشف عيوب الطريق', ok, 'راصد الحفر يقيس الحفرة من صورة الجوال على الجهاز.'],
    ].map((r) => `<tr><td><b style="font-weight:500">${r[0]}</b></td><td style="white-space:nowrap">${r[1]}</td><td>${r[2]}</td></tr>`).join('');
    done($('#mSup'));
  }
  srcline('model', [S_ROADS, S_940, 'الطقس: Open-Meteo']);
}

function about() {
  srcline('about', [S_ROADS, S_940]);
}

function hero() {
  const ul = $('#heroN'); if (!ul || !O) return;
  if (!ul.children.length) {
    ul.innerHTML = [[`${fmt(MD.network?.km)} كم`, 'شبكة طرق حقيقية'], [fmt(O.road_by_quarter.reduce((a, b) => a + b, 0)), 'بلاغ طرق 940 في 7 أرباع'], [fmt(O.excavation_total.permits), 'تصريح حفريات منذ 2025']]
      .map(([v, l]) => `<li><b>${v}</b>${l}</li>`).join('');
    ul.hidden = false;
  }
}

// ---------------------------------------------------------------- run
export async function run() {
  await css();
  const steps = [overview, hero, purgeMap, dp, wireDp, alerts, causes, contractors, recs, model, about];
  for (const f of steps) { try { f(); } catch (e) { console.warn('real-page', f.name, e); } }
  document.documentElement.classList.add('sh-real');
  window.__shReal = { dp, purgeMap, ready: true };
}
if (typeof document !== 'undefined') run();

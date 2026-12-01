// Digital-twin engine for the page: a line-for-line port of ES-rased backend/rased/twin/engine.py
// (the agent's copy). tests/twin-engine.test.mjs replays the backend's parity fixture, so both
// give the same answers. Real data only: a part without real inputs returns available:false
// with «لا تتوفر بيانات بعد» and what is missing.

export const NO_DATA_AR = 'لا تتوفر بيانات بعد';
const SEV_RANK = { below: 0, low: 1, medium: 2, high: 3 };
const TREATMENT_BY_SEV = { high: 'full_depth_repair', medium: 'hot_mix_patch', low: 'surface_patch' };

// ---------------------------------------------------------------- small helpers
export const r = (v, d = 0) => (v == null ? null : Math.floor(v * 10 ** d + 0.5) / 10 ** d);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byKeys = (...fs) => (a, b) => { for (const f of fs) { const c = cmp(f(a), f(b)); if (c) return c; } return 0; };

export function interp(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i], [x1, y1] = points[i + 1];
    if (x <= x1) return x1 !== x0 ? y0 + (y1 - y0) * (x - x0) / (x1 - x0) : y1;
  }
  return points[points.length - 1][1];
}
export const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const day = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const daysBetween = (a, b) => Math.round((day(b) - day(a)) / 864e5);
export const monthsBetween = (a, b) => daysBetween(a, b) / 30.44;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

export function missing(reasonAr, needs = []) {
  return { available: false, status_ar: NO_DATA_AR, missing_ar: reasonAr, needs };
}

export function distM(a, b) {
  const k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180);
  return Math.hypot((b[1] - a[1]) * 111320 * k, (b[0] - a[0]) * 110540);
}

export function pointLineM(p, line) {
  const k = Math.cos(p[0] * Math.PI / 180);
  const px = p[1] * 111320 * k, py = p[0] * 110540;
  const pts = line.map((q) => [q[1] * 111320 * k, q[0] * 110540]);
  if (pts.length === 1) return Math.hypot(px - pts[0][0], py - pts[0][1]);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
    const t = L === 0 ? 0 : clip(((px - ax) * vx + (py - ay) * vy) / L, 0, 1);
    best = Math.min(best, Math.hypot(px - (ax + t * vx), py - (ay + t * vy)));
  }
  return best;
}

export function locate(lat, lon, candidates, maxM) {
  let best = null;
  for (const [id, line] of candidates) {
    const d = pointLineM([lat, lon], line);
    if (d <= maxM && (!best || d < best.distance_m || (d === best.distance_m && id < best.id))) best = { id, distance_m: d };
  }
  if (best) best.distance_m = r(best.distance_m, 1);
  return best;
}

export const isRealReport = (rep) => rep.location_source === 'gps' && !rep.demo_location
  && typeof rep.lat === 'number' && typeof rep.lon === 'number';

export function reportType(rep) {
  const c = rep.damage_class || 'pothole';
  if (c === 'dilapidated_sidewalk') return 'sidewalk';
  if (c === 'excavation_barrier') return 'excavation_barrier';
  return 'pavement';
}

// ---------------------------------------------------------------- reports on an asset
const severity = (rep) => (rep.damage_class === 'subsurface_void' ? 'high' : (rep.severity in SEV_RANK ? rep.severity : null));
const depthMid = (rep) => { const md = rep.estimate?.max_depth_cm; return Array.isArray(md) && md.length === 3 ? md[1] : null; };
const byTime = byKeys((x) => x.created_at, (x) => x.id);

export function openReports(reports, repairs, asof, maxAge = 12) {
  const fixes = repairs.filter((x) => x.date).map((x) => x.date).sort(cmp);
  const lastFix = fixes.length ? fixes[fixes.length - 1] : null;
  return reports.filter((rep) => {
    if (rep.status === 'closed') return false;
    const age = monthsBetween(rep.created_at, asof);
    if (age < -0.5 || age > maxAge) return false;
    return !(lastFix && day(rep.created_at) <= day(lastFix));
  }).sort(byTime);
}

export function historyByMonth(reports) {
  const by = {};
  for (const rep of reports) {
    const m = String(rep.created_at).slice(0, 7);
    const h = (by[m] ||= { month: m, n: 0, failed_repair: 0, voids: 0 });
    h.n += 1; h.failed_repair += rep.failed_repair ? 1 : 0; h.voids += rep.damage_class === 'subsurface_void' ? 1 : 0;
  }
  return Object.keys(by).sort(cmp).map((k) => by[k]);
}

export function changeFlags(reports, repairs, params) {
  const p = params.change_flags;
  const reps = [...reports].sort(byTime);
  return reps.map((rep, i) => {
    const earlier = reps.slice(0, i).filter((e) => monthsBetween(e.created_at, rep.created_at) <= p.window_months);
    const flags = [];
    if (!earlier.length) flags.push({ flag: 'new_damage', ar: 'ضرر جديد على الأصل', evidence: [rep.id] });
    const near = earlier.filter((e) => distM([e.lat, e.lon], [rep.lat, rep.lon]) <= p.same_spot_m);
    for (const e of near) {
      const d0 = depthMid(e), d1 = depthMid(rep), s0 = severity(e), s1 = severity(rep);
      if ((d0 && d1 && d1 >= d0 * p.growth_ratio) || (s0 && s1 && SEV_RANK[s1] > SEV_RANK[s0])) {
        flags.push({ flag: 'growth', ar: 'اتساع أو تعمّق في الموضع نفسه', evidence: [e.id, rep.id] });
        break;
      }
    }
    const reasons = [];
    if (rep.failed_repair) reasons.push([rep.id]);
    for (const x of repairs) {
      if (x.date) { const m = monthsBetween(x.date, rep.created_at); if (m >= 0 && m <= p.after_repair_months) { reasons.push([rep.id, `repair:${x.date}`]); break; } }
    }
    for (const e of near) if (daysBetween(e.created_at, rep.created_at) > p.recurring_min_days) { reasons.push([e.id, rep.id]); break; }
    if (reasons.length) flags.push({ flag: 'recurring_failure', ar: 'انهيار متكرر', evidence: reasons[0] });
    return { report_id: rep.id, created_at: rep.created_at, flags };
  });
}

// ---------------------------------------------------------------- condition
function method(cfg, atype) {
  const block = cfg.standard[atype] || {};
  const key = block.active || 'none';
  return { key, ...((block.methods || {})[key] || {}) };
}
export function bandOf(pci, bands) { return bands.find((b) => pci >= b.min) || bands[bands.length - 1]; }
const deduct = (m, dis, sev, dens) => clip(interp(m.deduct_curves[dis][sev], Math.log10(Math.max(dens, 1e-6))), 0, 100);

export function maxCdv(deducts, m) {
  const dv = deducts.filter((d) => d > 0).sort((a, b) => b - a);
  if (!dv.length) return { cdv: 0, hdv: 0, m: null, iterations: [] };
  const hdv = dv[0], mm = Math.min(10, 1 + 9 / 98 * (100 - hdv)), n = Math.floor(mm);
  const keep = dv.slice(0, n), frac = mm - n;
  if (dv.length > n && frac > 0) keep.push(dv[n] * frac);
  const tables = m.cdv_correction, qmax = Math.max(...Object.keys(tables).map(Number));
  const vals = [...keep], its = [];
  for (;;) {
    const q = vals.filter((v) => v > 2).length, tdv = vals.reduce((a, b) => a + b, 0);
    const cdv = interp(tables[String(clip(Math.max(q, 1), 1, qmax))], tdv);
    its.push({ q, tdv: r(tdv, 1), cdv: r(cdv, 1) });
    if (q <= 1) break;
    let idx = -1;
    vals.forEach((v, i) => { if (v > 2 && (idx < 0 || v < vals[idx])) idx = i; });
    vals[idx] = 2;
  }
  return { cdv: Math.max(...its.map((x) => x.cdv)), hdv: r(hdv, 1), m: r(mm, 2), iterations: its };
}

function distresses(reps, m, params) {
  const spot = params.change_flags.same_spot_m;
  let latest = [];
  for (const rep of [...reps].sort(byTime)) latest = [...latest.filter((x) => distM([x.lat, x.lon], [rep.lat, rep.lon]) > spot), rep];
  const out = [];
  for (const rep of latest) {
    const sev = severity(rep);
    const mapped = sev ? m.rased_severity_map[sev] : null;
    if (mapped) out.push({ distress: 'pothole', severity: mapped, amount: 1, report_id: rep.id, lat: rep.lat, lon: rep.lon });
  }
  return out;
}

function pciFor(dists, area, m) {
  const groups = new Map();
  for (const d of dists) { const k = `${d.distress}\u0000${d.severity}`; groups.set(k, (groups.get(k) || 0) + d.amount); }
  const steps = [], deducts = [];
  for (const k of [...groups.keys()].sort(cmp)) {
    const [dis, sev] = k.split('\u0000'), amount = groups.get(k), dens = amount / area * 100, dv = deduct(m, dis, sev, dens);
    deducts.push(dv);
    steps.push({ distress: dis, code: m.distress_map[dis].code, severity: sev, amount: r(amount, 2), density_pct: r(dens, 4), deduct: r(dv, 1) });
  }
  const c = maxCdv(deducts, m);
  return [clip(100 - c.cdv, 0, 100), steps, c];
}

export function condition(asset, reports, repairs, ctx, cfg) {
  const m = method(cfg, asset.type || 'pavement');
  const base = { method: m.key, method_ar: m.label_ar ?? null, source: m.procedure_source ?? null };
  if (!m.deduct_curves || !m.cdv_correction) {
    return { ...base, ...missing(m.curves_missing_ar || 'لا طريقة تقييم معتمدة لهذا النوع من الأصول.', m.how_to_add_ar || []) };
  }
  const reps = openReports(reports, repairs, ctx.asof, m.report_max_age_months ?? 12);
  const dists = distresses(reps, m, cfg.params);
  if (!dists.length) return { ...base, ...missing('لا بلاغات مفتوحة حديثة من راصد بموقع حقيقي على هذا الأصل.') };
  const unit = m.sample_unit_m2, span = Math.sqrt(unit), clusters = [];
  for (const d of dists) {
    const c = clusters.find((cl) => cl.some((o) => distM([d.lat, d.lon], [o.lat, o.lon]) <= span));
    if (c) c.push(d); else clusters.push([d]);
  }
  const runs = clusters.map((c) => pciFor(c, unit, m));
  let lo = runs[0];
  for (const x of runs) if (x[0] < lo[0]) lo = x;
  const ids = [...new Set(dists.map((d) => d.report_id))].sort(cmp);
  const out = { ...base, available: true, bands_source: m.bands_source ?? null, sample_unit_m2: unit,
    worst_unit: { pci: r(lo[0]), deducts: lo[1], cdv: lo[2] }, n_reports: ids.length, evidence: ids };
  const width = (m.lane_width_m || 0) * (asset.lanes || 0);
  if (width > 0) {
    const hi = pciFor(dists, Math.max(asset.len_m * width, unit), m);
    out.whole_asset = { pci: r(hi[0]), deducts: hi[1], cdv: hi[2] };
    out.pci = [r(lo[0]), r(hi[0])];
  } else {
    out.pci = [r(lo[0]), null];
    out.whole_asset = missing('عرض الرصف غير معروف (لا وسم lanes في OpenStreetMap أو لا عرض حارة معتمد)، فلا حدّ أعلى للمقطع كاملًا.');
  }
  const b = bandOf(out.pci[0], m.bands);
  Object.assign(out, { band: b.key, band_ar: b.ar, band_color: b.color, confidence_ar: out.n_reports >= 2 ? 'متوسطة' : 'منخفضة',
    range_note_ar: 'القيمة الأولى حالة وحدة العيّنة التي فيها الضرر؛ الثانية لو كان باقي المقطع سليمًا.' });
  return out;
}

// ---------------------------------------------------------------- importance
export function importance(asset, cfg) {
  const c = cfg.importance, cls = asset.cls || 'default';
  const w = c.class_weight[cls] ?? c.class_weight.default;
  const parts = [{ key: 'class', ar: `تصنيف الطريق: ${c.class_ar[cls] ?? cls}`, count: null, value: r(w, 3) }];
  let total = w;
  for (const [k, p] of Object.entries(c.poi)) {
    const n = Math.trunc((asset.poi || {})[k] || 0), v = Math.min(p.cap, n * p.each);
    total += v;
    parts.push({ key: k, ar: p.ar, count: n, value: r(v, 3) });
  }
  return { score: r(100 * Math.min(1, total)), parts, radius_m: c.radius_m, kind: 'policy', status: c.status,
    coverage_note_ar: c.coverage_note_ar, source: c.source };
}

/** The asset's OSM name, or its road class and place («طريق محلي رئيسي · حي النعاثل»); never «بلا اسم». */
export function displayName(asset, cfg) {
  if (asset.name) return asset.name;
  const c = cfg.importance, cls = asset.cls || '';
  const label = (c.class_label_ar || {})[cls] || c.class_ar[cls] || 'طريق';
  return `${label} · ${asset.hood_ar || asset.hood || 'الأحساء'}`;
}

// ---------------------------------------------------------------- area context (real open data)
export function areaContext(asset, ctx) {
  const mk = asset.muni ?? null, mi = (ctx.municipalities || {})[mk] || {};
  const out = { muni: mk, muni_ar: mi.ar ?? null, hood: asset.hood ?? null, open_data_match: !!mi.open_data };
  if (!mi.open_data) return Object.assign(out, missing(mi.unmatched_ar || 'هذه المنطقة غير مطابقة ببلدية في البيانات المفتوحة.'));
  const od = ctx.open_data;
  Object.assign(out, { available: true, quarters: od.quarters, road_reports: od.road_reports[mi.open_data] ?? null,
    partial_last_quarter: od.partial_last_quarter ?? null, permits: od.permits[mi.open_data] ?? null, source: od.source,
    level_ar: 'على مستوى البلدية، لا المقطع' });
  const model = ctx.model || {};
  const fc = (model.forecast || {})[mi.open_data];
  out.forecast = fc || missing('لا توقع منشور لهذه البلدية.');
  const hf = (model.hood_forecast || {})[`${mk}|${asset.hood_ar ?? asset.hood}`];
  out.hood_forecast = hf || missing('لا توقع منشور لهذا الحي: اسمه غير مطابق لحي في البيانات المفتوحة.');
  return out;
}

/** The calendar quarter that contains the date `months` after the as-of date, as 2026-Q4. */
export function quarterAfter(asof, months) {
  const k = Number(asof.slice(0, 4)) * 12 + Number(asof.slice(5, 7)) - 1 + months;
  return `${Math.floor(k / 12)}-Q${Math.floor((k % 12) / 3) + 1}`;
}

// ---------------------------------------------------------------- priority, causes, window, scenarios
export function currentSeverity(reps) {
  let best = null;
  for (const rep of reps) { const s = severity(rep); if (s && (best == null || SEV_RANK[s] > SEV_RANK[best])) best = s; }
  return best;
}

export function priority(reps, imp, ctx, cfg) {
  const p = cfg.params.priority, sev = currentSeverity(reps);
  const isVoid = reps.some((x) => x.damage_class === 'subsurface_void');
  if (!sev && !isVoid) return missing('لا بلاغ مفتوح بخطورة مقيسة على هذا الأصل.');
  let f = isVoid ? p.void_factor : p.severity_factor[sev];
  if (reps.some((x) => x.failed_repair)) f = Math.min(1, f + p.failed_repair_add);
  const w = 0.5 + 0.5 * imp.score / 100, v = f * w;
  const lv = p.levels.find((L) => v >= L.min);
  const out = { available: true, kind: 'policy', index: r(v, 2), level: lv.key, level_ar: lv.ar, formula: p.formula,
    steps: [{ ar: 'معامل الخطورة من قياس راصد', value: r(f, 2), basis: isVoid ? 'void' : sev },
      { ar: 'وزن الأهمية (0.5 + 0.5 × الأهمية)', value: r(w, 2) }] };
  const sla = (ctx.imports || {}).sla;
  if (sla && sla[lv.key]) { out.days = sla[lv.key].days; out.days_source = sla[lv.key].source; }
  else { out.days = null; out.days_missing_ar = cfg.params.sla.missing_ar; }
  return out;
}

export function rootCauses(asset, reps, flags, nearby, ctx, cfg) {
  const rc = cfg.params.root_causes, out = [];
  const rec = new Set();
  for (const x of flags) for (const f of x.flags) if (f.flag === 'recurring_failure') f.evidence.forEach((e) => rec.add(e));
  for (const x of reps) if (x.failed_repair) rec.add(x.id);
  if (rec.size) out.push({ key: 'failed_repair', ar: 'معالجة سابقة لم تصمد', evidence: [{ source: 'راصد', ar: 'بلاغات داخل ترقيع سابق أو متكررة في الموضع نفسه', ids: [...rec].sort(cmp) }] });
  const voids = reps.filter((x) => x.damage_class === 'subsurface_void').map((x) => x.id);
  if (voids.length) out.push({ key: 'subsurface', ar: 'فقدان مواد تحت السطح (تسرّب مياه أو أعمال خدمات)', evidence: [{ source: 'راصد', ar: 'تجويف تحت السطح', ids: voids }] });
  const bar = nearby.filter((x) => x.damage_class === 'excavation_barrier'
    && reps.some((y) => distM([x.lat, x.lon], [y.lat, y.lon]) <= rc.barrier_near_m)).map((x) => x.id);
  if (bar.length) out.push({ key: 'excavation', ar: 'أعمال حفريات قريبة', evidence: [{ source: 'راصد', ar: 'بلاغ حاجز حفريات قريب من الموضع', ids: bar }] });
  if (asset.rel_elev_m != null && asset.rel_elev_m <= rc.low_lying_m) {
    out.push({ key: 'water', ar: 'موضع منخفض قد يتجمّع فيه الماء', evidence: [
      { source: 'Copernicus DEM 90 م', ar: `الأصل أخفض من محيطه بـ${pyNum(Math.abs(r(asset.rel_elev_m, 1)))} م` },
      { source: 'Open-Meteo ERA5', ar: `أشهر المطر: ${ctx.climate.rainy_months.join('، ')}` }] });
  }
  if (rc.heavy_classes.includes(asset.cls) && (reps.length || voids.length)) {
    out.push({ key: 'traffic', ar: 'طريق رئيسي بحمل مروري أعلى غالبًا', evidence: [{ source: 'OpenStreetMap', ar: `تصنيف الطريق ${asset.cls} (الحمل الفعلي غير مقيس)` }] });
  }
  return out;
}
// Python prints floats with a decimal point (3.0), JS does not (3): keep the text identical.
const pyNum = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

export function nextRainStart(ctx) {
  const rm = new Set(ctx.climate.rainy_months);
  const [y0, m0] = ctx.asof.split('-').map(Number);
  if (!rm.size) return { in_season: false, start: null };
  if (rm.has(m0)) return { in_season: true, start: null, season_months: [...rm].sort((a, b) => a - b) };
  let y = y0, m = m0;
  for (let i = 0; i < 12; i++) {
    m += 1; if (m > 12) { y += 1; m = 1; }
    if (rm.has(m)) return { in_season: false, start: `${y}-${String(m).padStart(2, '0')}-01`, season_months: [...rm].sort((a, b) => a - b) };
  }
  return { in_season: false, start: null };
}

const unitCost = (code, imports, atype) => (code ? ((imports || {}).unit_rates || {})[`${atype}:${code}`] : null) || null;

export function repairWindow(asset, reps, ctx, cfg) {
  const sev = currentSeverity(reps);
  if (!sev || sev === 'below') return missing('لا ضرر مصنّف مفتوح على الأصل، فلا نافذة إصلاح مطلوبة.');
  const w = cfg.params.window, rain = nextRainStart(ctx);
  const out = { available: true, rain, rainy_months: ctx.climate.rainy_months, climate_source: ctx.climate.source };
  if (rain.in_season) out.rain_ar = 'موسم الأمطار قائم الآن (حسب متوسط ERA5)، فالإصلاح في أقرب أيام جافة.';
  else if (rain.start) {
    out.before_rain_by = iso(day(rain.start) - w.safety_margin_days * 864e5);
    out.rain_ar = `قبل بداية موسم الأمطار (${rain.start}) بأسبوع.`;
  }
  const at = asset.type || 'pavement';
  const prog = (((ctx.imports || {}).progression) || {})[`${at}:${sev}`] || null;
  out.progression = prog || missing(cfg.params.progression.missing_ar);
  out.low_traffic = w.low_traffic || missing(w.low_traffic_missing_ar);
  const now = unitCost(TREATMENT_BY_SEV[sev], ctx.imports, at), late = unitCost('full_depth_repair', ctx.imports, at);
  if (now && late && prog) {
    out.cost_now_sar = now.sar; out.cost_late_sar = late.sar;
    out.saving_sar = [Math.max(0, late.sar[0] - now.sar[1]), Math.max(0, late.sar[1] - now.sar[0])];
    out.cost_source = now.source;
  } else out.saving = missing(cfg.params.budget.missing_ar);
  return out;
}

export function scenario(asset, reps, ctx, cfg, { delay_months = 0, repair = 'none', rainy = null, permit = false } = {}) {
  const P = cfg.params, n = Math.trunc(clip(delay_months, 0, P.scenarios.max_delay_months));
  const out = { delay_months: n, repair, rainy, permit, kind: 'scenario' };
  const area = areaContext(asset, ctx), model = ctx.model || {};
  const q = quarterAfter(ctx.asof, n);
  const fc = area.available ? area.forecast : null;
  if (fc && fc.mean != null && fc.target === q) out.area_forecast = { ...fc, quarter: q, level_ar: 'بلاغات الطرق المتوقعة في أحياء البلدية، لا المقطع' };
  else if (fc && fc.mean != null) out.area_forecast = missing(`لا توقع منشور لـ${q}: التوقع المنشور على الموقع يخص ${fc.target} وحده.`);
  else out.area_forecast = missing('لا توقع منشور لهذه المنطقة.');
  if (rainy != null) out.season_effect = missing(model.season_missing_ar || 'لا أثر موسمي مقدَّر من البيانات.');
  if (permit) out.permit_association = P.scenarios.permit_association;
  out.asset_deterioration = missing(P.deterioration.missing_ar);
  if (repair !== 'none') {
    const rf = (((ctx.imports || {}).refail) || {})[`${asset.type || 'pavement'}:${repair}`];
    out.refail_12m = rf || missing(P.refail.missing_ar);
    out.cost_sar = unitCost(repair, ctx.imports, asset.type || 'pavement') || missing('لم تُستورد أسعار الوحدات المعتمدة لهذا الإصلاح.');
  }
  return out;
}

// ---------------------------------------------------------------- the whole asset state
export function assetState(asset, reports, repairs, ctx, cfg, nearby = []) {
  const repsOpen = openReports(reports, repairs, ctx.asof, 12);
  const flags = changeFlags(reports, repairs, cfg.params);
  const imp = importance(asset, cfg);
  const segFlags = [...new Set(flags.flatMap((x) => x.flags.map((f) => f.flag)))].sort(cmp);
  const at = cfg.asset_types.types[asset.type || 'pavement'] || {};
  return {
    asset, asset_type: asset.type || 'pavement', asset_type_ar: at.ar ?? null, asof: ctx.asof,
    reports: [...reports].sort(byTime), open_report_ids: repsOpen.map((x) => x.id),
    history: historyByMonth(reports), flags, asset_flags: segFlags,
    condition: condition(asset, reports, repairs, ctx, cfg),
    importance: imp, priority: priority(repsOpen, imp, ctx, cfg),
    area: areaContext(asset, ctx),
    root_causes: rootCauses(asset, repsOpen, flags, nearby, ctx, cfg),
    weather: { rainy_months: ctx.climate.rainy_months, rain: nextRainStart(ctx), rel_elev_m: asset.rel_elev_m ?? null, source: ctx.climate.source },
    repairs: [...repairs].sort(byKeys((x) => x.date || '')),
    recurring: segFlags.includes('recurring_failure'),
    segment_prediction: missing(cfg.params.prediction.segment_level_missing_ar),
  };
}

export function rank(states, limit = 20) {
  const key = (st) => [st.priority.available ? 0 : 1, -(st.priority.index || 0), -st.open_report_ids.length, -st.importance.score, st.asset.id];
  return [...states].sort((a, b) => { const ka = key(a), kb = key(b); for (let i = 0; i < ka.length; i++) { const c = cmp(ka[i], kb[i]); if (c) return c; } return 0; })
    .slice(0, limit).map((st, i) => ({
      rank: i + 1, asset_id: st.asset.id, asset_type: st.asset_type, name: st.asset.name ?? null, hood: st.asset.hood ?? null, hood_ar: st.asset.hood_ar ?? null, cls: st.asset.cls ?? null,
      priority_ar: st.priority.available ? st.priority.level_ar : null, priority_index: st.priority.index ?? null,
      importance: st.importance.score, open_reports: st.open_report_ids.length, flags: st.asset_flags,
    }));
}

// ---------------------------------------------------------------- budget (needs imported real prices and progression)
export function budgetItems(states, ctx, cfg) {
  const imports = ctx.imports || {};
  if (!imports.unit_rates || !imports.progression || !Object.keys(imports.unit_rates).length || !Object.keys(imports.progression).length) {
    return missing(cfg.params.budget.missing_ar, ['unit_rates', 'progression']);
  }
  const B = cfg.params.budget, items = [], skipped = [];
  for (const st of states) {
    const reps = st.reports.filter((x) => st.open_report_ids.includes(x.id));
    const sev = currentSeverity(reps);
    if (!sev || sev === 'below') continue;
    const at = st.asset_type, code = TREATMENT_BY_SEV[sev];
    const now = unitCost(code, imports, at), late = unitCost('full_depth_repair', imports, at), prog = imports.progression[`${at}:${sev}`];
    if (!(now && late && prog)) { skipped.push(st.asset.id); continue; }
    const m = prog.months, p = [clip(B.horizon_months / m[1], 0, 1), clip(B.horizon_months / m[0], 0, 1)];
    const avoided = [Math.max(0, late.sar[0] * p[0] - now.sar[1]), Math.max(0, late.sar[1] * p[1] - now.sar[0])];
    const cmid = (now.sar[0] + now.sar[1]) / 2, amid = (avoided[0] + avoided[1]) / 2;
    items.push({ asset_id: st.asset.id, asset_type: at, name: st.asset.name ?? null, hood: st.asset.hood || '—', treatment: code,
      cost_sar: now.sar, avoided_sar: [r(avoided[0]), r(avoided[1])], value_per_sar: cmid ? r(amid / cmid, 3) : 0, cost_mid: r(cmid),
      sources: [now.source, prog.source] });
  }
  return { available: true, items, skipped_no_rate: skipped };
}

export function allocate(items, budget, cfg, fair = true) {
  const B = cfg.params.budget;
  let left = budget;
  const floorCap = fair ? budget * B.floor_share : 0;
  const byHood = {};
  for (const x of items) (byHood[x.hood] ||= []).push(x);
  const byValue = byKeys((x) => -x.value_per_sar, (x) => x.asset_id);
  for (const v of Object.values(byHood)) v.sort(byValue);
  const funded = {}, floorHoods = [], missed = [];
  let used = 0;
  if (fair) {
    const hoods = Object.entries(byHood).sort((a, b) => cmp(-a[1][0].value_per_sar, -b[1][0].value_per_sar) || cmp(a[0], b[0]));
    for (const [hood, xs] of hoods) {
      const best = xs[0];
      if (used + best.cost_mid <= floorCap && best.cost_mid <= left) { funded[best.asset_id] = 'floor'; used += best.cost_mid; left -= best.cost_mid; floorHoods.push(hood); }
      else missed.push(hood);
    }
  }
  for (const x of [...items].sort(byValue)) if (!(x.asset_id in funded) && x.cost_mid <= left) { funded[x.asset_id] = 'value'; left -= x.cost_mid; }
  const rows = [...items].sort((a, b) => cmp(a.asset_id in funded ? 0 : 1, b.asset_id in funded ? 0 : 1) || byValue(a, b))
    .map((x) => ({ ...x, funded: x.asset_id in funded, why: funded[x.asset_id] || 'budget' }));
  const perHood = Object.keys(byHood).sort(cmp).map((h) => ({ hood: h, items: byHood[h].length,
    funded: byHood[h].filter((x) => x.asset_id in funded).length,
    spent_sar: r(byHood[h].filter((x) => x.asset_id in funded).reduce((a, x) => a + x.cost_mid, 0)) }));
  return { available: true, budget_sar: r(budget), spent_sar: r(budget - left), left_sar: r(left), fair, floor_share: B.floor_share,
    floor_sar: r(used), rule_ar: B.rule_ar, floor_hoods: floorHoods, hoods_without_floor: missed, per_hood: perHood, rows,
    neglected_hoods: perHood.filter((p) => p.funded === 0).map((p) => p.hood) };
}

export function contractorEvidence(st) {
  const failed = st.reports.filter((x) => x.failed_repair).map((x) => x.id);
  const rows = [];
  for (const rep of st.repairs) {
    if (!rep.contractor) continue;
    const after = st.reports.filter((x) => x.failed_repair && rep.date && day(x.created_at) > day(rep.date)).map((x) => x.id);
    rows.push({ contractor: rep.contractor, repair_date: rep.date ?? null, treatment: rep.treatment ?? null, source: rep.source ?? null, failed_repair_reports_after: after });
  }
  const out = { failed_repair_reports: failed, attributed: rows };
  if (!rows.length) {
    return Object.assign(out, missing(failed.length ? 'لا سجل إصلاح مستورد يربط مقاولًا بهذا الأصل، فلا يُنسب أي ضرر لمقاول.'
      : 'لا بلاغات «داخل ترقيع سابق» ولا سجلات إصلاح لهذا الأصل.'), { failed_repair_reports: failed });
  }
  return Object.assign(out, { available: true, note_ar: 'دليل من بلاغات راصد وسجلات الإصلاح المستوردة؛ لا حكم على مقاول قبل اعتماد مهندس.' });
}

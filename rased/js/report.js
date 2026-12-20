// Report outputs: inspection overlay, cross-section chart, report JSON (the schema in
// PLAN.md / the brief), and the report card PNG in the SAHOOD identity.
import { SEVERITY_SOURCE, TREATMENT, SEVERITY_NAME_AR } from './rules.js';
import { demoSource } from './demo.js';
import { LIMITS, DEPTH_HIDDEN_AR, LATERAL_HIDDEN_AR, AREA_ONLY_AR, BOTH_HIDDEN_AR, PRELIM_SEVERITY_AR, PENDING_INSPECTOR_AR, countedSeverityAr,
  SCAN_SEVERITY_AR, SCAN_LABEL_AR, NO_COST_SCAN_AR, scanMetrics, shownSeverity, REC_NEEDS_SCAN_AR, recommendationShown, recSourceAr } from './plausibility.js';
import { VOID, IN_PATCH } from './surface.js';

// Rased no longer estimates depth from a photo (licence fix F1, 2026-12-09).
export const NO_PHOTO_SEV_AR = 'تقدير الخطورة من الصورة غير متاح';
export const NO_PHOTO_DEPTH_AR = 'لا يقدّر راصد العمق من صورة: القياس بمسح ثلاثي الأبعاد أو في الموقع.';

/** Treatment for the report: the void's urgent field check overrides the severity table. */
export function treatmentFor(s, top) {
  if (s.surfaceInfo?.cls === VOID.code) return { ...VOID.treatment, source: 'Rased rule (owner decision 2026-11-30): subsurface void → field inspection' };
  return top ? TREATMENT[top] : null;
}

export const COLORS = {
  bg: '#2A1F17', surface: '#35281E', line: '#524032', beige: '#DFC7A2', text: '#F1E8D7', text2: '#BDB1A1',
  low: '#E8B931', medium: '#F08A3C', high: '#E5484D', none: '#B8AFA3',
};
export const FONT_AR = '"IBM Plex Sans Arabic", system-ui, sans-serif';
export const FONT_NUM = 'Inter, "IBM Plex Sans Arabic", system-ui, sans-serif';

/** Western digits, fixed decimals, no grouping surprises. */
export function fmt(v, digits = 1) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/**
 * A {lo, mid, hi} range as "lo–hi", or one number when both ends round the same. Wrapped in a
 * left-to-right isolate (U+2066…U+2069): inside Arabic text a bare "11–451" would be shown
 * reversed, because the dash between two numbers takes the paragraph's direction.
 */
export function fmtRange(v, digits = 1) {
  if (!v || !Number.isFinite(v.lo) || !Number.isFinite(v.hi)) return '—';
  const a = fmt(v.lo, digits), b = fmt(v.hi, digits);
  return `⁦${a === b ? a : `${a}–${b}`}⁩`;
}

export function severityColor(sev) { return COLORS[sev] || COLORS.none; }

/** Draw the photo with the pothole mask, rim and labelled box. */
export function drawOverlay(ctx, photo, r, label, sev, crop = null) {
  const src = crop || { x: 0, y: 0, w: photo.width, h: photo.height };
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const k = Math.max(W / src.w, H / src.h);
  const ox = (W - src.w * k) / 2, oy = (H - src.h * k) / 2;
  const X = (x) => ox + (x - src.x) * k, Y = (y) => oy + (y - src.y) * k;
  ctx.save();
  ctx.fillStyle = COLORS.bg; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(photo, src.x, src.y, src.w, src.h, ox, oy, src.w * k, src.h * k);
  const color = severityColor(sev);
  // Mask fill at reduced opacity.
  const { region, mask } = r;
  const m = document.createElement('canvas'); m.width = region.w; m.height = region.h;
  const mg = m.getContext('2d'); const id = mg.createImageData(region.w, region.h);
  const [cr, cg, cb] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < mask.length; i++) if (mask[i]) { id.data[i * 4] = cr; id.data[i * 4 + 1] = cg; id.data[i * 4 + 2] = cb; id.data[i * 4 + 3] = 90; }
  mg.putImageData(id, 0, 0);
  ctx.drawImage(m, X(region.x), Y(region.y), region.w * k, region.h * k);
  // Rim points (neutral when the depth signal was too weak to find a rim).
  ctx.fillStyle = r.weakSignal ? COLORS.none : COLORS.high;
  const dot = Math.max(1.5, 1.6 * k);
  for (const [x, y] of r.rim) { ctx.beginPath(); ctx.arc(X(x + region.x), Y(y + region.y), dot, 0, Math.PI * 2); ctx.fill(); }
  // Box and label.
  const b = r.box, lw = Math.max(2, 2 * k);
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.strokeRect(X(b.x), Y(b.y), b.w * k, b.h * k);
  const fs = Math.max(13, Math.round(14 * Math.min(2.2, k)));
  ctx.font = `600 ${fs}px ${FONT_AR}`; ctx.direction = 'rtl'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(label).width, ph = fs * 1.7, pw = tw + fs * 1.2;
  let lx = X(b.x + b.w) - pw, ly = Y(b.y) - ph - 4;
  if (ly < 4) ly = Y(b.y + b.h) + 4;
  lx = Math.max(4, Math.min(W - pw - 4, lx));
  ctx.fillStyle = color; roundRect(ctx, lx, ly, pw, ph, 4); ctx.fill();
  ctx.fillStyle = COLORS.bg; ctx.textAlign = 'right';
  ctx.fillText(label, lx + pw - fs * 0.6, ly + ph / 2 + 1);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
}

/** Region around the pothole used for crops (card, thumbnails). */
export function cropAround(r, photo, aspect) {
  const b = r.box, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  let w = Math.max(b.w, b.h * aspect) * 1.9, h = w / aspect;
  w = Math.min(w, photo.width); h = Math.min(h, photo.height);
  if (w / h > aspect) w = h * aspect; else h = w / aspect;
  const x = Math.max(0, Math.min(photo.width - w, cx - w / 2)), y = Math.max(0, Math.min(photo.height - h, cy - h / 2));
  return { x, y, w, h };
}

/** Cross-section chart as SVG elements (no HTML strings). */
export function profileSVG(r) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  const W = 640, H = 200, P = { l: 48, r: 16, t: 16, b: 34 };
  const hasScale = !!r.depthCm && !r.weakSignal;
  const pts = r.profile.map((p) => ({ s: hasScale ? p.s : p.t, v: hasScale ? p.v : p.rel })).filter((p) => Number.isFinite(p.v));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'مقطع عرضي يمرّ بأعمق نقطة على امتداد طول الحفرة' });
  if (pts.length < 2) return svg;
  const s0 = pts[0].s, s1 = pts[pts.length - 1].s;
  const vmax = Math.max(1e-6, ...pts.map((p) => p.v)), vmin = Math.min(0, ...pts.map((p) => p.v));
  // Time and distance read left to right (identity rule), so this chart is drawn LTR.
  const x = (s) => P.l + ((s - s0) / (s1 - s0 || 1)) * (W - P.l - P.r);
  const y = (v) => P.t + ((v - vmin) / (vmax - vmin || 1)) * (H - P.t - P.b);
  svg.append(el('line', { x1: P.l, x2: W - P.r, y1: y(0), y2: y(0), class: 'pf-surface' }));
  let d = `M${x(pts[0].s)},${y(0)}`;
  for (const p of pts) d += ` L${x(p.s).toFixed(1)},${y(p.v).toFixed(1)}`;
  d += ` L${x(pts[pts.length - 1].s)},${y(0)} Z`;
  svg.append(el('path', { d, class: 'pf-fill' }));
  let line = '';
  pts.forEach((p, i) => { line += `${i ? 'L' : 'M'}${x(p.s).toFixed(1)},${y(p.v).toFixed(1)} `; });
  svg.append(el('path', { d: line, class: 'pf-line' }));
  const ticks = hasScale ? [0, vmax / 2, vmax] : [];
  for (const t of ticks) {
    svg.append(el('line', { x1: P.l - 4, x2: P.l, y1: y(t), y2: y(t), class: 'pf-tick' }));
    const tx = el('text', { x: P.l - 8, y: y(t) + 4, class: 'pf-label', 'text-anchor': 'end' });
    tx.textContent = fmt(t, 1);
    svg.append(tx);
  }
  const unit = el('text', { x: 4, y: 12, class: 'pf-label' });
  unit.textContent = hasScale ? 'cm' : 'rel';
  svg.append(unit);
  const len = el('text', { x: W - P.r, y: H - 8, class: 'pf-label', 'text-anchor': 'end' });
  len.textContent = hasScale ? `${fmt(s1 - s0, 0)} cm` : '';
  svg.append(len);
  return svg;
}

/**
 * Report JSON following the schema in the brief. Fast-mode reports are always estimates
 * and always require human review before they can count for anything.
 */
export function buildReport(s) {
  const r = s.result, m = s.metrics || {}, sev = s.severity, sc = s.scale;
  const top = sev.top || sev.severity || null;
  const t = treatmentFor(s, top);
  const sf = s.surfaceInfo || { cls: null, notes_ar: [], flags: [] };
  const mid = (k, d = 1) => round(m[k]?.mid, d);
  const span = (v, d = 1) => (v ? [round(v.lo, d), round(v.hi, d)] : null);
  const triple = (v, d = 1) => (v ? [round(v.lo, d), round(v.mid, d), round(v.hi, d)] : null);
  const mc = (sc.cues || []).find((c) => c.id === 'metric_model');
  return {
    id: s.reportId,
    created_at: s.createdAt,
    source: 'mobile',
    mode: 'fast_on_device',
    demo: !!s.demo,
    demo_source: demoSource(s.demo)?.id || null,
    gps: s.gps || null,
    capture: s.sensor ? { tilt_source: s.sensor.source, pitch_deg: round(s.sensor.pitchDeg), samples: s.sensor.samples } : { tilt_source: null },
    defects: [{
      type: sf.cls || (r.noDepth ? 'unmeasured_region' : r.weakSignal ? 'unclear_surface_defect' : 'pothole'),
      // Inspector-confirmed classes (js/surface.js). A void hides its depth: no depth, area,
      // volume or cost is reported for it.
      surface: {
        subsurface_void: sf.cls === VOID.code, void_cue: s.surfaceCue || null, void_auto_suggested: !!s.surfaceCue?.suspect,
        inside_earlier_patch: !!s.surface?.inPatch,
        notes_ar: sf.notes_ar, flags: sf.flags,
        contractor_scorecard: s.surface?.inPatch ? { failed_repair: true, note_ar: IN_PATCH.scorecard_ar } : null,
      },
      bbox: [r.box.x, r.box.y, r.box.w, r.box.h],
      mask: { encoding: 'not_included_fast_mode', pixels: r.maskCount, source: r.maskSource },
      // Middle of each range; the ranges below are the result, these are for sorting only.
      measurements: {
        max_depth_cm: mid('max_depth_cm'), avg_depth_cm: mid('avg_depth_cm'),
        length_cm: mid('length_cm'), width_cm: mid('width_cm'),
        area_m2: mid('area_m2', 3), volume_l: mid('volume_l'),
        crack_length_m: null, crack_width_mm: null,
      },
      measurement_ranges: Object.fromEntries(Object.keys(m).map((k) => [k, span(m[k], k === 'area_m2' ? 3 : 1)])),
      // Floor hidden (js/recalc.js): max_depth_cm is a lower bound ([X, X] = «لا يقل عن X»).
      max_depth_is_lower_bound: !!m.max_depth_cm?.lowerBound,
      // Plausibility gate (js/plausibility.js): what this photo cannot support is not reported.
      measurement_gate: s.gate ? {
        depth: s.gate.depth, lateral: s.gate.lateral, hidden: s.gate.hidden,
        limits: { depth: { min_confidence: LIMITS.depth.minConfidence, cap_cm: LIMITS.depth.capCm, cap_source: LIMITS.depth.capSource },
          lateral: { min_confidence: LIMITS.lateral.minConfidence, cap_cm: LIMITS.lateral.capCm, cap_source: LIMITS.lateral.capSource } },
        message_ar: s.gate.depth.shown ? (s.gate.lateral.shown ? null : LATERAL_HIDDEN_AR) : s.gate.lateral.shown ? DEPTH_HIDDEN_AR : BOTH_HIDDEN_AR,
      } : null,
      recalc: s.recalc?.on ? {
        winner: s.recalc.winner, outline_from: s.recalc.outlineFrom || s.recalc.winner, candidates: s.recalc.candidates, agree: s.recalc.agree, of: s.recalc.of,
        zoomed: s.recalc.zoomed, zoom_source_px: s.recalc.zoom?.sourcePx || null, full_resolution: !!s.recalc.zoom?.fullRes,
        perspective_corrected: s.recalc.rectified, lower_bound: s.recalc.lowerBound, retake_reason_ar: s.recalc.retakeAr,
      } : null,
      pending_measurement: s.pending,
      estimated: true,
      confidence: { scale: round(sc.confidence, 2), mask: round(r.confidence?.mask, 2), depth_signal_snr: round(r.snr, 2) },
      // No depth model on the device (licence fix F1): no relative depth, so no ratios here.
      relative: r.relStats ? { depth_ratio_p95: round(r.relStats.p95, 4), depth_ratio_mean: round(r.relStats.mean, 4), mask_px: r.maskCount, length_px: round(r.rectPx?.length), width_px: round(r.rectPx?.width) } : null,
      scale_method: sc.method,
      scale_detail: {
        camera_distance_cm: triple(sc.zCm, 0), view_angle_deg: triple(sc.thetaDeg, 0),
        cues: [...new Set([...(sc.zCm.sources || []), ...(sc.thetaDeg?.sources || [])])],
        cues_agree: sc.agree, focal_px: round(sc.focalPx),
        metric_cue: mc ? { camera_distance_cm: round(mc.zCm.mid, 0), camera_height_cm: round(mc.heightCm, 0), view_angle_deg: round(mc.thetaDeg, 0), plausible: mc.sane } : null,
        ...(sc.detail || {}),
      },
      severity: sev.severity,
      severity_band: sev.band ? { from: sev.band.from, to: sev.band.to } : null,
      severity_provisional: true,
      // photo: a first estimate; from an imported scan's numbers: built on a measurement. The inspector confirms either.
      severity_label_ar: sev.label_ar || PRELIM_SEVERITY_AR,
      scan_measurement: sev.label_ar === SCAN_SEVERITY_AR ? (() => {
        const sm = scanMetrics(s.scanMeasure), q = s.scanMeasure;
        return { source_ar: SCAN_LABEL_AR, max_depth_cm: triple(sm.max_depth_cm, 2), length_cm: triple(sm.length_cm), width_cm: triple(sm.width_cm),
          area_m2: round(sm.area_m2.mid, 4), volume_l: round(sm.volume_l.mid, 2), reference: q.reference || null, ring: q.ring || null, picked: q.picked || null, cost: null, cost_note_ar: NO_COST_SCAN_AR };
      })() : null,
      // the severity that counts: the inspector's choice, or null («بانتظار تأكيد المفتش»)
      inspector_severity: s.inspectorSeverity || null, severity_counted_ar: s.inspectorSeverity ? countedSeverityAr(s.inspectorSeverity) : PENDING_INSPECTOR_AR,
      severity_reason: sev.reason,
      severity_source: SEVERITY_SOURCE,
      treatment: t ? t.code : null,
      treatment_basis: t && sev.band && !sev.band.single ? 'upper_end_of_band' : t ? 'band' : null,
      treatment_source: t ? t.source : null,
      material_kg: s.cost ? span(s.cost.mass_kg, 0) : null,
      cost: s.cost ? {
        mix: s.cost.mix, mass_kg: span(s.cost.mass_kg, 0), bags_25kg: s.cost.bags ? [s.cost.bags.lo, s.cost.bags.hi] : null,
        material_sar: span(s.cost.material_sar, 0), labour_equipment_sar: span(s.cost.labour_sar, 0), total_sar: span(s.cost.total_sar, 0),
        currency: s.cost.currency, basis: 'volume range × density × compaction × waste; unit prices from config/costs.json',
        status: s.cost.status,
      } : null,
      flags: r.flags,
    }],
    calibration: s.calibration ? {
      reference_cm: s.calibration.reference_cm, measured_max_depth_cm: s.calibration.measured_depth_cm,
      marker_free_estimate: s.calibration.estimate ? Object.fromEntries(Object.entries(s.calibration.estimate).map(([k, v]) => [k, triple(v, k === 'area_m2' ? 3 : 1)])) : null,
    } : undefined,
    agent: s.agent ? {
      mode: 'server_agent',
      job_id: s.agent.job_id,
      decision: s.agent.decision,
      narrative_ar: s.agent.narrative_ar,
      narrative_source: s.agent.narrative_source,
      provider: s.agent.report?.agent?.provider || null,
      tools: s.agent.steps.map((st) => ({ tool: st.tool, phase: st.phase, ok: st.ok, summary_ar: st.summary_ar })),
      flags: s.agent.flags,
      server_measurements: s.agent.report?.defects?.[0]?.measurement_ranges || null,
      server_severity_band: s.agent.report?.defects?.[0]?.severity_band || null,
      server_cost: s.agent.report?.defects?.[0]?.cost || null,
      rationale_ar: s.rationaleAr,
      quality_checks: s.qualityChecks,
      human_approval_required: true,
    } : {
      mode: 'on_device_rules',
      rationale_ar: s.rationaleAr,
      quality_checks: s.qualityChecks,
      human_approval_required: true,
      note: 'No LLM: rationale generated by fixed rules on the device.',
    },
    media: {
      photo: s.photoName, overlay_png: `${s.reportId}-overlay.png`, card_png: `${s.reportId}-card.png`,
      model_ply: `${s.reportId}.ply`, model_glb: `${s.reportId}.glb`,
    },
    integrity: { sha256: s.sha256, server_received_at: null, capture_signature: null },
    status: 'new',
    before_after: { repair_photo: null, closure_pct: null },
    method: {
      depth_model: null,
      depth_from_photo: 'not_available',
      assumptions: [
        '26 mm-equivalent lens',
        'hand-held phone 110-160 cm above the road (TODO: verify)',
      ],
      timings_ms: s.timings,
    },
  };
}

function round(v, d = 1) { return Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null; }

/**
 * The words and numbers of a report, shared by the card PNG and the PDF so they never disagree. The
 * depth-honesty rule lives here: a value the plausibility gate hid reads «غير مقيس» (never a number), a depth
 * whose floor is hidden reads «≥ X», a void has no depth at all, and a photo with no depth estimate gives no centimetres.
 */
export function reportTexts(s) {
  const isVoid = s.surfaceInfo?.cls === VOID.code;
  // With a pothole measured on an imported scan, the card follows the scan: its severity, its numbers, its label.
  const sm = isVoid ? null : scanMetrics(s.scanMeasure), scanOn = !!sm;
  const sevS = scanOn ? shownSeverity(s) : s.severity;
  const top = sevS?.top || sevS?.severity || null;
  const weak = !!s.result?.weakSignal && !isVoid && !scanOn;
  const m = s.metrics || {};
  const reason = sevS?.reason;
  const depthHidden = !isVoid && !!s.gate && !s.gate.depth.shown;
  const title0 = isVoid ? VOID.ar : weak ? NO_PHOTO_SEV_AR
    : reason === 'scan' ? `الخطورة ${s.bandAr}`
    : reason === 'scan_unclassified' ? 'الخطورة غير مصنّفة من المسح'
    : reason === 'area_only' ? `الخطورة ${s.bandAr} (${AREA_ONLY_AR})`
    : reason === 'not_measurable' ? 'الخطورة غير مصنّفة: القياس غير ممكن من هذه الصورة'
    : s.bandAr ? `الخطورة ${s.bandAr} (تقديري)` : 'الخطورة بانتظار القياس';
  // a severity read from the photo is a first estimate the inspector confirms (owner, 2026-12-02)
  const prelim = !weak && !scanOn && (isVoid || reason === 'area_only' || !!s.bandAr);
  // from a scan's numbers: built on a measurement, and still the inspector's to confirm (same words as the agent)
  const title = prelim ? `${title0} · ${PRELIM_SEVERITY_AR}` : reason === 'scan' ? `${title0} · ${SCAN_SEVERITY_AR}` : title0;
  const counted_ar = `الخطورة المعتمدة: ${countedSeverityAr(s.inspectorSeverity)}`;
  const sub0 = isVoid ? 'العمق مخفي تحت الأسفلت، فلا يُقدَّر من صورة: الخطورة عالية حتى الفحص الميداني.'
    : scanOn ? `الأرقام ${SCAN_LABEL_AR}، والفئة وفق ${SEVERITY_NAME_AR}، بانتظار التحقق من الكود السعودي`
    : depthHidden && !s.gate.lateral.shown ? BOTH_HIDDEN_AR
    : depthHidden ? DEPTH_HIDDEN_AR
    : s.gate && !s.gate.lateral.shown ? LATERAL_HIDDEN_AR
    : m.max_depth_cm?.lowerBound ? `قاع الحفرة غير ظاهر من هذه الزاوية: العمق لا يقل عن ${fmt(m.max_depth_cm.lo, 1)} سم.`
    : weak ? NO_PHOTO_DEPTH_AR
      : `فئة مؤقتة من نطاق القياس وفق ${SEVERITY_NAME_AR}، بانتظار التحقق من الكود السعودي`;
  const sub = s.surface?.inPatch ? `${sub0} ${IN_PATCH.ar}.` : sub0;
  const hid = (k, v) => (!isVoid && s.gate?.hidden?.includes(k) ? 'غير مقيس' : v);
  const cells = scanOn ? [
    ['أقصى عمق', fmtRange(sm.max_depth_cm), 'سم'], ['متوسط العمق', '—', 'سم'], ['الطول', fmtRange(sm.length_cm, 0), 'سم'],
    ['العرض', fmtRange(sm.width_cm, 0), 'سم'], ['المساحة', fmtRange(sm.area_m2, 2), 'م²'], ['الحجم', fmtRange(sm.volume_l), 'لتر'],
  ] : [
    ['أقصى عمق', hid('max_depth_cm', m.max_depth_cm?.lowerBound ? `≥ ${fmt(m.max_depth_cm.lo, 1)}` : fmtRange(m.max_depth_cm)), 'سم'], ['متوسط العمق', hid('avg_depth_cm', fmtRange(m.avg_depth_cm)), 'سم'], ['الطول', hid('length_cm', fmtRange(m.length_cm, 0)), 'سم'],
    ['العرض', hid('width_cm', fmtRange(m.width_cm, 0)), 'سم'], ['المساحة', hid('area_m2', fmtRange(m.area_m2, 2)), 'م²'], ['الحجم', hid('volume_l', fmtRange(m.volume_l)), 'لتر'],
  ];
  const t = treatmentFor(s, top);
  // Display-only guard (owner, 2026-12-04; plausibility.js recommendationShown): the card and the PDF render no
  // depth-based recommendation without an accepted 3D scan; `t` itself is computed as before.
  const recOk = recommendationShown(s);
  const treatment = !recOk ? REC_NEEDS_SCAN_AR : t ? `المعالجة المقترحة: ${t.ar}` : weak ? 'المعالجة: بعد القياس في الموقع'
    : s.bandAr ? 'المعالجة: لا شيء الآن، دون حد التصنيف' : 'المعالجة: بعد القياس';
  // The cost only with a measured depth; its label comes from config/costs.json (one place).
  const measured = !!m.max_depth_cm && !depthHidden && !m.max_depth_cm.lowerBound && !weak && !isVoid;
  const costLine = scanOn ? (t ? `${NO_COST_SCAN_AR}.` : '') : s.cost && measured ? `${s.cost.label_ar}: ${fmtRange(s.cost.mass_kg, 0)} كغ · الكلفة ${fmtRange(s.cost.total_sar, 0)} ريال — ${s.cost.status}`
    : t ? 'لا كلفة ولا كمية خلطة دون عمق مقيس.' : '';
  const photoSource = !s.demo ? 'صورة من جوال المستخدم، حُلّلت على الجهاز.' : `عرض تجريبي · ${demoSource(s.demo).ar}`;
  return {
    top, title, sub, counted_ar, cells, treatment, costLine, photoSource,
    damage_ar: isVoid ? VOID.ar : weak ? 'يحدّده المفتّش' : 'حفرة',
    in_patch: !!s.surface?.inPatch, in_patch_ar: s.surface?.inPatch ? IN_PATCH.ar : '',
    treatment_detail: !recOk ? '' : `${t?.detail_ar || ''}${t && scanOn ? ` ${recSourceAr(s)}` : ''}`.trim(), treatment_source: recOk ? t?.source || '' : '',
    severity_source: top || s.bandAr ? `${SEVERITY_SOURCE.document}، ${SEVERITY_SOURCE.location}` : '',
  };
}

async function loadImage(src) {
  const i = new Image(); i.src = src; await i.decode(); return i;
}

/** Report card PNG, 1080 x 1350, in the SAHOOD identity. */
export async function renderCard(s, view3d) {
  await Promise.all([
    document.fonts.load(`600 52px "IBM Plex Sans Arabic"`), document.fonts.load(`400 24px "IBM Plex Sans Arabic"`),
    document.fonts.load('600 44px Inter'), document.fonts.load('400 20px "IBM Plex Mono"'),
  ]).catch(() => {});
  const W = 1080, H = 1350, P = 64;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = COLORS.bg; g.fillRect(0, 0, W, H);
  g.direction = 'rtl'; g.textBaseline = 'alphabetic';
  const R = W - P; // right edge, text starts here in RTL

  try {
    const logo = await loadImage(new URL('../../brand/assets/logo-secondary-dark.png', import.meta.url).href);
    const lh = 64, lw = logo.naturalWidth * (lh / logo.naturalHeight);
    g.drawImage(logo, R - lw, P - 8, lw, lh);
  } catch { /* the card stays valid without the logo */ }
  g.textAlign = 'left'; g.direction = 'ltr';
  g.fillStyle = COLORS.text2; g.font = `400 22px ${FONT_NUM}`;
  const t0 = new Date(s.createdAt), pad = (n) => String(n).padStart(2, '0');
  g.fillText(`${t0.getFullYear()}-${pad(t0.getMonth() + 1)}-${pad(t0.getDate())}`, P, P + 34);
  g.direction = 'rtl'; g.textAlign = 'right';

  g.fillStyle = COLORS.text; g.font = `600 52px ${FONT_AR}`;
  g.fillText('تقرير فحص حفرة', R, 196);
  g.fillStyle = COLORS.text2; g.font = `400 24px ${FONT_AR}`;
  g.fillText('راصد الحفر · تحليل على الجهاز · كل الأرقام تقديرية', R, 238);

  // Photo with overlay and the 3D view side by side.
  const ph = 380, pw = (W - 2 * P - 16) / 2;
  const top = s.severity.top || s.severity.severity || null;
  const ov = document.createElement('canvas'); ov.width = pw * 2; ov.height = ph * 2;
  drawOverlay(ov.getContext('2d'), s.photo, s.result, s.label, top, cropAround(s.result, s.photo, pw / ph));
  g.save(); roundRect(g, R - pw, 272, pw, ph, 4); g.clip(); g.drawImage(ov, R - pw, 272, pw, ph); g.restore();
  if (view3d) {
    const sw = view3d.width, sh = view3d.height, k = Math.max(pw / sw, ph / sh);
    g.save(); roundRect(g, P, 272, pw, ph, 4); g.clip();
    g.fillStyle = COLORS.bg; g.fillRect(P, 272, pw, ph);
    g.drawImage(view3d, P + (pw - sw * k) / 2, 272 + (ph - sh * k) / 2, sw * k, sh * k);
    g.restore();
  }

  // Severity line.
  let y = 272 + ph + 72;
  const color = severityColor(top);
  g.fillStyle = color; roundRect(g, R - 18, y - 26, 18, 18, top === 'high' ? 0 : top === 'medium' ? 4 : 9); g.fill();
  g.fillStyle = COLORS.text; g.font = `600 34px ${FONT_AR}`;
  const T = reportTexts(s), title = T.title, sub = T.sub, cells = T.cells;
  let tfs = 34;
  do { g.font = `600 ${tfs}px ${FONT_AR}`; tfs -= 1; } while (tfs > 24 && g.measureText(title).width > R - 34 - P);
  g.fillText(title, R - 34, y);
  g.fillStyle = COLORS.text2; g.font = `400 20px ${FONT_AR}`;
  g.fillText(sub, R, y + 36);

  // Measurements grid, 3 x 2, each a range.
  y += 92;
  const cw = (W - 2 * P) / 3;
  cells.forEach(([label, val, unit], i) => {
    const col = i % 3, row = Math.floor(i / 3), x = R - col * cw, yy = y + row * 120;
    g.strokeStyle = COLORS.line; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x - cw + 16, yy - 40); g.lineTo(x, yy - 40); g.stroke();
    g.fillStyle = COLORS.text2; g.font = `400 22px ${FONT_AR}`; g.textAlign = 'right'; g.direction = 'rtl';
    g.fillText(label, x, yy - 6);
    // Number in Inter, unit in Arabic to its left, matching the page.
    g.fillStyle = COLORS.text; g.direction = 'ltr'; g.textAlign = 'right';
    // Ranges are longer than single numbers: shrink to fit the cell with its unit.
    let fs = 44;
    do { g.font = `600 ${fs}px ${FONT_NUM}`; fs -= 2; } while (fs > 26 && g.measureText(val).width > cw - 90);
    if (val === 'غير مقيس') {
      g.fillStyle = COLORS.text2; g.font = `500 30px ${FONT_AR}`; g.direction = 'rtl';
    }
    g.fillText(val, x, yy + 48);
    if (val !== '—' && val !== 'غير مقيس') {
      const vw = g.measureText(val).width;
      g.fillStyle = COLORS.text2; g.font = `400 22px ${FONT_AR}`; g.direction = 'rtl';
      g.fillText(unit, x - vw - 10, yy + 48);
    }
    g.direction = 'rtl';
  });

  // Treatment.
  y += 290;
  g.textAlign = 'right'; g.fillStyle = COLORS.text; g.font = `600 30px ${FONT_AR}`;
  g.fillText(T.treatment, R, y);
  g.fillStyle = COLORS.text2; g.font = `400 22px ${FONT_AR}`;
  if (T.costLine) {
    // Canvas text ignores the LTR isolate around a range, so «301–906» would read reversed: say «301 إلى 906».
    const line = T.costLine.replace(/⁦([\d.,]+)–([\d.,]+)⁩/g, '$1 إلى $2');
    let cfs = 22;
    do { g.font = `400 ${cfs}px ${FONT_AR}`; cfs -= 1; } while (cfs > 15 && g.measureText(line).width > R - P);
    g.fillText(line, R, y + 40);
  }

  // Footer: scale method, demo source, inspector note.
  g.strokeStyle = COLORS.line; g.beginPath(); g.moveTo(P, H - 150); g.lineTo(R, H - 150); g.stroke();
  g.fillStyle = COLORS.text2; g.textAlign = 'right';
  const fit = (text, yy) => {
    let fs = 20;
    do { g.font = `400 ${fs}px ${FONT_AR}`; fs -= 1; } while (fs > 14 && g.measureText(text).width > W - 2 * P);
    g.fillText(text, R, yy);
  };
  fit(`المقياس: ${s.scaleAr}`, H - 112);
  fit(T.photoSource, H - 78);
  fit('يحتاج اعتماد مفتش قبل أي إجراء.', H - 44);
  g.direction = 'ltr'; g.textAlign = 'left'; g.font = `400 18px "IBM Plex Mono", monospace`;
  g.fillText(s.reportId.slice(0, 8).toUpperCase(), P, H - 44);
  return c;
}

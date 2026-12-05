// Rased fast mode: capture → analyse → review → send, all on the device.
// The user brings nothing but a phone: no card, sheet or marker. Metric values come from a
// fused, marker-free scale (js/scale.js) and are always shown as ranges marked «تقديري».
// A hidden calibration mode (?calib=1) adds a tape-measured reference line, only for the
// team's own validation against hand measurements.
import { CONFIG } from './config.js';
import { loadPhoto, waterHint, assessQuality, CaptureError, framingCheck, viewAngleCheck, depthSignalCheck } from './capture.js';
import { measurePothole, scaleFromReference, DEFAULT_FOCAL_FRACTION } from './geometry.js';
import { classifyRange, SEVERITY_AR, TREATMENT } from './rules.js';
import { loadCosts, estimateCost } from './cost.js';
import { fuseScale, calibrationScale, metricRanges, METRIC_FIELDS, metricCue } from './scale.js';
import { DEMOS, loadVppDemos, VPP_CREDIT, EXAMPLE_CAPTION_AR, demoSource } from './demo.js';
import { drawOverlay, profileSVG, buildReport, renderCard, fmt, fmtRange, severityColor, treatmentFor, reportTexts } from './report.js';
import * as audit from './audit.js';
import { voidCue, applySurface, VOID, IN_PATCH } from './surface.js';
import { measureField } from './case-record.js';
import { gateMetrics, severityWithoutDepth, DEPTH_HIDDEN_AR, LATERAL_HIDDEN_AR, AREA_ONLY_AR, BOTH_HIDDEN_AR, REASON_AR, SCAN_LABEL_AR,
  PRELIM_SEVERITY_AR, PENDING_INSPECTOR_AR, SEVERITY_CHOICES, countedSeverityAr,
  SCAN_SEVERITY_AR, NO_COST_SCAN_AR, SCAN_REJECTED_AR, SCAN_REJECT_WHY_AR, scanMetrics, shownSeverity, scanPickedAr, scanGateLines,
  REC_NEEDS_SCAN_AR, recommendationShown, recSourceAr } from './plausibility.js';
import { groundFactors } from './rectify.js';
import { RECALC, STRATEGY_AR, needsZoom, zoomRect, resizeMap, pickWinner, floorHidden, lowerBoundMetrics, retakeReasonAr, canRectify } from './recalc.js';
import { detectPotholes, detectorThreshold } from './detector.js';
import { suggest, afterEdit, confirm as confirmSuggestion, dismiss as dismissSuggestion, isPending, canAnalyse, SUGGESTION_AR, DETECTOR_SCOPE_AR, BOX_KIND_AR } from './suggestion.js';
import { localPhases, agentPhases, normalizeAgent, renderTimeline } from './timeline.js';
import { blurRegions, jpegCopy, publicCopy, cropCanvas } from './privacy.js';
import * as agentApi from './agent-client.js';
import { mountDetectorEval } from './detector-eval-view.js';
import { mountBench } from './bench-view.js';
import { mountSpecsSummary } from './specs-summary.js';
import { purgeOld, deleteAll, noticeHtml, RETENTION_DAYS } from './device-privacy.js';

const $ = (s) => document.querySelector(s);
const STEPS = ['capture', 'analyze', 'review', 'send'];
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const QS = new URLSearchParams(location.search);
const CALIB = QS.has('calib');
const DEBUG = QS.has('debug');
// Demo-safe mode: a recorded golden path, no model, no server, no network (js/golden.js).
const DEMO_SAFE = QS.get('demo') === '1';
// Recalculation for far or low-angle shots (js/recalc.js); ?recalc=0 gives the single-pass result.
const RECALC_ON = QS.get('recalc') !== '0';
// Bird's-eye projection: built and tested, not adopted by default (RECALC_SUMMARY.md: with the
// model's outlines it measured length/width worse than the one-factor correction). ?rectify=1 tries it.
const RECTIFY_ON = QS.get('rectify') === '1';
let golden = null;
const D2R = Math.PI / 180;

const state = {
  step: 'capture', reached: 'capture',
  photo: null, original: null, sha256: null, quality: null, photoName: null,
  demo: null, box: null, boxSource: null, boxScore: null, boxAdjusted: false, ref: null, tool: 'box', sensor: null, agent: null,
  privacy: null, privacyPromise: null, blurBoxes: [], publicCanvas: null,
  depthFor: null, depth: null, metric: null, metricFor: null,
  result: null, severity: null, scale: null, estimate: null, metrics: null, gps: null,
  reportId: null, createdAt: null, cardBlob: null, viewer: null, busy: false,
  // Audit trail (js/audit.js): steps as they happen; sealed with SHA-256 for display/export, stored on save.
  auditEvents: [], auditChain: [], savedChain: null,
  timings: {},
};

// ---------------------------------------------------------------- audit trail
const timesAr = (n) => (n === 2 ? 'مرتين' : n <= 10 ? `${n} مرات` : `${n} مرة`);
function auditNote(step, detail_ar, data = null) {
  state.auditEvents.push({ step, at: new Date().toISOString(), detail_ar, data });
  refreshAudit();
}
/** An inspector edit; repeated edits of the same kind in a row are one step with a count and the last time. */
function auditEdit(kind, base) {
  const ev = state.auditEvents, last = ev[ev.length - 1], at = new Date().toISOString();
  if (last?.step === 'edit' && last.data?.kind === kind) {
    last.at = at; last.data.times += 1; last.detail_ar = `${base} (${timesAr(last.data.times)})`;
  } else ev.push({ step: 'edit', at, detail_ar: base, data: { kind, times: 1 } });
  refreshAudit();
}
let auditSeq = 0;
async function refreshAudit() {
  const seq = ++auditSeq;
  if (!state.reportId) return;
  const by = audit.inspectorName() || null;
  const chain = state.savedChain || await audit.seal(state.reportId, state.auditEvents.map((e) => ({ ...e, by })));
  if (seq !== auditSeq) return;
  state.auditChain = chain;
  const slot = $('#auditSlot');
  if (slot && state.step === 'send') slot.replaceChildren(audit.timelineEl(chain, await audit.verify(chain), { pending: !state.savedChain }));
}

// ---------------------------------------------------------------- timing
// Wall-clock per stage, in ms. Durations only: no image content ever goes into this.
const now = () => performance.now();
async function timed(id, fn) {
  const t0 = now();
  try { return await fn(); } finally { state.timings[id] = Math.round((state.timings[id] || 0) + now() - t0); }
}

// ---------------------------------------------------------------- steps
function setStep(step, focus = true) {
  state.step = step;
  if (STEPS.indexOf(step) > STEPS.indexOf(state.reached)) state.reached = step;
  for (const s of STEPS) $(`#s-${s}`).hidden = s !== step;
  document.querySelectorAll('#steps li').forEach((li) => {
    const s = li.dataset.step, b = li.querySelector('button');
    const done = STEPS.indexOf(s) < STEPS.indexOf(step);
    li.toggleAttribute('data-done', done);
    if (s === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    b.disabled = state.busy || s === step || STEPS.indexOf(s) > STEPS.indexOf(state.reached) || !canEnter(s);
  });
  if (focus) {
    const h = $(`#s-${step} h1`);
    h?.focus({ preventScroll: true });
    $('#main').scrollIntoView({ behavior: RM.matches ? 'auto' : 'smooth', block: 'start' });
  }
  if (step === 'review') state.viewer?.resize();
}

function canEnter(s) {
  if (s === 'capture') return true;
  if (s === 'analyze') return !!state.photo;
  return !!state.result;
}

// ---------------------------------------------------------------- capture
async function takePhoto(file, demo = null, sensor = null) {
  showError('#capErr', null);
  try {
    // loadPhoto redraws the image into a canvas: from here on only those pixels are used,
    // so EXIF (GPS, camera, time) never reaches the overlay, card, models or report.
    const t0 = now();
    const p = await loadPhoto(file);
    // Local demo boxes are given in original pixels; CPRID boxes already match the working size.
    const k = demo?.size ? p.canvas.width / demo.size.w : 1;
    const scaleBox = (b) => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
    Object.assign(state, {
      photo: p.canvas, full: p.full, original: p.original, sha256: p.sha256, exif: p.exif, quality: p.quality, recalc: null, refMeasure: null, scanMeasure: null, inspectorSeverity: null,
      photoName: demo ? `${demo.id}.jpg` : 'photo', demo, sensor,
      box: demo ? scaleBox(demo.box) : null, boxSource: demo ? 'demo' : null, boxScore: null, boxAdjusted: false, detectorTop: null, ref: null,
      depthFor: null, depth: null, metric: null, metricFor: null, result: null, agent: null,
      privacy: null, privacyPromise: null, blurBoxes: [], publicCanvas: null,
      timings: { photo_decode: Math.round(now() - t0) },
      reportId: null, createdAt: null, auditChain: [], savedChain: null, saved: null,
      ...forgetLocation(),
      auditEvents: [{ step: 'capture', at: new Date().toISOString(), data: { photo_sha256: p.sha256 || null },
        detail_ar: demo ? `صورة مثال منشورة · ${demoSource(demo).ar}` : 'صورة أُدخلت على هذا الجهاز' }],
    });
    $('#demoFlag').hidden = !demo;
    // Caption: «نموذج أولي» only (owner, 2026-12-05); the VPP credit is in «المصادر» (specs and «عن المنظومة»),
    // on each tile's accessible name, on the report card and in the report JSON.
    if (demo) $('#demoFlagText').textContent = demo.kind === 'vpp' ? EXAMPLE_CAPTION_AR : `عرض تجريبي · ${demoSource(demo).ar}`;
    renderQuality();
    state.reached = 'analyze';
    setTool('box');
    // Detector hook: when fine-tuned weights exist, a found pothole pre-fills the box. It runs in
    // the background so the photo shows at once; a box the user draws first always wins.
    if (!state.box) proposeDetectorBox(state.photo);
    if (DEMO_SAFE && demo?.golden && golden) {
      // Golden path: the recorded box and depth; nothing is loaded or computed by a model.
      const m = golden.meta;
      if (p.canvas.width !== m.photo_size[0] || p.canvas.height !== m.photo_size[1]) throw new Error('golden photo size mismatch');
      const c = m.crop;
      Object.assign(state, {
        box: { ...m.box }, boxSource: 'demo',
        depth: { depth: golden.depth, W: m.W, H: m.H, crop: c, timings: {}, modelInput: m.model_input, backend: `مسجّل مسبقًا (${m.backend}، ${m.recorded})` },
        depthFor: state.photo, depthKey: `${c.x},${c.y},${c.w},${c.h}`,
      });
      // The recorded photo is a published sample: no detector runs (nothing may download here),
      // and exports still use the crop only.
      const roi = cropRect(state.box, state.photo);
      state.privacy = { faces: [], plates: [], texts: [], ok: true, ms: 0, precomputed: true, roi, key: roiKey(roi) };
      state.privacyPromise = Promise.resolve(state.privacy);
      drawStage(); updateRunState(); setStep('analyze'); renderPrivacyNote();
      $('#toolHint').textContent = 'العرض التجريبي: المربع محدد مسبقًا وثابت، وخريطة العمق محفوظة. اضغط «حلّل الحفرة».';
      return;
    }
    drawStage();
    updateRunState();
    setStep('analyze');
    if ((!state.box && (CONFIG.AUTO_PROPOSE || QS.has('autobox'))) || QS.has('autoeval')) {
      // Experimental (off by default, see config.js): propose a box from a whole-photo depth run.
      autoPropose(state.photo);
    } else {
      // Load the model (and compile GPU shaders) while the user checks the box.
      // No box yet on a user's own photo: warm up at the photo's size (shaders only).
      const hint = state.box ? cropRect(state.box, state.photo) : { w: state.photo.width, h: state.photo.height };
      import('./fast-depth.js').then((api) => api.preload(hint.w, hint.h)).then((r) => {
        if (r) state.timings.preload_background = Math.round(r.ms);
      });
    }
    // Faces and plates are looked for only when something can leave the device (prepareSend,
    // the agent's optional thumbnail): the detectors (4 MB) stay off the analysis path.
    renderPrivacyNote();
  } catch (e) {
    showError('#capErr', e instanceof CaptureError ? e.messageAr : 'تعذّر فتح الصورة. جرّب صورة أخرى.');
    if (!(e instanceof CaptureError)) console.error(e);
  }
}

async function takeDemo(demo) {
  const res = await fetch(demo.src);
  if (!res.ok) { showError('#capErr', 'تعذّر تحميل الصورة التجريبية.'); return; }
  const blob = await res.blob();
  // Examples listed with a SHA-256 (demo/vpp/manifest.json) open only if the file matches it.
  if (demo.sha256) {
    const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    const hex = [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (hex !== demo.sha256) { showError('#capErr', 'الصورة التجريبية لا تطابق بصمتها المسجّلة، فلم تُفتح.'); return; }
  }
  await takePhoto(blob, demo);
  if (demo.kind === 'vpp' && state.demo === demo && !DEMO_SAFE) {
    $('#toolHint').textContent = 'مربع الحفرة من وسوم مجموعة VPP، بلا رسم. حرّكه أو أعد رسمه إن لزم، ثم حلّل. لا قراءة لميل الجوال لهذه الصورة، فالمقياس من الافتراضات بلا مرجع والنطاقات أوسع.';
  }
}

function renderQuality() {
  const ul = $('#quality');
  ul.replaceChildren();
  const bad = state.quality.checks.filter((c) => !c.ok);
  for (const c of bad) {
    const li = document.createElement('li');
    li.append(icon('alert'), document.createTextNode(c.warn_ar));
    ul.append(li);
  }
  ul.hidden = !bad.length;
}

// ---------------------------------------------------------------- calibration (hidden)
function calibrationCm() {
  const v = parseFloat($('#refCm').value);
  return v >= 1 && v <= 2000 ? v : null;
}

function measuredDepthCm() {
  const v = parseFloat($('#truthDepth').value);
  return v > 0 && v <= 200 ? v : null;
}

/** Tape-measured reference, only in calibration mode. */
function referenceScale(f) {
  if (!CALIB || !state.ref) return null;
  const cmPerPx = scaleFromReference(state.ref, calibrationCm());
  if (!cmPerPx) return null;
  return { ...calibrationScale(cmPerPx, f), detail: { reference: 'tape_measured', length_cm: calibrationCm() } };
}

// ---------------------------------------------------------------- privacy by design
// Nothing leaves the device but the crop around the pothole (box + margin, the same area the
// depth model sees), with faces, plates and any text inside it blurred. The on-screen photo on
// this device shows only the hand-marked blur areas.
const privacyRoi = () => (state.box && state.photo ? cropRect(state.box, state.photo) : null);
const roiKey = (r) => (r ? `${r.x},${r.y},${r.w},${r.h}` : 'all');

/** Detect faces, plates and text inside the crop (detectors load on first use); exports wait for it. */
function startPrivacy(photo) {
  const roi = privacyRoi(), keep = state.box ? { ...state.box } : null;
  state.privacyPromise = import('./privacy.js').then(({ findSensitive }) => findSensitive(photo, roi, keep)).then((r) => {
    if (state.photo !== photo) return r;
    state.privacy = { ...r, key: roiKey(roi) };
    state.publicCanvas = null;
    state.timings.privacy_detect = Math.round(r.ms);
    renderPrivacyNote();
    return r;
  });
  return state.privacyPromise;
}

/** The copy that may leave the device: the crop only, faces/plates/text and hand-marked areas blurred. */
async function publicPhoto() {
  if (!state.photo) return null;
  if (!state.privacy || state.privacy.key !== roiKey(privacyRoi())) { state.privacy = null; await startPrivacy(state.photo); }
  if (!state.publicCanvas) {
    const p = state.privacy;
    state.publicCanvas = publicCopy(state.photo, p.roi, [...p.faces, ...p.plates, ...(p.texts || []), ...state.blurBoxes]);
  }
  return state.publicCanvas;
}

/** On this device only (marking stage, review): the photo with the hand-marked blur areas. */
let localView = { photo: null, key: '', canvas: null };
function blurredNow() {
  if (!state.blurBoxes.length) return state.photo;
  const key = state.blurBoxes.map((b) => `${b.x},${b.y},${b.w},${b.h}`).join(';');
  if (localView.photo !== state.photo || localView.key !== key) localView = { photo: state.photo, key, canvas: blurRegions(state.photo, state.blurBoxes) };
  return localView.canvas;
}

function renderPrivacyNote() {
  const els = document.querySelectorAll('[data-privacy-note]');
  const ex = state.exif?.exif ? `كانت الصورة تحمل بيانات EXIF${state.exif.gps ? ' بينها موقع GPS' : ''} وأُزيلت كلها؛ لا يُحفظ إلا الموقع الذي تؤكده. ` : '';
  const set = (t) => els.forEach((el) => { el.textContent = ex + t; });
  const p = state.privacy, n = state.blurBoxes.length;
  if (!p) {
    set('قبل أي تصدير أو إرسال تُقصّ الصورة حول الحفرة، وتُطمس داخلها الوجوه واللوحات وأي نص تلقائيًا قدر الإمكان؛ راجع الصورة وطمّس يدويًا ما فات.'
      + (n ? ` وحدّدت ${n} منطقة للتمويه اليدوي.` : '') + ' التحليل يجري على الصورة الأصلية في جهازك.');
    return;
  }
  const parts = [];
  if (!p.ok) parts.push('تعذّر الطمس التلقائي على هذا الجهاز، فراجع الصورة وطمّس يدويًا ما يلزم قبل المشاركة.');
  else parts.push(`ما يخرج من جهازك هو القصّ حول الحفرة فقط، وطُمس فيه تلقائيًا: ${p.faces.length} وجه و${p.plates.length} لوحة و${(p.texts || []).length} نص.`);
  if (n) parts.push(`وطُمست ${n} منطقة يدويًا.`);
  parts.push('كاشف النص يلتقط اللوحات السعودية عادةً، فإن فاته شيء استعمل «تمويه يدوي». التحليل نفسه يجري على الصورة الأصلية في جهازك.');
  set(parts.join(' '));
}

// ---------------------------------------------------------------- automatic proposal
/**
 * Whole-photo depth at the model's working size, then js/autobox.js. The proposal fills the
 * box only if the user has not drawn one meanwhile. state.autoBox keeps it for evaluation.
 */
async function autoPropose(photo) {
  const hint = $('#toolHint');
  hint.textContent = 'أبحث عن الحفرة في الصورة… يمكنك رسم المربع بنفسك في أي وقت.';
  try {
    const t0 = now();
    const [api, { proposeBox }] = await Promise.all([import('./fast-depth.js'), import('./autobox.js')]);
    const [w, h] = api.inputSize(photo.width, photo.height);
    const small = document.createElement('canvas'); small.width = w; small.height = h;
    const g = small.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high'; g.drawImage(photo, 0, 0, w, h);
    const d = await api.estimateDepth(small);
    if (state.photo !== photo) return;
    state.timings.autobox_depth = Math.round(now() - t0);
    const t1 = now();
    const px = g.getImageData(0, 0, w, h).data, gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    const p = proposeBox({ depth: d.depth, W: d.W, H: d.H, gray });
    state.timings.autobox_propose = Math.round(now() - t1);
    const k = photo.width / w;
    state.autoBox = p ? { x: p.box.x * k, y: p.box.y * k, w: p.box.w * k, h: p.box.h * k, score: p.score } : null;
    if (!state.box && p && p.score >= 0.2) {
      Object.assign(state, { box: { x: state.autoBox.x, y: state.autoBox.y, w: state.autoBox.w, h: state.autoBox.h }, boxSource: 'auto', boxScore: p.score });
      drawStage(); updateRunState();
      hint.textContent = 'اقتراح تلقائي من خريطة العمق: اسحب زوايا المربع أو حرّكه إن لزم، ثم حلّل.';
    } else if (!state.box) {
      hint.textContent = 'لم أجد حفرة واضحة تلقائيًا. اسحب فوق الصورة لترسم مربعًا يحيط بها.';
    } else {
      setTool(state.tool);
    }
  } catch (e) {
    console.warn('auto proposal failed', e);
    if (state.photo === photo) setTool(state.tool);
  }
}

// ---------------------------------------------------------------- the inspector's severity (the one that counts)
/** A pothole was measured on an imported 3D scan: the severity box, the treatment and the report follow the scan's numbers
    (js/plausibility.js scanSeverity), under the scan label. Never for a void: its depth is hidden under the surface. */
const scanShown = () => !isVoid() && !!scanMetrics(state.scanMeasure);
const photoSeverityShown = () => !scanShown() && (!!state.severity?.band || state.severity?.reason === 'subsurface_void');
/** Three buttons under the severity box. A photo severity is a first estimate; this choice is what the case record, the
    map cases and every statistic count. Nothing chosen = «بانتظار تأكيد المفتش». Locked once the report is saved. */
function mountInspectorSeverity() {
  let box = document.getElementById('inspSev');
  if (!box) {
    box = document.createElement('fieldset'); box.id = 'inspSev'; box.className = 'insp-sev';
    const lg = document.createElement('legend'); lg.textContent = 'الخطورة المعتمدة: يختارها المفتش';
    box.append(lg);
    for (const k of SEVERITY_CHOICES) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.sev = k; b.textContent = SEVERITY_AR[k];
      b.addEventListener('click', () => {
        if (state.savedChain) return;
        state.inspectorSeverity = state.inspectorSeverity === k ? null : k;
        syncInspectorSeverity();
      });
      box.append(b);
    }
    const st = document.createElement('p'); st.id = 'inspSevState'; st.className = 'muted small';
    box.append(st);
    $('#sev').after(box);
  }
  syncInspectorSeverity();
}
function syncInspectorSeverity() {
  document.querySelectorAll('#inspSev [data-sev]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.sev === state.inspectorSeverity)); b.disabled = !!state.savedChain;
  });
  const est = scanShown() ? 'تصنيف المسح لا يُحتسب' : 'تقدير الصورة أولي ولا يُحتسب';
  $('#inspSevState').textContent = state.inspectorSeverity
    ? `المعتمدة: ${countedSeverityAr(state.inspectorSeverity)}. ${est}.`
    : `${PENDING_INSPECTOR_AR}: ${est} في الحالة ولا في الإحصاءات حتى يختار المفتش.`;
}

// Trained box detector (js/detector.js): returns [] at once while no weights are installed. Its box is only a SUGGESTION
// (js/suggestion.js): pre-drawn and labelled «اقتراح آلي: يؤكده المفتش», blocked from analysis until the inspector confirms.
// No box at or above the manifest's threshold, a box drawn first, or another photo: nothing changes.
const SUGGESTION_HINT = `${SUGGESTION_AR}. حرّك المربع أو اسحب زواياه إن لزم، أو ارسم مربعًا جديدًا، ثم اضغط «أؤكد المربع»؛ أو احذف الاقتراح وارسم بنفسك.`;
async function proposeDetectorBox(photo) {
  const t0 = now();
  const found = await detectPotholes(photo).catch(() => []);
  if (state.photo !== photo) return;
  const thr = await detectorThreshold();
  // when the detector has finished on this photo, and its best pothole score at or above the threshold (null: none)
  state.timings.detector = Math.round(now() - t0);
  state.detectorTop = found[0]?.score ?? null;
  const patch = suggest(state, found, thr);
  if (!patch) return;
  Object.assign(state, patch);
  drawStage(); updateRunState();
  $('#toolHint').textContent = SUGGESTION_HINT;
}

/** The bar under the photo while a suggestion waits: its label, «أؤكد المربع» and «احذف الاقتراح». */
function syncSuggestion() {
  let bar = document.getElementById('sugBar');
  if (!bar) {
    if (!isPending(state)) return;
    bar = document.createElement('div'); bar.id = 'sugBar'; bar.className = 'sug-bar'; bar.setAttribute('role', 'group');
    const p = document.createElement('p'); p.id = 'sugText';
    const ok = document.createElement('button'); ok.type = 'button'; ok.id = 'sugConfirm'; ok.textContent = 'أؤكد المربع';
    const no = document.createElement('button'); no.type = 'button'; no.id = 'sugDismiss'; no.textContent = 'احذف الاقتراح';
    ok.addEventListener('click', () => {
      if (!isPending(state)) return;
      Object.assign(state, confirmSuggestion(state));
      auditEdit('box', state.boxSource === 'detector_adjusted' ? 'عدّل المفتّش الاقتراح الآلي وأكّده' : 'أكّد المفتّش الاقتراح الآلي');
      setTool('box'); drawStage(); updateRunState();
    });
    no.addEventListener('click', () => {
      if (!isPending(state)) return;
      Object.assign(state, dismissSuggestion());
      auditEdit('box', 'حذف المفتّش الاقتراح الآلي');
      setTool('box'); drawStage(); updateRunState();
    });
    bar.append(p, ok, no);
    $('#toolHint').after(bar);
  }
  bar.hidden = !isPending(state);
  bar.setAttribute('aria-label', SUGGESTION_AR);
  $('#sugText').textContent = isPending(state)
    ? `${SUGGESTION_AR}${state.boxAdjusted ? ' (عدّلته)' : ''}. ${BOX_KIND_AR}. ${DETECTOR_SCOPE_AR}. لا يُحلَّل ولا يُسجَّل حتى تؤكده.` : '';
}

// ---------------------------------------------------------------- stage (marking)
const stage = { canvas: null, ctx: null, drag: null };

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tool').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  $('#toolHint').textContent = tool === 'box' && isPending(state) ? SUGGESTION_HINT
    : tool === 'box'
    ? (state.box ? 'اسحب زاوية المربع لتغيير حجمه، أو اسحبه من داخله لتحريكه، أو ارسم مربعًا جديدًا خارجه.'
      : 'اسحب فوق الصورة لترسم مربعًا يحيط بالحفرة كلها مع قليل من الطريق حولها.')
    : tool === 'blur' ? 'تمويه يدوي: اسحب مربعًا فوق وجه أو لوحة أو أي شيء لا تريد مشاركته. يُطمس في كل ما يُصدَّر أو يُرسل، ولا يؤثر في التحليل.'
    : 'معايرة: اسحب خطًا على طول ما قسته بالشريط، من طرف إلى طرف.';
}

function drawStage() {
  const c = stage.canvas, g = stage.ctx, p = state.photo;
  if (!p) return;
  if (c.width !== p.width || c.height !== p.height) { c.width = p.width; c.height = p.height; }
  g.drawImage(blurredNow(), 0, 0);
  const u = Math.max(1, p.width / (c.clientWidth || p.width)); // one CSS pixel in image units
  if (state.blurDraft) {
    const d = state.blurDraft;
    g.save(); g.setLineDash([8 * u, 6 * u]); g.strokeStyle = '#F1E8D7'; g.lineWidth = 2 * u; g.strokeRect(d.x, d.y, d.w, d.h); g.restore();
  }
  if (state.box) {
    const b = state.box;
    g.save();
    g.fillStyle = 'rgba(42,31,23,0.45)';
    g.beginPath(); g.rect(0, 0, p.width, p.height); g.rect(b.x, b.y, b.w, b.h); g.fill('evenodd');
    const pending = isPending(state);
    if (pending) g.setLineDash([10 * u, 6 * u]); // an unconfirmed suggestion is dashed and labelled
    g.strokeStyle = '#F1E8D7'; g.lineWidth = 2 * u; g.strokeRect(b.x, b.y, b.w, b.h);
    g.setLineDash([]);
    g.fillStyle = '#F1E8D7';
    for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) g.fillRect(x - 4 * u, y - 4 * u, 8 * u, 8 * u);
    if (pending) {
      g.font = `600 ${Math.round(14 * u)}px "IBM Plex Sans Arabic", system-ui, sans-serif`;
      g.direction = 'rtl'; g.textBaseline = 'middle';
      const tw = g.measureText(SUGGESTION_AR).width, ph = 26 * u, pw = tw + 16 * u;
      const x = Math.min(p.width - pw, Math.max(0, b.x + b.w - pw)), y = b.y - ph - 4 * u >= 0 ? b.y - ph - 4 * u : Math.min(p.height - ph, b.y + b.h + 4 * u);
      g.fillStyle = 'rgba(42,31,23,0.88)'; g.fillRect(x, y, pw, ph);
      g.fillStyle = '#F1E8D7'; g.textAlign = 'right'; g.fillText(SUGGESTION_AR, x + pw - 8 * u, y + ph / 2);
    }
    g.restore();
  }
  if (CALIB && state.ref) {
    const r = state.ref;
    g.save();
    g.strokeStyle = '#E8B931'; g.lineWidth = 3 * u; g.lineCap = 'round';
    g.beginPath(); g.moveTo(r.x1, r.y1); g.lineTo(r.x2, r.y2); g.stroke();
    const a = Math.atan2(r.y2 - r.y1, r.x2 - r.x1), n = 10 * u;
    for (const [x, y] of [[r.x1, r.y1], [r.x2, r.y2]]) {
      g.beginPath(); g.moveTo(x - Math.sin(a) * n, y + Math.cos(a) * n); g.lineTo(x + Math.sin(a) * n, y - Math.cos(a) * n); g.stroke();
    }
    g.restore();
  }
  updateRefState();
}

function toImage(e) {
  const rect = stage.canvas.getBoundingClientRect();
  const k = stage.canvas.width / rect.width;
  return {
    x: Math.max(0, Math.min(stage.canvas.width, (e.clientX - rect.left) * k)),
    y: Math.max(0, Math.min(stage.canvas.height, (e.clientY - rect.top) * k)),
  };
}

/** What a press on the existing box does: resize from a corner, move from inside, or new box. */
function boxGrab(p) {
  const b = state.box;
  if (!b) return null;
  const rect = stage.canvas.getBoundingClientRect();
  const tol = 24 * (stage.canvas.width / rect.width); // 24 CSS px, in image pixels
  const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]];
  for (let i = 0; i < 4; i++) {
    if (Math.hypot(p.x - corners[i][0], p.y - corners[i][1]) <= tol) {
      const [ox, oy] = corners[3 - i]; // the opposite corner stays fixed
      return { mode: 'resize', anchor: { x: ox, y: oy } };
    }
  }
  if (p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) return { mode: 'move', off: { x: p.x - b.x, y: p.y - b.y } };
  return null;
}

function onPointerDown(e) {
  if (!state.photo || state.busy) return;
  if (DEMO_SAFE && state.demo?.golden) return; // the recorded depth belongs to this exact box
  stage.canvas.setPointerCapture(e.pointerId);
  const p = toImage(e);
  stage.drag = { start: p, tool: state.tool, grab: state.tool === 'box' ? boxGrab(p) : null, prev: { box: state.box, src: state.boxSource, score: state.boxScore, adj: state.boxAdjusted } };
  e.preventDefault();
}

function onPointerMove(e) {
  if (!stage.drag) return;
  const a = stage.drag.start, b = toImage(e), grab = stage.drag.grab;
  if (stage.drag.tool === 'blur') {
    state.blurDraft = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  } else if (stage.drag.tool === 'box' && grab?.mode === 'move') {
    const W = stage.canvas.width, H = stage.canvas.height, bx = state.box;
    state.box = { ...bx, x: Math.max(0, Math.min(W - bx.w, b.x - grab.off.x)), y: Math.max(0, Math.min(H - bx.h, b.y - grab.off.y)) };
    if (state.boxSource === 'auto') state.boxSource = 'auto_adjusted';
    Object.assign(state, afterEdit(state, 'move'));
  } else if (stage.drag.tool === 'box') {
    const o = grab?.mode === 'resize' ? grab.anchor : a;
    state.box = { x: Math.min(o.x, b.x), y: Math.min(o.y, b.y), w: Math.abs(b.x - o.x), h: Math.abs(b.y - o.y) };
    if (isPending(state)) Object.assign(state, afterEdit(state, grab?.mode === 'resize' ? 'resize' : 'new'));
    else if (grab?.mode === 'resize' && (state.boxSource === 'auto' || state.boxSource === 'auto_adjusted')) state.boxSource = 'auto_adjusted';
    else { state.boxSource = 'user'; state.boxScore = null; }
  } else {
    state.ref = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }
  drawStage();
}

function onPointerUp() {
  if (!stage.drag) return;
  const { tool, prev } = stage.drag;
  stage.drag = null;
  if (tool === 'blur') {
    const d = state.blurDraft;
    state.blurDraft = null;
    if (d && d.w >= 12 && d.h >= 12) { state.blurBoxes.push(d); state.publicCanvas = null; renderPrivacyNote(); auditEdit('blur', 'أضاف المفتّش منطقة طمس للخصوصية'); }
    drawStage();
    return;
  }
  // A tap (or a box too small to mean anything) keeps the box that was there before.
  if (tool === 'box' && state.box && (state.box.w < 12 || state.box.h < 12)) {
    Object.assign(state, { box: prev.box, boxSource: prev.src, boxScore: prev.score, boxAdjusted: prev.adj });
  }
  if (tool === 'ref' && state.ref && Math.hypot(state.ref.x2 - state.ref.x1, state.ref.y2 - state.ref.y1) < 8) state.ref = null;
  if (tool === 'box' && state.box && state.box !== prev.box && !isPending(state)) {
    auditEdit('box', state.boxSource === 'auto_adjusted' ? 'عدّل المفتّش الإطار المقترح تلقائيًا' : prev.box ? 'عدّل المفتّش إطار الحفرة' : 'حدّد المفتّش إطار الحفرة');
  }
  if (tool === 'ref' && state.ref) auditEdit('ref', 'رسم المفتّش مرجع القياس');
  if (CALIB && tool === 'box' && state.box && !state.ref) setTool('ref');
  else if (tool === 'box') setTool('box');
  drawStage();
  updateRunState();
}

function updateRefState() {
  if (!CALIB) return;
  const cm = calibrationCm(), px = state.ref ? Math.hypot(state.ref.x2 - state.ref.x1, state.ref.y2 - state.ref.y1) : 0;
  $('#refState').textContent = !state.ref ? 'لم يُرسم خط المعايرة بعد: يُستعمل التقدير بلا مرجع.'
    : cm ? `خط المعايرة ${fmt(px, 0)} بكسل، أي ${fmt(px / cm, 1)} بكسل لكل سنتيمتر.` : 'أدخل الطول المقاس بالسنتيمتر.';
}

function updateRunState() {
  $('#runBtn').disabled = !canAnalyse(state);
  syncSuggestion();
  if (state.box && state.photo) {
    const w = waterHint(state.photo, state.box);
    $('#waterWarn').hidden = !w.suspect;
    $('#waterWarnText').textContent = w.warn_ar;
    const f = framingCheck(state.box, state.photo);
    $('#framingWarn').hidden = f.ok;
    $('#framingWarnText').textContent = f.warn_ar;
  } else {
    $('#waterWarn').hidden = true;
    $('#framingWarn').hidden = true;
  }
  updateRefState();
}

// ---------------------------------------------------------------- analysis
const STAGES = [
  ['prepare', 'تجهيز الصورة'], ['model', 'تحميل نموذج التحليل'], ['depth', 'تحليل الشكل'],
  ['plane', 'ملاءمة سطح الطريق'], ['rim', 'استخراج حافة الحفرة'], ['measure', 'تقدير المقياس والقياسات'], ['mesh', 'بناء المجسّم'],
];
const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Crop around the box with room for the surface ring (geometry uses a 0.4 margin). */
function cropRect(box, photo) {
  const m = Math.round(0.6 * Math.max(box.w, box.h));
  const x = Math.max(0, Math.floor(box.x - m)), y = Math.max(0, Math.floor(box.y - m));
  const x1 = Math.min(photo.width, Math.ceil(box.x + box.w + m)), y1 = Math.min(photo.height, Math.ceil(box.y + box.h + m));
  return { x, y, w: x1 - x, h: y1 - y };
}

function renderStages() {
  const ol = $('#stages');
  ol.replaceChildren(...STAGES.map(([id, ar]) => {
    const li = document.createElement('li'); li.dataset.stage = id; li.textContent = ar; return li;
  }));
}

async function markStage(id, pct, note = '') {
  const i = STAGES.findIndex((s) => s[0] === id);
  document.querySelectorAll('#stages li').forEach((li, k) => {
    li.dataset.state = k < i ? 'done' : k === i ? 'active' : 'todo';
    if (k === i) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  });
  $('#bar').style.inlineSize = `${Math.round(pct * 100)}%`;
  $('#progressBar').setAttribute('aria-valuenow', String(Math.round(pct * 100)));
  $('#progressNote').textContent = note || STAGES[i][1];
  await frame();
}

async function runAnalysis() {
  if (!canAnalyse(state)) return;
  state.busy = true;
  showError('#anErr', null);
  $('#runBtn').disabled = true;
  $('#progress').hidden = false;
  $('#stage').classList.add('scanning');
  setStep('analyze', false);
  const tStart = now();
  // Keep capture-time entries; analysis entries restart on every run.
  state.timings = { photo_decode: state.timings.photo_decode, preload_background: state.timings.preload_background };
  try {
    await markStage('prepare', 0.04);
    // Depth runs on a crop around the box: the model's input size is then spent on the
    // pothole, not the whole road. Pixel scale is unchanged.
    const crop = cropRect(state.box, state.photo);
    const cropKey = `${crop.x},${crop.y},${crop.w},${crop.h}`;
    const depthApi = await import('./fast-depth.js');
    if (state.depthFor !== state.photo || state.depthKey !== cropKey) {
      state.cropCanvas = document.createElement('canvas');
      state.cropCanvas.width = crop.w; state.cropCanvas.height = crop.h;
      state.cropCanvas.getContext('2d').drawImage(state.photo, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
      await markStage('model', 0.08, 'تحميل نموذج التحليل إلى جهازك (مرة واحدة)');
      await timed('model_load', () => depthApi.loadDepthModel((f, total) => {
        $('#bar').style.inlineSize = `${Math.round((0.08 + 0.5 * f) * 100)}%`;
        if (total && f < 1) $('#progressNote').textContent = `تنزيل نموذج العمق: ${fmt((f * total) / 1e6, 1)} من ${fmt(total / 1e6, 1)} م.ب`;
      }));
      await markStage('depth', 0.62, 'تحليل الصورة على جهازك، قد يستغرق ثواني');
      const d = await timed('depth_total', () => depthApi.estimateDepth(state.cropCanvas));
      Object.assign(state.timings, prefixed('depth_', d.timings));
      state.depth = { ...d, crop }; state.depthFor = state.photo; state.depthKey = cropKey;
    } else {
      await markStage('depth', 0.62);
    }
    // Metric cue (Task 5a): a metric depth model on the whole photo, when one is installed.
    if (depthApi.hasMetricModel?.() && state.metricFor !== state.photo) {
      await markStage('depth', 0.7, 'تقدير المسافة المترية على جهازك');
      state.metric = await timed('metric_total', () => depthApi.estimateMetric(state.photo)).catch((e) => { console.warn(e); return null; });
      if (state.metric?.timings) Object.assign(state.timings, prefixed('metric_', state.metric.timings));
      state.metricFor = state.photo;
    }
    await markStage('plane', 0.8);
    const focalPx = DEFAULT_FOCAL_FRACTION * Math.max(state.photo.width, state.photo.height);
    const geoT = {};
    // Geometry on one depth map (a crop of the working photo), back in photo coordinates.
    const measureOn = (dep, c, surface) => {
      const r = measurePothole({
        depth: dep.depth, W: dep.W, H: dep.H,
        box: { ...state.box, x: state.box.x - c.x, y: state.box.y - c.y },
        cmPerPx: null, focalPx,
        principal: { x: state.photo.width / 2 - c.x, y: state.photo.height / 2 - c.y },
        timings: geoT, surface,
      });
      r.region.x += c.x; r.region.y += c.y; r.box.x += c.x; r.box.y += c.y;
      return r;
    };
    const base = await timed('geometry_total', async () => measureOn(state.depth, state.depth.crop, 'quadratic'));
    Object.assign(state.timings, prefixed('geometry_', geoT));
    await markStage('rim', 0.84);
    const ref = referenceScale(focalPx);
    // One candidate = one depth map × one road model, with its own scale and bird's-eye factors.
    const candidate = (id, r) => {
      const est = estimateScale(r, focalPx), sc = ref || est;
      // Bird's-eye projection only with a measured angle (tilt sensor or metric plane); with the
      // angle guessed from the depth map the one-factor correction is the safer choice.
      const ground = RECALC_ON && RECTIFY_ON && canRectify(sc) ? groundFactors(r, sc, state.photo.width, state.photo.height) : null;
      return { id, r, est, scale: sc, ground, metrics: metricRanges(r, sc, ground) };
    };
    const cands = [timedSync('scale', () => candidate('base_curved', base))];
    const recalc = { on: RECALC_ON, zoomed: false, rectified: false };
    if (RECALC_ON) {
      // PLAN.md 19: zoom ← perspective correction ← comparison, before any retake request.
      await markStage('measure', 0.86, 'إعادة الحساب: مقارنة نموذجي الطريق');
      cands.push(candidate('base_flat', measureOn(state.depth, state.depth.crop, 'plane')));
      const gain = state.full ? state.full.width / state.photo.width : 1;
      if (!DEMO_SAFE && needsZoom(state.box, state.photo, base.weakSignal, gain)) {
        await markStage('measure', 0.88, 'إعادة الحساب: تكبير منطقة الحفرة من الصورة الأصلية');
        const zr = zoomRect(state.box, state.photo);
        const z = await timed('zoom_total', () => zoomDepth(depthApi, zr));
        cands.push(candidate('zoom_curved', measureOn(z, zr, 'quadratic')), candidate('zoom_flat', measureOn(z, zr, 'plane')));
        Object.assign(recalc, { zoomed: true, zoom: { crop: zr, sourcePx: [z.srcW, z.srcH], fullRes: z.fullRes } });
      }
      recalc.rectified = cands.some((c) => c.ground);
    }
    const pick = RECALC_ON ? pickWinner(cands) : { winner: cands[0].metrics ? cands[0] : null, scores: {}, agree: 1, of: 1 };
    const chosen = pick.winner || cands[0];
    const estimate = chosen.est, scale = chosen.scale;
    let r = chosen.r, metrics = chosen.metrics;
    // Merge: depth from the winner; outline (length, width, area, rim, shape) from the curved-road
    // fit when it is measurable — on the synthetic set the flat fit measured depth better but
    // outlined the pothole larger. One merged result feeds the page, the 3D view and the server
    // bundle alike, so the agent recomputes the same numbers.
    const curved = cands[0];
    if (RECALC_ON && pick.winner && chosen !== curved && !curved.r.weakSignal && !chosen.ground) {
      r = { ...curved.r, relStats: chosen.r.relStats, snr: chosen.r.snr, plane: chosen.r.plane, viewAngleDeg: chosen.r.viewAngleDeg, flags: chosen.r.flags };
      metrics = metricRanges(r, scale);
      recalc.outlineFrom = curved.id;
    }
    let sev = severityFrom(r, metrics);
    const hidden = RECALC_ON && pick.winner ? floorHidden(r, scale, metrics) : { hidden: false };
    if (QS.get('lowerbound') === '1' && pick.winner) Object.assign(hidden, { hidden: true, forced: true }); // test hook
    if (hidden.hidden) { metrics = lowerBoundMetrics(metrics); sev = severityLowerBound(metrics); }
    // Photo-only evidence (js/plausibility.js): no depth, size, area or volume is ever shown. When the size seen in the
    // photo passes the internal checks, the severity band comes from it and the visual class; otherwise no severity.
    const gate = gateMetrics(r.weakSignal ? null : metrics, scale.confidence);
    if (gate.hidden.length) {
      metrics = gate.metrics;
      const band = gate.lateral.plausible ? severityWithoutDepth(gate.severity_metrics) : null;
      sev = band
        ? { band, severity: band.single && band.from !== 'below' ? band.from : null, top: band.to === 'below' ? null : band.to, reason: 'area_only' }
        : { band: null, severity: null, reason: 'not_measurable' };
    }
    Object.assign(recalc, {
      winner: chosen.id, winnerAr: STRATEGY_AR[chosen.id], scores: pick.scores, agree: pick.agree, of: pick.of,
      candidates: cands.map((c) => ({ id: c.id, weak: c.r.weakSignal, snr: Math.round((c.r.snr || 0) * 100) / 100, max_depth_cm: c.metrics?.max_depth_cm ? [c.metrics.max_depth_cm.lo, c.metrics.max_depth_cm.mid, c.metrics.max_depth_cm.hi].map((v) => Math.round(v * 10) / 10) : null })),
      lowerBound: hidden.hidden ? hidden : null, ground: chosen.ground,
      retakeAr: RECALC_ON && !pick.winner ? retakeReasonAr({ thetaMid: estimate.thetaDeg?.mid, boxShare: Math.max(state.box.w, state.box.h) / Math.max(state.photo.width, state.photo.height) }) : null,
    });
    await markStage('measure', 0.9);
    const postChecks = [framingCheck(state.box, state.photo), viewAngleCheck(estimate.thetaDeg.mid), depthSignalCheck(r)];
    // Subsurface-void cue on the pixels around the box (js/surface.js); the inspector confirms it.
    const near = pixelsAround(state.photo, r.box);
    const cue = timedSync('void_cue', () => voidCue(near.img, near.box));
    // A VPP example carries the dataset's own human label «pothole» for this box, so it starts as a
    // pothole; the dark-cavity cue still shows as a suggestion and the inspector may tick the void.
    const labelled = state.demo?.kind === 'vpp';
    Object.assign(state, {
      baseSeverity: sev, baseMetrics: metrics, surfaceCue: cue, surface: { void: cue.suspect && !labelled, inPatch: false },
      result: r, severity: sev, scale, estimate, metrics, postChecks, agent: null, recalc, gate,
      calibration: ref ? { reference_cm: calibrationCm(), measured_depth_cm: measuredDepthCm(), estimate: metricRanges(r, estimate) } : null,
      reportId: crypto.randomUUID(), createdAt: new Date().toISOString(), cardBlob: null,
    });
    applySurfaceState();
    await markStage('mesh', 0.95);
    setStep('review', false);
    await renderReview();
    {
      const T = reportTexts(reportState()), md = state.metrics?.max_depth_cm;
      auditNote('measure', `قياس على الجهاز: ${T.title} · أقصى عمق ${T.cells[0][1]}${T.cells[0][1] === 'غير مقيس' || T.cells[0][1] === '—' ? '' : ' سم'}`,
        { box_source: state.boxSource || null, max_depth_cm: md ? [md.lo, md.mid, md.hi].map((v) => Math.round(v * 10) / 10) : null, lower_bound: !!md?.lowerBound, hidden: state.gate?.hidden || [] });
    }
    await markStage('mesh', 1, 'اكتمل التحليل');
    state.timings.analysis_total = Math.round(now() - tStart);
    renderTimings();
    state.busy = false;
    setStep('review');
  } catch (e) {
    console.error(e);
    state.busy = false;
    setStep('analyze', false);
    showError('#anErr', 'تعذّر إكمال التحليل على هذا الجهاز. جرّب متصفحًا حديثًا (كروم أو سفاري) أو صورة أصغر.');
  } finally {
    $('#stage').classList.remove('scanning');
    $('#runBtn').disabled = !state.box;
  }
}

/**
 * Zoomed depth (PLAN.md 19 step 1): the crop zr (working-photo pixels) taken from the
 * full-resolution copy when there is one, at up to RECALC.zoomMaxLong px, run through the depth
 * model, and resampled onto zr so geometry stays in working-photo coordinates.
 */
async function zoomDepth(depthApi, zr) {
  const src = state.full || state.photo, k = src.width / state.photo.width;
  const sw = zr.w * k, sh = zr.h * k, s = Math.min(1, RECALC.zoomMaxLong / Math.max(sw, sh));
  const c = document.createElement('canvas');
  c.width = Math.max(14, Math.round(sw * s)); c.height = Math.max(14, Math.round(sh * s));
  const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, zr.x * k, zr.y * k, sw, sh, 0, 0, c.width, c.height);
  const d = await depthApi.estimateDepth(c);
  return { depth: resizeMap(d.depth, d.W, d.H, zr.w, zr.h), W: zr.w, H: zr.h, srcW: c.width, srcH: c.height, fullRes: !!state.full };
}

/** Severity when the depth is only a lower bound: classified at that depth, «لا تقل عن …». */
function severityLowerBound(m) {
  const d = m.max_depth_cm.lo * 10, diam = (k) => ((m.length_cm[k] + m.width_cm[k]) / 2) * 10;
  const band = classifyRange({ depthMm: d, diameterMm: diam('lo'), areaM2: m.area_m2?.lo }, { depthMm: d, diameterMm: diam('hi'), areaM2: m.area_m2?.hi });
  if (!band) return { band: null, severity: null, reason: 'pending_measurement' };
  return { band: { ...band, atLeast: true }, severity: null, top: band.to === 'below' ? null : band.to, reason: 'lower_bound' };
}

/** RGBA pixels of the box plus half its size on each side, and the box in those coordinates. */
function pixelsAround(canvas, box) {
  const x0 = Math.max(0, Math.floor(box.x - box.w / 2)), y0 = Math.max(0, Math.floor(box.y - box.h / 2));
  const x1 = Math.min(canvas.width, Math.ceil(box.x + 1.5 * box.w)), y1 = Math.min(canvas.height, Math.ceil(box.y + 1.5 * box.h));
  const img = canvas.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, x1 - x0, y1 - y0);
  return { img, box: { x: box.x - x0, y: box.y - y0, w: box.w, h: box.h } };
}

/** Severity, metrics and notes after the inspector-confirmed surface classes (js/surface.js). */
function applySurfaceState() {
  const a = applySurface(state.baseSeverity, state.baseMetrics, state.surface);
  Object.assign(state, { severity: a.severity, metrics: a.metrics, surfaceInfo: a, cardBlob: null });
}
const isVoid = () => state.surfaceInfo?.cls === VOID.code;
// The plausibility gate hid the depth (or the size) for this photo; a void hides depth by nature.
const depthHidden = () => !isVoid() && !!state.gate && !state.gate.depth.shown;
const lateralHidden = () => !isVoid() && !!state.gate && !state.gate.lateral.shown;
const gateWhyAr = (fam) => REASON_AR[state.gate?.[fam]?.reason] || '';

function renderSurface() {
  const c = state.surfaceCue;
  $('#sfVoid').checked = !!state.surface?.void;
  $('#sfPatch').checked = !!state.surface?.inPatch;
  $('#sfVoidAuto').hidden = !c?.suspect;
  const notes = state.surfaceInfo?.notes_ar || [];
  $('#surfaceNote').textContent = notes.length ? notes.join(' · ') : 'ضع علامة إن رأيت أحدهما في الصورة؛ تتغيّر النتيجة فورًا.';
}

async function onSurfaceToggle(key, on) {
  if (!state.result || state.busy) return;
  state.surface = { ...state.surface, [key]: on, [`${key}ByUser`]: true };
  applySurfaceState();
  await renderReview();
  const what = key === 'inPatch' ? 'داخل ترقيع سابق' : 'تجويف تحت السطح';
  auditNote('edit', on ? `علّم المفتّش: ${what}` : `أزال المفتّش علامة: ${what}`, { kind: `surface_${key}`, on });
}

function prefixed(p, o) { const out = {}; for (const [k, v] of Object.entries(o || {})) out[p + k] = Math.round(v); return out; }
function timedSync(id, fn) { const t0 = now(); const v = fn(); state.timings[id] = Math.round(now() - t0); return v; }

/** Fused marker-free scale from every cue available for this photo. */
function estimateScale(r, focalPx) {
  const p = state.photo;
  const cx = r.box.x + r.box.w / 2, cy = r.box.y + r.box.h / 2;
  let metric = null;
  if (state.metric) {
    const m = state.metric, k = m.w / p.width;
    metric = metricCue({
      metric: m.depth, w: m.w, h: m.h, f: focalPx * k,
      box: { x: r.box.x * k, y: r.box.y * k, w: r.box.w * k, h: r.box.h * k },
    });
  }
  return fuseScale({
    focalPx, offset: { dx: cx - p.width / 2, dy: cy - p.height / 2 },
    pitchDeg: state.sensor?.pitchDeg ?? null,
    horizonThetaDeg: r.viewAngleDeg,
    metric,
  });
}

/** Provisional severity band from the metric ranges; never a single number from nothing. */
function severityFrom(r, m) {
  if (r.weakSignal) return { band: null, severity: null, reason: 'weak_depth_signal' };
  if (!m) return { band: null, severity: null, reason: 'pending_measurement' };
  const end = (k) => ({
    depthMm: m.max_depth_cm[k] * 10, diameterMm: ((m.length_cm[k] + m.width_cm[k]) / 2) * 10, areaM2: m.area_m2[k],
  });
  const band = classifyRange(end('lo'), end('hi'));
  if (!band) return { band: null, severity: null, reason: 'pending_measurement' };
  const single = band.single && band.from !== 'below' ? band.from : null;
  return { band, severity: single, top: band.to === 'below' ? null : band.to, reason: band.single ? 'matrix' : 'range' };
}

// ---------------------------------------------------------------- review
function confidenceAr(c) { return c < 0.3 ? 'ثقة منخفضة' : c < 0.6 ? 'ثقة متوسطة' : 'ثقة عالية'; }

function bandAr(band) {
  if (!band) return null;
  if (band.atLeast) return band.from === 'below' ? 'دون حد التصنيف على الأقل' : `لا تقل عن ${SEVERITY_AR[band.from]}`;
  if (band.single) return band.from === 'below' ? 'دون حد التصنيف' : SEVERITY_AR[band.from];
  return `${SEVERITY_AR[band.from]} إلى ${SEVERITY_AR[band.to]}`;
}

function scaleSourceAr(s) {
  if (s.method === 'reference') return 'مرجع مقاس بالشريط (وضع المعايرة)';
  const parts = [];
  const src = new Set([...(s.zCm.sources || []), ...(s.thetaDeg?.sources || [])]);
  if (src.has('sensor')) parts.push('ميل الجوال');
  if (src.has('metric_model') || src.has('metric_plane')) parts.push('نموذج المسافة المترية');
  if (src.has('horizon')) parts.push('ميل سطح الطريق في الصورة');
  if (src.has('prior')) parts.push('زاوية مفترضة 45°');
  parts.push('ارتفاع جوال مفترض 1.1–1.6 م');
  return `تقديري بلا مرجع: ${parts.join(' و')}`;
}

function overlayLabel() {
  const r = state.result, sev = state.severity, m = state.metrics;
  if (isVoid()) return 'تجويف تحت السطح · خطر';
  if (scanShown()) {
    const ss = shownSeverity(state);
    return `حفرة · ${ss.band ? bandAr(ss.band) : 'بلا تصنيف'} · ${fmt(state.scanMeasure.max_depth_cm[1], 1)} سم ${SCAN_LABEL_AR}`;
  }
  if (r.weakSignal) return 'عيب · عمق غير واضح';
  if (!m) return 'حفرة · بانتظار القياس';
  if (depthHidden()) return `حفرة · ${sev.band ? bandAr(sev.band) : 'بلا تصنيف'} · العمق غير مقيس`;
  if (lateralHidden()) return `حفرة · بلا تصنيف · ${fmtRange(m.max_depth_cm, 0)} سم`;
  if (m.max_depth_cm?.lowerBound) return `حفرة · عمق لا يقل عن ${fmt(m.max_depth_cm.lo, 0)} سم`;
  return `حفرة · ${bandAr(sev.band)} · ${fmtRange(m.max_depth_cm, 0)} سم`;
}

function rationale() {
  const r = state.result, m = state.metrics, sev = state.severity, s = state.scale;
  const parts = [];
  const patchNote = state.surface?.inPatch ? ` ${IN_PATCH.ar}: ${IN_PATCH.scorecard_ar}` : '';
  if (isVoid()) {
    parts.push('في المربع فتحة صغيرة مظلمة لا يظهر لها قاع، أي فراغ تحت طبقة الأسفلت.');
    parts.push('عمق التجويف مخفي تحت السطح ولا تراه الكاميرا، فلا يُعرض رقم للعمق ولا المساحة ولا الحجم ولا الكلفة.');
    parts.push('الخطورة عالية على الأقل لأن السطح قد ينهار تحت الحمل، والمطلوب فحص ميداني عاجل.');
    parts.push(state.surfaceCue?.suspect ? 'اقترحه التحليل من لون الفتحة وانغلاقها، وأقرّه المفتش.' : 'حدّده المفتش.');
    return parts.join(' ') + patchNote;
  }
  if (scanShown()) {
    const sc = state.scanMeasure, sm = scanMetrics(sc), ss = shownSeverity(state);
    parts.push(`القياس ${SCAN_LABEL_AR}: أقصى عمق بين ${fmtRange(sm.max_depth_cm, 1)} سم، ومتوسط القطر بين ${fmtRange(avgDiameter(sm), 0)} سم.`);
    parts.push(scanReferenceAr(sc));
    parts.push(ss.band ? `الخطورة ${bandAr(ss.band)} وفق جدول PAVER: ${SCAN_SEVERITY_AR}.` : `لا تصنيف للخطورة من المسح: ${PENDING_INSPECTOR_AR}.`);
    parts.push(`${NO_COST_SCAN_AR}.`);
    return parts.join(' ') + patchNote;
  }
  const rc = state.recalc;
  if (r.weakSignal && rc?.retakeAr) {
    // owner, 2026-12-04: the decision reason says what was seen, not how a depth was recomputed
    parts.push('لم يظهر داخل المربع منخفض واضح عن سطح الطريق.');
    parts.push(rc.retakeAr);
    return parts.join(' ') + patchNote;
  }
  if (r.weakSignal) {
    parts.push('لم يظهر داخل المربع منخفض واضح عن سطح الطريق، فإشارة العمق أضعف من أن تُقاس.');
    parts.push('لذلك لا يُعرض عمق ولا حجم ولا تصنيف للخطورة، والشكل المعروض للتوضيح فقط.');
    if (state.estimate.thetaDeg.mid < CONFIG.QUALITY.minViewAngleDeg) {
      parts.push(`زاوية التصوير التقديرية نحو ${fmt(state.estimate.thetaDeg.mid, 0)}° تحت الأفق، وهي منخفضة.`);
    }
    parts.push('المطلوب: صورة أقرب من الأعلى.');
    return parts.join(' ');
  }
  parts.push('ظهر داخل المربع منخفض واضح عن سطح الطريق المحيط، وحُدّدت حافته وشكله من خريطة العمق.');
  // owner, 2026-12-04: the sentence on recomputing and choosing a depth is no longer shown in the decision reason;
  // the recalculation itself is unchanged (state.recalc).
  if (depthHidden()) {
    parts.push(`${BOTH_HIDDEN_AR}، فلا يُعرض رقم للعمق ولا الأبعاد ولا المساحة ولا الحجم ولا الكلفة.`);
    if (state.gate?.lateral.plausible && sev.band) parts.push(`الخطورة ${AREA_ONLY_AR}: ${bandAr(sev.band)}.`);
    else parts.push(`لا تصنيف للخطورة من هذه الصورة (${gateWhyAr('lateral')}).`);
    parts.push('الموقع والكشف والخطورة من الصورة، والقياس من مسح ثلاثي الأبعاد فقط؛ ويلزم اعتماد مفتش.');
    return parts.join(' ') + patchNote;
  }
  if (lateralHidden()) {
    parts.push(`${LATERAL_HIDDEN_AR}: ${gateWhyAr('lateral')}، فلا تصنيف للخطورة ولا حجم ولا كلفة من هذه الصورة.`);
    if (m?.max_depth_cm) parts.push(`أقصى عمق تقديري ${m.max_depth_cm.lowerBound ? `لا يقل عن ${fmt(m.max_depth_cm.lo, 1)}` : `بين ${fmtRange(m.max_depth_cm, 1)}`} سم.`);
    parts.push('الأرقام تقديرية من صورة واحدة بلا مرجع، فيلزم اعتماد مفتش.');
    return parts.join(' ') + patchNote;
  }
  if (m?.max_depth_cm?.lowerBound) {
    parts.push(`قاع الحفرة غير ظاهر من هذه الزاوية لأن الحافة القريبة تحجبه، فالعمق حد أدنى: لا يقل عن ${fmt(m.max_depth_cm.lo, 1)} سم، والخطورة ${bandAr(sev.band)}. متوسط القطر بين ${fmtRange(avgDiameter(m), 0)} سم.`);
    parts.push('لا يُخمَّن القاع: يقيسه المفتش، أو تكفي صورة أقرب من الأعلى.');
    return parts.join(' ') + patchNote;
  }
  if (m) {
    parts.push(`أقصى عمق تقديري بين ${fmtRange(m.max_depth_cm, 1)} سم، ومتوسط القطر بين ${fmtRange(avgDiameter(m), 0)} سم.`);
    parts.push(`المقياس ${scaleSourceAr(s)}.`);
    parts.push(sev.band?.single ? `فالخطورة المؤقتة ${bandAr(sev.band)} وفق جدول PAVER.`
      : `والنطاق يقع بين فئتين في جدول PAVER (${bandAr(sev.band)})، فالفئة مؤقتة حتى قياس أدق.`);
    if (!s.agree) parts.push('مصادر المقياس لم تتفق، فوُسّع النطاق ليشملها كلها.');
  } else {
    parts.push('التصنيف بانتظار التحليل؛ العمق والأبعاد لا تُقاس من صورة، بل من مسح ثلاثي الأبعاد.');
  }
  parts.push('الأرقام تقديرية من صورة واحدة بلا مرجع، فيلزم اعتماد مفتش.');
  return parts.join(' ') + patchNote;
}

function avgDiameter(m) {
  return { lo: (m.length_cm.lo + m.width_cm.lo) / 2, mid: (m.length_cm.mid + m.width_cm.mid) / 2, hi: (m.length_cm.hi + m.width_cm.hi) / 2 };
}

/** The result in display units at the middle of the scale range (3D and profile only). */
function viewModel(r, s) {
  // A void's depth is hidden under the surface: the 3D view shows relative shape only, no cm.
  // The same when the depth is only a lower bound (the floor is hidden): the shape is shown, no cm depth.
  if (r.weakSignal || !s || isVoid() || depthHidden() || state.metrics?.max_depth_cm?.lowerBound) return { ...r, depthCm: null, cmPerPx: null, measurements: { max_depth_cm: null } };
  const sn = s.thetaDeg ? Math.sin(s.thetaDeg.mid * D2R) : 1;
  const k = s.zCm.mid * sn, c = s.zCm.mid / s.focalPx;
  return {
    ...r, depthCm: r.rel.map((v) => v * k), cmPerPx: c,
    profile: r.profile.map((p) => ({ ...p, s: p.t * c, v: p.rel * k })),
    measurements: { max_depth_cm: r.relStats.p95 * k },
  };
}

function damageAr(r) {
  const base = isVoid() ? 'تجويف تحت السطح' : r.weakSignal ? 'غير واضح: تشقق سطحي أو حفرة ضحلة' : 'حفرة (منخفض واضح)';
  return state.surface?.inPatch ? `${base} · داخل ترقيع سابق` : base;
}

/**
 * «قياس بمرجع في الصورة» (A4 sheet or ruler, js/reference-view.js) is WITHDRAWN from the page (owner, 2026-12-02): it is
 * still photo-only evidence, and a photo never shows depth or size. The box is not mounted; the 3D scan below is the only
 * path that shows depth and area. The module stays for the field-validation kit (docs/FIELD_VALIDATION.md).
 */
const REFERENCE_TIER_ON = false;
function mountReferenceBox() {
  const dl = $('#metrics'); if (!dl) return;
  if (!REFERENCE_TIER_ON) {   // an empty anchor keeps the scan box's place under the measurements
    if (!$('#refBox')) { const a = document.createElement('div'); a.id = 'refBox'; a.hidden = true; dl.after(a); }
    return;
  }
  let box = $('#refBox');
  if (!box) {
    box = document.createElement('div'); box.id = 'refBox'; box.className = 'refbox';
    dl.after(box);
  }
  const r = state.refMeasure;
  const p = (t, cls) => { const x = document.createElement('p'); if (cls) x.className = cls; x.textContent = t; return x; };
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn'; btn.id = 'refOpen';
  btn.textContent = r ? 'عدّل القياس بالمرجع' : 'قياس بمرجع في الصورة (ورقة A4 أو مسطرة)';
  btn.addEventListener('click', async () => {
    const [{ openReference }] = await Promise.all([import('./reference-view.js')]);
    const out = await openReference(state.photo, state.refMeasure);
    if (!out) return;
    state.refMeasure = out;
    const f = (x) => (x ? `${x.value[1]} سم (± ${x.error_cm})` : 'غير مقيس');
    auditEdit('reference', `قاس المفتّش بمرجع في الصورة — الطول ${f(out.length_cm)}، العرض ${f(out.width_cm)}، العمق ${f(out.depth_cm)}`);
    mountReferenceBox();
  });
  const kids = [p('المستوى المتقدم: قياس بمرجع', 'refbox-h')];
  if (!r) kids.push(p('ضع ورقة A4 أو مسطرة بجانب الحفرة قبل التصوير، ثم انقر زواياها هنا: يُحسب الطول والعرض بالسنتيمتر مع تقدير الخطأ. العمق يُقاس فقط بمسطرة قائمة داخل الحفرة؛ بلا مرجع يبقى «غير قابل للقياس».', 'muted small'));
  else {
    const row = (label, x) => p(`${label}: ${x ? `${x.value[1]} سم (± ${x.error_cm}) · ${x.method} · ثقة ${x.confidence}` : 'غير قابل للقياس من هذه الصورة'}`);
    kids.push(row('الطول', r.length_cm), row('العرض', r.width_cm), row('العمق', r.depth_cm), ...r.warnings_ar.map((w) => p(w, 'small refbox-warn')),
      p('يُحفظ هذا القياس في سجل الحالة بطريقته وثقته، إلى جانب تقدير راصد لا بدلًا منه.', 'muted small'));
  }
  kids.push(btn);
  box.replaceChildren(...kids);
}

/** Engineering tier: a 3D scan of the same pothole (Scaniverse PLY / OBJ, metres; the up axis is detected) measured on
 *  the device by js/scan3d.js: the depth against the ring of pavement around the pothole, not the whole scan (roads are
 *  cambered and a scan's edges are noisy). The math is validated on LiDAR point clouds (docs/bench). */
/** Which depression of the scan was measured: the sentence (a warning when it is not the largest), and a top-down view of
 *  the scan with the measured depression in red, the other depressions that were looked at in blue, and the ring. */
function scanPickedNodes(s, p) {
  const text = scanPickedAr(s);
  if (!text) return [];
  const line = p(text, s.picked.rank > 1 ? 'refbox-warn' : ''); line.id = 'scanPicked';
  if (!s.plan) return [line];
  const cv = document.createElement('canvas'); cv.id = 'scanPlan'; cv.className = 'scan-plan'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', text);
  drawScanPlan(cv, s.plan);
  const others = s.plan.other.some(Boolean);
  return [line, cv, p(`منظر علوي للمسح، والأغمق أعمق: الأحمر هو الانخفاض المقيس${s.plan.ring ? '، والدائرتان المتقطعتان حلقة الرصف المرجعية' : ''}${others ? '، والأزرق انخفاضات أخرى في المسح لم تُقَس' : ''}.`, 'muted small')];
}
function drawScanPlan(cv, pl) {
  const k = Math.max(2, Math.floor(288 / Math.max(pl.w, pl.h)));
  cv.width = pl.w * k; cv.height = pl.h * k;
  const c = cv.getContext('2d');
  c.fillStyle = '#F4EBDD'; c.fillRect(0, 0, cv.width, cv.height);                 // no points here
  let dmax = 20;                                                                    // mm: the shade's full scale
  for (let q = 0; q < pl.depth_mm.length; q++) if (pl.measured[q] && pl.depth_mm[q] > dmax) dmax = pl.depth_mm[q];
  const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
  for (let q = 0; q < pl.depth_mm.length; q++) {
    const d = pl.depth_mm[q];
    if (d === null) continue;
    const t = Math.max(0, Math.min(1, d / dmax));
    c.fillStyle = pl.measured[q] ? mix([240, 138, 110], [150, 22, 30], t) : pl.other[q] ? mix([150, 178, 208], [52, 84, 124], t) : mix([223, 205, 176], [120, 98, 76], t);
    c.fillRect((q % pl.w) * k, Math.floor(q / pl.w) * k, k, k);
  }
  const [x, y] = pl.centre.map((v) => v * k);
  c.strokeStyle = '#2A1F17'; c.lineWidth = 1.5;
  if (pl.ring) { c.setLineDash([5, 4]); for (const r of [pl.ring.inner, pl.ring.outer]) { c.beginPath(); c.arc(x, y, r * k, 0, 2 * Math.PI); c.stroke(); } c.setLineDash([]); }
  c.beginPath(); c.moveTo(x - 5, y); c.lineTo(x + 5, y); c.moveTo(x, y - 5); c.lineTo(x, y + 5); c.stroke();
}
/** What the scan's depth was measured against, in words. */
function scanReferenceAr(sc) {
  return sc.reference === 'local_ring'
    ? `مرجع العمق: حلقة رصف حول الحفرة، من ${sc.ring.inner_cm} إلى ${sc.ring.outer_cm} سم من مركزها (${sc.ring.points.toLocaleString('en-US')} نقطة، انحرافها المعياري ${sc.ring.residual_sd_mm} مم)، لا المسح كله.`
    : `مرجع العمق: سطح المسح كله (${sc.road_points.toLocaleString('en-US')} نقطة، انحرافه ${sc.plane_sd_mm} مم)، إذ لا حلقة رصف كاملة حول الحفرة في المسح.`;
}
const SCAN_MAX_MB = 200, SCAN_MAX_POINTS = 1_500_000, SCAN_CONFIDENCE = 0.95; // confidence: policy for the engineer, not measured
function mountScanBox() {
  const ref = $('#refBox'); if (!ref) return;
  let box = $('#scanBox');
  if (!box) { box = document.createElement('div'); box.id = 'scanBox'; box.className = 'refbox'; ref.after(box); }
  const s = state.scanMeasure;
  const p = (t, cls) => { const x = document.createElement('p'); if (cls) x.className = cls; x.textContent = t; return x; };
  const input = document.createElement('input'); input.type = 'file'; input.accept = '.ply,.obj'; input.id = 'scanFile'; input.className = 'vh';
  const lab = document.createElement('label'); lab.className = 'btn'; lab.htmlFor = 'scanFile'; lab.textContent = s ? 'استبدل ملف المسح' : 'استورد مسحًا ثلاثي الأبعاد (PLY أو OBJ)';
  const msg = p('', 'muted small'); msg.setAttribute('role', 'status');
  input.addEventListener('change', async () => {
    const f = input.files?.[0]; input.value = '';
    if (!f) return;
    if (f.size > SCAN_MAX_MB * 1024 * 1024) { msg.textContent = `الملف أكبر من ${SCAN_MAX_MB} م.ب.`; return; }
    msg.textContent = 'قراءة المسح وقياسه على جهازك…';
    try {
      const [S3, buf] = await Promise.all([import('./scan3d.js'), f.arrayBuffer()]);
      let P = S3.parseScan(buf, f.name);
      const n = P.length / 3, step = Math.ceil(n / SCAN_MAX_POINTS);
      if (step > 1) { const q = new Float64Array(Math.floor(n / step) * 3); for (let i = 0, j = 0; j < q.length; i += step, j += 3) q.set(P.subarray(3 * i, 3 * i + 3), j); P = q; }
      // the up axis is detected; the depth is against the ring of pavement around the pothole; the quality gate decides
      // whether the scan can carry a number at all (a rejected scan comes back with none)
      const m = S3.measureScan(P, { gate: true, plan: true });
      const d = await crypto.subtle.digest('SHA-256', buf), sha = [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
      delete m.inPothole;
      state.scanMeasure = { ...m, file: f.name, sha256: sha, points_read: n, subsampled: step > 1 ? step : null };
      auditEdit('scan', m.found ? `قاس المفتّش من مسح ثلاثي الأبعاد (${f.name}) — أقصى عمق ${m.max_depth_cm[1]} سم، المساحة ${m.area_m2} م²، الحجم ${m.volume_l} لتر`
        : m.rejected ? `استورد المفتّش مسحًا ثلاثي الأبعاد (${f.name}) ورُفض: ${SCAN_REJECTED_AR}`
        : `استورد المفتّش مسحًا ثلاثي الأبعاد (${f.name}) ولم يظهر فيه انخفاض واضح`);
      state.agent = null;            // an agent answer given before this import was about other evidence: it is asked again
      await renderReview();          // the severity box, the treatment and the trace follow the scan (it remounts this box)
    } catch (e) {
      msg.textContent = /not_ply_or_obj|bad_ply|no_vertices|no_xyz|too_few/.test(String(e.message)) ? 'الملف ليس مسحًا مدعومًا: صدّر من Scaniverse بصيغة PLY أو OBJ.' : 'تعذّر قراءة المسح على هذا الجهاز.';
    }
  });
  const kids = [p(`القياس ${SCAN_LABEL_AR}`, 'refbox-h')];
  if (!s) kids.push(p('صوّر الحفرة بمسح ثلاثي الأبعاد (مثل Scaniverse على جوال فيه LiDAR) وصدّره PLY أو OBJ بوحدة المتر، ثم استورده هنا: يُحسب أقصى العمق والمساحة والحجم من سطح الطريق حول الحفرة. لا يُرفع الملف إلى أي خادم.', 'muted small'));
  else if (s.rejected) {      // the quality gate: the message, why in words, and no number of any kind
    const bad = p(SCAN_REJECTED_AR, 'refbox-warn'); bad.id = 'scanRejected';
    const why = scanGateLines(s)?.lines || [SCAN_REJECT_WHY_AR[s.quality?.reason] || SCAN_REJECT_WHY_AR.surface_noisy];
    const reasons = why.map((t) => p(t, 'refbox-warn')); reasons.forEach((x) => x.classList.add('scan-why'));
    if (reasons[0]) reasons[0].id = 'scanReason';
    kids.push(bad, ...reasons, p('لا يُعرض من هذا المسح عمق ولا مساحة ولا حجم ولا خطورة.', 'muted small'));
  } else if (!s.found) kids.push(p(`لم يظهر في المسح انخفاض أعمق من ${s.tau_mm} مم بمساحة 100 سم² فأكثر. تأكد أن المسح يشمل الحفرة وما حولها من الطريق.`));
  else {
    const e = (s.max_depth_cm[2] - s.max_depth_cm[1]).toFixed(1);
    const gl = scanGateLines(s);
    if (gl?.ok) { const ok = p(gl.lines[0]); ok.id = 'scanAccepted'; kids.push(ok); if (gl.values_ar) kids.push(p(gl.values_ar, 'muted small')); }
    kids.push(p(`${SCAN_LABEL_AR}: أقصى العمق ${s.max_depth_cm[1]} سم (± ${e}) · المساحة ${s.area_m2} م² · الحجم ${s.volume_l} لتر · الطول ${s.length_cm} سم والعرض ${s.width_cm} سم`),
      ...scanPickedNodes(s, p),
      p(`${scanReferenceAr(s)} المسح ${s.points.toLocaleString('en-US')} نقطة${s.subsampled ? ` (نقطة من كل ${s.subsampled})` : ''}. الملف: ${s.file}.`, 'muted small'),
      p(`يُحفظ في سجل الحالة بطريقة «مسح ثلاثي الأبعاد» إلى جانب تقدير راصد من الصورة لا بدلًا منه. الخطورة أعلاه من أرقام المسح: ${SCAN_SEVERITY_AR}. ${NO_COST_SCAN_AR}. طريقة الحساب متحقق منها على سحب نقاط LiDAR (المواصفات).`, 'muted small'));
  }
  kids.push(input, lab, msg);
  box.replaceChildren(...kids);
}

const NO_3D_AR = 'العرض ثلاثي الأبعاد غير متاح في هذا المتصفح، وبقية الفحص كما هي.';
/** True when this browser can give a WebGL 2 context (three.js needs it). The test context is released at once. */
function webgl2Available() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}
/** Show or leave out the 3D view, its view buttons, its legend and the 3D model downloads. */
function show3d(on) {
  for (const el of [$('#viewer'), $('.viewer-wrap .viewer-bar'), $('.viewer-wrap .legend'), $('#dlPly'), $('#dlGlb')]) if (el) el.style.display = on ? '' : 'none';
}

async function renderReview() {
  queueMicrotask(mountReferenceBox);
  queueMicrotask(mountScanBox);
  // With a pothole measured on an imported scan, the severity and the numbers shown are the scan's (never for a void).
  const r = state.result, m = state.metrics, sev = shownSeverity(state), s = state.scale;
  const scanOn = scanShown(), sm = scanOn ? scanMetrics(state.scanMeasure) : null;

  // 3D. Needs WebGL 2 (three.js). A browser without it (seen on Firefox with WebGL off or blocked: three.js throws
  // "Error creating WebGL context") used to end the whole analysis here. Now the 3D view is left out and the review
  // goes on: the 3D view is a display only, and no value on the review step comes from it.
  const vm = viewModel(r, s);
  const shown = blurredNow();
  let legend = null;
  if (!state.viewer && !state.no3d && !webgl2Available()) state.no3d = true;
  if (!state.no3d) {
    try {
      if (!state.viewer) {
        const { PotholeViewer } = await timed('viewer_init', () => import('./viewer3d.js'));
        state.viewer = new PotholeViewer($('#viewer'));
      }
      // On screen, on this device only: the photo with any hand-marked blur areas. The overlay and
      // the 3D texture are redrawn with the fully blurred copy in prepareSend(), before any export.
      legend = await timed('mesh_hologram', async () => state.viewer.show(vm, shown));
    } catch (e) {
      console.warn('Rased: 3D view unavailable, review continues without it', e);
      state.viewer = null; state.no3d = true; legend = null;
    }
  }
  show3d(!!legend);
  if (!legend) {
    $('#viewerNote').textContent = NO_3D_AR;
    $('#viewerNote').hidden = false;
  } else {
    Object.assign(state.timings, prefixed('viewer_', state.viewer.timings));
    state.viewer.onFallback = () => {
      syncViewButtons('depth');
      $('#viewerNote').textContent = 'الجهاز أبطأ من العرض المضيء، فعُرض المجسّم العادي. يمكنك تجربة العرض المضيء من الزر.';
      $('#viewerNote').hidden = false;
    };
    $('#viewerNote').hidden = true;
    syncViewButtons(state.viewer.mode);
  }
  if (legend) {
    $('#legendMax').textContent = legend.hasScale ? `${fmt(legend.maxDepth)} سم` : 'الأعمق';
    $('#legendNote').textContent = isVoid() ? 'شكل توضيحي: عمق التجويف مخفي تحت السطح، فلا مقياس'
      : depthHidden() ? 'شكل توضيحي: لا يُقاس العمق من صورة، فلا مقياس'
      : state.metrics?.max_depth_cm?.lowerBound ? 'شكل توضيحي: قاع الحفرة غير ظاهر، فلا مقياس للعمق'
      : r.weakSignal ? 'شكل توضيحي بلا مقياس'
      : legend.contours ? `خطوط العمق كل 1 سم على القيمة الوسطى · الارتفاع مضخّم ×${legend.exaggeration}`
        : `الارتفاع مضخّم ×${legend.exaggeration}`;
  }

  const tPanel = now();
  // Panel.
  const ua = navigator.userAgent;
  const device = /iPhone|iPad/.test(ua) ? 'آيفون أو آيباد' : /Android/.test(ua) ? 'جوال أندرويد' : 'حاسب';
  $('#pDate').textContent = new Date(state.createdAt).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' });
  $('#pDevice').textContent = state.demo ? 'صورة تجريبية'
    : state.sensor ? `${device} · ميل مقاس ${fmt(state.sensor.pitchDeg, 0)}°` : device;
  $('#pType').textContent = damageAr(r);
  $('#pScale').textContent = scaleSourceAr(s);
  $('#pDist').textContent = `${fmtRange(scaleM(s.zCm), 1)} م`;
  $('#pAngle').textContent = s.thetaDeg ? `${fmtRange(s.thetaDeg, 0)}°` : 'شبه عمودية (معايرة)';
  $('#pStatus').textContent = 'مسودة، تنتظر اعتماد مفتش';

  // Severity.
  const box = $('#sev');
  const top = sev.top || sev.severity || null;
  box.dataset.sev = top || 'none';
  box.style.setProperty('--sev', severityColor(top));
  const rc = state.recalc;
  $('#sevTitle').textContent = sev.reason === 'subsurface_void' ? VOID.ar
    : sev.reason === 'scan' ? `الخطورة ${bandAr(sev.band)}`
    : sev.reason === 'scan_unclassified' ? 'الخطورة غير مصنّفة من المسح'
    : sev.reason === 'area_only' ? `الخطورة ${bandAr(sev.band)} (${AREA_ONLY_AR}، تقديري)`
    : sev.reason === 'not_measurable' ? 'الخطورة غير مصنّفة من هذه الصورة'
    : sev.reason === 'weak_depth_signal' ? (rc?.retakeAr ? 'قاع الحفرة غير ظاهر من هذه المسافة' : 'عمق غير واضح، أعد التصوير')
      : !sev.band ? 'الخطورة بانتظار القياس'
        : `الخطورة ${bandAr(sev.band)} (تقديري)`;
  $('#sevNote').textContent = sev.reason === 'subsurface_void'
    ? 'العمق مخفي تحت الأسفلت، فلا يُعرض رقم للعمق ولا الحجم ولا الكلفة. الخطورة عالية على الأقل حتى الفحص الميداني.'
    : scanOn
      ? `فئة من أرقام المسح (أقصى عمق ${fmtRange(sm.max_depth_cm, 1)} سم، متوسط القطر ${fmtRange(avgDiameter(sm), 0)} سم) وفق جدول PAVER (المصدر المؤقت لمعيار ASTM D6433). ${NO_COST_SCAN_AR}.`
    : sev.reason === 'area_only' || sev.reason === 'not_measurable'
      ? `${BOTH_HIDDEN_AR}.` + (sev.reason === 'area_only'
        ? ' صُنّفت الخطورة تقديرًا من حجم الحفرة الظاهر في الصورة ونوع الضرر (حفرة) وفق جدول PAVER على كل صفوف العمق، دون عرض أي رقم.'
        : ` ${gateWhyAr('lateral')}.`)
    : sev.reason === 'lower_bound'
      ? `قاع الحفرة غير ظاهر من هذه الزاوية (الحافة القريبة تحجبه)، فالعمق حد أدنى: لا يقل عن ${fmt(m.max_depth_cm.lo, 1)} سم. الطول والعرض مقيسان، والحجم والكلفة بعد معرفة القاع.`
    : sev.reason === 'weak_depth_signal'
      ? (rc?.retakeAr || 'ثقة منخفضة: لا تُعرض أرقام للعمق ولا تصنيف للخطورة من هذه الصورة.')
      : !sev.band ? 'تظهر الحافة والشكل الآن، والتصنيف بعد القياس.'
        : `فئة مؤقتة من نطاق القياس وفق جدول PAVER (المصدر المؤقت لمعيار ASTM D6433)، ${confidenceAr(s.confidence)}. يضيق النطاق مع قياس ميل الجوال أو مراجعة المفتش.`;
  // A severity read from the photo is a first estimate (owner, 2026-12-02): the inspector's choice below is the one that counts.
  if (photoSeverityShown()) $('#sevTitle').textContent += ` · ${PRELIM_SEVERITY_AR}`;
  // From a scan's numbers it is built on a measurement, and still the inspector's to confirm (same words as the agent).
  else if (scanOn && sev.band) $('#sevTitle').textContent += ` · ${SCAN_SEVERITY_AR}`;
  mountInspectorSeverity();
  renderSurface();

  // Retake requests from the capture checks. A void's depth is hidden by nature: a weak depth
  // signal or a shallow angle is no reason to retake it.
  const failed = [...state.quality.checks, ...state.postChecks]
    .filter((c) => !c.ok && !(isVoid() && ['depth_signal', 'view_angle'].includes(c.id)));
  const seen = new Set();
  // After recalculation found nothing measurable, its reason leads the list.
  const reasons = [...(rc?.retakeAr && !isVoid() ? [rc.retakeAr] : []), ...failed.map((c) => c.warn_ar)];
  $('#retake').replaceChildren(...reasons.filter((t) => !seen.has(t) && seen.add(t)).map((t) => {
    const li = document.createElement('li'); li.append(icon('alert'), document.createTextNode(t)); return li;
  }));
  $('#retakeBox').hidden = !reasons.length;
  box.classList.remove('settle'); void box.offsetWidth; box.classList.add('settle');

  // Metrics as ranges.
  const cells = [
    ['أقصى عمق', 'max_depth_cm', 'سم', 1], ['متوسط العمق', 'avg_depth_cm', 'سم', 1],
    ['الطول', 'length_cm', 'سم', 0], ['العرض', 'width_cm', 'سم', 0],
    ['المساحة', 'area_m2', 'م²', 2], ['الحجم', 'volume_l', 'لتر', 1],
  ];
  $('#metrics').replaceChildren(...cells.map(([label, key, unit, d]) => {
    const v = (sm ? sm[key] : m?.[key]) || null;
    const div = document.createElement('div'); div.className = 'metric';
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd');
    const num = document.createElement('span'); num.className = 'num'; num.dir = 'ltr';
    num.textContent = v?.lowerBound ? `≥ ${fmt(v.lo, d)}` : v ? fmtRange(v, d) : '—';
    const un = document.createElement('span'); un.className = 'unit'; un.textContent = v ? unit : '';
    const tag = document.createElement('span'); tag.className = 'tag';
    tag.textContent = sm ? (v ? SCAN_LABEL_AR : 'غير محسوب من المسح')
      : v?.lowerBound ? 'حد أدنى · قاع الحفرة غير ظاهر'
      : v ? `تقديري · ${confidenceAr(s.confidence)}`
      : sev.reason === 'lower_bound' && ['avg_depth_cm', 'volume_l'].includes(key) ? 'بعد معرفة القاع'
      : state.gate?.hidden.includes(key) && !isVoid() ? 'يحتاج مسح ثلاثي الأبعاد'
      : isVoid() ? 'مخفي تحت السطح · لا يُقاس من صورة' : r.weakSignal ? 'ثقة منخفضة · لا يُقاس' : 'بانتظار القياس';
    dd.append(num, un);
    div.append(dt, dd, tag);
    return div;
  }));
  $('#metricsNote').textContent = sm ? `الأرقام ${SCAN_LABEL_AR} (تفاصيله أدناه): العمق ± ضعف انحراف مرجعه، والطول والعرض ± خلية واحدة. تقدير الصورة لا يُعرض معها.`
    : depthHidden() || lateralHidden() ? `${BOTH_HIDDEN_AR}. استورد مسحًا ثلاثيًا أدناه لقياس العمق والمساحة.`
    : m
    ? 'كل قيمة نطاق تقديري من صورة واحدة بلا مرجع: يُحسب من ارتفاع الجوال وزاوية التصوير' + (s.method === 'reference' ? ' (هنا من مرجع المعايرة).' : '، ويضيق كلما توفرت قرائن أكثر.')
    : 'لا قياس بالسنتيمتر لهذه الصورة.';

  // Profile.
  $('#profile').replaceChildren(profileSVG(vm));

  // Overlay.
  state.overlayTop = top;
  paintOverlay(shown);

  // Recommendation: by the upper end of the band, to be safe. A void: urgent field check, no cost.
  const t = treatmentFor(state, top);
  // The cost is shown only when the depth is measured (config/costs.json shown_only_when): not hidden by the
  // plausibility gate, not a lower bound, not a weak signal, not a void.
  const depthMeasured = !!m?.max_depth_cm && !depthHidden() && !m.max_depth_cm.lowerBound && !state.result?.weakSignal && !isVoid();
  // No cost beside a scan either: the unit prices are display assumptions, a measured depth is not (owner, 2026-12-02).
  state.cost = !scanOn && t && depthMeasured && m.volume_l ? estimateCost(m.volume_l, t.code, await loadCosts()) : null;
  renderCost();
  // Display-only guard (owner, 2026-12-04; js/plausibility.js recommendationShown): without an accepted 3D scan the
  // depth-based recommendation is not rendered and REC_NEEDS_SCAN_AR is shown; with one, its source is said. `t`, the
  // severity and the cost above are computed exactly as before.
  const recOk = recommendationShown(state);
  $('#recTitle').textContent = !recOk ? REC_NEEDS_SCAN_AR : t ? t.ar : sev.band ? 'لا معالجة: دون حد التصنيف' : 'لا توصية قبل القياس';
  $('#recDetail').textContent = (!recOk ? '' : t ? `${t.detail_ar}${!isVoid() && sev.band && !sev.band.single ? ' (حسب الطرف الأعلى من النطاق احتياطًا)' : ''}${scanOn ? ` ${NO_COST_SCAN_AR}. ${recSourceAr(state)}` : depthHidden() ? ' لا كلفة دون عمق مقيس.' : ''}`
    : r.weakSignal && !scanOn ? 'أعد التصوير عن قرب ومن الأعلى ثم حلّل مرة أخرى.'
      : sev.band ? 'يتابعها المفتش عند الجولة القادمة.' : 'يقيس المفتش الحفرة في الموقع.')
    + (state.surface?.inPatch ? ` ${IN_PATCH.scorecard_ar}` : '');
  $('#recDetail').textContent = $('#recDetail').textContent.trim();
  $('#rationale').textContent = rationale();
  renderTrail();
  state.timings.review_panel = Math.round(now() - tPanel);
}

// ---------------------------------------------------------------- analysis trail and agent
function renderTrail() {
  if (state.agent) {
    renderTimeline($('#timeline'), agentPhases(state.agent));
    $('#tlSource').textContent = 'بواسطة الوكيل الذكي على خادم راصد (الأدوات التي شغّلها تحت كل مرحلة)';
  } else {
    renderTimeline($('#timeline'), localPhases(state, { bandAr, confidenceAr }));
    $('#tlSource').textContent = 'على جهازك، بقواعد ثابتة';
  }
  $('#agentOut').hidden = !state.agent;
  if (DEMO_SAFE) $('#agentBox').hidden = !(state.result && state.demo?.golden && golden?.meta.agent);
  else agentApi.agentHealth().then((h) => { $('#agentBox').hidden = !h || !state.result; });
  // The thumbnail option runs face/plate detection when used; hidden only if detection failed.
  $('#agentImgRow').hidden = state.privacy?.ok === false;
}

function askCode() {
  const dlg = $('#codeDlg'), input = $('#codeInput');
  return new Promise((resolve) => {
    const done = (v) => { dlg.close(); ok.removeEventListener('click', onOk); cancel.removeEventListener('click', onCancel); resolve(v); };
    const ok = dlg.querySelector('[data-ok]'), cancel = dlg.querySelector('[data-cancel]');
    const onOk = () => done(input.value.trim() || null);
    const onCancel = () => done(null);
    ok.addEventListener('click', onOk); cancel.addEventListener('click', onCancel);
    dlg.addEventListener('cancel', onCancel, { once: true });
    input.value = '';
    dlg.showModal();
    input.focus();
  });
}

// The user's answer to «إرسال نتائج الأدوات إلى Gemini», kept for this page load only.
let externalConsent = null;
function askConsent() {
  const dlg = $('#consentDlg');
  return new Promise((resolve) => {
    const ok = dlg.querySelector('[data-ok]'), cancel = dlg.querySelector('[data-cancel]');
    const done = (v, remember) => {
      dlg.close(); ok.removeEventListener('click', onOk); cancel.removeEventListener('click', onNo); dlg.removeEventListener('cancel', onEsc);
      if (remember) externalConsent = v;
      resolve(v);
    };
    const onOk = () => done(true, true), onNo = () => done(false, true), onEsc = () => done(false, false);
    ok.addEventListener('click', onOk); cancel.addEventListener('click', onNo);
    dlg.addEventListener('cancel', onEsc);
    dlg.showModal();
    cancel.focus();
  });
}

function providerAr(a) {
  const prov = a.report.agent.provider, flags = a.flags || [];
  if (flags.includes('no_external_consent')) return 'سياسة ثابتة بلا نموذج لغوي (لم تُعطَ موافقة الإرسال إلى Gemini)';
  if (flags.includes('real_data_kept_on_server')) return 'سياسة ثابتة بلا نموذج لغوي (بقيت النتائج على الخادم: الصورة ليست عيّنة منشورة)';
  if (prov.includes('->')) return 'سياسة ثابتة بلا نموذج لغوي (بعد تعذّر النموذج)';
  if (prov.startsWith('gemini')) return `Gemini (${a.report.agent.model})`;
  if (prov.startsWith('fake')) return 'جولة مسجّلة تُعاد بلا اتصال بـ Gemini';
  return 'سياسة ثابتة بلا نموذج لغوي';
}

/** Demo-safe mode: replay the recorded agent run phase by phase (no server). */
async function replayAgent() {
  // The recording predates the plausibility rule (js/plausibility.js): a measuring step that
  // states centimetres this photo cannot support is shown with the rule's message instead.
  const rec = golden.meta.agent;
  const gated = depthHidden() || lateralHidden();
  const a0 = !gated ? rec : {
    ...rec,
    steps: rec.steps.map((st) => (st.tool === 'measure_geometry'
      ? { ...st, summary_ar: 'لا يُقاس العمق ولا الأبعاد من صورة · يحتاج مسح ثلاثي الأبعاد' }
      : st)),
    // the recorded text predates the photo-only rule: a sentence claiming a measurement is replaced, and the meta says so
    narrative_ar: /قست/.test(rec.narrative_ar || '') ? `حدّدتُ الحفرة، ولم أصنّف خطورتها من هذه الصورة، فتركتُ ذلك للمفتش. ${BOTH_HIDDEN_AR}.` : rec.narrative_ar,
    report: rec.report ? { ...rec.report, defects: (rec.report.defects || []).map((d) => ({
      ...d, measurement_ranges: Object.fromEntries(Object.entries(d.measurement_ranges || {}).filter(([k]) => !state.gate.hidden.includes(k))),
    })) } : rec.report,
  };
  // The recording also predates the inspector-severity rule: a severity from the photo is shown as a first estimate.
  const n0 = a0.narrative_ar || '';
  // And it predates the rule that the two measuring tools run on a 3D scan only: the recording is of a photo, so
  // normalizeAgent takes those two steps out and shows them skipped («يحتاج مسح ثلاثي الأبعاد»).
  const a = normalizeAgent({
    ...a0, evidence: 'photo',
    steps: a0.steps.map((st) => (st.tool === 'classify_severity' && st.summary_ar && !st.summary_ar.includes(PRELIM_SEVERITY_AR)
      ? { ...st, summary_ar: `${st.summary_ar} · ${PRELIM_SEVERITY_AR}` } : st)),
    narrative_ar: /الخطورة/.test(n0) && !n0.includes(PRELIM_SEVERITY_AR) ? `${n0} الخطورة من الصورة ${PRELIM_SEVERITY_AR}.` : a0.narrative_ar,
  });
  const btn = $('#agentRun');
  btn.disabled = true;
  const shown = [];
  for (const ph of agentPhases(a)) {
    shown.push(ph);
    renderTimeline($('#timeline'), [...shown, ...agentPhases(a).slice(shown.length).map((p) => ({ ...p, state: 'pending', detail: '', tools: [] }))]);
    $('#tlSource').textContent = 'الوكيل يعمل… (تسجيل محفوظ في العرض التجريبي)';
    if (!RM.matches) await new Promise((r) => setTimeout(r, 380));
  }
  state.agent = a;
  $('#agentOut').dataset.decision = a.decision;
  $('#agentDecision').textContent = a.decision_ar;
  $('#agentText').textContent = a.narrative_ar;
  $('#agentMeta').textContent = `عرض تجريبي: جولة الوكيل مسجّلة مسبقًا (${golden.meta.recorded}) وتُعاد بلا خادم · ${a.steps.length} أدوات`
    + (gated ? ' · خطوة القياس ونص الوكيل معروضان بقاعدة القياس الحالية (لا عمق ولا أبعاد من صورة)' : '');
  auditNote('agent', a.decision_ar || 'تقرير الوكيل', { source_ar: $('#agentMeta').textContent, recorded: true });
  renderTrail();
  $('#tlSource').textContent = 'بواسطة الوكيل الذكي (تسجيل محفوظ في العرض التجريبي)';
  btn.disabled = false;
}

async function runAgent() {
  if (!state.result || state.busy) return;
  showError('#agentErr', null);
  if (DEMO_SAFE && state.demo?.golden && golden?.meta.agent) { await replayAgent(); return; }
  if (!agentApi.hasCode()) {
    const c = await askCode();
    if (!c) return;
    agentApi.setCode(c);
  }
  // Ask before anything can reach an external model. Only published samples qualify; for any
  // other photo the server keeps the results to itself, so there is nothing to ask.
  let consentExternal = false;
  const health = await agentApi.agentHealth();
  if (health?.llm_external && state.demo?.kind === 'cprid') {
    consentExternal = externalConsent ?? await askConsent();
  }
  const btn = $('#agentRun');
  btn.disabled = true;
  renderTimeline($('#timeline'), null, { pending: true });
  $('#tlSource').textContent = 'الوكيل يعمل…';
  const t0 = now();
  try {
    let image = null;
    if ($('#agentImg').checked && !$('#agentImgRow').hidden) image = await privateCopy();
    const twin = await import('./twin.js').then((m) => m.twinLinkFor(state)).catch(() => null);
    const bundle = agentApi.buildBundle(state, { waterSuspect: waterHint(state.photo, state.box).suspect, image, consentExternal, twin });
    state.agent = normalizeAgent(await agentApi.analyzeWithAgent(bundle));
    state.timings.agent_roundtrip = Math.round(now() - t0);
    const a = state.agent;
    $('#agentOut').dataset.decision = a.decision;
    $('#agentDecision').textContent = a.decision_ar;
    $('#agentText').textContent = a.narrative_ar;
    // The twin's fixed-words paragraph, unless the narrative already carries it (the fixed policy does).
    const twinLine = a.twin_ar && !(a.narrative_ar || '').includes(a.twin_ar) ? a.twin_ar : '';
    $('#agentTwin').hidden = !twinLine;
    $('#agentTwin').textContent = twinLine;
    const src = a.narrative_source === 'llm' ? 'صياغة النموذج، وكل رقم فيها تحقّق الخادم أنه من نتائج الأدوات'
      : 'صياغة ثابتة من نتائج الأدوات' + (a.flags.includes('narrative_replaced') ? ' (رُفضت صياغة النموذج لأنها لم تطابق الأدوات)' : '');
    $('#agentMeta').textContent = `${src} · ${providerAr(a)} · ${a.steps.length} أدوات · ${fmt(state.timings.agent_roundtrip / 1000, 1)} ث`;
    auditNote('agent', a.decision_ar || 'تقرير الوكيل', { source_ar: $('#agentMeta').textContent, job_id: a.job_id || null });
    if (a.decision === 'retake' && a.retake_ar?.length) {
      const items = a.retake_ar.map((t) => { const li = document.createElement('li'); li.append(icon('alert'), document.createTextNode(t)); return li; });
      $('#retake').replaceChildren(...items);
      $('#retakeBox').hidden = false;
    }
    renderTrail();
    renderTimings();
  } catch (e) {
    if (e.status === 401) agentApi.setCode(null);
    renderTrail();
    showError('#agentErr', e instanceof agentApi.AgentError ? e.messageAr : 'تعذّر الاتصال بخادم الوكيل. النتيجة على جهازك باقية كما هي.');
    if (!(e instanceof agentApi.AgentError)) console.warn(e);
  } finally {
    btn.disabled = false;
  }
}

/** The agent's optional thumbnail: the crop only, everything sensitive blurred, at most 768 px. */
async function privateCopy() {
  const pub = await publicPhoto();
  if (!state.privacy?.ok) return null; // never upload when the automatic blur could not run
  return jpegCopy(state.privacy.roi ? cropCanvas(pub, state.privacy.roi) : pub, 768);
}

function renderCost() {
  const c = state.cost;
  $('#costBox').hidden = !c;
  $('#recMaterial').textContent = '';
  if (!c) return;
  $('#costNum').textContent = fmtRange(c.total_sar, 0);
  $('#costMix').textContent = `${c.label_ar}: ${fmtRange(c.mass_kg, 0)} كغ${c.bags ? ` (${fmtRange(c.bags, 0)} كيس 25 كغ)` : ''}`;
  $('#costSplit').textContent = `المادة ${fmtRange(c.material_sar, 0)} ريال، والعمالة والمعدات ${fmtRange(c.labour_sar, 0)} ريال.`;
  $('#costStatus').textContent = `${c.status}. أسعار الوحدات من ملف واحد (config/costs.json).`;
}

function scaleM(z) { return { lo: z.lo / 100, mid: z.mid / 100, hi: z.hi / 100 }; }

function renderTimings() {
  const pre = $('#timings');
  if (!DEBUG || !pre) return;
  pre.hidden = false;
  pre.textContent = Object.entries(state.timings).map(([k, v]) => `${k.padEnd(28)} ${String(v).padStart(7)} ms`).join('\n');
}

function paintOverlay(photo) {
  const ov = $('#overlay');
  ov.width = state.photo.width; ov.height = state.photo.height;
  drawOverlay(ov.getContext('2d'), photo, state.result, overlayLabel(), state.overlayTop);
}

/** Everything that can leave the device is rebuilt from the blurred copy at the moment of export (audit 2026-12-03):
 *  the review step repaints the overlay and the 3D view with the working photo, so no export trusts what they show. */
async function showPublicCopy() {
  const pub = await publicPhoto();
  if (pub) { paintOverlay(pub); state.viewer?.setPhoto(pub); }
  return pub;
}

// ---------------------------------------------------------------- send
async function prepareSend() {
  if (!state.result) return;
  setStep('send');
  $('#cardSlot').replaceChildren();
  $('#cardStatus').textContent = 'تجهيز بطاقة التقرير وطمس الوجوه واللوحات…';
  // Everything that can leave the device from here on (card, overlay PNG, PLY/GLB, share)
  // uses the blurred copy: detect faces and plates now, then redraw overlay and 3D texture.
  const pub = await timed('privacy_wait', () => showPublicCopy());
  // Without a 3D view (no WebGL) the card keeps the photo half only (renderCard draws the 3D half only when given one).
  const snap = state.viewer?.snapshot();
  const shot = snap ? document.createElement('canvas') : null;
  if (shot) { shot.width = snap.width; shot.height = snap.height; shot.getContext('2d').drawImage(snap, 0, 0); }
  const card = await renderCard({ ...reportState(), photo: pub }, shot);
  state.cardBlob = await new Promise((r) => card.toBlob(r, 'image/png'));
  if (state.cardUrl) URL.revokeObjectURL(state.cardUrl);
  state.cardUrl = URL.createObjectURL(state.cardBlob);
  const img = new Image(1080, 1350);
  img.id = 'cardImg'; img.alt = 'بطاقة تقرير الفحص'; img.src = state.cardUrl;
  $('#cardSlot').replaceChildren(img);
  $('#cardStatus').textContent = '';
  $('#shareBtn').hidden = !(navigator.canShare && navigator.canShare({ files: [new File([state.cardBlob], 'r.png', { type: 'image/png' })] }));
  $('#inspName').value = audit.inspectorName();
  refreshAudit();
}

// ---------------------------------------------------------------- PDF report (js/report-pdf.js)
/** A canvas as a JPEG object URL, at most `max` px on its long side (drawn first, so a WebGL frame is kept). */
function canvasUrl(src, max) {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => ok(b ? URL.createObjectURL(b) : null), 'image/jpeg', 0.88));
}
/** The agent's own text and the source line shown under it, when the agent ran for this report. */
const agentForPdf = () => (state.agent ? { decision_ar: state.agent.decision_ar, narrative_ar: state.agent.narrative_ar, source_ar: $('#agentMeta').textContent } : null);
/** The compact words of the report, kept with a saved report so its PDF can be printed later from the card. */
function pdfTexts() {
  const T = reportTexts(reportState());
  return { ...T, cells: T.cells.map((c) => [...c]) };
}
async function exportPdf() {
  if (!state.result) return;
  const btn = $('#dlPdf'); btn.disabled = true;
  try {
    const { pdfModel, printCase } = await import('./report-pdf.js');
    const photo = await canvasUrl(await showPublicCopy(), 1400); // the hologram below is drawn from it too
    let holo = null;
    const v = state.viewer;
    if (v?.holo) { const prev = v.mode; v.setMode('holo'); holo = await canvasUrl(v.snapshot(), 1000); v.setMode(prev); }
    await refreshAudit();
    const chain = state.auditChain;
    const M = pdfModel({ id: state.reportId, createdAt: state.createdAt, texts: pdfTexts(), gps: state.gps, agent: agentForPdf(),
      chain, verdict: await audit.verify(chain), images: { photo, holo }, saved: !!state.savedChain });
    await printCase($('#rsPrint'), M);
  } finally { btn.disabled = false; }
}

function reportState() {
  return {
    ...state,
    label: overlayLabel(),
    // what the card and the PDF show: the scan's severity when a pothole was measured on one, else the photo's
    severity: shownSeverity(state), bandAr: bandAr(shownSeverity(state).band),
    scaleAr: scaleSourceAr(state.scale),
    rationaleAr: rationale(),
    pending: state.metrics ? [] : [...METRIC_FIELDS],
    qualityChecks: [...state.quality.checks, ...(state.postChecks || [])].map(({ id, ok, value }) => ({
      id, ok, value: Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null,
    })),
  };
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function reportJSON() {
  // The audit trail goes with the report: every step sealed with SHA-256 over the previous one (js/audit.js).
  return new Blob([JSON.stringify({ ...buildReport(reportState()), audit_trail: state.auditChain || [] }, null, 2)], { type: 'application/json' });
}

async function share() {
  const files = [new File([state.cardBlob], `rased-${state.reportId.slice(0, 8)}.png`, { type: 'image/png' }),
    new File([reportJSON()], `rased-${state.reportId.slice(0, 8)}.json`, { type: 'application/json' })];
  const payload = navigator.canShare?.({ files }) ? { files } : { files: files.slice(0, 1) };
  try { await navigator.share({ ...payload, title: 'تقرير راصد الحفر', text: 'تقرير فحص حفرة (تقديري)' }); }
  catch (e) { if (e.name !== 'AbortError') $('#cardStatus').textContent = 'تعذّرت المشاركة. نزّل الملفات بدلًا من ذلك.'; }
}

/** The location belongs to one photo (security audit 2026-12-03, finding 3): a new photo or «افحص حفرة أخرى» clears it
 *  and its status line, and a fix is kept with the photo it was taken for. Returns the state fields to reset. */
const LOC_IDLE_AR = 'اختياري. لا يُطلب الموقع إلا إذا ضغطت.';
function forgetLocation() {
  const el = document.querySelector('#locStatus');
  if (el) el.textContent = LOC_IDLE_AR;
  return { gps: null, gpsFor: null };
}
/** The fix taken for the photo on screen, or null (a fix from an earlier photo is never used). */
const currentFix = () => (state.gps && state.gpsFor === state.photo ? state.gps : null);

function addLocation() {
  const out = $('#locStatus');
  if (!('geolocation' in navigator)) { out.textContent = 'المتصفح لا يدعم تحديد الموقع.'; return; }
  out.textContent = 'تحديد الموقع…';
  const forPhoto = state.photo;
  navigator.geolocation.getCurrentPosition((p) => {
    if (state.photo !== forPhoto) return; // a new photo started while the fix was coming: it is not this photo's
    state.gpsFor = forPhoto;
    state.gps = { lat: +p.coords.latitude.toFixed(5), lon: +p.coords.longitude.toFixed(5), accuracy_m: Math.round(p.coords.accuracy) };
    out.textContent = `أُضيف الموقع بدقة تقارب ${state.gps.accuracy_m} م. يُحفظ في ملف التقرير فقط.`;
  }, () => { if (state.photo === forPhoto) out.textContent = 'لم يُسمح بالموقع. يمكنك المتابعة بدونه.'; }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}

// ---------------------------------------------------------------- helpers
function syncViewButtons(mode) {
  document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.view === mode)));
  $('.ramp').classList.toggle('holo', mode === 'holo');
}

function showError(sel, msg) { const el = $(sel); el.textContent = msg || ''; el.hidden = !msg; }

const ICONS = {
  alert: 'M12 4 2.5 20h19L12 4zM12 10v5M12 17.5v.5',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICONS[name]); s.append(p); return s;
}

// ---------------------------------------------------------------- model download at page open
/**
 * Start fetching the depth model as soon as the page has loaded, so it arrives while the
 * user is still taking the photo. With Data Saver on or a 2G link it waits for the first photo
 * instead. Progress shows real megabytes of the model file (decompressed size; the transfer
 * itself is gzip-compressed and a little smaller).
 */
function startModelDownload() {
  if (DEMO_SAFE) return; // the demo-safe path never loads a model
  const conn = navigator.connection;
  const slow = !!conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType || '');
  const MB = (b) => fmt(b / 1e6, 1);
  import('./fast-depth.js').then((api) => {
    api.onModelDownload((m) => {
      const d = api.depthDownload(m);
      if (!d.total) return;
      const box = $('#dlModel'), pct = Math.round((100 * d.loaded) / d.total);
      box.hidden = false;
      $('#dlModelBar span').style.inlineSize = `${pct}%`;
      $('#dlModelBar').setAttribute('aria-valuenow', String(pct));
      $('#dlModelNote').textContent = d.error ? 'تعذّر تنزيل نموذج التحليل. سيُعاد عند الضغط على «حلّل الحفرة».'
        : d.done ? `نموذج التحليل جاهز على جهازك (${MB(d.total)} م.ب، مرة واحدة).`
          : `تنزيل نموذج التحليل إلى جهازك (مرة واحدة): ${MB(d.loaded)} من ${MB(d.total)} م.ب`;
      if (d.done) setTimeout(() => { box.hidden = true; }, 4000);
    });
    if (slow) return; // takePhoto() starts it with the first photo
    const go = () => api.preload().then((r) => { if (r) state.timings.preload_at_open = Math.round(r.ms); });
    if (document.readyState === 'complete') setTimeout(go, 300);
    else addEventListener('load', () => setTimeout(go, 300), { once: true });
  });
}

// ---------------------------------------------------------------- iPhone install hint
/**
 * iOS has no install prompt: on iPhone/iPad, when the page is not already running from the home
 * screen, show «شارك ← إضافة إلى الشاشة الرئيسية» until the user hides it (remembered on the device).
 */
function showInstallHint() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  let dismissed = false;
  try { dismissed = localStorage.getItem('rased.iosHintDismissed') === '1'; } catch { /* storage unavailable */ }
  if (!ios || standalone || dismissed || DEMO_SAFE) return;
  $('#iosHint').hidden = false;
  $('#iosHintClose').addEventListener('click', () => {
    $('#iosHint').hidden = true;
    try { localStorage.setItem('rased.iosHintDismissed', '1'); } catch { /* fine */ }
  });
}

// ---------------------------------------------------------------- wiring
/** Privacy minimum (audit F-21): cases older than the retention limit leave the device on start; the notice and its
 *  delete button sit under the capture step's intro. */
function mountPrivacy() {
  try { purgeOld(localStorage); } catch { /* storage unavailable */ }
  import('./outbox.js').then((ob) => ob.prune()).catch(() => { /* no IndexedDB */ });
  const lede = $('#s-capture .lede');
  if (!lede || $('#privacyNotice')) return;
  lede.insertAdjacentHTML('afterend', noticeHtml());
  $('#deleteMyData').addEventListener('click', async () => {
    if (!confirm(`حذف كل حالات راصد وسجلاتها وصورها المصغّرة والأسماء ورمز الوصول من هذا الجهاز؟ لا يمكن التراجع. (الحذف التلقائي بعد ${RETENTION_DAYS} يومًا يبقى كما هو.)`)) return;
    const gone = deleteAll(localStorage, sessionStorage);
    agentApi.clearCode(); // the code held in memory too, not only the stored copy
    await import('./outbox.js').then((ob) => ob.forget()).catch(() => { /* no IndexedDB */ });
    $('#deleteMyDataMsg').textContent = gone.length ? `حُذف ${gone.length} نوعًا من البيانات من هذا الجهاز.` : 'لا بيانات محفوظة على هذا الجهاز.';
  });
}

function init() {
  mountPrivacy();
  mountSpecsSummary($('#specsKey'));
  mountDetectorEval($('#specsMore') || $('#specs'));
  mountBench($('#specsMore') || $('#specs'));
  stage.canvas = $('#stageCanvas');
  stage.ctx = stage.canvas.getContext('2d', { willReadFrequently: true });
  renderStages();
  for (const id of ['#camInput', '#fileInput']) {
    $(id).addEventListener('change', (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) takePhoto(f); });
  }
  const demoButton = (d, text, w, h, credit = '') => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'demo';
    // Tiles show a 360 px thumbnail; the full photo is fetched only when the tile is opened.
    const img = document.createElement('img'); img.src = d.thumb || d.src; img.alt = ''; img.loading = 'lazy'; img.width = w; img.height = h;
    const span = document.createElement('span'); span.textContent = text;
    b.append(img, span);
    b.setAttribute('aria-label', `افتح الصورة التجريبية: ${text}${credit ? ` ${credit}` : ''}`);
    if (credit) img.alt = `${text} ${credit}`;
    b.addEventListener('click', () => takeDemo(d));
    return b;
  };
  // The only examples: VPP (Balady photos, KFU, CC BY 4.0). Tiles appear once the small manifest has
  // loaded; thumbnails load lazily. No visible credit label under a tile (owner, 2026-12-05): the box's line
  // above the tiles links the dataset, each tile's accessible name and alt text name VPP, and «المصادر» has the full line.
  loadVppDemos().then((list) => {
    if (!list.length) return;
    $('#vppDemos').replaceChildren(...list.map((d) => {
      const item = document.createElement('div'); item.className = 'demo-item';
      item.append(demoButton(d, d.title, d.thumbSize?.w || d.size.w, d.thumbSize?.h || d.size.h, VPP_CREDIT.aria));
      return item;
    }));
    $('#vppDemoBox').hidden = false;
  });
  // CPRID (Brazil) gives no result on these dashcam frames, so it is not a tile; ?cprid=1 shows
  // frame 2 for testing the agent's consent path (the only photo the server may pass to Gemini).
  if (QS.get('cprid') === '1') {
    $('#demos').replaceChildren(...DEMOS.map((d) => demoButton(d, 'CPRID (اختبار)', 1024, 568)));
    $('#demos').hidden = false;
  }
  startModelDownload();
  $('#sfVoid').addEventListener('change', (e) => onSurfaceToggle('void', e.target.checked));
  $('#sfPatch').addEventListener('change', (e) => onSurfaceToggle('inPatch', e.target.checked));
  // In-page camera with the phone's tilt: only where the browser allows camera access (HTTPS).
  import('./camera.js').then(({ cameraSupported, openCamera }) => {
    if (!cameraSupported()) return;
    $('#camTiltBtn').hidden = false; $('#camTiltNote').hidden = false;
    $('#camTiltBtn').addEventListener('click', async () => {
      showError('#capErr', null);
      const r = await openCamera($('#cameraDlg'));
      if (r?.error) showError('#capErr', r.error);
      else if (r?.blob) takePhoto(r.blob, null, r.sensor);
    });
  });
  if (CALIB) {
    $('#calibBox').hidden = false;
    $('#refTool').hidden = false;
    $('#refCm').addEventListener('input', () => { updateRunState(); drawStage(); });
  }
  document.querySelectorAll('.tool').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  stage.canvas.addEventListener('pointerdown', onPointerDown);
  stage.canvas.addEventListener('pointermove', onPointerMove);
  stage.canvas.addEventListener('pointerup', onPointerUp);
  stage.canvas.addEventListener('pointercancel', onPointerUp);
  new ResizeObserver(() => drawStage()).observe(stage.canvas);
  $('#clearMarks').addEventListener('click', () => {
    if (state.tool === 'blur') { state.blurBoxes = []; state.publicCanvas = null; renderPrivacyNote(); drawStage(); return; }
    if (state.box || state.ref) auditEdit('clear', 'مسح المفتّش التحديد');
    Object.assign(state, dismissSuggestion()); state.ref = null; setTool('box'); drawStage(); updateRunState();
  });
  $('#runBtn').addEventListener('click', runAnalysis);
  $('#backCapture').addEventListener('click', () => setStep('capture'));
  $('#backAnalyze').addEventListener('click', () => setStep('analyze'));
  $('#toSend').addEventListener('click', prepareSend);
  $('#backReview').addEventListener('click', () => setStep('review'));
  $('#again').addEventListener('click', () => { Object.assign(state, { photo: null, result: null, demo: null, box: null, boxSource: null, boxScore: null, boxAdjusted: false, ref: null, sensor: null, agent: null, reached: 'capture', ...forgetLocation() }); syncSuggestion(); $('#demoFlag').hidden = true; setStep('capture'); });
  // «أرسل» in the step bar takes the same path as «جهّز التقرير»: the blurred copy is drawn before the send step shows
  document.querySelectorAll('#steps button').forEach((b) => b.addEventListener('click', () => {
    const s = b.closest('li').dataset.step;
    if (s === 'send') prepareSend(); else setStep(s);
  }));
  document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    syncViewButtons(b.dataset.view);
    $('#viewerNote').hidden = true;
    state.viewer?.setMode(b.dataset.view, { user: true });
  }));
  $('#resetView').addEventListener('click', () => state.viewer?.resetView());
  $('#dlCard').addEventListener('click', () => state.cardBlob && download(state.cardBlob, `rased-${state.reportId.slice(0, 8)}-card.png`));
  $('#dlJson').addEventListener('click', () => download(reportJSON(), `rased-${state.reportId.slice(0, 8)}.json`));
  $('#dlPdf').addEventListener('click', exportPdf);
  $('#inspName').addEventListener('input', (e) => { audit.setInspectorName(e.target.value); if (!state.savedChain) refreshAudit(); });
  $('#dlPly').addEventListener('click', async () => { await showPublicCopy(); const b = state.viewer?.toPLY(); if (b) download(b, `rased-${state.reportId.slice(0, 8)}.ply`); });
  $('#dlGlb').addEventListener('click', async () => { await showPublicCopy(); const b = await state.viewer?.toGLB(); if (b) download(b, `rased-${state.reportId.slice(0, 8)}.glb`); });
  $('#dlOverlay').addEventListener('click', async () => { if (!(await showPublicCopy())) return; $('#overlay').toBlob((b) => b && download(b, `rased-${state.reportId.slice(0, 8)}-overlay.png`), 'image/png'); });
  $('#shareBtn').addEventListener('click', share);
  $('#locBtn').addEventListener('click', addLocation);
  $('#agentRun').addEventListener('click', runAgent);
  $('#saveReport').addEventListener('click', saveReport);
  $('#flushNow').addEventListener('click', () => flushOutbox(true));
  addEventListener('online', () => flushOutbox(false));
  flushOutbox(false);
  // Installable app with offline capture (sw.js). ?sw=0 skips it (test hook).
  // Rased is a section of the SAHOOD page (../index.html#rased): the worker sits at the site root.
  if ('serviceWorker' in navigator && QS.get('sw') !== '0') {
    const root = new URL('../../', import.meta.url);
    navigator.serviceWorker.register(new URL('sw.js', root), { scope: root.pathname }).catch((e) => console.warn('service worker not registered', e));
  }
  showInstallHint();
  $('#cardDlgClose').addEventListener('click', () => {
    $('#cardDlg').close();
    if (QS.has('card')) { QS.delete('card'); history.replaceState(null, '', location.pathname + (String(QS) ? `?${QS}` : '') + location.hash); }
  });
  agentApi.dropCodeFromAddress();
  // «تسجيل خروج»: shown while an access code is saved on this device.
  const renderSession = (saved) => { $('#agentSession').hidden = !saved; };
  renderSession(agentApi.hasCode());
  agentApi.onCodeChange(renderSession);
  $('#agentLogout').addEventListener('click', (e) => {
    e.preventDefault();
    agentApi.clearCode();
    showError('#agentErr', 'سُجّل الخروج: حُذف رمز الوصول من هذا الجهاز، وسيُطلب عند استعمال الوكيل مرة أخرى.');
  });
  // Sub-views (map, close-out, specs) switch inside the section: the URL hash belongs to the
  // SAHOOD page's router (#rased). A report card opens from ?card=<id> or from a map pin.
  document.querySelectorAll('[data-sub]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); goSub(a.dataset.sub); }));
  addEventListener('rased:card', (e) => openCard(cleanId(e.detail)));
  // From the SAHOOD home screen's guide (rased/nav-link.js openSub): a sub-view such as the close-out.
  addEventListener('rased:sub', (e) => goSub(String(e.detail || '')));
  // From a pin on the SAHOOD risk map (rased/nav-link.js): open the twin at that real location.
  addEventListener('rased:twin', (e) => {
    const d = e.detail || {};
    goSub('twin', Number.isFinite(d.lat) && Number.isFinite(d.lon) ? { lat: d.lat, lon: d.lon } : {});
  });
  route();
  if (QS.get('card')) openCard(cleanId(QS.get('card')));
  setStep('capture', false);
  if (DEMO_SAFE) startDemoSafe();
  document.documentElement.dataset.ready = '1';
  // A task sent from an early alert (js/dispatch.js): shown above the capture step, and again whenever Rased is reopened.
  import('./dispatch.js').then((d) => { d.mountBanner(); addEventListener('hashchange', () => d.mountBanner()); }).catch(() => {});
}

// ---------------------------------------------------------------- views (#map, #closeout)
/** #card=<id>: the stored report card of a saved report (linked from the SAHOOD risk map). */
async function openCard(id) {
  const { getCard, myReports } = await import('./device-store.js');
  const url = getCard(id), rep = myReports().find((r) => r.id === id);
  const dlg = $('#cardDlg');
  $('#cardDlgTitle').textContent = rep?.approval === 'approved' ? 'بطاقة البلاغ · معتمد' : 'بطاقة البلاغ · بانتظار الاعتماد';
  if (url) {
    // The page's CSP allows blob: images, not data: — convert the stored JPEG.
    const b = atob(url.split(',')[1]), u8 = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u8[i] = b.charCodeAt(i);
    $('#cardDlgImg').src = URL.createObjectURL(new Blob([u8], { type: 'image/jpeg' }));
    $('#cardDlgImg').hidden = false; $('#cardDlgNone').hidden = true;
  } else {
    $('#cardDlgImg').hidden = true; $('#cardDlgNone').hidden = false;
  }
  // The case's audit trail on this device, checked hash by hash.
  const chain = audit.load(id), box = $('#cardDlgAudit');
  if (chain.length) box.replaceChildren(audit.timelineEl(chain, await audit.verify(chain)));
  else { const p = document.createElement('p'); p.className = 'muted small'; p.textContent = 'لا سجل تدقيق لهذا البلاغ على هذا الجهاز.'; box.replaceChildren(p); }
  const pdf = $('#cardDlgPdf');
  pdf.hidden = !rep?.texts;
  pdf.onclick = async () => {
    const { pdfModel, printCase } = await import('./report-pdf.js');
    const c = audit.load(id);
    const M = pdfModel({ id, createdAt: rep.created_at, texts: rep.texts, gps: { lat: rep.lat, lon: rep.lon, accuracy_m: rep.accuracy_m }, agent: rep.agent_pdf,
      chain: c, verdict: await audit.verify(c), images: { card: $('#cardDlgImg').hidden ? null : $('#cardDlgImg').src }, saved: true });
    await printCase($('#rsPrint'), M);
  };
  if (!dlg.open) dlg.showModal();
}

const cleanId = (s) => String(s || '').replace(/[^\w-]/g, '').slice(0, 64);
let sub = ''; // '' (the inspection), 'map', 'closeout', 'specs'

let twinOpts = {};
function goSub(s, opts = {}) {
  sub = ['map', 'closeout', 'specs', 'twin'].includes(s) ? s : '';
  twinOpts = opts;
  route();
  if (sub === 'specs') $('#specs').scrollIntoView({ block: 'start' });
}

function route() {
  const view = sub === 'map' ? 'mapView' : sub === 'closeout' ? 'closeoutView' : sub === 'twin' ? 'twinView' : null;
  $('#main').hidden = !!view;
  document.querySelector('.stepnav').hidden = !!view;
  $('#mapView').hidden = view !== 'mapView';
  $('#closeoutView').hidden = view !== 'closeoutView';
  $('#twinView').hidden = view !== 'twinView';
  // The specs block belongs to the inspection view; the twin has its own sources section.
  $('#specs').hidden = view === 'twinView';
  if (view === 'twinView') import('./twin.js').then((m) => m.openTwin(twinOpts)).then(() => $('#h-twin').focus({ preventScroll: true }));
  document.querySelectorAll('.toplink').forEach((a) => {
    if (a.dataset.sub === sub) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (view === 'mapView') import('./mapview.js').then((m) => m.openMap()).then(() => $('#h-map').focus({ preventScroll: true }));
  if (view === 'closeoutView') import('./closeout-view.js').then((m) => m.openCloseout()).then(() => $('#h-closeout').focus({ preventScroll: true }));
  if (view) window.scrollTo({ top: 0 });
}


async function saveReport() {
  const out = $('#saveStatus');
  // Real data only: an example photo is not a report of any place, so it is never saved with a location.
  if (state.demo) { out.textContent = 'هذه صورة مثال، فلا تُحفظ بلاغًا على الخريطة. صوّر حفرة حقيقية بالجوال مع موقعك لحفظ بلاغ.'; return; }
  const loc = currentFix();
  if (!loc) { out.textContent = 'أضف موقعك أولًا (الزر أعلاه)، فالبلاغ يُحفظ على الخريطة بموقعه.'; $('#locBtn').focus(); return; }
  // Governance: every saved case names who captured it (js/audit.js); the name is written into each step.
  const name = $('#inspName').value.trim();
  if (!name) { out.textContent = 'اكتب اسم المفتّش أولًا؛ يُسجَّل مع كل خطوة في سجل التدقيق.'; $('#inspName').focus(); return; }
  if (state.savedChain) { out.textContent = 'حُفظ هذا البلاغ مسبقًا، وسجل تدقيقه مختوم.'; return; }
  audit.setInspectorName(name);
  const m = state.metrics, sev = state.severity;
  const top = sev.top || sev.severity || null;
  // with a scan the treatment follows the scan's band; the photo's estimate is still kept apart below
  const shown = shownSeverity(state), shownTop = shown.top || shown.severity || null;
  const rep = {
    // `severity` is the severity that counts: the inspector's choice, or null («بانتظار تأكيد المفتش»). The photo's
    // estimate is kept apart, labelled a first estimate, and never counted (owner, 2026-12-02).
    id: state.reportId, lat: loc.lat, lon: loc.lon, severity: state.inspectorSeverity || null, created_at: state.createdAt,
    inspector_severity: state.inspectorSeverity || null,
    photo_severity: top || sev.band ? { top, band: sev.band ? { from: sev.band.from, to: sev.band.to } : null, reason: sev.reason || null, label_ar: PRELIM_SEVERITY_AR } : null,
    // from an imported scan's numbers: built on a measurement, and like the photo's never counted before the inspector chooses
    scan_rejected: state.scanMeasure?.rejected ? { file: state.scanMeasure.file, sha256: state.scanMeasure.sha256, message_ar: SCAN_REJECTED_AR, quality: state.scanMeasure.quality || null } : null,
    scan_severity: scanShown() ? { top: shownTop, band: shown.band ? { from: shown.band.from, to: shown.band.to } : null, reason: shown.reason, label_ar: SCAN_SEVERITY_AR } : null,
    demo: !!state.demo, source: 'device', status: 'open',
    title_ar: state.demo ? 'بلاغ تجريبي من هذا الجهاز' : 'بلاغ من هذا الجهاز',
    damage_class: isVoid() ? VOID.code : 'pothole',
    failed_repair: !!state.surface?.inPatch,
    // Only a real GPS fix may enter the digital twin; the demo spot never does.
    location_source: loc.demo ? 'demo' : 'gps', demo_location: !!loc.demo,
    approval: 'pending', // «بانتظار الاعتماد» until an inspector marks it «معتمد» on the SAHOOD risk map
    dispatch: await import('./dispatch.js').then((d) => d.taskLink()).catch(() => null), // the early alert that sent the inspector, if any
    inspector: name, accuracy_m: loc.accuracy_m ?? null,
    // What the PDF prints later from the saved card (js/report-pdf.js): the same words as the card, nothing new.
    texts: pdfTexts(), agent_pdf: agentForPdf(),
    estimate: {
      ...(m?.max_depth_cm ? { max_depth_cm: [m.max_depth_cm.lo, m.max_depth_cm.mid, m.max_depth_cm.hi].map((v) => Math.round(v * 10) / 10) } : {}),
      ...(state.cost ? { mix_kg: [Math.round(state.cost.mass_kg.lo), Math.round(state.cost.mass_kg.hi)] } : {}),
    },
    // The case record (js/case-record.js): each number with its method and confidence; a number the photo cannot
    // support stays «غير قابل للقياس» (the plausibility gate, a void, or no measurement at all).
    photo_sha256: state.sha256 || null,
    treatment: (() => { const t = treatmentFor(state, shownTop); return t ? { code: t.code ?? null, ar: t.ar ?? null } : null; })(),
    measure: (() => {
      const hid = (k) => !m || isVoid() || !!state.gate?.hidden.includes(k) || (k === 'max_depth_cm' && !!m.max_depth_cm?.lowerBound);
      const method = state.scale ? scaleSourceAr(state.scale) : null, conf = state.scale?.confidence;
      const est = { length_cm: measureField(m?.length_cm, hid('length_cm'), method, conf, 0), width_cm: measureField(m?.width_cm, hid('width_cm'), method, conf, 0),
        depth_cm: measureField(m?.max_depth_cm, hid('max_depth_cm'), method, conf, 1) };
      // A reference object in the frame (js/reference-scale.js) replaces the estimate for the numbers it measured,
      // each with its own method, error and confidence; Rased's estimate is kept beside it for comparison.
      const ref = state.refMeasure, pick = (k) => (ref?.[k] ? { value: ref[k].value, method: ref[k].method, confidence: ref[k].confidence, error_cm: ref[k].error_cm, note_ar: null } : null);
      // A 3D scan of the pothole (engineering tier, js/scan3d.js) replaces both for the numbers it measured.
      const sc = state.scanMeasure;
      if (sc?.found) {
        const e = +(sc.max_depth_cm[2] - sc.max_depth_cm[1]).toFixed(2), cell = sc.cell_cm, M = 'مسح ثلاثي الأبعاد';
        const f = (v, err) => ({ value: [Math.max(0, v - err), v, v + err].map((x) => +x.toFixed(1)), method: M, confidence: SCAN_CONFIDENCE, error_cm: err, note_ar: null });
        return { length_cm: f(sc.length_cm, cell), width_cm: f(sc.width_cm, cell), depth_cm: f(sc.max_depth_cm[1], e), area_m2: sc.area_m2, volume_l: sc.volume_l,
          tier: 'engineering', scan: { file: sc.file, sha256: sc.sha256, points: sc.points, plane_sd_mm: sc.plane_sd_mm, cell_cm: cell, rules: sc.rules,
            reference: sc.reference, ring: sc.ring || null, up_axis: sc.up_axis ?? null, quality: sc.quality || null,
            picked: sc.picked || null, picked_ar: scanPickedAr(sc) || null },
          ...(ref ? { reference: ref.reference } : {}), rased_estimate: est };
      }
      return ref ? { length_cm: pick('length_cm') || est.length_cm, width_cm: pick('width_cm') || est.width_cm, depth_cm: pick('depth_cm') || est.depth_cm,
        tier: 'advanced', reference: ref.reference, depth_reference: ref.depth_reference, rased_estimate: est } : { ...est, tier: 'basic' };
    })(),
  };
  const { saveMyReport, saveCard } = await import('./device-store.js');
  if (!saveMyReport(rep)) { out.textContent = 'تعذّر الحفظ على هذا الجهاز (التخزين غير متاح). نزّل ملف التقرير بدلًا من ذلك.'; return; }
  const chain = await audit.seal(rep.id, [...state.auditEvents,
    { step: 'submit', at: new Date().toISOString(), detail_ar: `حُفظ البلاغ على هذا الجهاز بموقع GPS${loc.accuracy_m ? ` (دقة نحو ${loc.accuracy_m} م)` : ''} · الخطورة المعتمدة: ${countedSeverityAr(state.inspectorSeverity)}`, data: { lat: loc.lat, lon: loc.lon, inspector_severity: state.inspectorSeverity || null } }]
    .map((e) => ({ ...e, by: name })));
  audit.store(rep.id, chain);
  state.savedChain = chain; state.auditChain = chain;
  refreshAudit();
  // The repair-verification loop starts here: the case record, map-matched to an OSM segment when the twin loads.
  if (!rep.demo) {
    try {
      const [CR, T] = await Promise.all([import('./case-record.js'), import('./twin.js')]);
      let match = null;
      try { await T.load(); match = CR.matchSegment(rep.lat, rep.lon, rep.accuracy_m, T.pavementCandidates(rep.lat, rep.lon)); } catch { match = null; }
      CR.saveCase(CR.newCase(rep, match));
    } catch (e) { console.warn('case record not created', e); }
  }
  // The card (already cropped and blurred) as a small JPEG, for the link on the SAHOOD risk map.
  if (state.cardBlob) {
    try {
      const bmp = await createImageBitmap(state.cardBlob), k = Math.min(1, 540 / bmp.width);
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
      saveCard(rep.id, c.toDataURL('image/jpeg', 0.8));
    } catch { /* the pin still shows without its card */ }
  }
  const { currentCases, priorityAr, RADIUS_M, countAr } = await import('./mapview.js');
  const c = (await currentCases()).find((x) => x.reports.includes(rep.id));
  const merged = c && c.count > 1
    ? `دُمج مع ${countAr(c.count - 1, ['بلاغ سابق', 'بلاغين سابقين', 'بلاغات سابقة', 'بلاغًا سابقًا'])} ضمن ${RADIUS_M} م، فصارت أولوية الحالة ${priorityAr(c.priority)}.`
    : 'حالة جديدة على الخريطة.';
  out.textContent = `حُفظ على هذا الجهاز${loc.demo ? ' بموقع تجريبي' : ''}. ${merged}`;
  const a = document.createElement('a'); a.href = '#rased'; a.textContent = ' افتح الخريطة'; out.append(a);
  a.addEventListener('click', (e) => { e.preventDefault(); goSub('map'); });
  // The loop to SAHOOD: the report is a pin on the platform's risk map («بانتظار الاعتماد»),
  // the «خريطة المخاطر» section of this same page.
  if (rep.demo) {
    const s = document.createElement('a'); s.href = '#map'; s.textContent = ' · ظهر على خريطة المخاطر في صاهود (بانتظار الاعتماد)'; out.append(s);
  }
  state.saved = rep;
  syncInspectorSeverity();
  queueSend(rep);
}

// ---------------------------------------------------------------- outbox (PWA queued sending)
async function queueSend(rep) {
  const { enqueue } = await import('./outbox.js');
  const body = { id: rep.id, lat: rep.lat, lon: rep.lon, severity: rep.severity, demo: rep.demo, estimate: rep.estimate,
    damage_class: rep.damage_class, failed_repair: rep.failed_repair, location_source: rep.location_source };
  try { await enqueue('report', rep.id, body); } catch { return; }
  flushOutbox(false);
}

const OUTBOX_REASON_AR = {
  offline: 'الجهاز غير متصل؛ يُرسل تلقائيًا عند عودة الاتصال.',
  no_server: 'لا خادم راصد متاحًا من هذه الصفحة؛ يبقى محفوظًا على جهازك.',
  no_code: 'يحتاج رمز الوصول التجريبي للإرسال.',
  rate: 'طلبات كثيرة؛ يُعاد المحاولة لاحقًا.',
  daily_cap: 'بلغ الخادم حده اليومي؛ يُرسل غدًا.',
};

async function flushOutbox(interactive) {
  const ob = await import('./outbox.js');
  if (interactive && !agentApi.hasCode() && (await agentApi.agentHealth())) {
    const c = await askCode();
    if (c) agentApi.setCode(c);
  }
  let r;
  try { r = await ob.flush(); } catch { return; }
  const note = $('#outboxNote'), btn = $('#flushNow');
  const parts = [];
  if (r.sent) parts.push(`أُرسل ${r.sent} إلى خادم راصد.`);
  for (const d of r.dropped) parts.push(`رفض الخادم بندًا: ${d.message_ar} يبقى محفوظًا على جهازك.`);
  if (r.kept) parts.push(`في قائمة الإرسال: ${r.kept}. ${OUTBOX_REASON_AR[r.reason] || ''}`);
  note.hidden = !parts.length;
  note.textContent = parts.join(' ');
  btn.hidden = !(r.kept && r.reason === 'no_code');
}

async function startDemoSafe() {
  document.documentElement.dataset.demo = '1';
  try {
    const { loadGolden } = await import('./golden.js');
    golden = await loadGolden();
    if (!golden) throw new Error('no golden recording');
    const res = await fetch(golden.demo.src);
    await takePhoto(await res.blob(), golden.demo);
    $('#demoFlag').hidden = false;
    $('#demoFlagText').textContent = `عرض تجريبي آمن: صورة واحدة ونتائج محفوظة مسبقًا، يعمل بلا تنزيل نموذج ولا خادم ولا شبكة · ${demoSource(golden.demo).ar}`;
  } catch (e) {
    console.warn(e);
    showError('#capErr', 'تعذّر تحميل العرض التجريبي المحفوظ. يمكنك تجربة الصور التجريبية أدناه.');
  }
}

// Exposed for automated checks only; contains no secrets.
window.__rased = { state, assessQuality, takePhoto };
init();

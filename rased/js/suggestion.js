// The trained detector's box is a SUGGESTION, never a detection (owner, 2026-12-03). Detector v13 passed the image-level gate
// fixed before its run (does this photo contain a pothole: test precision 0.935, recall 0.919) but failed the box rule
// (precision 0.677 at the same threshold), so where it draws the box is only a starting point for the inspector.
//   * a pothole box at or above the manifest's score_threshold (js/detector.js) is pre-drawn and labelled SUGGESTION_AR;
//   * the inspector may move or resize it, draw a new box, or delete it; a new box is the inspector's own («user»);
//   * while it is unconfirmed, analysis is blocked and nothing (case, audit, agent) records it as a detection;
//   * no box above the threshold: nothing changes, the inspector draws the box as before.
// Pure functions over the page state, so the rules are tested without a browser (tests/suggestion.test.mjs).

export const SUGGESTION_AR = 'اقتراح آلي: يؤكده المفتش';
// Phase 3 (master): the detector's scope beside every suggestion, and what the box is (a place, not a measurement)
export const DETECTOR_SCOPE_AR = 'يقترح الحفر فقط؛ الأغطية والعيوب الأخرى ليست ضمن نطاقه';
export const BOX_KIND_AR = 'المربع اقتراح لموضع الحفرة، لا قياس هندسي';
export const PENDING = 'detector_suggested';
export const SOURCE_AR = {
  detector_suggested: 'اقتراح آلي لم يؤكده المفتش',
  detector_confirmed: 'اقتراح آلي أكّده المفتش',
  detector_adjusted: 'اقتراح آلي عدّله المفتش وأكّده',
};

export const isPending = (s) => s?.boxSource === PENDING;

/** The state patch for a detector result, or null (today's behaviour) when there is no box above the threshold, the
    inspector has drawn a box meanwhile, or the photo changed. `found` is detectPotholes() output, best first. */
export function suggest(s, found, threshold) {
  const d = Array.isArray(found) ? found[0] : null;
  if (!d || s.box || !(Number.isFinite(d.score) && d.score >= threshold)) return null;
  return { box: { ...d.box }, boxSource: PENDING, boxScore: d.score, boxAdjusted: false };
}

/** The inspector moved or resized the suggestion (it stays a suggestion) or drew a new box (the inspector's own). */
export function afterEdit(s, mode) {
  if (!isPending(s)) return {};
  return mode === 'new' ? { boxSource: 'user', boxScore: null, boxAdjusted: false } : { boxAdjusted: true };
}

/** «أؤكد المربع»: from here on it is the inspector's box, recorded as a confirmed (or adjusted) suggestion. */
export function confirm(s) {
  if (!isPending(s)) return {};
  return { boxSource: s.boxAdjusted ? 'detector_adjusted' : 'detector_confirmed' };
}

/** «احذف الاقتراح»: back to today's page, an empty photo for the inspector to box. */
export function dismiss() {
  return { box: null, boxSource: null, boxScore: null, boxAdjusted: false };
}

/** Analysis needs a box, and a suggestion must be confirmed first. */
export const canAnalyse = (s) => !!s.box && !s.busy && !isPending(s);

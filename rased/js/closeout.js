// Contractor close-out: compare what was found on site with Rased's estimate. Pure functions,
// same rule as the server (ES-rased backend/rased/closeout.py; tests/test_parity.py).

const r = (v, d = 1) => Math.floor(v * 10 ** d + 0.5) / 10 ** d;

/**
 * @param {{max_depth_cm:[number,number,number], mix_kg?:[number,number]}} estimate
 * @param {number} actualDepthCm measured maximum depth on site
 * @param {number|null} mixUsedKg mix actually used, or null
 */
export function compareCloseout(estimate, actualDepthCm, mixUsedKg) {
  const [lo, mid, hi] = estimate.max_depth_cm;
  const out = {
    depth: {
      estimate_cm: [lo, mid, hi], actual_cm: actualDepthCm,
      within_range: lo <= actualDepthCm && actualDepthCm <= hi,
      error_cm: r(mid - actualDepthCm, 1),
      error_pct: actualDepthCm > 0 ? r((100 * (mid - actualDepthCm)) / actualDepthCm, 0) : null,
    },
    mix: null,
  };
  const mk = estimate.mix_kg;
  if (mk && mixUsedKg !== null && mixUsedKg !== undefined) {
    const [mlo, mhi] = mk, mmid = (mlo + mhi) / 2;
    out.mix = {
      estimate_kg: [mlo, mhi], actual_kg: mixUsedKg, within_range: mlo <= mixUsedKg && mixUsedKg <= mhi,
      error_pct: mixUsedKg > 0 ? r((100 * (mmid - mixUsedKg)) / mixUsedKg, 0) : null,
    };
  }
  return out;
}

function median(a) {
  const s = [...a].sort((x, y) => x - y), n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
}

/** Running error: count, median |error| %, share of actual values inside the range. */
export function closeoutStats(log) {
  const summ = (rows) => {
    const errs = rows.map((x) => x.error_pct).filter((v) => v !== null).map(Math.abs);
    return {
      n: rows.length,
      median_abs_error_pct: errs.length ? r(median(errs), 0) : null,
      within_range_pct: rows.length ? r((100 * rows.filter((x) => x.within_range).length) / rows.length, 0) : null,
    };
  };
  const cs = log.filter((c) => c.comparison);
  return { depth: summ(cs.map((c) => c.comparison.depth)), mix: summ(cs.filter((c) => c.comparison.mix).map((c) => c.comparison.mix)) };
}

/** The Arabic sentence, same wording as the server's. */
export function closeoutSummaryAr(cmp) {
  const d = cmp.depth;
  const rng = `⁦${d.estimate_cm[0]}–${d.estimate_cm[2]}⁩`;
  let t = `العمق الفعلي ${d.actual_cm} سم، وتقدير راصد ${rng} سم: ${d.within_range ? 'داخل النطاق.' : 'خارج النطاق، وسُجّل الفرق لتحسين المعايرة.'}`;
  if (cmp.mix) t += ` الخلطة المستعملة ${cmp.mix.actual_kg} كغ مقابل تقدير ⁦${cmp.mix.estimate_kg[0]}–${cmp.mix.estimate_kg[1]}⁩ كغ${cmp.mix.within_range ? '.' : '، خارج التقدير.'}`;
  return t;
}

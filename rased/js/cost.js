// Mix quantity and SAR cost range from the volume range. Pure functions; the unit prices live
// in one file, config/costs.json, shared with the server tool estimate_cost (ES-rased
// backend/rased/cost.py computes the same numbers; a parity test runs both).
// Every price is «تقديري – TODO: verify».

let configPromise = null;

/** Load config/costs.json once (same origin). Resolves to null if it cannot be read. */
export function loadCosts() {
  if (!configPromise) {
    configPromise = fetch(new URL('../config/costs.json', import.meta.url), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  return configPromise;
}

const r1 = (v) => Math.round(v * 10) / 10;

/**
 * @param {{lo:number, mid:number, hi:number}} volumeL pothole volume range in litres
 * @param {string} treatmentCode surface_patch | hot_mix_patch | full_depth_repair
 * @param {object} cfg parsed costs.json
 * @returns {null | {mix, label_ar, mass_kg:{lo,mid,hi}, bags:{lo,mid,hi}|null,
 *   material_sar:{lo,mid,hi}, labour_sar:{lo,mid,hi}, total_sar:{lo,mid,hi}, status, currency}}
 */
export function estimateCost(volumeL, treatmentCode, cfg) {
  if (!cfg || !volumeL || !(volumeL.hi > 0)) return null;
  const t = cfg.treatment?.[treatmentCode];
  const mix = t && cfg.mix?.[t.mix];
  if (!t || !mix) return null;
  const k = mix.density_t_m3 * mix.compaction_factor * mix.waste_factor; // tonnes per m3 of hole
  const massKg = (v) => Math.max(0, v) / 1000 * k * 1000;
  const mass = { lo: massKg(volumeL.lo), mid: massKg(volumeL.mid), hi: massKg(volumeL.hi) };
  let material, bags = null;
  if (mix.price_sar_per_bag) {
    const n = (kg) => Math.max(1, Math.ceil(kg / mix.bag_kg));
    bags = { lo: n(mass.lo), mid: n(mass.mid), hi: n(mass.hi) };
    const [plo, phi] = mix.price_sar_per_bag;
    material = { lo: bags.lo * plo, mid: bags.mid * (plo + phi) / 2, hi: bags.hi * phi };
  } else {
    const [plo, phi] = mix.price_sar_per_t;
    material = { lo: mass.lo / 1000 * plo, mid: mass.mid / 1000 * (plo + phi) / 2, hi: mass.hi / 1000 * phi };
  }
  const [llo, lhi] = t.labour_equipment_sar;
  const labour = { lo: llo, mid: (llo + lhi) / 2, hi: lhi };
  const total = { lo: material.lo + labour.lo, mid: material.mid + labour.mid, hi: material.hi + labour.hi };
  const round = (o) => ({ lo: r1(o.lo), mid: r1(o.mid), hi: r1(o.hi) });
  return {
    mix: t.mix, label_ar: mix.label_ar, mass_kg: round(mass), bags,
    material_sar: round(material), labour_sar: round(labour), total_sar: round(total),
    status: cfg.status, currency: cfg.currency,
  };
}

// A small slippy map (no library): OpenStreetMap raster tiles, pan and zoom, severity pins.
// Tiles are requested only while the map is open. Each tile <img> sends only the page's
// origin as referrer (OSM's tile policy asks for one); the rest of the page sends none.
// If tiles cannot load (offline, blocked), a plain grid stays visible and pins still work.
//
// Tile usage follows https://operations.osmfoundation.org/policies/tiles/ : attribution is
// always shown, the load is a handful of tiles per view, and nothing is prefetched.

const TILE = 256;
const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const D2R = Math.PI / 180;

export function project(lat, lon, z) {
  const s = TILE * 2 ** z, sin = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * D2R);
  return { x: ((lon + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
}

export function unproject(x, y, z) {
  const s = TILE * 2 ** z, lon = (x / s) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / s;
  return { lat: Math.atan(Math.sinh(n)) / D2R, lon };
}

export class SlippyMap {
  /**
   * @param {HTMLElement} el container (position: relative, sized by CSS)
   * @param {{center:[number,number], zoom:number, minZoom?:number, maxZoom?:number, tiles?:boolean, onPin?:Function}} o
   */
  constructor(el, o) {
    this.el = el; this.z = o.zoom; this.minZ = o.minZoom ?? 10; this.maxZ = o.maxZoom ?? 18;
    this.center = { lat: o.center[0], lon: o.center[1] };
    this.tilesOn = o.tiles !== false; this.onPin = o.onPin || (() => {});
    this.tileLayer = el.querySelector('.map-tiles'); this.pinLayer = el.querySelector('.map-pins');
    this.imgs = new Map(); this.pins = []; this.failed = 0;
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, c: project(this.center.lat, this.center.lon, this.z), id: e.pointerId };
      el.setPointerCapture(e.pointerId); el.classList.add('dragging');
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      this.center = unproject(drag.c.x - (e.clientX - drag.x), drag.c.y - (e.clientY - drag.y), this.z);
      this.render();
    });
    const end = () => { drag = null; el.classList.remove('dragging'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1 : -1); }, { passive: false });
    el.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) this.zoomBy(1); });
    new ResizeObserver(() => this.render()).observe(el);
  }

  zoomBy(d) { this.setZoom(this.z + d); }
  setZoom(z) {
    const nz = Math.max(this.minZ, Math.min(this.maxZ, z));
    if (nz !== this.z) { this.z = nz; this.render(); }
  }

  /** Centre and zoom so every point is visible. */
  fit(points, pad = 48) {
    if (!points.length) return this.render();
    const w = this.el.clientWidth || 360, h = this.el.clientHeight || 360;
    let z = this.maxZ;
    for (; z > this.minZ; z--) {
      const ps = points.map((p) => project(p.lat, p.lon, z));
      const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
      if (Math.max(...xs) - Math.min(...xs) <= w - 2 * pad && Math.max(...ys) - Math.min(...ys) <= h - 2 * pad) break;
    }
    const lat = points.reduce((a, p) => a + p.lat, 0) / points.length, lon = points.reduce((a, p) => a + p.lon, 0) / points.length;
    this.center = { lat, lon }; this.z = Math.min(z, 16);
    this.render();
  }

  setPins(pins) { this.pins = pins; this.render(); }

  focus(lat, lon, z = 18) { this.center = { lat, lon }; this.z = Math.max(this.minZ, Math.min(this.maxZ, z)); this.render(); }

  render() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    const c = project(this.center.lat, this.center.lon, this.z);
    const ox = c.x - w / 2, oy = c.y - h / 2;
    // Tiles.
    const want = new Set();
    if (this.tilesOn) {
      const n = 2 ** this.z;
      for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + h) / TILE); ty++) {
        if (ty < 0 || ty >= n) continue;
        for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + w) / TILE); tx++) {
          const x = ((tx % n) + n) % n, key = `${this.z}/${x}/${ty}`;
          want.add(key);
          let img = this.imgs.get(key);
          if (!img) {
            img = new Image(TILE, TILE);
            img.alt = ''; img.decoding = 'async'; img.draggable = false;
            img.referrerPolicy = 'strict-origin';
            img.onerror = () => { img.hidden = true; this.failed++; this.el.dataset.offline = this.failed > 3 ? '1' : ''; };
            img.src = TILE_URL(this.z, x, ty);
            this.imgs.set(key, img); this.tileLayer.append(img);
          }
          img.style.transform = `translate(${Math.round(tx * TILE - ox)}px, ${Math.round(ty * TILE - oy)}px)`;
        }
      }
    }
    for (const [k, img] of this.imgs) if (!want.has(k)) { img.remove(); this.imgs.delete(k); }
    // Pins (LTR coordinates: the map itself is not mirrored).
    this.pinLayer.replaceChildren(...this.pins.map((p) => {
      const q = project(p.lat, p.lon, this.z);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pin'; b.dataset.sev = p.severity || 'none';
      b.style.transform = `translate(${Math.round(q.x - ox)}px, ${Math.round(q.y - oy)}px)`;
      b.setAttribute('aria-label', p.label);
      b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle class="s-low" cx="10" cy="10" r="7"/><rect class="s-medium" x="4" y="4" width="12" height="12" transform="rotate(45 10 10)"/><path class="s-high" d="M10 2 19 18H1z"/><circle class="s-none" cx="10" cy="10" r="5"/></svg>';
      if (p.count > 1) { const s = document.createElement('span'); s.className = 'pin-n'; s.textContent = String(p.count); b.append(s); }
      if (p.mine) b.dataset.mine = '1';
      b.addEventListener('click', () => this.onPin(p));
      return b;
    }));
  }
}

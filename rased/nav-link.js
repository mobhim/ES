// Rased (راصد الحفر) on the SAHOOD platform page (../index.html), loaded after its own script.
// 1. Adds «راصد الحفر» to the side navigation and the Rased section (#rased) to the page: it
//    switches like the platform's own sections (same shell, header, title and transition).
//    Rased's markup, styles, scripts, worker and models load only when the section is first
//    opened (lazy), so the other sections stay as fast as before.
// 2. Shows the reports saved by Rased on this device (demo data only) as pins on the platform's
//    risk map («خريطة المخاطر»): severity colour, «بلاغ من راصد – بانتظار الاعتماد», a link to the
//    report card, and «اعتماد» for the inspector.
// The site's nav(), route(), pill(), VIEWS and map code are deliberately left untouched
// (brand/motion_signature.py locks them): #rased is handled here, before the platform's router
// sees the hashchange, and the map pins are this file's own Leaflet layer.
(function () {
  var nav = document.getElementById('nav');
  var ROOT = new URL('./', document.currentScript ? document.currentScript.src : location.href); // …/rased/
  if (nav && !nav.querySelector('[data-rased]')) {
    var a = document.createElement('a');
    a.href = '#rased';
    a.setAttribute('data-v', 'rased');
    a.setAttribute('data-rased', '');
    a.setAttribute('style', '--i:' + nav.querySelectorAll('a').length);
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'ic');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    var path = document.createElementNS(NS, 'path');
    // Road surface with a dip, and the base line of the road.
    path.setAttribute('d', 'M2 10h5c.8 4.5 9.2 4.5 10 0h5M2 18h20');
    svg.appendChild(path);
    var label = document.createElement('span');
    label.textContent = 'راصد الحفر';
    a.appendChild(svg);
    a.appendChild(label);
    // Order: نظرة عامة، خريطة المخاطر، راصد الحفر، then the other sections (same in the phone menu).
    var mapLink = nav.querySelector('a[data-v="map"]');
    if (mapLink && mapLink.nextSibling) nav.insertBefore(a, mapLink.nextSibling); else nav.appendChild(a);
  }

  // ---------------------------------------------------------------- the Rased section (#rased)
  var link = nav && nav.querySelector('[data-rased]');
  var views = document.querySelectorAll('section.view');
  var sec = document.getElementById('v-rased');
  if (!sec && views.length) {
    sec = document.createElement('section');
    sec.className = 'view';
    sec.id = 'v-rased';
    sec.setAttribute('aria-label', 'راصد الحفر');
    views[views.length - 1].after(sec);
  }
  // Must equal the 'sha256-…' importmap hash in ../index.html's Content-Security-Policy.
  var IMPORTMAP = '{"imports":{"three":"./rased/vendor/three/three.module.js"}}';
  var loading = null, loaded = false, mapped = false, pendingCard = null, pendingTwin = null, pendingSub = null, timer = 0;

  function load() {
    if (loading) return loading;
    // The import map has to be in the page before its first module load, which is the one below.
    if (!mapped) {
      var im = document.createElement('script');
      im.type = 'importmap';
      im.textContent = IMPORTMAP;
      document.head.appendChild(im);
      mapped = true;
    }
    var css = new Promise(function (ok) {
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = new URL('css/rased.css', ROOT).href;
      l.onload = l.onerror = ok;
      document.head.appendChild(l);
    });
    sec.setAttribute('aria-busy', 'true');
    loading = Promise.all([fetch(new URL('view.html', ROOT), { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('view.html ' + r.status);
      return r.text();
    }), css]).then(function (res) {
      sec.innerHTML = res[0];
      return import(new URL('js/app.js', ROOT).href);
    }).then(function () {
      loaded = true;
      sec.removeAttribute('aria-busy');
      if (pendingCard) { dispatchEvent(new CustomEvent('rased:card', { detail: pendingCard })); pendingCard = null; }
      if (pendingTwin) { dispatchEvent(new CustomEvent('rased:twin', { detail: pendingTwin })); pendingTwin = null; }
      if (pendingSub) { dispatchEvent(new CustomEvent('rased:sub', { detail: pendingSub })); pendingSub = null; }
    }).catch(function (e) {
      loading = null;
      sec.removeAttribute('aria-busy');
      console.warn('Rased could not load', e);
      var p = document.createElement('p');
      p.textContent = 'تعذّر تحميل راصد الحفر. تحقّق من الاتصال ثم أعد فتح القسم.';
      sec.replaceChildren(p);
    });
    return loading;
  }

  // Same steps as the platform's route() for its own sections, using its helpers as they are.
  function show(animate) {
    if (!sec) return;
    var cur = document.querySelector('.view.on');
    var reduced = typeof RM !== 'undefined' && RM;
    var go = function () {
      document.querySelectorAll('.view').forEach(function (e) { e.classList.toggle('on', e === sec); });
      document.querySelectorAll('#nav a').forEach(function (x) { if (x === link) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
      var t = document.getElementById('title');
      if (t) t.textContent = 'راصد الحفر';
      if (animate) scrollTo(0, 0);
      if (typeof pill === 'function') pill();
      if (link) link.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (typeof anim === 'function') anim(sec, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 450);
      load();
    };
    clearTimeout(timer);
    if (typeof rt !== 'undefined') clearTimeout(rt);
    if (animate && !reduced && cur && cur !== sec) {
      var an = cur.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-12px)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' });
      if (typeof anim === 'function') anim(document.getElementById('title'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 500, 180);
      timer = setTimeout(function () { an.cancel(); go(); }, 180);
    } else go();
  }

  // Capture runs before the platform's own hashchange listener; for #rased it stops there, so
  // route() (which only knows its VIEWS) never falls back to the overview.
  addEventListener('hashchange', function (e) {
    if (location.hash === '#rased') { e.stopImmediatePropagation(); show(true); }
    else clearTimeout(timer);
  }, true);
  if (location.hash === '#rased') show(false);

  function openCard(id) {
    if (loaded) dispatchEvent(new CustomEvent('rased:card', { detail: id }));
    else pendingCard = id;
    if (location.hash !== '#rased') location.hash = 'rased';
  }

  // The digital twin at a report's real location (js/twin.js); demo locations never get the link.
  function openTwin(lat, lon) {
    var d = { lat: lat, lon: lon };
    if (loaded) dispatchEvent(new CustomEvent('rased:twin', { detail: d }));
    else pendingTwin = d;
    if (location.hash !== '#rased') location.hash = 'rased';
  }
  // A Rased sub-view (e.g. 'closeout') from the home screen's guide (js/real-page.js).
  function openSub(s) {
    if (loaded) dispatchEvent(new CustomEvent('rased:sub', { detail: s }));
    else pendingSub = s;
    if (location.hash !== '#rased') location.hash = 'rased';
  }
  window.__rasedOpenSub = openSub;

  // Removed sections (أداء المقاولين، المواد المستخدمة، التوصيات الاستباقية): their old URLs go to the home screen.
  var GONE = ['#contractors', '#materials', '#recs'];
  function goneHome() { if (GONE.indexOf(location.hash) >= 0) history.replaceState(null, '', '#overview'); }
  goneHome();
  addEventListener('hashchange', goneHome);

  // Used by the twin drawer on the risk map (js/twin-map.js) to open the Rased section.
  window.__rasedOpenTwin = openTwin;
  window.__rasedOpenCard = openCard;

  // ---------------------------------------------------------------- Rased reports on the risk map
  var KEY = 'rased.reports.v1', CARDS = 'rased.cards.v1';
  var COLOR = { high: '#E5484D', medium: '#C8600F', low: '#AD7A05' };
  var SEV_AR = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة', below: 'دون حد التصنيف' };
  var layer = null, layerMap = null, lastSig = '';
  // The digital twin layer on this same map (js/twin-map.js), loaded once the map exists.
  var twinMap = null, twinLoading = false;
  function loadTwinMap() {
    // The platform makes its map object at load; the twin waits until «خريطة المخاطر» is shown.
    var v = document.getElementById('v-map');
    if (twinLoading || typeof SEGS === 'undefined' || !v || !v.classList.contains('on')) return;
    twinLoading = true;
    import(new URL('js/twin-map.js', ROOT).href).then(function (m) { return m.mount(LM); })
      .then(function (api) { twinMap = api; })
      .catch(function (e) { console.warn('twin layer unavailable', e); });
  }

  function read(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || ''); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function reports() {
    var a = read(KEY, []);
    return (Array.isArray(a) ? a : []).filter(function (r) {
      // Real data only: a report is pinned on the risk map only with a real GPS fix (never the demo spot).
      return r && typeof r.id === 'string' && isFinite(r.lat) && isFinite(r.lon) && r.location_source === 'gps' && !r.demo_location;
    });
  }
  function hasCard(id) { var m = read(CARDS, {}); return !!(m && m[id]); }
  function approve(id) {
    var a = read(KEY, []);
    if (!Array.isArray(a)) return;
    a.forEach(function (r) { if (r && r.id === id) { r.approval = 'approved'; r.approved_at = new Date().toISOString(); } });
    try { localStorage.setItem(KEY, JSON.stringify(a)); } catch (e) { /* storage unavailable */ }
    lastSig = ''; sync();
  }
  function el(tag, text, attrs) {
    var n = document.createElement(tag);
    if (text != null) n.textContent = text;
    for (var k in attrs || {}) n.setAttribute(k, attrs[k]);
    return n;
  }
  function popup(r) {
    var ok = r.approval === 'approved';
    var box = el('div', null, { dir: 'rtl', style: 'font:14px/1.6 "IBM Plex Sans Arabic",system-ui,sans-serif;min-width:200px' });
    box.appendChild(el('b', ok ? 'بلاغ من راصد – معتمد' : 'بلاغ من راصد – بانتظار الاعتماد'));
    box.appendChild(el('div', 'الخطورة: ' + (SEV_AR[r.severity] || 'بلا تصنيف') + (r.damage_class === 'subsurface_void' ? ' · تجويف تحت السطح' : '') + (r.failed_repair ? ' · داخل ترقيع سابق' : '')));
    var d = new Date(r.created_at);
    if (!isNaN(d)) box.appendChild(el('div', d.toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' }), { style: 'color:#8B8070' }));
    box.appendChild(el('div', 'الموقع: GPS حقيقي من الجهاز', { style: 'color:#6B655C' }));
    var row = el('div', null, { style: 'display:flex;gap:10px;align-items:center;margin-top:6px' });
    if (hasCard(r.id) || twinMap) {
      // On the map: the saved card in the twin drawer (no page change); the href is the deep link.
      var cl = el('a', 'بطاقة التقرير', { href: '?card=' + encodeURIComponent(r.id) + '#rased' });
      cl.addEventListener('click', function (e) {
        e.preventDefault();
        if (twinMap) { LM.closePopup(); twinMap.openReport(r, (read(CARDS, {}) || {})[r.id] || null); } else openCard(r.id);
      });
      row.appendChild(cl);
    }
    if (r.location_source === 'gps' && !r.demo_location) {
      var tl = el('a', 'التوأم الرقمي للمقطع', { href: '#rased' });
      tl.addEventListener('click', function (e) {
        e.preventDefault();
        if (twinMap) { LM.closePopup(); twinMap.openSegmentAt(r.lat, r.lon); } else openTwin(r.lat, r.lon);
      });
      row.appendChild(tl);
    }
    if (!ok) {
      var b = el('button', 'اعتماد', { type: 'button', style: 'font:inherit;padding:2px 12px;border-radius:6px;border:1px solid #7A6F60;background:#F1E8D7;cursor:pointer' });
      b.addEventListener('click', function () { approve(r.id); });
      row.appendChild(b);
    }
    box.appendChild(row);
    return box;
  }
  function pin(r) {
    var ok = r.approval === 'approved', c = COLOR[r.severity] || '#8B8070';
    // A rounded square with «ر» (Rased), so it reads apart from the platform's own markers.
    var html = '<div style="width:26px;height:26px;border-radius:6px;background:' + c + ';border:2px solid ' + (ok ? '#2F7D4F' : '#F1E8D7')
      + ';color:#fff;display:grid;place-items:center;font:600 14px/1 \'IBM Plex Sans Arabic\',system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.4)">ر</div>';
    var icon = L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: html });
    var title = (ok ? 'بلاغ من راصد – معتمد' : 'بلاغ من راصد – بانتظار الاعتماد') + '، الخطورة ' + (SEV_AR[r.severity] || 'بلا تصنيف');
    return L.marker([r.lat, r.lon], { icon: icon, title: title, alt: title, zIndexOffset: 2000 }).bindPopup(function () { return popup(r); });
  }
  function sync() {
    // The platform creates its map (top-level `LM`) the first time «خريطة المخاطر» opens.
    if (typeof L === 'undefined' || typeof LM === 'undefined' || !LM) return;
    if (layerMap !== LM) { layer = L.layerGroup().addTo(LM); layerMap = LM; lastSig = ''; }
    loadTwinMap();
    var rs = reports();
    var sig = JSON.stringify(rs.map(function (r) { return [r.id, r.approval, r.severity]; }));
    if (sig === lastSig) return;
    lastSig = sig;
    layer.clearLayers();
    rs.forEach(function (r) { pin(r).addTo(layer); });
  }
  setInterval(sync, 1500);
  // Real data across the page (js/real-page.js): replaces what the platform's locked code would show from
  // simulated inputs, right after the page's own scripts. Small; runs on every section.
  import(new URL('js/real-page.js', ROOT).href).catch(function (e) { console.warn('real data module unavailable', e); });
  // Opening the risk map: mount the twin right after the platform's own switch (route() fades for ~180 ms).
  addEventListener('hashchange', function () { if (location.hash === '#map') setTimeout(sync, 400); });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { lastSig = ''; sync(); } });
  sync();
})();

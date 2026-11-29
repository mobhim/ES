// Adds «راصد الحفر» to the SAHOOD platform's side navigation.
// Loaded by ../index.html after its own script has built #nav. The site's nav(), route(),
// pill() and VIEWS are deliberately left untouched (brand/motion_signature.py locks them);
// this only appends a plain link that leaves the single-page view router.
(function () {
  var nav = document.getElementById('nav');
  if (!nav || nav.querySelector('[data-rased]')) return;
  var a = document.createElement('a');
  a.href = 'rased/';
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
  nav.appendChild(a);
})();

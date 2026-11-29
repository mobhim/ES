// In-page camera with the phone's tilt (Task 5b). The native camera app gives a photo but not
// the tilt at the shutter; here the page reads DeviceOrientation while it shows the preview,
// guides the user to about 45° down, and records the averaged pitch with the frame.
// Needs a secure context (HTTPS). Nothing leaves the device: the frame goes to the same
// on-device analysis as any photo, and the stream stops when the dialog closes.
import { pitchFromOrientation } from './scale.js';

const TARGET = { lo: 35, hi: 60 }; // comfortable band around the 45° guidance

export function cameraSupported() {
  return !!(globalThis.isSecureContext && navigator.mediaDevices?.getUserMedia);
}

/**
 * Open the camera dialog. Resolves to {blob, sensor} or null when cancelled.
 * sensor: {pitchDeg, betaDeg, gammaDeg, samples, source:'deviceorientation'} or null.
 */
export async function openCamera(dlg) {
  const video = dlg.querySelector('video'), tilt = dlg.querySelector('[data-tilt]'), hint = dlg.querySelector('[data-hint]');
  const shoot = dlg.querySelector('[data-shoot]'), cancel = dlg.querySelector('[data-cancel]'), err = dlg.querySelector('[data-error]');
  err.hidden = true;

  // iOS asks for motion permission, and only inside a user gesture (this click).
  let motionOk = true;
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    try { motionOk = (await DeviceOrientationEvent.requestPermission()) === 'granted'; } catch { motionOk = false; }
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
  } catch {
    return { error: 'تعذّر فتح الكاميرا. اسمح للمتصفح باستخدامها، أو استخدم زر «التقط صورة».' };
  }
  video.srcObject = stream;
  dlg.showModal();
  await video.play().catch(() => {});

  const samples = []; // [t, beta, gamma]
  const onOrient = (e) => {
    if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
    const t = performance.now();
    samples.push([t, e.beta, e.gamma]);
    while (samples.length && t - samples[0][0] > 400) samples.shift();
    const p = pitchFromOrientation(e.beta, e.gamma);
    tilt.textContent = `${Math.round(p)}°`;
    const ok = p >= TARGET.lo && p <= TARGET.hi;
    tilt.dataset.ok = ok ? '1' : '';
    hint.textContent = ok ? 'زاوية مناسبة. ثبّت الجوال والتقط.'
      : p < TARGET.lo ? 'وجّه الجوال إلى الأسفل أكثر.' : 'ارفع الجوال قليلًا عن الوضع العمودي.';
  };
  if (motionOk) window.addEventListener('deviceorientation', onOrient);
  hint.textContent = 'وجّه الجوال للأسفل نحو 45° واجعل الحفرة في وسط الإطار.';
  tilt.textContent = '—';
  const noSensor = setTimeout(() => {
    if (!samples.length) hint.textContent = 'لا يتوفر مستشعر الميل، فستُقدَّر الزاوية من الصورة. التقط عندما تكون الحفرة في الوسط.';
  }, 1500);

  const result = await new Promise((resolve) => {
    const done = (v) => { shoot.onclick = cancel.onclick = dlg.oncancel = null; resolve(v); };
    cancel.onclick = () => done(null);
    dlg.oncancel = (e) => { e.preventDefault(); done(null); };
    shoot.onclick = () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return;
      // Tilt averaged over the last 0.4 s, read at the shutter press.
      let sensor = null;
      if (samples.length) {
        const b = samples.reduce((a, s) => a + s[1], 0) / samples.length, g = samples.reduce((a, s) => a + s[2], 0) / samples.length;
        sensor = { pitchDeg: pitchFromOrientation(b, g), betaDeg: b, gammaDeg: g, samples: samples.length, source: 'deviceorientation' };
      }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(video, 0, 0, w, h);
      c.toBlob((blob) => done(blob ? { blob, sensor } : null), 'image/jpeg', 0.92);
    };
  });

  clearTimeout(noSensor);
  window.removeEventListener('deviceorientation', onOrient);
  for (const t of stream.getTracks()) t.stop();
  video.srcObject = null;
  dlg.close();
  return result;
}

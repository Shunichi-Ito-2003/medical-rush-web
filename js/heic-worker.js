// HEIC を JPEG に直す（裏の作業場所で）。libheif-js（LGPL-3.0）を使う。
import factory from '../vendor/libheif/libheif-bundle.mjs';

let lib = null;
const MAX_SIDE = 2000;

async function decode(bytes) {
  if (!lib) {
    lib = factory();
    if (lib && typeof lib.then === 'function') lib = await lib;
  }
  const images = new lib.HeifDecoder().decode(bytes);
  if (!images || !images.length) throw new Error('heic-empty');
  const im = images[0];
  const w = im.get_width();
  const h = im.get_height();
  const data = await new Promise((resolve, reject) => {
    im.display({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }, (d) => (d ? resolve(d) : reject(new Error('heic-display'))));
  });
  for (const x of images) if (x.free) x.free();
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const src = new OffscreenCanvas(w, h);
  src.getContext('2d').putImageData(new ImageData(data.data, w, h), 0, 0);
  let out = src;
  if (k < 1) {
    out = new OffscreenCanvas(Math.round(w * k), Math.round(h * k));
    out.getContext('2d').drawImage(src, 0, 0, out.width, out.height);
  }
  return out.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
}

self.onmessage = async (e) => {
  const { id, buffer } = e.data;
  try {
    const jpeg = await decode(new Uint8Array(buffer));
    self.postMessage({ id, jpeg });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};

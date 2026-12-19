// 問題の図。読み込んだ問題ファイルの画像（ほとんど HEIC）は IndexedDB の images にある。
// Safari は HEIC をそのまま見せられるが、Chrome（Android も）は見せられないので、ブラウザの中で JPEG に直して decoded にしまう。
// 直すのは heic.js（libheif-js）。直した画像は控えておくので、2回目からはすぐ出る。
import * as db from './db.js';

const urls = new Map();       // 名前 → 見せられる画像の URL
const pending = new Map();    // 名前 → 準備中の Promise
let nativeHeic = null;        // このブラウザが HEIC をそのまま見せられるか（最初の1枚で決める）
let heicModule = null;

export const MISSING = 'missing';
export const UNSUPPORTED = 'unsupported';

async function canShow(blob) {
  try {
    if ('createImageBitmap' in window) {
      const bmp = await createImageBitmap(blob);
      bmp.close && bmp.close();
      return true;
    }
  } catch {
    return false;
  }
  return new Promise((resolve) => {
    const u = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(u); resolve(true); };
    img.onerror = () => { URL.revokeObjectURL(u); resolve(false); };
    img.src = u;
  });
}

async function heic() {
  if (!heicModule) heicModule = import('./heic.js');
  return heicModule;
}

/** 画像1枚の URL。無ければ MISSING、このブラウザで見せられなければ UNSUPPORTED */
export function imageURL(name) {
  if (urls.has(name)) return Promise.resolve(urls.get(name));
  if (pending.has(name)) return pending.get(name);
  const p = (async () => {
    const done = await db.get('decoded', name).catch(() => null);
    if (done) return keep(name, done);
    const raw = await db.get('images', name).catch(() => null);
    if (!raw) return MISSING;
    if (raw.type !== 'image/heic') return keep(name, raw);
    if (nativeHeic === null) nativeHeic = await canShow(raw);
    if (nativeHeic) return keep(name, raw);
    try {
      const mod = await heic();
      const jpeg = await mod.toJpeg(raw);
      await db.put('decoded', name, jpeg).catch(() => {});
      return keep(name, jpeg);
    } catch {
      return UNSUPPORTED;
    }
  })().finally(() => pending.delete(name));
  pending.set(name, p);
  return p;
}

function keep(name, blob) {
  const u = URL.createObjectURL(blob);
  urls.set(name, u);
  return u;
}

/** 読み込み直した時は、前の画像の URL を捨てる */
export function forget() {
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  nativeHeic = null;
}

/** 図を並べる。names は問題の figures（無ければ image）。押すと大きく見られる */
export function renderFigures(box, names, { height = 200, onZoom } = {}) {
  box.textContent = '';
  box.className = 'figs' + (names.length === 1 ? ' one' : '');
  box.style.setProperty('--fig-h', height + 'px');
  if (!names.length) return;
  const wait = document.createElement('p');
  wait.className = 'fig-wait';
  wait.textContent = '図を読み込んでいます…';
  box.appendChild(wait);
  Promise.all(names.map(imageURL)).then((list) => {
    if (!box.isConnected && !box.parentNode) return;
    box.textContent = '';
    if (list.some((u) => u === MISSING)) {
      box.appendChild(note('（図が見つかりません。問題ファイルを読み込み直してください）'));
      return;
    }
    if (list.some((u) => u === UNSUPPORTED)) {
      box.appendChild(note('（この図は、まだこのブラウザでは表示できません）'));
      return;
    }
    list.forEach((u, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', list.length > 1 ? '問題の図 ' + (i + 1) + '（' + list.length + '枚のうち）。押すと大きく見られます' : '問題の図。押すと大きく見られます');
      const img = document.createElement('img');
      img.src = u;
      img.alt = '';
      img.decoding = 'async';
      b.appendChild(img);
      if (list.length > 1) {
        const n = document.createElement('span');
        n.className = 'n';
        n.textContent = String(i + 1);
        b.appendChild(n);
      }
      const z = document.createElement('span');
      z.className = 'zoom';
      z.textContent = '⤢';
      z.setAttribute('aria-hidden', 'true');
      b.appendChild(z);
      b.addEventListener('click', (e) => { e.stopPropagation(); openGallery(list, i, onZoom); });
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      box.appendChild(b);
    });
  });
}

function note(text) {
  const p = document.createElement('p');
  p.className = 'fig-wait';
  p.textContent = text;
  return p;
}

let galleryClose = null;
export function openGallery(list, start, onZoom) {
  const g = document.getElementById('gallery');
  const strip = document.getElementById('galleryStrip');
  strip.textContent = '';
  for (const u of list) {
    const f = document.createElement('figure');
    const img = document.createElement('img');
    img.src = u;
    img.alt = '問題の図';
    f.appendChild(img);
    strip.appendChild(f);
  }
  g.hidden = false;
  history.pushState({ ...(history.state || {}), gallery: true }, '');
  onZoom && onZoom(true);
  requestAnimationFrame(() => { strip.scrollLeft = start * strip.clientWidth; });
  galleryClose = () => {
    g.hidden = true;
    strip.textContent = '';
    galleryClose = null;
    onZoom && onZoom(false);
  };
}
export function closeGallery() { if (galleryClose) { galleryClose(); return true; } return false; }
document.getElementById('galleryClose').addEventListener('click', () => {
  if (history.state && history.state.gallery) history.back(); else closeGallery();
});

/**
 * 図をまとめて先に直しておく（Chrome で、遊んでいる最中に待たないように）。
 * onProgress(済んだ数, 全部の数)。止める時は signal.stop = true
 */
export async function prepareAll(names, onProgress, signal = {}) {
  let doneCount = 0;
  for (const name of names) {
    if (signal.stop) return;
    const have = await db.get('decoded', name).catch(() => null);
    if (!have) {
      const r = await imageURL(name);
      if (r === UNSUPPORTED) { onProgress(doneCount, names.length, UNSUPPORTED); return; }
    }
    doneCount++;
    if (doneCount % 5 === 0 || doneCount === names.length) onProgress(doneCount, names.length);
    // 1枚ごとに少し休んで、画面の動きを止めない
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** このブラウザで、HEIC を直す必要があるか（Safari は要らない） */
export async function needsConversion(sampleName) {
  if (nativeHeic !== null) return !nativeHeic;
  const raw = await db.get('images', sampleName).catch(() => null);
  if (!raw || raw.type !== 'image/heic') return false;
  nativeHeic = await canShow(raw);
  return !nativeHeic;
}

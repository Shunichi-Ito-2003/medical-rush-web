// HEIC の図を JPEG に直す入口。重い作業は heic-worker.js に任せて、画面を止めない。
let worker = null;
let seq = 0;
const waiting = new Map();

function start() {
  if (worker) return worker;
  if (typeof OffscreenCanvas === 'undefined') throw new Error('heic-no-offscreen');
  worker = new Worker(new URL('./heic-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const job = waiting.get(e.data.id);
    if (!job) return;
    waiting.delete(e.data.id);
    if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.jpeg);
  };
  worker.onerror = (e) => {
    for (const job of waiting.values()) job.reject(new Error('heic-worker ' + (e.message || '')));
    waiting.clear();
    worker = null;
  };
  return worker;
}

/** HEIC の Blob を JPEG の Blob にする */
export async function toJpeg(blob) {
  const w = start();
  const buffer = await blob.arrayBuffer();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, buffer }, [buffer]);
  });
}

// 音と振動。音は iPhone 版と同じ wav（tools/make_sounds.py で作ったもの）を鳴らす。
// ブラウザは、画面を一度タップするまで音を出せないので、最初のタップで準備する（audioInit）。
import { store } from './store.js';

const NAMES = ['count', 'go', 'tick', 'ng', 'finish', 'best', 'bgm', 'bgm_fast'];
for (let i = 0; i <= 7; i++) NAMES.push('ok_yu_' + i, 'ok_ryo_' + i);

const AC = window.AudioContext || window.webkitAudioContext;
let ac = null;
let sfxBus = null;
let bgmBus = null;
const buffers = new Map();
const loading = new Map();

export const settings = {
  get bgm() { return store.get('set.bgm', true) !== false; },
  set bgm(v) { store.set('set.bgm', !!v); },
  get sfx() { return store.get('set.sfx', true) !== false; },
  set sfx(v) { store.set('set.sfx', !!v); },
  get haptics() { return store.get('set.haptics', true) !== false; },
  set haptics(v) { store.set('set.haptics', !!v); },
};

function load(name) {
  if (buffers.has(name)) return Promise.resolve(buffers.get(name));
  if (loading.has(name)) return loading.get(name);
  const p = fetch('sounds/' + name + '.wav')
    .then((r) => r.arrayBuffer())
    .then((data) => new Promise((resolve, reject) => ac.decodeAudioData(data, resolve, reject)))
    .then((buf) => { buffers.set(name, buf); return buf; })
    .catch(() => null)
    .finally(() => loading.delete(name));
  loading.set(name, p);
  return p;
}

/** 最初のタップで呼ぶ。よく使う音を先に読んでおく */
export function audioInit() {
  if (!AC) return;
  try {
    if (!ac) {
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* なくてよい */ }
      ac = new AC();
      sfxBus = ac.createGain();
      sfxBus.gain.value = 1;
      sfxBus.connect(ac.destination);
      bgmBus = ac.createGain();
      bgmBus.gain.value = 1;
      bgmBus.connect(ac.destination);
      for (const n of NAMES) load(n);
    }
    if (ac.state === 'suspended') ac.resume();
  } catch {
    ac = null;
  }
}

function play(name) {
  if (!ac || !settings.sfx) return;
  const buf = buffers.get(name);
  if (!buf) { load(name); return; }
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.connect(sfxBus);
  src.start();
}

export const sfx = {
  ok(yu, streak) { play('ok_' + (yu ? 'yu' : 'ryo') + '_' + Math.max(0, Math.min(streak, 7))); },
  ng() { play('ng'); },
  tick() { play('tick'); },
  count() { play('count'); },
  go() { play('go'); },
  finish() { play('finish'); },
  best() { play('best'); },
};

// ── 音楽：ふだんは bgm、残り15秒で bgm_fast に曲の同じ所から乗り換える ──
let current = null; // { src, gain, name, started, duration }
let stopToken = 0;

function startLoop(name, offset) {
  const buf = buffers.get(name);
  if (!buf) return null;
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const gain = ac.createGain();
  gain.gain.value = 1;
  src.connect(gain);
  gain.connect(bgmBus);
  const at = ((offset % buf.duration) + buf.duration) % buf.duration;
  src.start(0, at);
  return { src, gain, name, started: ac.currentTime - at, duration: buf.duration };
}

export const bgm = {
  start() {
    stopToken++;
    this.kill();
    if (!ac || !settings.bgm) return;
    bgmBus.gain.cancelScheduledValues(ac.currentTime);
    bgmBus.gain.setValueAtTime(1, ac.currentTime);
    current = startLoop('bgm', 0);
  },
  hurry() {
    if (!ac || !current || current.name !== 'bgm') return;
    const place = ((ac.currentTime - current.started) % current.duration) / current.duration;
    const fast = buffers.get('bgm_fast');
    if (!fast) return;
    const old = current;
    current = startLoop('bgm_fast', place * fast.duration);
    try { old.src.stop(); } catch { /* 止まっていてよい */ }
  },
  duck(on) {
    if (!ac || !current) return;
    const t = ac.currentTime;
    current.gain.gain.cancelScheduledValues(t);
    current.gain.gain.setValueAtTime(current.gain.gain.value, t);
    current.gain.gain.linearRampToValueAtTime(on ? 0.4 : 1, t + 0.18);
  },
  stop() {
    stopToken++;
    const token = stopToken;
    if (!ac || !current) return;
    const t = ac.currentTime;
    bgmBus.gain.cancelScheduledValues(t);
    bgmBus.gain.setValueAtTime(bgmBus.gain.value, t);
    bgmBus.gain.linearRampToValueAtTime(0.0001, t + 0.25);
    const old = current;
    current = null;
    setTimeout(() => {
      try { old.src.stop(); } catch { /* 止まっていてよい */ }
      if (token === stopToken && ac) bgmBus.gain.setValueAtTime(1, ac.currentTime);
    }, 300);
  },
  kill() {
    if (current) { try { current.src.stop(); } catch { /* 止まっていてよい */ } }
    current = null;
  },
};

// ── 振動（Android の Chrome で効く。iPhone の Safari は振動しない） ──
export const haptic = {
  hit(yu) { if (settings.haptics && navigator.vibrate) navigator.vibrate(yu ? 18 : 10); },
  miss() { if (settings.haptics && navigator.vibrate) navigator.vibrate([30, 40, 30]); },
};

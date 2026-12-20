// 記録の置き場（このブラウザの中だけ）。自己ベスト・今日のベスト・リベンジの控え・カードごとの当たり外れ・設定。
// しまえない時（保存を止めている時など）は、ページを開いている間だけ mem に持つ。
const PREFIX = 'mrw.';
const mem = new Map();

export const store = {
  get(key, fallback) {
    if (mem.has(key)) return mem.get(key);
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      mem.delete(key);
    } catch {
      mem.set(key, value);
    }
  },
  remove(key) {
    mem.delete(key);
    try { localStorage.removeItem(PREFIX + key); } catch { /* なくてよい */ }
  },
  keys() {
    const out = new Set(mem.keys());
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(PREFIX)) out.add(k.slice(PREFIX.length));
      }
    } catch { /* なくてよい */ }
    return [...out];
  },
};

/** 記録の書き出し（バックアップ）。問題そのものは入れない */
export function exportRecords() {
  const data = {};
  for (const key of store.keys()) data[key] = store.get(key, null);
  return { app: 'medical-rush-web', kind: 'records', version: 1, exportedAt: new Date().toISOString(), data };
}

/** 書き出した記録を戻す。今ある記録は、書き出しの中にある分だけ上書きする */
export function importRecords(obj) {
  if (!obj || obj.app !== 'medical-rush-web' || obj.kind !== 'records' || typeof obj.data !== 'object') {
    throw new Error('records');
  }
  let n = 0;
  for (const [key, value] of Object.entries(obj.data)) {
    if (typeof key !== 'string' || key.length > 300) continue;
    store.set(key, value);
    n++;
  }
  return n;
}

/** 「今日」の日付。朝4時で切り替える（夜0時をまたいで遊んでも同じ日に数える） */
export const DAY_START_HOUR = 4;
export function dayKey(now = Date.now()) {
  const d = new Date(now - DAY_START_HOUR * 3600000);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/** 遊びごとの記録（prefix で 1分 と 3分 を分ける） */
export class GameStore {
  constructor(prefix) { this.p = prefix; }
  k(name) { return this.p + name; }
  best(record) { return Number(store.get(this.k('best.' + record), 0)) || 0; }
  setBest(score, record) { store.set(this.k('best.' + record), score); }
  todayBest(record) {
    const t = store.get(this.k('today.' + record), null);
    return t && t.d === dayKey() && t.s > 0 ? t.s : 0;
  }
  setTodayBest(score, record) { store.set(this.k('today.' + record), { d: dayKey(), s: score }); }
  get stats() { const s = store.get(this.k('stats'), {}); return s && typeof s === 'object' ? s : {}; }
  set stats(v) { store.set(this.k('stats'), v); }
}

/** 遊んだ回の控え（今日の復習・記録と推移で使う。新しいものから2000回まで） */
const playHooks = [];
/** 遊んだ回を控えた時に呼ぶ関数（今日の復習が、外した問題を拾う） */
export function onPlay(fn) { playHooks.push(fn); }

export function addPlay(record) {
  const list = store.get('history', []);
  const arr = Array.isArray(list) ? list : [];
  arr.push(record);
  store.set('history', arr.slice(-2000));
  for (const fn of playHooks) {
    try { fn(record); } catch (err) { console.warn(err); }
  }
}
export function plays() {
  const list = store.get('history', []);
  return Array.isArray(list) ? list : [];
}

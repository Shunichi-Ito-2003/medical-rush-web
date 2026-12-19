// 問題の束（見本 or 読み込んだ問題）と、範囲（期）・画像だけ・科の絞り込み。決まりは iPhone 版（Quiz.swift）と同じ。
import { store } from './store.js';

export const MIX = '全科ミックス';

export const bank = {
  deck: 'sample',        // 'sample' | 'import'
  questions: [],
  why: [],
  note: '',
  fileName: '',
  importedAt: 0,
  byId: new Map(),
};

export function setBank(pack, deck) {
  bank.deck = deck;
  bank.questions = pack.questions || [];
  bank.why = pack.why || [];
  bank.note = pack.note || '';
  bank.fileName = pack.fileName || '';
  bank.importedAt = pack.importedAt || 0;
  bank.byId = new Map(bank.questions.map((q) => [q.id, q]));
}

/** 科：dept があればそれ、無ければ subject */
export function department(q) {
  return q.dept && String(q.dept).trim() ? q.dept : q.subject || '';
}

export function playable(q) {
  return q.choices.length > 0 && q.answers.length > 0;
}

// ── 範囲（期） ──
export const SCOPES = ['recent1', 'recent3', 'all'];
const SCOPE_TITLE = { recent1: '直近1年', recent3: '直近3年', all: '全範囲' };

export function termBounds(questions = bank.questions) {
  let min = Infinity;
  let max = -Infinity;
  for (const q of questions) {
    if (Number.isInteger(q.term)) { min = Math.min(min, q.term); max = Math.max(max, q.term); }
  }
  return Number.isFinite(min) ? { min, max } : null;
}

export function scopeTitle(scope) { return SCOPE_TITLE[scope] || SCOPE_TITLE.all; }

export function termText(scope, bounds = termBounds()) {
  if (!bounds) return null;
  if (scope === 'recent1') return bounds.max + '期';
  if (scope === 'recent3') {
    const low = Math.max(bounds.min, bounds.max - 2);
    return low === bounds.max ? bounds.max + '期' : low + '〜' + bounds.max + '期';
  }
  return bounds.min === bounds.max ? bounds.max + '期' : bounds.min + '〜' + bounds.max + '期';
}

export function shortLabel(scope, bounds = termBounds()) {
  const t = termText(scope, bounds);
  return t ? scopeTitle(scope) + '（' + t + '）' : scopeTitle(scope);
}

/** 中身を表す短い鍵（全範囲は null＝前からの記録） */
export function contentKey(scope, bounds = termBounds()) {
  if (!bounds) return null;
  if (scope === 'recent1') return 't' + bounds.max;
  if (scope === 'recent3') {
    const low = Math.max(bounds.min, bounds.max - 2);
    return low === bounds.max ? 't' + bounds.max : 't' + low + '-' + bounds.max;
  }
  return null;
}

export function inScope(scope, term, bounds = termBounds()) {
  if (scope === 'all' || !bounds) return true;
  if (!Number.isInteger(term)) return false;
  if (scope === 'recent1') return term === bounds.max;
  return term >= Math.max(bounds.min, bounds.max - 2) && term <= bounds.max;
}

// ── 画像だけ ──
export const KIND_ORDER = ['X線', 'CT', 'MRI', '超音波', '核医学', '内視鏡', '病理・顕微鏡', '心電図', '波形・グラフ',
  '眼', '皮膚・外観', '肉眼・解剖', '図・その他'];
export const ALL_KINDS_LABEL = 'すべての画像';

/** 写真・図を見せられる問題（文字だけのページの問題は入れない） */
export function hasFigure(q, kind = null) {
  if (!q.image || !Array.isArray(q.figures) || !q.figures.length) return false;
  return !kind || (Array.isArray(q.imageKinds) && q.imageKinds.includes(kind));
}

export function imagesAvailable(questions = bank.questions) {
  return questions.some((q) => hasFigure(q));
}

export function imageKinds(questions = bank.questions) {
  const found = new Set();
  for (const q of questions) if (hasFigure(q)) for (const k of q.imageKinds || []) found.add(k);
  return KIND_ORDER.filter((k) => found.has(k));
}

export function imageKey(base, on, kind) {
  if (!on) return base;
  const mark = kind ? 'img=' + kind : 'img';
  return base ? base + '+' + mark : mark;
}

/** 科の並び：本試験の名前を先に、あとは問題の並び順 */
export function orderSubjects(names) {
  const seen = [];
  for (const n of names) if (n && !seen.includes(n)) seen.push(n);
  return [...seen.filter((n) => n.includes('本試験')), ...seen.filter((n) => !n.includes('本試験'))];
}

// ── 範囲・画像だけの選び（1分と3分で共通・iPhone 版と同じ） ──
export const choice = {
  get scope() { const s = store.get('scope', 'all'); return SCOPES.includes(s) ? s : 'all'; },
  set scope(v) { store.set('scope', v); },
  get imageOnly() { return !!store.get('imageOnly', false); },
  set imageOnly(v) { store.set('imageOnly', !!v); },
  get imageKind() { return store.get('imageKind', null) || null; },
  set imageKind(v) { store.set('imageKind', v || null); },
};

/** 今の束で効く選び（範囲の無い束は全範囲・画像の無い束は画像だけを外す） */
export function effectiveChoice() {
  const bounds = termBounds();
  const scope = bounds ? choice.scope : 'all';
  const imageOnly = choice.imageOnly && imagesAvailable();
  const kinds = imageOnly ? imageKinds() : [];
  const imageKind = imageOnly && kinds.includes(choice.imageKind) ? choice.imageKind : null;
  return { bounds, scope, imageOnly, imageKind, kinds };
}

/** 自己ベストの名前（遊び方・範囲・画像だけ・科で分ける。iPhone 版と同じ形） */
export function recordName(c, subject) {
  const key = imageKey(contentKey(c.scope, c.bounds), c.imageOnly, c.imageKind);
  const base = key ? bank.deck + '@' + key : bank.deck;
  return subject ? base + '.' + subject : base;
}

/** タイトルとホームの「直近3年・画像だけ 自己ベスト」の頭 */
export function bestCaption(c) {
  const parts = [];
  if (c.bounds) parts.push(scopeTitle(c.scope));
  if (c.imageOnly) parts.push('画像だけ' + (c.imageKind ? '（' + c.imageKind + '）' : ''));
  return (parts.length ? parts.join('・') + ' ' : '') + '自己ベスト';
}

/** この問題につながる「なぜの問い」 */
export function whysFor(q) {
  return bank.why.filter((w) => Array.isArray(w.links) && w.links.includes(q.id));
}

export function fmt(n) { return Math.round(n).toLocaleString('ja-JP'); }

// 1分 ○× の決まり（iPhone 版 MaruBatsu.swift と同じ数字・同じ作り方）
import { department } from './bank.js';

export const MB = {
  gameSeconds: 60,
  penaltySeconds: 10,
  maxLength: 140,
  pointUnit: 100,
  ramp: [0.6, 0.7, 0.85, 1.0],
  danStart: 10,
  lockAfterHit: 0.8,
  waitMinimum: 0.7,
  autoNextAfterMiss: 2.5,
  autoNextAfterDetail: 0.8,
  grace: 0.25,
  ryoFactor: 2.0,
  revengeGaps: [2, 4, 8],
  revengeShare: 0.5,
  roundCardsGuess: 20,
  roundCardsKeep: 5,
  minimumCards: 10,
  maxFigures: 2,
  figureSeconds: 3,
};

export function difficulty(level) { return 0.8 + 0.05 * (Math.min(10, Math.max(1, level)) - 1); }

/** 1問の点 ＝ 100 × 段 × 連続の立ち上がり × 難しさ（カードのレベル）。これに速さ（優1.5・良1.2・可1.0）を掛ける */
export function points(dan, streak, level) {
  return Math.round(MB.pointUnit * dan * MB.ramp[Math.min(streak, MB.ramp.length - 1)] * difficulty(level));
}

export const GRADE = {
  yu: { label: '優', mult: 1.5 },
  ryo: { label: '良', mult: 1.2 },
  ka: { label: '可', mult: 1.0 },
  fuka: { label: '不可', mult: 0 },
};

/** 速さの段：優は yu 秒まで、良はその2倍まで、そのあとは可 */
export function speedGrade(elapsed, yu) {
  return elapsed <= yu ? 'yu' : elapsed <= yu * MB.ryoFactor ? 'ryo' : 'ka';
}

/** 今の段の持ち時間の残り（0〜1）。可に入ったら0 */
export function stageLeft(elapsed, yu) {
  if (elapsed <= yu) return Math.max(0, 1 - elapsed / yu);
  return Math.max(0, 1 - (elapsed - yu) / (yu * (MB.ryoFactor - 1)));
}

/** UTF-16 の字数（iPhone 版・試作と同じ数え方） */
function len16(s) { return String(s).length; }

// ── 問いを ○× で答えられる形に直す ──
const SELECT_TAIL = /[。．.\s、,]*[（(]?\s*(?:[0-9０-９一二三四五]\s*つ|すべて|全て)選べ[。．.]?[）)]?[。．.\s、,]*$/;
const PUNCT_TAIL = /[。．.\s、,，]+$/;
const ASKS_WHICH = /(どれ|どちら)か$/;
const OTHER_NEGATIVE = /(ない|除く)(のは|ものは)(どれ|どちら)か$/;
const FLIPS = [
  [/誤っている(のは|ものは|組合せは|組み合わせは)(どれ|どちら)か$/, '正しい$1$2か'],
  [/誤りな(のは|ものは)(どれ|どちら)か$/, '正しい$1$2か'],
  [/誤りは(どれ|どちら)か$/, '正しいのは$1か'],
  [/正しくない(のは|ものは|組合せは|組み合わせは)(どれ|どちら)か$/, '正しい$1$2か'],
  [/適切で(?:は)?ない(のは|ものは|組合せは|組み合わせは)(どれ|どちら)か$/, '適切な$1$2か'],
  [/不適切な(のは|ものは)(どれ|どちら)か$/, '適切な$1$2か'],
  [/(み|見)られない(のは|ものは)(どれ|どちら)か$/, '$1られる$2$3か'],
  [/認められない(のは|ものは)(どれ|どちら)か$/, '認められる$1$2か'],
  [/認めない(のは|ものは)(どれ|どちら)か$/, '認める$1$2か'],
  [/含まれない(のは|ものは)(どれ|どちら)か$/, '含まれる$1$2か'],
  [/(当|あ)てはまらない(のは|ものは)(どれ|どちら)か$/, '$1てはまる$2$3か'],
  [/しない(のは|ものは)(どれ|どちら)か$/, 'する$1$2か'],
  [/きたさない(のは|ものは)(どれ|どちら)か$/, 'きたす$1$2か'],
  [/伴わない(のは|ものは)(どれ|どちら)か$/, '伴う$1$2か'],
  [/とならない(のは|ものは)(どれ|どちら)か$/, 'となる$1$2か'],
  [/(必要|関係)がない(のは|ものは)(どれ|どちら)か$/, '$1がある$2$3か'],
  [/で(?:は)?ない(のは|ものは)(どれ|どちら)か$/, 'である$1$2か'],
];

export function classifyPrompt(prompt) {
  const text = String(prompt || '').trim().replace(SELECT_TAIL, '').replace(PUNCT_TAIL, '');
  if (!ASKS_WHICH.test(text)) return null;
  for (const [re, tpl] of FLIPS) {
    if (re.test(text)) {
      if (text.slice(-24).includes('最も')) return null;
      return { stem: text.replace(re, tpl) + '。', flip: true };
    }
  }
  if (OTHER_NEGATIVE.test(text)) return null;
  return { stem: text + '。', flip: false };
}

export function classify(q) {
  if (q.flipStem) return { stem: q.flipStem, flip: true };
  return classifyPrompt(q.prompt);
}

/** 問題をカードに直す（組み合わせ・変化球・もとの選択肢） */
export function buildCards(questions) {
  const cards = [];
  let total = 0;
  for (const q of questions) {
    const dept = department(q);
    const subject = q.topic || dept;
    const hasImage = !!q.image;
    const figures = Array.isArray(q.figures) ? q.figures : [];
    const figureCards = hasImage && figures.length >= 1 && figures.length <= MB.maxFigures;
    if (!hasImage || figureCards) total += q.choices.length;
    const base = { qid: q.id, subject, group: dept, hint: q.lv || 0, kind: q.kind || null, term: Number.isInteger(q.term) ? q.term : null };
    if (!hasImage && q.pairs && Array.isArray(q.pairs.cards)) {
      const stem = q.pairs.stem || '';
      q.pairs.cards.forEach((p, n) => {
        const length = len16(stem) + len16(p.text);
        if (length > MB.maxLength) return;
        cards.push({ ...base, id: q.id + '#' + -(n + 1), index: -(n + 1), stem, choice: p.text, ans: !!p.ans, note: p.note || '', len: length, figures: [] });
      });
    }
    for (const v of Array.isArray(q.variants) ? q.variants : []) {
      if (!(v.n >= 1000) || (hasImage && v.core !== true)) continue;
      const length = len16(v.stem) + len16(v.text);
      if (length > MB.maxLength) continue;
      cards.push({ ...base, id: q.id + '#' + -v.n, index: -v.n, stem: v.stem, choice: v.text, ans: !!v.ans, note: v.note || '', len: length, figures: [] });
    }
    if (hasImage && !figureCards) continue;
    const k = classify(q);
    if (!k) continue;
    q.choices.forEach((text, index) => {
      const length = len16(k.stem) + len16(text);
      if (length > MB.maxLength) return;
      const inAnswers = q.answers.includes(index);
      cards.push({
        ...base, id: q.id + '#' + index, index, stem: k.stem, choice: text,
        ans: k.flip ? !inAnswers : inAnswers, note: q.notes[index] || '', len: length,
        figures: hasImage ? figures : [],
      });
    });
  }
  return { cards, total };
}

/** 「優」の持ち時間（秒）。字数で伸びる。図つきは図を読む分を足す */
export function cardYuSeconds(card) {
  return Math.min(9, 1.3 + 0.065 * card.len) + (card.figures.length ? MB.figureSeconds : 0);
}

// ── レベル分け ──
function band(kind) {
  if (kind === 'recall') return [1, 3];
  if (kind === 'dx') return [6, 7];
  if (kind === 'finding' || kind === 'plan') return [8, 10];
  return [4, 5];
}

export function kindName(kind) {
  return { recall: '一問一答', read: '読む型', combo: '組み合わせ', dx: '症例→診断', finding: '症例→所見・病態', plan: '症例→治療・検査' }[kind] || null;
}

/** 型ごとに score の小さい順に帯の段へ割り振り、bump の分だけ上げる。型が1つも無ければ null */
export function ladderLevels(items) {
  if (!items.some((x) => x.kind)) return null;
  const result = new Array(items.length).fill(1);
  const groups = new Map();
  items.forEach((x, i) => {
    const b = band(x.kind);
    const key = b.join('-');
    if (!groups.has(key)) groups.set(key, { b, members: [] });
    groups.get(key).members.push(i);
  });
  for (const { b, members } of groups.values()) {
    const count = b[1] - b[0] + 1;
    const ordered = members.slice().sort((p, q) => (items[p].score !== items[q].score ? items[p].score - items[q].score : p - q));
    ordered.forEach((index, rank) => {
      const level = b[0] + Math.floor((rank * count) / ordered.length);
      result[index] = Math.min(10, level + items[index].bump);
    });
  }
  return result;
}

export function assignLevels(cards, stats) {
  const base = (c) => {
    let s = c.len + (c.hint > 0 ? (c.hint - 1) * 45 : 0);
    const r = stats[c.id];
    if (Array.isArray(r) && r.length === 2 && r[0] >= 2) s += (0.7 - r[1] / r[0]) * 80;
    return s;
  };
  const typed = ladderLevels(cards.map((c) => ({ kind: c.kind, score: base(c), bump: c.figures.length ? 1 : 0 })));
  if (typed) {
    cards.forEach((c, i) => { c.level = typed[i]; });
    return;
  }
  const scored = cards.map((c, i) => ({ s: base(c) + (c.figures.length ? 40 : 0), i }))
    .sort((a, b) => (a.s !== b.s ? a.s - b.s : a.i - b.i));
  scored.forEach((x, rank) => { cards[x.i].level = Math.min(10, 1 + Math.floor((rank * 10) / scored.length)); });
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pickRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

/**
 * リベンジ（間隔反復）の1回ぶん。queued＝控え（番号 → [次に出す回, 続けて当てた数]）。roundNow＝この回が科ごとに何回目か。
 * 出番の来たカードを、古く待っているもの・苦手なものから、見込みの半分まで・同じ問題から1枚まで選び、見込みの中のランダムな何枚目かに置く
 */
export function revengePlan(deck, queued, roundNow, expected) {
  const hold = new Set();
  let due = [];
  for (const c of deck) {
    const e = queued[c.id];
    if (!Array.isArray(e) || e.length !== 2) continue;
    hold.add(c.id);
    if (e[0] <= (roundNow[c.group] || 0)) due.push({ card: c, at: e[0], streak: e[1] });
  }
  due = shuffle(due).sort((a, b) => (a.at !== b.at ? a.at - b.at : a.streak - b.streak));
  const room = Math.max(1, Math.floor(expected * MB.revengeShare));
  const picked = [];
  const pickedQ = new Set();
  for (const d of due) {
    if (picked.length >= room) break;
    if (pickedQ.has(d.card.qid)) continue;
    picked.push(d.card);
    pickedQ.add(d.card.qid);
  }
  const positions = shuffle([...Array(Math.max(expected, picked.length)).keys()]).slice(0, picked.length).sort((a, b) => a - b);
  return { cards: shuffle(picked), slots: positions, hold };
}

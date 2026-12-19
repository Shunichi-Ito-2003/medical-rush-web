// 1分 ○×（タイトル → 遊ぶ → 成績表）。決まりは iPhone 版 MaruBatsuGame.swift と同じ。
import {
  bank, MIX, effectiveChoice, recordName, bestCaption, inScope, hasFigure, orderSubjects, fmt, choice,
  SCOPES, scopeTitle, termText, contentKey, imageKey, ALL_KINDS_LABEL,
} from './bank.js';
import {
  MB, GRADE, buildCards, assignLevels, cardYuSeconds, points, speedGrade, stageLeft, revengePlan, pickRandom,
} from './cards.js';
import { store, GameStore, addPlay, plays, dayKey } from './store.js';
import { sfx, bgm, haptic, audioInit, settings } from './sound.js';
import { renderFigures } from './images.js';
import { showCardDetail } from './detail.js';
import {
  stampMarkup, hudMarkup, refs, showStamp, flashCard, setTicks, penaltyFx, overlay, announce, Later, missesFirst, gapText,
} from './ui.js';
import { el } from './text.js';

const gs = new GameStore('mb.');
const scrTitle = document.getElementById('scrMbTitle');
const scrGame = document.getElementById('scrMbGame');
const scrResult = document.getElementById('scrMbResult');
let T = {};
let G = {};
let Rz = {};
let nav = null;
let all = { cards: [], total: 0 };
let built = null; // どの束から作ったか
let run = null;
let raf = 0;
let endTimer = 0;
const later = new Later();
let ov = null;

const dk = (name) => 'mb.' + name + '.' + bank.deck;
const now = () => performance.now() / 1000;

// ── 束と絞り込み ──
function ensureCards() {
  if (built === bank.questions) return;
  all = buildCards(bank.questions);
  built = bank.questions;
}

function mastered() { return new Set(store.get(dk('mastered'), [])); }
function setMastered(set) { store.set(dk('mastered'), [...set]); }

function inSet(card, c) {
  if (!inScope(c.scope, card.term, c.bounds)) return false;
  if (c.imageOnly) {
    if (!card.figures.length) return false;
    if (c.imageKind) {
      const q = bank.byId.get(card.qid);
      if (!q || !hasFigure(q, c.imageKind)) return false;
    }
  }
  return true;
}

function isPlayable(card, c, done) { return inSet(card, c) && !done.has(card.id); }

function savedSubject() { return store.get(dk('subject'), null); }

function subjectNames(c) {
  const done = mastered();
  return orderSubjects(all.cards.filter((x) => isPlayable(x, c, done)).map((x) => x.group));
}

function currentSubject(c) {
  const s = savedSubject();
  return s && subjectNames(c).includes(s) ? s : null;
}

function usable(c, subject) {
  const done = mastered();
  return all.cards.filter((x) => isPlayable(x, c, done) && (c.imageOnly || !subject || x.group === subject));
}

function scopeKey(c) { return imageKey(contentKey(c.scope, c.bounds), c.imageOnly, c.imageKind); }
function record(c, subject) { return recordName(c, c.imageOnly ? null : subject); }
function subjectLabel(c, subject) { return c.imageOnly ? '画像・' + (c.imageKind || 'すべて') : subject || MIX; }

// ── 1周 ──
function lapName(group, c) { return group + '@' + (scopeKey(c) || 'all'); }
function lapSeen() { return store.get(dk('lapSeen'), {}); }
function laps() { return store.get(dk('laps'), {}); }
function setLap(name, start, number) { const l = laps(); l[name] = [start, number]; store.set(dk('laps'), l); }

function lapTargetsNow(c, groups) {
  const done = mastered();
  const out = new Map();
  for (const card of all.cards) {
    if (!isPlayable(card, c, done) || (groups && !groups.has(card.group))) continue;
    if (!out.has(card.group)) out.set(card.group, new Set());
    out.get(card.group).add(card.qid);
  }
  return out;
}

function lapState(group, targets, seen, lapList, c) {
  const lap = lapList[lapName(group, c)] || [0, 1];
  const start = lap[0];
  const left = new Set([...targets].filter((q) => (seen[q] ?? -1) < start));
  return { number: Math.max(1, Math.floor(lap[1])), left };
}

function startLap(c) {
  run.lapTargets = lapTargetsNow(c, new Set(run.deck.map((x) => x.group)));
  run.lapNew = 0;
  run.lapFinished = [];
  run.fresh = new Set();
  const seen = lapSeen();
  const lapList = laps();
  const t = Date.now() / 1000;
  for (const [group, targets] of run.lapTargets) {
    const st = lapState(group, targets, seen, lapList, c);
    if (!st.left.size) {
      setLap(lapName(group, c), t, st.number + 1);
      targets.forEach((q) => run.fresh.add(q));
    } else {
      st.left.forEach((q) => run.fresh.add(q));
    }
  }
}

function noteLap(card) {
  const t = Date.now() / 1000;
  const seen = lapSeen();
  seen[card.qid] = t;
  store.set(dk('lapSeen'), seen);
  if (!run.fresh.delete(card.qid)) return;
  run.lapNew++;
  const targets = run.lapTargets.get(card.group);
  if (!targets) return;
  const st = lapState(card.group, targets, seen, laps(), run.c);
  if (!st.left.size) {
    setLap(lapName(card.group, run.c), t + 0.001, st.number + 1);
    targets.forEach((q) => { if (!run.usedQ.has(q)) run.fresh.add(q); });
    run.lapFinished.push(card.group);
  }
}

function lapSummary(c, subject) {
  const seen = lapSeen();
  const lapList = laps();
  const targetsAll = lapTargetsNow(c, c.imageOnly || !subject ? null : new Set([subject]));
  const numbers = new Set();
  let left = 0;
  let total = 0;
  for (const [group, targets] of targetsAll) {
    const st = lapState(group, targets, seen, lapList, c);
    left += st.left.size ? st.left.size : targets.size;
    numbers.add(st.left.size ? st.number : st.number + 1);
    total += targets.size;
  }
  return { number: numbers.size === 1 ? [...numbers][0] : null, left, total };
}

function lapLabel(c, subject) {
  if (bank.deck !== 'import') return '';
  const lap = lapSummary(c, subject);
  if (!lap.total) return '';
  const head = subjectLabel(c, subject).replace(MIX, '全科') + (lap.number ? ' ' + lap.number + '周目' : '');
  return head + '：まだ出ていない問題 あと' + fmt(lap.left) + '問（' + fmt(lap.total) + '問中）';
}

function lapLine() {
  if (bank.deck !== 'import') return '';
  const lap = lapSummary(run.c, run.subject);
  if (!lap.total) return '';
  const parts = [];
  if (run.lapFinished.length) parts.push(run.lapFinished.join('・') + 'を1周しました！');
  parts.push((lap.number ? lap.number + '周目' : 'この周') + ' あと' + fmt(lap.left) + '問');
  if (run.lapNew > 0) parts.push('この回で新しく' + run.lapNew + '問');
  return parts.join('・');
}

// ── リベンジの控え・回の数 ──
function revengeQueue() {
  const q = store.get(dk('spaced'), {});
  const out = {};
  for (const [k, v] of Object.entries(q || {})) if (Array.isArray(v) && v.length === 2) out[k] = v;
  return out;
}

function noteRevenge(id, hit, roundNow) {
  const list = revengeQueue();
  if (!hit) list[id] = [roundNow + MB.revengeGaps[0], 0];
  else if (list[id]) {
    const streak = list[id][1] + 1;
    if (streak >= MB.revengeGaps.length) delete list[id];
    else list[id] = [roundNow + MB.revengeGaps[streak], streak];
  } else return;
  store.set(dk('spaced'), list);
}

function roundCards() {
  const recent = (store.get(dk('roundCards'), []) || []).slice().sort((a, b) => a - b);
  if (!recent.length) return MB.roundCardsGuess;
  return Math.max(MB.minimumCards, recent[Math.floor(recent.length / 2)]);
}

function noteRoundCards(count) {
  if (count <= 0) return;
  const recent = store.get(dk('roundCards'), []) || [];
  recent.push(count);
  store.set(dk('roundCards'), recent.slice(-MB.roundCardsKeep));
}

// ── タイトル ──
function titleMarkup() {
  return `<button class="btn-back" type="button" data-r="back">ホーム</button>
  <p class="eyebrow">医学ラッシュ</p>
  <h1 class="logo">
    <svg class="logo-mark" viewBox="0 0 290 130" role="img" aria-label="まるばつ">
      <g filter="url(#chalk)"><circle class="lm o" cx="72" cy="65" r="46"/><path class="lm x" d="M176 22 L262 108 M262 22 L176 108"/></g>
    </svg>
    <span class="logo-min">1分</span>
  </h1>
  <div class="scope" data-r="scope" role="group" aria-label="出す範囲"></div>
  <button class="switch" type="button" role="switch" data-r="img"><i></i>画像の問題だけ</button>
  <label class="picker" data-r="kindPicker"><span>画像の種類</span><b data-r="kindLabel"></b><em data-r="kindCount"></em><select data-r="kindSel" aria-label="画像の種類"></select></label>
  <label class="picker" data-r="subjPicker"><span>出す科</span><b data-r="subjLabel"></b><em data-r="subjCount"></em><select data-r="subjSel" aria-label="出す科"></select></label>
  <p class="lap" data-r="lap"></p>
  <p class="best" data-r="best"><span data-r="bestCap"></span><span><b data-r="bestNum"></b>点</span><span class="today" data-r="todayBox">今日のベスト<b data-r="todayNum"></b>点</span></p>
  <p class="today-line" data-r="todayLine"></p>
  <button class="btn-start" type="button" data-r="start">はじめる</button>
  <p class="fine" data-r="few" hidden></p>
  <div class="toggles">
    <button class="toggle" type="button" data-r="tBgm">音楽</button>
    <button class="toggle" type="button" data-r="tSfx">効果音</button>
    <button class="toggle" type="button" data-r="tHap">振動</button>
  </div>
  <p class="fine" data-r="mastered" hidden><span data-r="masteredText"></span> <button class="btn-link" type="button" data-r="masteredReset">元に戻す</button></p>`;
}

export function refreshTitle() {
  ensureCards();
  const c = effectiveChoice();
  const subject = currentSubject(c);
  const done = mastered();
  // 範囲
  T.scope.hidden = !c.bounds;
  if (c.bounds) {
    T.scope.textContent = '';
    for (const s of SCOPES) {
      const b = el('button');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(s === c.scope));
      b.append(el('b', '', scopeTitle(s)));
      const sub = termText(s, c.bounds);
      if (sub) b.append(el('small', '', sub));
      b.addEventListener('click', () => { choice.scope = s; refreshTitle(); });
      T.scope.appendChild(b);
    }
  }
  // 画像だけ
  const hasImages = all.cards.some((x) => x.figures.length);
  T.img.hidden = !hasImages;
  T.img.setAttribute('aria-checked', String(c.imageOnly));
  T.kindPicker.hidden = !c.imageOnly;
  T.subjPicker.hidden = c.imageOnly;
  const count = usable(c, subject).length;
  if (c.imageOnly) {
    T.kindSel.textContent = '';
    const opts = [[null, ALL_KINDS_LABEL], ...c.kinds.map((k) => [k, k])];
    for (const [k, label] of opts) {
      const n = all.cards.filter((x) => isPlayable(x, { ...c, imageKind: k }, done)).length;
      const o = el('option', '', label + '（' + n + '枚）' + (n < MB.minimumCards ? '・少なくて遊べません' : ''));
      o.value = k || '';
      o.disabled = n < MB.minimumCards;
      o.selected = (k || null) === c.imageKind;
      T.kindSel.appendChild(o);
    }
    T.kindLabel.textContent = c.imageKind || ALL_KINDS_LABEL;
    T.kindCount.textContent = 'カード' + count + '枚';
  } else {
    T.subjSel.textContent = '';
    const counts = new Map();
    let mix = 0;
    for (const x of all.cards) {
      if (!isPlayable(x, c, done)) continue;
      mix++;
      counts.set(x.group, (counts.get(x.group) || 0) + 1);
    }
    const opts = [[null, mix], ...subjectNames(c).map((n) => [n, counts.get(n) || 0])];
    for (const [name, n] of opts) {
      const o = el('option', '', (name || MIX) + '（' + n + '枚）' + (n < MB.minimumCards ? '・少なくて遊べません' : ''));
      o.value = name || '';
      o.disabled = n < MB.minimumCards;
      o.selected = (name || null) === subject;
      T.subjSel.appendChild(o);
    }
    T.subjLabel.textContent = subject || MIX;
    T.subjCount.textContent = 'カード' + count + '枚';
  }
  const lap = lapLabel(c, subject);
  T.lap.hidden = !lap;
  T.lap.textContent = lap;
  const rec = record(c, subject);
  const best = gs.best(rec);
  const today = gs.todayBest(rec);
  T.best.hidden = !(best > 0);
  T.bestCap.textContent = bestCaption(c);
  T.bestNum.textContent = fmt(best);
  T.todayBox.hidden = !(today > 0);
  T.todayNum.textContent = fmt(today);
  const mine = plays().filter((p) => p.mode === 'mb' && p.record === rec);
  const todays = mine.filter((p) => p.day === dayKey());
  T.todayLine.hidden = !mine.length;
  T.todayLine.textContent = (todays.length ? '今日 ' + todays.length + '回' : '今日はまだ') + (mine.length ? '・前回 ' + fmt(mine[mine.length - 1].score) + '点' : '');
  const can = count >= MB.minimumCards;
  T.start.disabled = !can;
  T.few.hidden = can;
  T.few.textContent = can ? '' : 'カードが少なくて遊べません（' + MB.minimumCards + '枚から）。範囲か科を変えてください。';
  T.tBgm.setAttribute('aria-pressed', String(settings.bgm));
  T.tSfx.setAttribute('aria-pressed', String(settings.sfx));
  T.tHap.setAttribute('aria-pressed', String(settings.haptics));
  T.tHap.hidden = !navigator.vibrate;
  T.mastered.hidden = !done.size;
  T.masteredText.textContent = '完璧にしたカード ' + done.size + '枚（出しません）';
}

export function bestFor() {
  ensureCards();
  const c = effectiveChoice();
  return gs.best(record(c, null));
}

// ── 遊ぶ ──
function gameMarkup() {
  return `${hudMarkup('60')}
  <article class="card" data-r="card">
    <span class="magnet" aria-hidden="true"></span>
    <header class="card-head">
      <span class="subject" data-r="subject"></span>
      <span class="rv-tag" data-r="rv" hidden>リベンジ</span>
      <span class="level"><span class="num" data-r="lv">Lv 1</span><span class="ticks" data-r="ticks" aria-hidden="true"></span></span>
    </header>
    <div data-r="figs" hidden></div>
    <p class="stem" data-r="stem"></p>
    <div class="choice"><span class="choice-label">この選択肢は？</span><p data-r="choice"></p></div>
    <div class="card-foot">
      <div class="gauge" data-r="gauge"><b class="g yu" data-r="gmark">優</b><span class="gauge-track"><i data-r="gfill"></i></span></div>
      <div class="verdict" data-r="verdict" hidden>
        <span class="verdict-ans">正解は<b data-r="vans">○</b><em>−10秒</em><button class="more" type="button" data-r="more">くわしく</button></span>
        <span class="verdict-note" data-r="vnote"></span>
      </div>
    </div>
    ${stampMarkup()}
  </article>
  <div class="answers">
    <button class="btn-ans maru" type="button" data-r="maru" aria-label="まる（当てはまる）">
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="36" filter="url(#chalk)"/></svg>
      <span class="key">F ・ ←</span>
    </button>
    <button class="btn-ans batsu" type="button" data-r="batsu" aria-label="ばつ（当てはまらない）">
      <svg viewBox="0 0 100 100" aria-hidden="true"><path d="M18 18 L82 82 M82 18 L18 82" filter="url(#chalk)"/></svg>
      <span class="key">J ・ →</span>
    </button>
    <p class="tap-next" aria-hidden="true"><b data-r="tapMain">タップで次へ</b><small>時計は止まっています</small></p>
  </div>
  <button class="btn-quit" type="button" data-r="quit">やめる</button>`;
}

function canStart() {
  ensureCards();
  const c = effectiveChoice();
  return usable(c, currentSubject(c)).length >= MB.minimumCards;
}

export function start() {
  if (!canStart()) return;
  audioInit();
  later.cancel();
  cancelAnimationFrame(raf);
  clearTimeout(endTimer);
  bgm.kill();
  const c = effectiveChoice();
  const subject = currentSubject(c);
  const deck = usable(c, subject).map((x) => ({ ...x }));
  assignLevels(deck, gs.stats);
  const rounds = store.get(dk('rounds'), {}) || {};
  for (const g of new Set(deck.map((x) => x.group))) rounds[g] = (rounds[g] || 0) + 1;
  const plan = revengePlan(deck, revengeQueue(), rounds, roundCards());
  const rec = record(c, subject);
  run = {
    deck, c, subject, record: rec, stats: gs.stats,
    level: 1, streak: 0, dan: MB.danStart, maxStreak: 0, maxLevel: 1, score: 0, log: [],
    seen: new Set(), usedQ: new Set(), hold: plan.hold, revenge: plan.cards, slots: plan.slots, drawn: 0,
    roundNow: rounds, roundCounted: false, locked: true, over: false, end: Infinity, pausedAt: null, lostSeconds: 0,
    fastMusic: false, best: gs.best(rec), today: gs.todayBest(rec), waiting: false, waitFrom: 0, graceUntil: 0,
    lastMiss: false, cardRevenge: false, card: null, cardLevel: 1, shownAt: 0, yu: 1, frozenGauge: 1,
    detailOpen: false, serial: 0, lastSec: 61, gaugeGrade: 'yu',
  };
  for (const x of run.revenge) run.usedQ.add(x.qid);
  startLap(c);
  // 画面
  scrGame.classList.remove('hurry', 'waiting', 'can-next');
  G.time.textContent = '60';
  G.time.classList.remove('hit');
  G.minus.classList.remove('go');
  G.score.textContent = '0';
  G.fill.style.transform = 'scaleX(1)';
  G.ghost.style.transition = 'none';
  G.ghost.style.opacity = '0';
  G.subject.textContent = '';
  G.stem.textContent = '';
  G.choice.textContent = '';
  G.figs.hidden = true;
  G.rv.hidden = true;
  G.lv.textContent = 'Lv 1';
  setTicks(G.ticks, 1);
  G.card.className = 'card';
  G.card.querySelector('.stamp').className = 'stamp';
  G.verdict.hidden = true;
  G.gauge.hidden = false;
  G.gfill.style.transform = 'scaleX(1)';
  subLine();
  nav.show('mbGame');
  ov.show('3', false);
  later.run(0.09, () => sfx.count());
  later.run(0.65, () => { ov.show('2', false); sfx.count(); });
  later.run(1.3, () => { ov.show('1', false); sfx.count(); });
  later.run(1.95, () => { ov.show('はじめ！', true); sfx.go(); });
  later.run(2.45, () => {
    ov.hide();
    run.end = now() + MB.gameSeconds;
    run.locked = false;
    bgm.start();
    show(draw());
    raf = requestAnimationFrame(loop);
    armEnd();
  });
}

function armEnd() {
  clearTimeout(endTimer);
  if (!run || run.over || run.pausedAt != null) return;
  endTimer = setTimeout(() => { if (run && !run.over && run.pausedAt == null) timeUp(); }, Math.max(0, run.end - now()) * 1000 + 60);
}

function subLine(bump) {
  if (!run) return;
  let text = '';
  let hot = false;
  if (run.streak >= 2) { text = run.streak + '連続  段' + run.dan; hot = true; }
  else if (run.best > 0 && run.score > run.best) { text = '自己ベスト更新中'; hot = true; }
  else if (run.today > 0 && run.today < run.best && run.score <= run.today) text = '今日のベスト ' + fmt(run.today);
  else if (run.best > 0) text = '自己ベスト ' + fmt(run.best);
  G.sub.textContent = text;
  G.sub.className = 'hud-sub' + (hot ? ' hot' : '');
  if (bump && hot) { void G.sub.offsetWidth; G.sub.classList.add('bump'); }
}

/** 次のカード：リベンジの出番ならそれを。ふだんは○と×を半々に決めて、今のレベルにいちばん近いもの */
function draw() {
  const turn = run.drawn++;
  run.cardRevenge = false;
  if (run.revenge.length && run.slots[0] === turn) {
    run.slots.shift();
    const back = run.revenge.shift();
    run.hold.delete(back.id);
    if (!run.seen.has(back.id)) { run.cardRevenge = true; return back; }
  }
  const want = Math.random() < 0.5;
  for (const freshOnly of [true, false]) {
    if (freshOnly && !run.fresh.size) continue;
    for (let pass = 0; pass < 4; pass++) {
      let pool = [];
      let nearest = 99;
      for (const x of run.deck) {
        if (run.seen.has(x.id) || run.hold.has(x.id)) continue;
        if (freshOnly && !run.fresh.has(x.qid)) continue;
        if (pass < 2 && run.usedQ.has(x.qid)) continue;
        if (pass % 2 === 0 && x.ans !== want) continue;
        const d = Math.abs(x.level - run.level);
        if (d < nearest) { nearest = d; pool = [x]; } else if (d === nearest) pool.push(x);
      }
      if (pool.length) return pickRandom(pool);
    }
  }
  run.seen = new Set();
  run.usedQ = new Set();
  return pickRandom(run.deck);
}

function show(card) {
  run.card = card;
  run.seen.add(card.id);
  run.usedQ.add(card.qid);
  run.gaugeGrade = 'yu';
  run.yu = cardYuSeconds(card);
  run.cardLevel = run.level;
  const fig = card.figures.length > 0;
  const long = card.len > 80 || fig;
  const short = !long && card.stem.length <= 36;
  G.subject.textContent = card.subject;
  G.rv.hidden = !run.cardRevenge;
  G.lv.textContent = 'Lv ' + run.level;
  setTicks(G.ticks, run.level);
  G.gmark.textContent = '優';
  G.gmark.className = 'g yu';
  G.gauge.className = 'gauge';
  G.gfill.style.transform = 'scaleX(1)';
  G.verdict.hidden = true;
  G.gauge.hidden = false;
  G.card.style.setProperty('--tilt', (Math.random() * 1.4 - 0.7).toFixed(2) + 'deg');
  G.card.className = 'card' + (fig ? ' fig' : long ? ' long' : short ? ' short' : '');
  G.stem.textContent = card.stem;
  G.stem.className = 'stem' + (fig && card.stem.length > 70 ? ' longer' : '');
  G.stem.style.fontSize = '';
  G.choice.textContent = card.choice;
  G.figs.hidden = !fig;
  if (fig) {
    const h = Math.min(280, Math.max(110, window.innerHeight * 0.27));
    renderFigures(G.figs, card.figures, { height: h, onZoom: (open) => detailShown(open) });
  } else {
    G.figs.textContent = '';
  }
  fitStem();
  void G.card.offsetWidth;
  G.card.classList.add('deal');
  run.shownAt = now();
}

/** 問いが枠に入りきらない時は、入るまで字を少しずつ小さくする */
function fitStem() {
  if (G.card.classList.contains('fig')) return;
  let fs = parseFloat(getComputedStyle(G.stem).fontSize) || 16;
  while (G.stem.scrollHeight > G.stem.clientHeight + 1 && fs > 11.5) { fs -= 0.75; G.stem.style.fontSize = fs + 'px'; }
}

function drawClock(t) {
  const rem = Math.max(0, run.end - (run.pausedAt ?? t));
  const sec = Math.ceil(rem);
  if (sec !== run.lastSec) {
    run.lastSec = sec;
    G.time.textContent = String(sec);
    G.timebar.setAttribute('aria-valuenow', String(Math.round((rem / MB.gameSeconds) * 100)));
    if (sec <= 10) { scrGame.classList.add('hurry'); if (run.pausedAt == null) sfx.tick(); }
    if (sec <= 15 && !run.fastMusic) { run.fastMusic = true; bgm.hurry(); }
  }
  G.fill.style.transform = 'scaleX(' + (rem / MB.gameSeconds).toFixed(4) + ')';
}

function loop() {
  if (!run || run.over) return;
  const t = now();
  if (run.pausedAt == null && t >= run.end) { timeUp(); return; }
  drawClock(t);
  if (!run.locked && run.card) {
    const elapsed = t - run.shownAt;
    const stage = speedGrade(elapsed, run.yu);
    if (stage !== run.gaugeGrade) {
      run.gaugeGrade = stage;
      G.gmark.textContent = GRADE[stage].label;
      G.gmark.className = 'g ' + stage;
      G.gauge.className = 'gauge ' + stage;
    }
    G.gfill.style.transform = 'scaleX(' + stageLeft(elapsed, run.yu).toFixed(3) + ')';
  }
  raf = requestAnimationFrame(loop);
}

function press(pick) {
  const b = pick ? G.maru : G.batsu;
  b.classList.add('down');
  setTimeout(() => b.classList.remove('down'), 90);
  if (run && run.waiting) { proceed(); return; }
  answer(pick);
}

function answer(pick) {
  if (!run || run.locked || run.over || !run.card) return;
  const t = now();
  if (t < run.graceUntil) return;
  if (t >= run.end) { timeUp(); return; }
  const card = run.card;
  const elapsed = t - run.shownAt;
  const hit = pick === card.ans;
  const speed = speedGrade(elapsed, run.yu);
  const grade = hit ? speed : 'fuka';
  const lvNow = run.level;
  let gained = 0;
  let last = false;
  run.frozenGauge = stageLeft(elapsed, run.yu);
  if (hit) {
    run.pausedAt = t;
    gained = Math.round(points(run.dan, run.streak, card.level) * GRADE[grade].mult);
    run.score += gained;
    run.dan += 1;
    run.streak += 1;
    run.maxStreak = Math.max(run.maxStreak, run.streak);
    run.maxLevel = Math.max(run.maxLevel, lvNow);
    run.level = Math.min(10, lvNow + 1);
  } else {
    run.streak = 0;
    run.dan = Math.max(MB.danStart, run.dan - 1);
    run.level = Math.max(1, lvNow - 2);
    const before = run.end - t;
    run.lostSeconds += Math.min(MB.penaltySeconds, before);
    run.end -= MB.penaltySeconds;
    last = run.end <= t;
    if (last) run.end = t;
    run.pausedAt = t;
    clearTimeout(endTimer);
    penaltyFx(G, before / MB.gameSeconds, (run.end - t) / MB.gameSeconds, MB.penaltySeconds);
    drawClock(t);
  }
  run.log.push({ card, grade, points: gained, revenge: run.cardRevenge, hit });
  const r = Array.isArray(run.stats[card.id]) && run.stats[card.id].length === 2 ? run.stats[card.id] : [0, 0];
  r[0] += 1;
  if (hit) r[1] += 1;
  run.stats[card.id] = r;
  if (!run.roundCounted) { run.roundCounted = true; store.set(dk('rounds'), run.roundNow); }
  noteRevenge(card.id, hit, run.roundNow[card.group] || 0);
  noteLap(card);
  run.locked = true;
  run.serial++;
  showStamp(G.card.querySelector('.stamp'), grade, gained, run.cardRevenge && hit);
  flashCard(G.card, grade);
  G.score.textContent = fmt(run.score);
  subLine(true);
  if (hit) {
    sfx.ok(speed === 'yu', run.streak - 1);
    haptic.hit(speed === 'yu');
    announce(GRADE[grade].label + ' ' + gained + '点' + (run.cardRevenge ? ' リベンジ成功' : ''));
    later.run(MB.lockAfterHit, next);
  } else {
    G.vans.textContent = card.ans ? '○' : '×';
    G.vnote.textContent = card.note.replace(/\*\*/g, '');
    G.gauge.hidden = true;
    G.verdict.hidden = false;
    sfx.ng();
    haptic.miss();
    announce('不可。正解は' + (card.ans ? 'まる' : 'ばつ') + '。残り時間が10秒減りました。時計は止まっています');
    waitTap(last);
  }
}

function waitTap(last) {
  run.waiting = true;
  run.lastMiss = last;
  run.waitFrom = now() + MB.waitMinimum;
  G.tapMain.textContent = last ? 'タップで成績表へ' : 'タップで次へ';
  scrGame.classList.add('waiting');
  later.run(MB.waitMinimum, () => { if (run && run.waiting) scrGame.classList.add('can-next'); });
  scheduleAutoNext(MB.autoNextAfterMiss);
  bgm.duck(true);
}

function scheduleAutoNext(seconds) {
  const token = run.serial;
  later.run(seconds, () => { if (run && run.waiting && run.serial === token && !run.detailOpen) proceed(); });
}

function detailShown(open) {
  if (!run) return;
  run.detailOpen = open;
  if (!open && run.waiting) scheduleAutoNext(MB.autoNextAfterDetail);
}

function proceed() {
  if (!run || !run.waiting || run.over || now() < run.waitFrom) return;
  run.waiting = false;
  run.graceUntil = now() + MB.grace;
  scrGame.classList.remove('waiting', 'can-next');
  bgm.duck(false);
  if (run.lastMiss) timeUp(); else next();
}

function next() {
  if (!run || run.over) return;
  if (run.pausedAt != null) { run.end += now() - run.pausedAt; run.pausedAt = null; armEnd(); }
  G.time.classList.remove('hit');
  G.minus.classList.remove('go');
  run.locked = false;
  show(draw());
}

function timeUp() {
  if (!run || run.over) return;
  run.over = true;
  run.locked = true;
  run.waiting = false;
  later.cancel();
  cancelAnimationFrame(raf);
  clearTimeout(endTimer);
  scrGame.classList.remove('waiting', 'can-next');
  G.time.textContent = '0';
  G.fill.style.transform = 'scaleX(0)';
  bgm.stop();
  sfx.finish();
  gs.stats = run.stats;
  ov.show('そこまで！', true);
  later.run(1.15, showResult);
}

/** 「やめる」。この回は記録しない（カードごとの当たり外れと、リベンジの控えは残る） */
export function quit() {
  if (!run || run.over) return false;
  later.cancel();
  cancelAnimationFrame(raf);
  clearTimeout(endTimer);
  bgm.stop();
  run.over = true;
  run.locked = true;
  run.waiting = false;
  scrGame.classList.remove('waiting', 'can-next');
  ov.hide();
  gs.stats = run.stats;
  addPlay({ mode: 'mb', deck: bank.deck, quit: true, date: Date.now(), day: dayKey(), items: run.log.map((x) => ({ q: x.card.qid, c: x.hit ? 1 : 0 })) });
  return true;
}

export function playing() { return !!run && !run.over && !scrGame.hidden; }

// ── 成績表 ──
function resultMarkup() {
  return `<h2 class="res-title">成績表</h2>
  <div class="sheet">
    <div class="sheet-top">
      <div><span class="sheet-label">得点</span><span class="num res-score" data-r="score">0</span></div>
      <div class="res-new" data-r="isNew" role="img" aria-label="自己ベスト更新" hidden>新記録</div>
    </div>
    <dl class="res-bests">
      <div><dt>自己ベスト</dt><dd class="num" data-r="best">–</dd><dd class="res-gap" data-r="bestGap"></dd></div>
      <div><dt>今日のベスト</dt><dd class="num" data-r="today">–</dd><dd class="res-gap" data-r="todayGap"></dd></div>
    </dl>
    <ul class="res-marks">
      <li><b class="g yu">優</b><span class="num" data-r="nYu">0</span></li>
      <li><b class="g ryo">良</b><span class="num" data-r="nRyo">0</span></li>
      <li><b class="g ka">可</b><span class="num" data-r="nKa">0</span></li>
      <li><b class="g fuka">不可</b><span class="num" data-r="nFuka">0</span><small class="lost" data-r="lost"></small></li>
    </ul>
    <dl class="res-stats">
      <div><dt>正解率</dt><dd data-r="acc">0%</dd></div>
      <div><dt>最大連続</dt><dd data-r="streak">0</dd></div>
      <div><dt>最高レベル</dt><dd data-r="lv">1</dd></div>
      <div><dt>答えた数</dt><dd data-r="count">0</dd></div>
    </dl>
    <p class="res-line" data-r="rvLine" hidden><span class="rv-tag">リベンジ</span><span data-r="rvText"></span></p>
    <p class="res-line" data-r="lapLine" hidden></p>
  </div>
  <div class="res-actions">
    <button class="btn-start" type="button" data-r="again">もう1回</button>
    <button class="btn-ghost" type="button" data-r="home">タイトルへ</button>
  </div>
  <h3 class="res-sub">ふりかえり<small data-r="subNote"></small></h3>
  <ol class="review" data-r="review"></ol>`;
}

function showResult() {
  const log = run.log;
  const cnt = { yu: 0, ryo: 0, ka: 0, fuka: 0 };
  for (const x of log) cnt[x.grade]++;
  const prev = run.best;
  const prevToday = gs.todayBest(run.record);
  const score = run.score;
  const isNew = score > prev && score > 0;
  const isToday = score > prevToday && score > 0;
  if (isNew) gs.setBest(score, run.record);
  if (isToday) gs.setTodayBest(score, run.record);
  noteRoundCards(log.length);
  addPlay({
    mode: 'mb', deck: bank.deck, record: run.record, subject: subjectLabel(run.c, run.subject), scope: scopeKey(run.c),
    date: Date.now(), day: dayKey(), score, answered: log.length, correct: cnt.yu + cnt.ryo + cnt.ka,
    maxLevel: run.maxLevel, maxStreak: run.maxStreak, items: log.map((x) => ({ q: x.card.qid, c: x.hit ? 1 : 0 })),
  });
  const ok = cnt.yu + cnt.ryo + cnt.ka;
  Rz.isNew.hidden = !isNew;
  Rz.best.textContent = Math.max(prev, score) > 0 ? fmt(Math.max(prev, score)) : '–';
  Rz.bestGap.textContent = gapText(prev, isNew, 'はじめての記録', score, fmt);
  Rz.bestGap.className = 'res-gap' + (isNew ? ' new' : '');
  Rz.today.textContent = Math.max(prevToday, score) > 0 ? fmt(Math.max(prevToday, score)) : '–';
  Rz.todayGap.textContent = gapText(prevToday, isToday, '今日の1回目', score, fmt);
  Rz.todayGap.className = 'res-gap' + (isToday && prevToday > 0 ? ' up' : '');
  Rz.nYu.textContent = cnt.yu;
  Rz.nRyo.textContent = cnt.ryo;
  Rz.nKa.textContent = cnt.ka;
  Rz.nFuka.textContent = cnt.fuka;
  Rz.lost.textContent = run.lostSeconds > 0 ? '−' + Math.round(run.lostSeconds) + '秒' : '';
  Rz.acc.textContent = log.length ? Math.round((ok * 100) / log.length) + '%' : '–';
  Rz.streak.textContent = run.maxStreak;
  Rz.lv.textContent = run.maxLevel;
  Rz.count.textContent = log.length;
  const back = log.filter((x) => x.revenge);
  const backHits = back.filter((x) => x.hit).length;
  Rz.rvLine.hidden = !back.length;
  Rz.rvText.textContent = !back.length ? '' : backHits === back.length ? back.length + '枚ぜんぶ当てました' : back.length + '枚のうち' + backHits + '枚を当てました';
  const lap = lapLine();
  Rz.lapLine.hidden = !lap;
  Rz.lapLine.textContent = lap;
  Rz.subNote.textContent = cnt.fuka ? '外した問題が先。2回あとの回からまた出ます' : '外した問題はありません';
  renderReview(log);
  ov.hide();
  nav.show('mbResult', { replace: true });
  scrResult.scrollTop = 0;
  const t0 = performance.now();
  const up = () => {
    const k = Math.max(0, Math.min(1, (performance.now() - t0) / 700));
    Rz.score.textContent = fmt(score * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(up);
  };
  up();
  if (isNew) setTimeout(() => sfx.best(), 750);
}

function renderReview(log) {
  Rz.review.textContent = '';
  const done = mastered();
  for (const x of missesFirst(log)) {
    const li = el('li');
    li.appendChild(el('b', 'g ' + x.grade, GRADE[x.grade].label));
    if (x.card.figures.length) {
      const f = el('div');
      li.appendChild(f);
      renderFigures(f, x.card.figures, { height: 64 });
    }
    const stem = el('p', 'r-stem');
    if (x.revenge) stem.appendChild(el('span', 'rv-tag', 'リベンジ'));
    stem.appendChild(document.createTextNode(x.card.stem));
    li.appendChild(stem);
    li.appendChild(el('p', 'r-choice', x.card.choice));
    const note = el('p', 'r-note');
    note.append('正解は', el('b', '', x.card.ans ? '○' : '×'));
    if (x.card.note) note.append(' ' + x.card.note.replace(/\*\*/g, ''));
    li.appendChild(note);
    const acts = el('div', 'r-acts');
    const more = el('button', '', 'くわしく');
    more.type = 'button';
    more.addEventListener('click', () => nav.openSheet(() => showCardDetail(x.card)));
    const perfect = el('button', done.has(x.card.id) ? 'on' : '', done.has(x.card.id) ? '完璧 ✓（出しません）' : '完璧にする');
    perfect.type = 'button';
    perfect.addEventListener('click', () => {
      const set = mastered();
      if (set.has(x.card.id)) set.delete(x.card.id); else set.add(x.card.id);
      setMastered(set);
      const on = set.has(x.card.id);
      perfect.className = on ? 'on' : '';
      perfect.textContent = on ? '完璧 ✓（出しません）' : '完璧にする';
    });
    acts.append(more, perfect);
    li.appendChild(acts);
    Rz.review.appendChild(li);
  }
}

// ── 始める前の準備 ──
export function initMaru(navigator_) {
  nav = navigator_;
  scrTitle.innerHTML = titleMarkup();
  scrGame.innerHTML = gameMarkup();
  scrResult.innerHTML = resultMarkup();
  T = refs(scrTitle);
  G = refs(scrGame);
  Rz = refs(scrResult);
  ov = overlay(scrGame);
  T.back.addEventListener('click', () => nav.back());
  T.img.addEventListener('click', () => { choice.imageOnly = !choice.imageOnly; refreshTitle(); });
  T.kindSel.addEventListener('change', () => { choice.imageKind = T.kindSel.value || null; refreshTitle(); });
  T.subjSel.addEventListener('change', () => { store.set(dk('subject'), T.subjSel.value || null); refreshTitle(); });
  T.start.addEventListener('click', () => { audioInit(); start(); });
  T.masteredReset.addEventListener('click', () => {
    if (confirm('完璧にしたカードを、また出すようにしますか？')) { setMastered(new Set()); refreshTitle(); }
  });
  [[T.tBgm, 'bgm'], [T.tSfx, 'sfx'], [T.tHap, 'haptics']].forEach(([b, k]) => {
    b.addEventListener('click', () => {
      settings[k] = !settings[k];
      audioInit();
      if (k === 'sfx' && settings.sfx) setTimeout(() => sfx.ok(true, 0), 60);
      if (k === 'haptics' && settings.haptics) haptic.hit(true);
      refreshTitle();
    });
  });
  for (const [b, v] of [[G.maru, true], [G.batsu, false]]) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(v); });
    b.addEventListener('click', (e) => { if (e.detail === 0) press(v); });
  }
  scrGame.addEventListener('pointerdown', (e) => {
    if (!run || !run.waiting) return;
    if (e.target.closest('.btn-ans, [data-r="quit"], [data-r="more"], .figs')) return;
    proceed();
  });
  G.more.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!run || !run.card) return;
    const card = run.card;
    detailShown(true);
    nav.openSheet(() => showCardDetail(card, () => detailShown(false)));
  });
  G.quit.addEventListener('click', () => nav.back());
  Rz.again.addEventListener('click', () => start());
  Rz.home.addEventListener('click', () => nav.back());
  document.addEventListener('keydown', (e) => {
    if (scrGame.hidden || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!document.getElementById('sheet').hidden) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (run && run.waiting) {
      if (k === ' ' || k === 'Enter' || /^(ArrowLeft|ArrowRight|f|j|o|x)$/.test(k)) { e.preventDefault(); proceed(); }
      return;
    }
    if (k === 'ArrowLeft' || k === 'f' || k === 'o') { e.preventDefault(); press(true); }
    else if (k === 'ArrowRight' || k === 'j' || k === 'x') { e.preventDefault(); press(false); }
  });
}

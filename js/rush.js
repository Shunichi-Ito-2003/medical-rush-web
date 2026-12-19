// 3分ラッシュ（5択を3分で）。決まりは iPhone 版 RushGame.swift と同じ。
import {
  bank, MIX, department, playable, effectiveChoice, recordName, bestCaption, inScope, hasFigure, orderSubjects, fmt,
  choice, SCOPES, scopeTitle, termText, contentKey, imageKey, ALL_KINDS_LABEL,
} from './bank.js';
import { MB, GRADE, points, speedGrade, stageLeft, ladderLevels, shuffle, pickRandom } from './cards.js';
import { store, GameStore, addPlay, plays, dayKey } from './store.js';
import { sfx, bgm, haptic, audioInit, settings } from './sound.js';
import { renderFigures } from './images.js';
import { showQuestionDetail, letter, questionFigureNames } from './detail.js';
import {
  stampMarkup, hudMarkup, refs, showStamp, flashCard, setTicks, penaltyFx, overlay, announce, Later, missesFirst, gapText,
} from './ui.js';
import { el } from './text.js';

export const R3 = { gameSeconds: 180, penaltySeconds: 20, revengeMax: 3, revengeSpread: 8 };

const gs = new GameStore('rush.');
const scrTitle = document.getElementById('scrRushTitle');
const scrGame = document.getElementById('scrRushGame');
const scrResult = document.getElementById('scrRushResult');
let T = {};
let G = {};
let Rz = {};
let nav = null;
let run = null;
let raf = 0;
let endTimer = 0;
const later = new Later();
let ov = null;

const dk = (name) => 'rush.' + name + '.' + bank.deck;
const now = () => performance.now() / 1000;
const ids = (name) => new Set(store.get(dk(name), []));
const setIds = (name, set) => store.set(dk(name), [...set]);

function textLength(q) { return q.prompt.length + q.choices.reduce((a, c) => a + c.length, 0); }

/** 「優」の持ち時間（秒）：問い＋選択肢の字数で12〜40秒。画像のある問題は+8秒、2つ以上選ぶ問題は+3秒 */
function yuSeconds(q) {
  let s = Math.min(40, Math.max(12, 8 + 0.07 * textLength(q)));
  if (q.image) s += 8;
  if (q.answers.length > 1) s += 3;
  return s;
}

function levelsFor(questions, stats) {
  const base = (q) => {
    let s = textLength(q);
    if (q.lv > 0) s += (q.lv - 1) * 60;
    const r = stats[q.id];
    if (Array.isArray(r) && r.length === 2 && r[0] >= 2) s += (0.7 - r[1] / r[0]) * 120;
    return s;
  };
  const typed = ladderLevels(questions.map((q) => ({ kind: q.kind || null, score: base(q), bump: (q.image ? 1 : 0) + (q.answers.length > 1 ? 1 : 0) })));
  const out = new Map();
  if (typed) { questions.forEach((q, i) => out.set(q.id, typed[i])); return out; }
  const scored = questions.map((q, i) => ({ s: base(q) + (q.image ? 120 : 0), i })).sort((a, b) => (a.s !== b.s ? a.s - b.s : a.i - b.i));
  scored.forEach((x, rank) => out.set(questions[x.i].id, Math.min(10, 1 + Math.floor((rank * 10) / Math.max(1, scored.length)))));
  return out;
}

// ── 絞り込み ──
function inSet(q, c) {
  if (!playable(q) || !inScope(c.scope, q.term, c.bounds)) return false;
  if (c.imageOnly && !hasFigure(q, c.imageKind)) return false;
  return true;
}

function subjectNames(c) {
  const ex = ids('excluded');
  return orderSubjects(bank.questions.filter((q) => inSet(q, c) && !ex.has(q.id)).map(department));
}

function currentSubject(c) {
  const s = store.get(dk('subject'), null);
  return s && subjectNames(c).includes(s) ? s : null;
}

function usable(c, subject) {
  const ex = ids('excluded');
  return bank.questions.filter((q) => inSet(q, c) && !ex.has(q.id) && (c.imageOnly || !subject || department(q) === subject));
}

function scopeKey(c) { return imageKey(contentKey(c.scope, c.bounds), c.imageOnly, c.imageKind); }
function record(c, subject) { return recordName(c, c.imageOnly ? null : subject || MIX); }

// ── タイトル ──
function titleMarkup() {
  return `<button class="btn-back" type="button" data-r="back">ホーム</button>
  <p class="eyebrow">医学ラッシュ</p>
  <h1 class="logo">
    <svg class="logo-mark" viewBox="0 0 290 130" role="img" aria-label="ラッシュ">
      <g filter="url(#chalk)">
        <rect class="lm p" x="40" y="12" width="120" height="106" rx="6"/>
        <path class="lm l" d="M62 42 H138 M62 64 H138 M62 86 H112"/>
        <circle class="lm o" cx="212" cy="66" r="44"/>
      </g>
      <text x="212" y="88">優</text>
    </svg>
    <span class="logo-min">3分</span>
  </h1>
  <div class="scope" data-r="scope" role="group" aria-label="出す範囲"></div>
  <button class="switch" type="button" role="switch" data-r="img"><i></i>画像の問題だけ</button>
  <label class="picker" data-r="kindPicker"><span>画像の種類</span><b data-r="kindLabel"></b><em data-r="kindCount"></em><select data-r="kindSel" aria-label="画像の種類"></select></label>
  <label class="picker" data-r="subjPicker"><span>出す科</span><b data-r="subjLabel"></b><em data-r="subjCount"></em><select data-r="subjSel" aria-label="出す科"></select></label>
  <p class="best" data-r="best"><span data-r="bestCap"></span><span><b data-r="bestNum"></b>点</span><span class="today" data-r="todayBox">今日のベスト<b data-r="todayNum"></b>点</span></p>
  <p class="today-line" data-r="todayLine"></p>
  <p class="waiting-line" data-r="waiting" hidden></p>
  <button class="btn-start" type="button" data-r="start">はじめる</button>
  <div class="toggles">
    <button class="toggle" type="button" data-r="tBgm">音楽</button>
    <button class="toggle" type="button" data-r="tSfx">効果音</button>
    <button class="toggle" type="button" data-r="tHap">振動</button>
  </div>
  <p class="fine" data-r="excluded" hidden><span data-r="excludedText"></span> <button class="btn-link" type="button" data-r="excludedReset">元に戻す</button></p>`;
}

export function refreshTitle() {
  const c = effectiveChoice();
  const subject = currentSubject(c);
  const ex = ids('excluded');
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
  T.img.hidden = !bank.questions.some((q) => hasFigure(q));
  T.img.setAttribute('aria-checked', String(c.imageOnly));
  T.kindPicker.hidden = !c.imageOnly;
  T.subjPicker.hidden = c.imageOnly;
  const list = usable(c, subject);
  if (c.imageOnly) {
    T.kindSel.textContent = '';
    for (const [k, label] of [[null, ALL_KINDS_LABEL], ...c.kinds.map((x) => [x, x])]) {
      const n = bank.questions.filter((q) => inSet(q, { ...c, imageKind: k }) && !ex.has(q.id)).length;
      const o = el('option', '', label + '（' + n + '問）');
      o.value = k || '';
      o.disabled = n < 1;
      o.selected = (k || null) === c.imageKind;
      T.kindSel.appendChild(o);
    }
    T.kindLabel.textContent = c.imageKind || ALL_KINDS_LABEL;
    T.kindCount.textContent = list.length + '問';
  } else {
    T.subjSel.textContent = '';
    const counts = new Map();
    let mix = 0;
    for (const q of bank.questions) {
      if (!inSet(q, c) || ex.has(q.id)) continue;
      mix++;
      const d = department(q);
      counts.set(d, (counts.get(d) || 0) + 1);
    }
    for (const [name, n] of [[null, mix], ...subjectNames(c).map((x) => [x, counts.get(x) || 0])]) {
      const o = el('option', '', (name || MIX) + '（' + n + '問）');
      o.value = name || '';
      o.selected = (name || null) === subject;
      T.subjSel.appendChild(o);
    }
    T.subjLabel.textContent = subject || MIX;
    T.subjCount.textContent = list.length + '問';
  }
  const rec = record(c, subject);
  const best = gs.best(rec);
  const today = gs.todayBest(rec);
  T.best.hidden = !(best > 0);
  T.bestCap.textContent = bestCaption(c);
  T.bestNum.textContent = fmt(best);
  T.todayBox.hidden = !(today > 0);
  T.todayNum.textContent = fmt(today);
  const mine = plays().filter((p) => p.mode === 'rush' && p.record === rec);
  const todays = mine.filter((p) => p.day === dayKey());
  T.todayLine.hidden = !mine.length;
  T.todayLine.textContent = (todays.length ? '今日 ' + todays.length + '回' : '今日はまだ') + (mine.length ? '・前回 ' + fmt(mine[mine.length - 1].score) + '点' : '');
  const review = ids('review');
  const waiting = list.filter((q) => review.has(q.id)).length;
  T.waiting.hidden = !waiting;
  T.waiting.textContent = '間違い直し待ち ' + waiting + '問';
  T.start.disabled = list.length < 1;
  T.tBgm.setAttribute('aria-pressed', String(settings.bgm));
  T.tSfx.setAttribute('aria-pressed', String(settings.sfx));
  T.tHap.setAttribute('aria-pressed', String(settings.haptics));
  T.tHap.hidden = !navigator.vibrate;
  T.excluded.hidden = !ex.size;
  T.excludedText.textContent = '外した問題 ' + ex.size + '問（出しません）';
}

/** ホームに出す：今の選びの自己ベストと、間違い直し待ちの数 */
export function homeInfo() {
  const c = effectiveChoice();
  const review = ids('review');
  const waiting = usable(c, null).filter((q) => review.has(q.id)).length;
  return { best: gs.best(record(c, null)), waiting };
}

// ── 遊ぶ ──
function gameMarkup() {
  return `${hudMarkup('3:00.0')}
  <article class="card" data-r="card">
    <span class="magnet" aria-hidden="true"></span>
    <header class="card-head">
      <span class="subject" data-r="subject"></span>
      <span class="rv-tag" data-r="rv" hidden>リベンジ</span>
      <span class="need" data-r="need" hidden></span>
      <span class="level"><span class="num" data-r="lv">Lv 1</span><span class="ticks" data-r="ticks" aria-hidden="true"></span></span>
    </header>
    <div class="scroll" data-r="scroll">
      <p class="prompt" data-r="prompt"></p>
      <div data-r="figs" hidden></div>
    </div>
    <div class="card-foot">
      <div class="gauge" data-r="gauge"><b class="g yu" data-r="gmark">優</b><span class="gauge-track"><i data-r="gfill"></i></span></div>
      <div class="verdict" data-r="verdict" hidden>
        <span class="verdict-ans">正解は<b data-r="vans"></b><em>−20秒</em><button class="more" type="button" data-r="more">くわしく</button></span>
        <span class="verdict-note" data-r="vnote"></span>
      </div>
    </div>
    ${stampMarkup()}
  </article>
  <div class="choices" data-r="choices"></div>
  <button class="btn-quit" type="button" data-r="quit">やめる</button>
  <p class="wait-line" data-r="waitLine" hidden><b>タップで次へ</b><small>時計は止まっています</small></p>`;
}

function clock(seconds) {
  const tenths = Math.max(0, Math.ceil(seconds * 10 - 1e-9));
  return Math.floor(tenths / 600) + ':' + String(Math.floor((tenths % 600) / 10)).padStart(2, '0') + '.' + (tenths % 10);
}

export function start() {
  const c = effectiveChoice();
  const subject = currentSubject(c);
  const deck = usable(c, subject);
  if (!deck.length) return;
  audioInit();
  later.cancel();
  cancelAnimationFrame(raf);
  clearTimeout(endTimer);
  bgm.kill();
  const stats = gs.stats;
  const review = ids('review');
  const revenge = shuffle(deck.filter((q) => review.has(q.id))).slice(0, R3.revengeMax);
  const slots = shuffle([...Array(R3.revengeSpread).keys()]).slice(0, revenge.length).sort((a, b) => a - b);
  const rec = record(c, subject);
  run = {
    deck, c, subject, record: rec, levels: levelsFor(deck, stats), stats,
    level: 1, streak: 0, dan: MB.danStart, maxStreak: 0, maxLevel: 1, score: 0, log: [],
    seen: new Set(), hold: new Set(revenge.map((q) => q.id)), revenge, slots, drawn: 0,
    locked: true, over: false, saved: false, end: Infinity, pausedAt: null, lostSeconds: 0, fastMusic: false,
    best: gs.best(rec), today: gs.todayBest(rec), waiting: false, waitFrom: 0, graceUntil: 0, quitSafeFrom: 0,
    lastMiss: false, cardRevenge: false, q: null, picks: new Set(), shownAt: 0, yu: 12, serial: 0, lastTenth: -1, lastSec: 181,
    gaugeGrade: 'yu', detailOpen: false,
  };
  scrGame.classList.remove('hurry', 'waiting', 'can-next');
  G.time.textContent = clock(R3.gameSeconds);
  G.time.classList.remove('hit');
  G.minus.classList.remove('go');
  G.score.textContent = '0';
  G.fill.style.transform = 'scaleX(1)';
  G.ghost.style.transition = 'none';
  G.ghost.style.opacity = '0';
  G.subject.textContent = '';
  G.prompt.textContent = '';
  G.figs.hidden = true;
  G.choices.textContent = '';
  G.rv.hidden = true;
  G.need.hidden = true;
  setTicks(G.ticks, 1);
  G.card.className = 'card';
  G.card.querySelector('.stamp').className = 'stamp';
  G.verdict.hidden = true;
  G.gauge.hidden = false;
  G.quit.hidden = false;
  G.waitLine.hidden = true;
  subLine();
  nav.show('rushGame');
  ov.show('3', false);
  later.run(0.09, () => sfx.count());
  later.run(0.65, () => { ov.show('2', false); sfx.count(); });
  later.run(1.3, () => { ov.show('1', false); sfx.count(); });
  later.run(1.95, () => { ov.show('はじめ！', true); sfx.go(); });
  later.run(2.45, () => {
    ov.hide();
    run.end = now() + R3.gameSeconds;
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

function nearest() {
  let pool = [];
  let best = 99;
  for (const q of run.deck) {
    if (run.seen.has(q.id) || run.hold.has(q.id)) continue;
    const d = Math.abs((run.levels.get(q.id) || 1) - run.level);
    if (d < best) { best = d; pool = [q]; } else if (d === best) pool.push(q);
  }
  return pool.length ? pickRandom(pool) : null;
}

function draw() {
  const turn = run.drawn++;
  run.cardRevenge = false;
  if (run.revenge.length && run.slots[0] === turn) {
    run.slots.shift();
    const back = run.revenge.shift();
    run.hold.delete(back.id);
    if (!run.seen.has(back.id)) { run.cardRevenge = true; return back; }
  }
  const pick = nearest();
  if (pick) return pick;
  run.seen = new Set();
  run.hold = new Set();
  run.revenge = [];
  run.slots = [];
  return nearest() || pickRandom(run.deck);
}

function show(q) {
  run.q = q;
  run.seen.add(q.id);
  run.picks = new Set();
  run.gaugeGrade = 'yu';
  run.yu = yuSeconds(q);
  run.cardLevel = run.level;
  G.subject.textContent = q.topic || department(q);
  G.rv.hidden = !run.cardRevenge;
  G.need.hidden = q.answers.length <= 1;
  G.need.textContent = q.answers.length + 'つ選ぶ';
  G.lv.textContent = 'Lv ' + run.level;
  setTicks(G.ticks, run.level);
  G.gmark.textContent = '優';
  G.gmark.className = 'g yu';
  G.gauge.className = 'gauge';
  G.gfill.style.transform = 'scaleX(1)';
  G.verdict.hidden = true;
  G.gauge.hidden = false;
  G.card.style.setProperty('--tilt', (Math.random() * 0.8 - 0.4).toFixed(2) + 'deg');
  G.card.className = 'card';
  const n = q.prompt.length;
  G.prompt.className = 'prompt' + (n <= 60 ? ' short' : n > 160 ? ' long' : '');
  G.prompt.textContent = q.prompt;
  G.scroll.scrollTop = 0;
  const names = questionFigureNames(q);
  G.figs.hidden = !names.length;
  if (names.length) renderFigures(G.figs, names, { height: names.length === 1 ? 260 : 200, onZoom: (open) => detailShown(open) });
  else G.figs.textContent = '';
  G.choices.textContent = '';
  q.choices.forEach((text, i) => {
    const b = el('button', 'ck');
    b.type = 'button';
    b.dataset.i = String(i);
    b.setAttribute('aria-label', letter(i) + '. ' + text);
    b.append(el('span', 'lt', letter(i)), el('span', 'tx', text), el('span', 'mk'));
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); pick(i); });
    b.addEventListener('click', (e) => { if (e.detail === 0) pick(i); });
    G.choices.appendChild(b);
  });
  void G.card.offsetWidth;
  G.card.classList.add('deal');
  run.shownAt = now();
}

function paintChoices(grade) {
  const q = run.q;
  const right = new Set(q.answers);
  for (const b of G.choices.children) {
    const i = Number(b.dataset.i);
    const mk = b.querySelector('.mk');
    mk.className = 'mk';
    b.className = 'ck';
    if (run.locked && run.answered) {
      const picked = run.picks.has(i);
      if (grade !== 'fuka') {
        if (right.has(i)) { b.classList.add('hit', grade); mk.classList.add('o'); } else b.classList.add('faded');
      } else if (right.has(i)) { b.classList.add('right'); mk.classList.add('o'); }
      else if (picked) { b.classList.add('wrong'); mk.classList.add('x'); }
      else b.classList.add('faded');
    } else if (run.picks.has(i)) b.classList.add('picked');
  }
}

function drawClock(t) {
  const rem = Math.max(0, run.end - (run.pausedAt ?? t));
  const tenth = Math.ceil(rem * 10 - 1e-9);
  if (tenth !== run.lastTenth) { run.lastTenth = tenth; G.time.textContent = clock(rem); }
  const sec = Math.ceil(rem);
  if (sec !== run.lastSec) {
    run.lastSec = sec;
    G.timebar.setAttribute('aria-valuenow', String(Math.round((rem / R3.gameSeconds) * 100)));
    if (sec <= 10) { scrGame.classList.add('hurry'); if (run.pausedAt == null) sfx.tick(); }
    if (sec <= 15 && !run.fastMusic) { run.fastMusic = true; bgm.hurry(); }
  }
  G.fill.style.transform = 'scaleX(' + (rem / R3.gameSeconds).toFixed(4) + ')';
}

function loop() {
  if (!run || run.over) return;
  const t = now();
  if (run.pausedAt == null && t >= run.end) { timeUp(); return; }
  drawClock(t);
  if (!run.locked && run.q) {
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

/** 選択肢を押した。2つ選ぶ問題は、数がそろった時に答えになる（そろう前は押し直せる）。外して待っている時は「次へ」 */
function pick(i) {
  if (!run) return;
  if (run.waiting) { proceed(); return; }
  if (run.locked || run.over || !run.q || now() < run.graceUntil) return;
  const need = Math.max(1, run.q.answers.length);
  if (need === 1) { submit(new Set([i])); return; }
  if (run.picks.has(i)) run.picks.delete(i); else run.picks.add(i);
  paintChoices();
  if (run.picks.size >= need) submit(new Set(run.picks));
}

function submit(selection) {
  const q = run.q;
  const t = now();
  if (t >= run.end) { timeUp(); return; }
  const elapsed = t - run.shownAt;
  const hit = selection.size === q.answers.length && q.answers.every((a) => selection.has(a));
  const speed = speedGrade(elapsed, run.yu);
  const grade = hit ? speed : 'fuka';
  const qLevel = run.levels.get(q.id) || 1;
  let gained = 0;
  let last = false;
  run.picks = selection;
  run.answered = true;
  run.pausedAt = t;
  if (hit) {
    gained = Math.round(points(run.dan, run.streak, qLevel) * GRADE[grade].mult);
    run.score += gained;
    run.dan += 1;
    run.streak += 1;
    run.maxStreak = Math.max(run.maxStreak, run.streak);
    run.maxLevel = Math.max(run.maxLevel, run.level);
    run.level = Math.min(10, run.level + 1);
  } else {
    run.streak = 0;
    run.dan = Math.max(MB.danStart, run.dan - 1);
    run.level = Math.max(1, run.level - 2);
    const before = run.end - t;
    run.lostSeconds += Math.min(R3.penaltySeconds, before);
    run.end -= R3.penaltySeconds;
    last = run.end <= t;
    if (last) run.end = t;
    clearTimeout(endTimer);
    penaltyFx(G, before / R3.gameSeconds, (run.end - t) / R3.gameSeconds, R3.penaltySeconds);
    drawClock(t);
  }
  run.log.push({ q, selection: [...selection].sort((a, b) => a - b), grade, points: gained, revenge: run.cardRevenge, hit });
  run.locked = true;
  run.serial++;
  paintChoices(grade);
  showStamp(G.card.querySelector('.stamp'), grade, gained, run.cardRevenge && hit);
  flashCard(G.card, grade);
  G.score.textContent = fmt(run.score);
  subLine(true);
  if (hit) {
    sfx.ok(speed === 'yu', run.streak - 1);
    haptic.hit(speed === 'yu');
    announce(GRADE[grade].label + ' ' + gained + '点');
    later.run(MB.lockAfterHit, next);
  } else {
    const right = q.answers.slice().sort((a, b) => a - b);
    G.vans.textContent = right.map(letter).join('・');
    G.vnote.textContent = right.map((i) => q.notes[i]).filter(Boolean).join('　').replace(/\*\*/g, '');
    G.gauge.hidden = true;
    G.verdict.hidden = false;
    sfx.ng();
    haptic.miss();
    announce('不可。正解は ' + right.map(letter).join('と') + '。残り時間が20秒減りました');
    waitTap(last);
  }
}

function waitTap(last) {
  run.waiting = true;
  run.lastMiss = last;
  run.waitFrom = now() + MB.waitMinimum;
  scrGame.classList.add('waiting');
  G.quit.hidden = true;
  G.waitLine.hidden = false;
  G.waitLine.querySelector('b').textContent = last ? 'タップで成績表へ' : 'タップで次へ';
  later.run(MB.waitMinimum, () => { if (run && run.waiting) scrGame.classList.add('can-next'); });
  const token = run.serial;
  later.run(MB.autoNextAfterMiss, () => { if (run && run.waiting && run.serial === token && !run.detailOpen) proceed(); });
  bgm.duck(true);
}

function detailShown(open) {
  if (!run) return;
  run.detailOpen = open;
  if (!open && run.waiting) {
    const token = run.serial;
    later.run(MB.autoNextAfterDetail, () => { if (run && run.waiting && run.serial === token && !run.detailOpen) proceed(); });
  }
}

function proceed() {
  if (!run || !run.waiting || run.over || now() < run.waitFrom) return;
  run.waiting = false;
  run.graceUntil = now() + MB.grace;
  run.quitSafeFrom = now() + 0.8;
  scrGame.classList.remove('waiting', 'can-next');
  G.quit.hidden = false;
  G.waitLine.hidden = true;
  bgm.duck(false);
  if (run.lastMiss) timeUp(); else next();
}

function next() {
  if (!run || run.over) return;
  if (run.pausedAt != null) { run.end += now() - run.pausedAt; run.pausedAt = null; armEnd(); }
  G.time.classList.remove('hit');
  G.minus.classList.remove('go');
  run.locked = false;
  run.answered = false;
  show(draw());
}

/** 当たり外れと、間違い直し待ちをしまう（やめた回の分も） */
function saveProgress() {
  if (run.saved) return;
  run.saved = true;
  for (const x of run.log) {
    const r = Array.isArray(run.stats[x.q.id]) && run.stats[x.q.id].length === 2 ? run.stats[x.q.id] : [0, 0];
    r[0] += 1;
    if (x.hit) r[1] += 1;
    run.stats[x.q.id] = r;
  }
  gs.stats = run.stats;
  const review = ids('review');
  for (const x of run.log) { if (x.hit) review.delete(x.q.id); else review.add(x.q.id); }
  setIds('review', review);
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
  G.time.textContent = clock(0);
  G.fill.style.transform = 'scaleX(0)';
  bgm.stop();
  sfx.finish();
  saveProgress();
  ov.show('そこまで！', true);
  later.run(1.15, showResult);
}

/** 「やめる」。この回は記録しない（問題ごとの当たり外れと、間違い直し待ちは残す） */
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
  saveProgress();
  addPlay({ mode: 'rush', deck: bank.deck, quit: true, date: Date.now(), day: dayKey(), items: run.log.map((x) => ({ q: x.q.id, c: x.hit ? 1 : 0 })) });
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
  const ok = cnt.yu + cnt.ryo + cnt.ka;
  addPlay({
    mode: 'rush', deck: bank.deck, record: run.record, subject: run.c.imageOnly ? '画像・' + (run.c.imageKind || 'すべて') : run.subject || MIX,
    scope: scopeKey(run.c), date: Date.now(), day: dayKey(), score, answered: log.length, correct: ok,
    maxLevel: run.maxLevel, maxStreak: run.maxStreak, items: log.map((x) => ({ q: x.q.id, c: x.hit ? 1 : 0, s: x.selection })),
  });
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
  Rz.rvText.textContent = !back.length ? '' : backHits === back.length ? back.length + '問ぜんぶ当てました' : back.length + '問のうち' + backHits + '問を当てました';
  Rz.subNote.textContent = cnt.fuka ? '外した問題が先。次の回のどこかでまた出ます' : '外した問題はありません';
  renderReview(log);
  ov.hide();
  nav.show('rushResult', { replace: true });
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
  for (const x of missesFirst(log)) {
    const q = x.q;
    const li = el('li');
    li.appendChild(el('b', 'g ' + x.grade, GRADE[x.grade].label));
    const stem = el('p', 'r-stem');
    if (x.revenge) stem.appendChild(el('span', 'rv-tag', 'リベンジ'));
    stem.appendChild(document.createTextNode(q.prompt));
    li.appendChild(stem);
    const mine = el('p', 'r-note');
    mine.append('選んだ  ', el('b', '', x.selection.map((i) => letter(i) + '. ' + q.choices[i]).join('・')));
    li.appendChild(mine);
    if (!x.hit) {
      const right = q.answers.slice().sort((a, b) => a - b);
      const r = el('p', 'r-choice');
      r.textContent = '正解  ' + right.map((i) => letter(i) + '. ' + q.choices[i]).join('・');
      li.appendChild(r);
    }
    const acts = el('div', 'r-acts');
    const more = el('button', '', 'くわしく');
    more.type = 'button';
    more.addEventListener('click', () => nav.openSheet(() => showQuestionDetail(q, x.selection)));
    const ex = ids('excluded');
    const out = el('button', ex.has(q.id) ? 'on' : '', ex.has(q.id) ? '外しました（元に戻す）' : '次から出さない');
    out.type = 'button';
    out.addEventListener('click', () => {
      const set = ids('excluded');
      if (set.has(q.id)) set.delete(q.id); else set.add(q.id);
      setIds('excluded', set);
      const on = set.has(q.id);
      out.className = on ? 'on' : '';
      out.textContent = on ? '外しました（元に戻す）' : '次から出さない';
    });
    acts.append(more, out);
    li.appendChild(acts);
    Rz.review.appendChild(li);
  }
}

export function initRush(navigator_) {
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
  T.excludedReset.addEventListener('click', () => {
    if (confirm('外した問題を、また出すようにしますか？')) { setIds('excluded', new Set()); refreshTitle(); }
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
  scrGame.addEventListener('pointerdown', (e) => {
    if (!run || !run.waiting) return;
    if (e.target.closest('.ck, [data-r="quit"], [data-r="more"], .figs')) return;
    proceed();
  });
  G.more.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!run || !run.q) return;
    const q = run.q;
    const sel = [...run.picks];
    detailShown(true);
    nav.openSheet(() => showQuestionDetail(q, sel, () => detailShown(false)));
  });
  G.quit.addEventListener('click', () => { if (run && now() < run.quitSafeFrom) return; nav.back(); });
  Rz.again.addEventListener('click', () => start());
  Rz.home.addEventListener('click', () => nav.back());
  document.addEventListener('keydown', (e) => {
    if (scrGame.hidden || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!document.getElementById('sheet').hidden) return;
    if (run && run.waiting) {
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); proceed(); }
      return;
    }
    const i = 'abcdefgh'.indexOf(e.key.toLowerCase());
    const n = '12345678'.indexOf(e.key);
    const idx = i >= 0 ? i : n;
    if (run && run.q && idx >= 0 && idx < run.q.choices.length) { e.preventDefault(); pick(idx); }
  });
}

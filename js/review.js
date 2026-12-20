// 今日の復習（iPhone 版 DailyReview.swift と同じ決まり）。「思い出す × 間をあける」を1つの画面で回す。
// 1分 ○× と 3分ラッシュで外した問題が、明日 → 3日後 → 1週間後 → 2週間後（2027/1/5 からは3週間後）に戻ってくる。
// 判定はアプリがする。問題文だけで頭の中で答えてから、選択肢を1枚ずつ ○× で当てる（1枚ごとに時計）。
// 全部当たったら段が上がり、1枚でも外すか時間切れなら明日。○× に直せない問いは、選んで答え合わせ（時計つき）。
// 点は付けない。記録はこのブラウザの中だけ（review.v1.<deck>）。
import { bank, department } from './bank.js';
import { store, dayKey, onPlay } from './store.js';
import { classify } from './cards.js';
import { sfx, haptic } from './sound.js';
import { renderFigures } from './images.js';
import { el, rich } from './text.js';
import { questionFigureNames, anatomyInto, lines, footerInto } from './detail.js';

// ── 出番の決まり ──
const LONG_LAST_FROM = '2027-01-05';
const DAILY_LIMIT = 20;
export function steps(day = dayKey()) { return day >= LONG_LAST_FROM ? [1, 3, 7, 21] : [1, 3, 7, 14]; }

const key = (deck) => 'review.v1.' + deck;
const todayKey = (deck) => 'review.today.v1.' + deck;
const gradKey = (deck) => 'review.graduated.v1.' + deck;

function load(deck) {
  const v = store.get(key(deck), {});
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}
function save(list, deck) { store.set(key(deck), list); }

export function graduatedCount(deck) {
  const a = store.get(gradKey(deck), []);
  return Array.isArray(a) ? a.length : 0;
}
function noteGraduated(qid, deck) {
  const a = store.get(gradKey(deck), []);
  const set = new Set(Array.isArray(a) ? a : []);
  set.add(qid);
  store.set(gradKey(deck), [...set].sort());
}

/** 今日から days 日後の日付（朝4時区切り） */
function dayAfter(days, now = new Date()) {
  const d = new Date(now.getTime());
  d.setDate(d.getDate() + days);
  return dayKey(d.getTime());
}

function label(days) {
  return { 1: '明日', 7: '1週間後', 14: '2週間後', 21: '3週間後' }[days] || days + '日後';
}

/** 遊び終わった回（やめた回も）で外した問題を入れる。外した問題は1段目から＝明日。今日もう出番なら今日のまま */
export function note(items, deck) {
  const missed = new Set((Array.isArray(items) ? items : []).filter((x) => x && !x.c && x.q).map((x) => x.q));
  if (!missed.size) return;
  const list = load(deck);
  const tomorrow = dayAfter(steps()[0]);
  for (const qid of missed) {
    const e = list[qid];
    if (e) {
      e.step = 0;
      if (!(e.due < tomorrow)) e.due = tomorrow;
    } else {
      list[qid] = { step: 0, due: tomorrow, tries: 0 };
    }
  }
  save(list, deck);
}
onPlay((r) => { if (r && r.deck) note(r.items, r.deck); });

function stepOf(qid, deck) {
  const e = load(deck)[qid];
  return Math.min(e ? e.step || 0 : 0, steps().length - 1);
}

/** 復習の判定。当たったら次の段（最後の段なら卒業）、外したら1段目に戻して明日 */
function answer(qid, passed, deck) {
  const list = load(deck);
  const e = list[qid];
  if (!e) return null;
  const ladder = steps();
  const before = Math.min(e.step || 0, ladder.length - 1);
  e.tries = (e.tries || 0) + 1;
  let out;
  if (passed && before + 1 >= ladder.length) {
    delete list[qid];
    noteGraduated(qid, deck);
    out = { result: 'graduated', before, line: '卒業。この問題はもう戻ってきません' };
  } else {
    e.step = passed ? before + 1 : 0;
    e.due = dayAfter(ladder[e.step]);
    out = { result: passed ? 'up' : 'reset', next: e.step, before, line: '次は' + label(ladder[e.step]) };
  }
  save(list, deck);
  return out;
}

function dueIds(list, today, known, excluded) {
  return Object.entries(list)
    .filter(([id, e]) => e && e.due <= today && known.has(id) && !excluded.has(id))
    .sort(([a, x], [b, y]) => (x.due < y.due ? -1 : x.due > y.due ? 1 : (x.step - y.step) || (a < b ? -1 : a > b ? 1 : 0)))
    .map(([id]) => id);
}

/** 今日の分。その日に最初に見た時に決めて（20問まで）、その日のうちは増やさない */
function plan(deck, list, known, excluded) {
  const today = dayKey();
  const due = dueIds(list, today, known, excluded);
  const saved = store.get(todayKey(deck), null);
  if (saved && saved.d === today && Array.isArray(saved.ids) && saved.ids.length) {
    return { ids: saved.ids, overflow: due.filter((id) => !saved.ids.includes(id)).length };
  }
  const ids = due.slice(0, DAILY_LIMIT);
  if (ids.length) store.set(todayKey(deck), { d: today, ids });
  return { ids, overflow: Math.max(0, due.length - ids.length) };
}

function excludedIds(deck) {
  const a = store.get('rush.excluded.' + deck, []);
  return new Set(Array.isArray(a) ? a : []);
}

function leftIds(deck, list, planned, excluded) {
  const today = dayKey();
  return planned.ids.filter((id) => list[id] && list[id].due <= today && !excluded.has(id));
}

/** 今日まだ答えていない問題で、復習を始める（無ければ null） */
function makeRun() {
  const deck = bank.deck;
  const list = load(deck);
  const excluded = excludedIds(deck);
  const planned = plan(deck, list, new Set(bank.byId.keys()), excluded);
  const questions = leftIds(deck, list, planned, excluded).map((id) => bank.byId.get(id)).filter(Boolean);
  return questions.length ? { deck, questions, overflow: planned.overflow } : null;
}

/** ホームの入口に出す一言 */
export function status() {
  const deck = bank.deck;
  const graduated = graduatedCount(deck);
  const tail = graduated > 0 ? '\n卒業 ' + graduated + '問' : '';
  const list = load(deck);
  if (!Object.keys(list).length) {
    return { detail: graduated > 0 ? '今日はなし' + tail : '外した問題が、次の日から戻ってきます', waiting: false };
  }
  const excluded = excludedIds(deck);
  const planned = plan(deck, list, new Set(bank.byId.keys()), excluded);
  const left = leftIds(deck, list, planned, excluded).length;
  if (left > 0) return { detail: left + '問・1問だけでもいい' + tail, waiting: true };
  if (planned.ids.length) return { detail: '今日の分は済み（' + planned.ids.length + '問）' + tail, waiting: false };
  return { detail: '今日はなし。待っている問題 ' + Object.keys(list).length + '問' + tail, waiting: false };
}

// ── 出し方 ──
/** 選択肢を見ないと答えようがない問い（文を選ぶ・否定・組み合わせ）。問いの終わりの形だけで決める */
const NEEDS_CHOICES = /(正しい|誤って|誤り|適切でない|不適切|当てはまらない|該当しない|含まれない|みられない|認められない|ないもの|でないの|組み合わせ|組合せ)/;

function modeOf(q) {
  const kind = q.choices.length >= 2 ? classify(q) : null;
  if (!kind) return { pick: true };
  const tail = [...q.prompt].slice(-40).join('');
  const recallFirst = !kind.flip && q.choices.length >= 3 && !NEEDS_CHOICES.test(tail);
  return { pick: false, stem: kind.stem, flip: kind.flip, recallFirst };
}

/** ○× 1枚の持ち時間（秒）。問いはもう読んであるので、選択肢の字数だけで伸ばす */
function cardSeconds(choice) { return Math.min(10, 4 + 0.08 * String(choice).length); }
/** 選んで答え合わせの持ち時間（秒） */
function pickSeconds(q) {
  const letters = q.choices.reduce((a, c) => a + c.length, 0);
  return Math.min(60, 12 + 3 * q.choices.length + 0.08 * letters);
}

// ── 画面 ──
const scr = document.getElementById('scrReview');
let R = {};
let nav = null;
let run = null;
let s = null; // 1問ぶんの状態
let timer = 0;
let litTimer = 0;
let totals = { passed: 0, failed: 0, graduated: 0 };
let lastLine = null;
let hitStreak = 0;

export function initReview(navigation) {
  nav = navigation;
  scr.innerHTML = `<div class="daily-top">
      <button class="btn-back" type="button" data-r="close">やめる</button>
      <span class="num daily-count" data-r="count"></span>
    </div>
    <div class="daily-scroll" data-r="scroll">
      <h2 class="daily-title">今日の復習</h2>
      <p class="daily-last" data-r="last" hidden></p>
      <div class="daily-page" data-r="page"></div>
    </div>
    <div class="daily-bar" data-r="bar"></div>`;
  for (const e of scr.querySelectorAll('[data-r]')) R[e.dataset.r] = e;
  R.close.addEventListener('click', () => nav.back());
  document.addEventListener('keydown', onKey);
}

/** ホームの入口から。始められたら true */
export function openReview() {
  const r = makeRun();
  if (!r) return false;
  run = r;
  totals = { passed: 0, failed: 0, graduated: 0 };
  lastLine = null;
  hitStreak = 0;
  s = null;
  nav.show('review');
  begin(0);
  return true;
}

/** 画面を離れる時（戻る・ホームへ）。時計を止める */
export function stopReview() {
  clearTimeout(timer);
  clearTimeout(litTimer);
  run = null;
  s = null;
}

const question = () => (run && s ? run.questions[s.index] : null);

function begin(index) {
  clearTimeout(timer);
  clearTimeout(litTimer);
  const q = run.questions[index];
  s = {
    index, phase: 'recall', startStep: q ? stepOf(q.id, run.deck) : 0, order: [], cardAt: 0,
    said: new Map(), missedAt: null, timedOut: false, picked: new Set(), outcome: null, lit: false,
    clockStart: 0, clockLimit: 5, judgedAt: 0, mode: q ? modeOf(q) : null,
  };
  if (q) {
    if (s.mode.pick) {
      s.phase = 'pick';
      startClock(pickSeconds(q));
    } else if (s.mode.recallFirst) {
      s.phase = 'recall';
    } else {
      startCards(q, false);
    }
  }
  render();
  R.scroll.scrollTop = 0;
}

function startCards(q, draw = true) {
  s.order = q.choices.map((_, i) => i);
  for (let i = s.order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [s.order[i], s.order[j]] = [s.order[j], s.order[i]]; }
  s.cardAt = 0;
  s.phase = 'cards';
  startClock(cardSeconds(q.choices[s.order[0]]));
  if (draw) drawPhase();
}

function startClock(seconds) {
  clearTimeout(timer);
  s.clockStart = performance.now();
  s.clockLimit = seconds;
  timer = setTimeout(timeUp, seconds * 1000);
}

/** その選択肢が「○」か（否定形を直した問いでは裏返す） */
function truth(q, i) {
  const inAnswers = q.answers.includes(i);
  return s.mode.flip ? !inAnswers : inAnswers;
}

function say(maru) {
  const q = question();
  if (!q || s.phase !== 'cards' || s.cardAt >= s.order.length) return;
  const i = s.order[s.cardAt];
  s.said.set(i, maru);
  if (maru === truth(q, i)) {
    const quick = performance.now() - s.clockStart < s.clockLimit * 500;
    sfx.ok(quick, hitStreak);
    haptic.hit(quick);
    hitStreak++;
    if (s.cardAt + 1 >= s.order.length) { judge(q, true); return; }
    s.cardAt++;
    startClock(cardSeconds(q.choices[s.order[s.cardAt]]));
    drawPhase();
  } else {
    s.missedAt = i;
    miss();
    judge(q, false);
  }
}

function check() {
  const q = question();
  if (!q || s.phase !== 'pick' || !s.picked.size) return;
  const right = s.picked.size === q.answers.length && q.answers.every((a) => s.picked.has(a));
  if (right) {
    sfx.ok(true, hitStreak);
    haptic.hit(true);
    hitStreak++;
  } else miss();
  judge(q, right);
}

function timeUp() {
  const q = question();
  if (!q || (s.phase !== 'cards' && s.phase !== 'pick')) return;
  if (s.phase === 'cards' && s.cardAt < s.order.length) s.missedAt = s.order[s.cardAt];
  s.timedOut = true;
  miss();
  judge(q, false);
}

function miss() {
  hitStreak = 0;
  sfx.ng();
  haptic.miss();
}

/** 1問の判定を記録して、答えを見せる。段が上がる時は、はしごを少し遅れて光らせる */
function judge(q, passed) {
  clearTimeout(timer);
  s.judgedAt = performance.now();
  s.outcome = answer(q.id, passed, run.deck);
  lastLine = s.outcome ? s.outcome.line : null;
  const r = s.outcome && s.outcome.result;
  if (r === 'graduated') totals.graduated++;
  else if (r === 'up') totals.passed++;
  else totals.failed++;
  s.phase = 'done';
  s.lit = false;
  drawPhase();
  const mine = s;
  litTimer = setTimeout(() => {
    if (s !== mine) return;
    s.lit = true;
    drawLadder();
    if (!passed) return;
    if (r === 'graduated') { sfx.best(); haptic.hit(true); }
    else if (r === 'up' && s.outcome.next >= 2) { sfx.finish(); haptic.hit(true); }
  }, 280);
}

function next() {
  if (performance.now() - s.judgedAt < 800) return;
  begin(s.index + 1);
}

function onKey(e) {
  if (scr.hidden || !s || e.metaKey || e.ctrlKey || e.altKey) return;
  if (!document.getElementById('sheet').hidden || !document.getElementById('termView').hidden || !document.getElementById('gallery').hidden) return;
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if (s.phase === 'cards') {
    if (k === 'f' || k === 'o' || k === 'arrowleft') { e.preventDefault(); say(true); }
    else if (k === 'j' || k === 'x' || k === 'arrowright') { e.preventDefault(); say(false); }
  } else if (k === 'enter') {
    e.preventDefault();
    const q = question();
    if (s.phase === 'recall' && q) startCards(q);
    else if (s.phase === 'pick') check();
    else if (s.phase === 'done') next();
    else if (!q) nav.back();
  }
}

// ── 描く ──
let out = null; // 段ごとに描き直す所（図は描き直さない）

/** 1問の始まり：図まで含めて全部描く */
function render() {
  const q = question();
  R.page.textContent = '';
  if (!q) { drawPhase(); return; }
  const ladder = el('div', 'ladder');
  ladder.dataset.r = 'ladder';
  R.page.appendChild(ladder);
  R.page.appendChild(el('p', 'daily-dept', department(q)));
  const prompt = el('p', 'daily-prompt');
  prompt.dataset.r = 'prompt';
  R.page.appendChild(prompt);
  const names = questionFigureNames(q);
  if (names.length) { const f = el('div'); R.page.appendChild(f); renderFigures(f, names, { height: 200 }); }
  out = el('div', 'daily-out');
  R.page.appendChild(out);
  drawPhase();
}

/** 段が変わった時：問いの向き・はしご・下の帯・答えの所だけ描き直す */
function drawPhase() {
  const q = question();
  R.count.textContent = q ? (s.index + 1) + ' / ' + run.questions.length : '';
  R.last.hidden = !(lastLine && s.phase !== 'done' && q);
  R.last.textContent = 'さっきの問題：' + (lastLine || '');
  R.bar.textContent = '';
  if (!q) { out = R.page; finish(); return; }
  drawLadder();
  const flipNow = !s.mode.pick && s.mode.flip && s.phase === 'cards';
  R.page.querySelector('[data-r="prompt"]').textContent = flipNow ? s.mode.stem : q.prompt;
  out.textContent = '';
  if (s.phase === 'recall') recallBox();
  else if (s.phase === 'cards') cardsArea(q);
  else if (s.phase === 'pick') { out.appendChild(clockBar(false)); out.appendChild(choices(q, false)); }
  else {
    out.appendChild(resultLine());
    out.appendChild(choices(q, true));
    feedback(q);
  }
  bar(q);
}

function drawLadder() {
  const box = R.page.querySelector('[data-r="ladder"]');
  if (!box || !s) return;
  box.textContent = '';
  const labels = steps().map(label);
  const r = s.outcome && s.phase === 'done' ? s.outcome.result : null;
  const before = s.startStep;
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', 'はしご ' + (before + 1) + '段目');
  labels.forEach((text, rung) => {
    let state;
    if (r === 'reset' && s.lit) state = rung === 0 ? 'now' : 'ahead';
    else if (r === 'up' || r === 'graduated') {
      if (rung < before || (rung === before && s.lit)) state = 'cleared';
      else if (r === 'up' && rung === s.outcome.next && s.lit) state = 'now';
      else state = rung === before ? 'now' : 'ahead';
    } else state = rung < before ? 'cleared' : rung === before ? 'now' : 'ahead';
    const fresh = s.lit && rung === before && r && r !== 'reset';
    const span = el('span', 'rung ' + state + (fresh ? ' fresh' : ''), text);
    if (fresh) span.style.setProperty('--glow', (4 + 4 * rung) + 'px');
    box.appendChild(span);
  });
}

function recallBox() {
  const box = el('div', 'daily-recall');
  box.appendChild(el('b', '', 'まず頭の中で答える'));
  box.appendChild(el('p', '', '選択肢は隠してあります。答えを頭の中で言ってから進んでください。次に選択肢が1枚ずつ出るので、○× で当てます（1枚に数秒）。全部当たると段が上がります。'));
  out.appendChild(box);
}

function clockBar(onPaper) {
  const b = el('div', 'clock' + (onPaper ? ' paper' : ''));
  const i = el('i');
  i.style.animationDuration = s.clockLimit + 's';
  b.appendChild(i);
  b.setAttribute('aria-hidden', 'true');
  return b;
}

function cardsArea(q) {
  if (s.cardAt >= s.order.length) return;
  const card = el('div', 'daily-card');
  const head = el('div', 'daily-card-head');
  head.appendChild(el('span', '', s.mode.flip ? '上の問いに当てはまる？' : 'この選択肢は答え？'));
  head.appendChild(el('span', 'num', (s.cardAt + 1) + ' / ' + s.order.length));
  card.appendChild(head);
  card.appendChild(el('p', 'daily-card-text', q.choices[s.order[s.cardAt]]));
  card.appendChild(clockBar(true));
  out.appendChild(card);
  const done = el('ul', 'daily-said');
  for (const i of s.order.slice(0, s.cardAt)) {
    const li = el('li');
    const maru = s.said.get(i) === true;
    li.appendChild(el('span', 'm ' + (maru ? 'o' : 'x'), maru ? '○' : '✕'));
    li.appendChild(el('span', '', q.choices[i]));
    done.appendChild(li);
  }
  if (s.cardAt > 0) out.appendChild(done);
}

function choices(q, shown) {
  const box = el('div', 'daily-choices');
  if (!shown && q.answers.length > 1) box.appendChild(el('p', 'daily-many', q.answers.length + 'つ選ぶ'));
  q.choices.forEach((text, i) => {
    const isAnswer = q.answers.includes(i);
    const wrong = shown && (s.missedAt === i || (s.picked.has(i) && !isAnswer));
    const mine = s.picked.has(i);
    const mark = shown ? (isAnswer ? '●' : wrong ? '✕' : '・') : mine ? '●' : '○';
    const row = el(shown ? 'div' : 'button', 'daily-choice' + (shown ? ' shown' : '') + (isAnswer && shown ? ' ans' : '') + (wrong ? ' wrong' : '') + (mine && !shown ? ' mine' : ''));
    if (!shown) {
      row.type = 'button';
      row.setAttribute('aria-pressed', String(mine));
      row.addEventListener('click', () => {
        if (s.phase !== 'pick') return;
        if (q.answers.length === 1) s.picked = new Set([i]);
        else if (s.picked.has(i)) s.picked.delete(i);
        else s.picked.add(i);
        // 時計は止めずに、選んだ所だけ描き直す
        for (const b of box.querySelectorAll('.daily-choice')) {
          const n = Number(b.dataset.i);
          const on = s.picked.has(n);
          b.classList.toggle('mine', on);
          b.setAttribute('aria-pressed', String(on));
          b.querySelector('.m').textContent = on ? '●' : '○';
        }
        const go = R.bar.querySelector('[data-r="check"]');
        if (go) go.disabled = !s.picked.size;
      });
    }
    row.dataset.i = String(i);
    const line = el('div', 'daily-choice-line');
    line.appendChild(el('span', 'm', mark));
    line.appendChild(el('span', 't', text + (shown && isAnswer ? '（答え）' : '')));
    row.appendChild(line);
    const noteText = q.notes[i] || '';
    if (shown && (isAnswer || wrong) && noteText) { const n = el('div', 'nt'); rich(n, noteText); row.appendChild(n); }
    box.appendChild(row);
  });
  return box;
}

function resultLine() {
  const r = s.outcome && s.outcome.result;
  if (r === 'graduated') {
    const box = el('div', 'daily-grad');
    box.appendChild(el('span', 'grad-stamp', '卒'));
    const t = el('div');
    t.appendChild(el('b', '', '卒業'));
    t.appendChild(el('p', '', 'この問題はもう戻ってきません'));
    box.appendChild(t);
    return box;
  }
  if (r === 'up') return el('p', 'daily-result ok', (s.said.size ? '○ 全部当たり。' : '○ 当たり。') + (s.outcome.line || ''));
  return el('p', 'daily-result ng', s.timedOut ? '時間切れ。明日もう一度' : '✕ 外した。明日もう一度');
}

/** 答えを見た後：まとめを先に、長い解説はたたんでおく（読むのは短く、思い出す方に時間を回す） */
function feedback(q) {
  if (q.summary.length) {
    const box = el('section', 'blk');
    box.appendChild(el('h3', '', 'まとめ'));
    lines(box, q.summary);
    out.appendChild(box);
  }
  if (q.explanation || q.deep || (Array.isArray(q.anatomy) && q.anatomy.length)) {
    const d = el('details', 'daily-more');
    d.appendChild(el('summary', '', '解説とつなげて覚える'));
    const inner = el('div', 'blk');
    if (q.explanation) rich(inner, q.explanation);
    anatomyInto(inner, q);
    if (q.deep) { inner.appendChild(el('h3', '', 'つなげて覚える')); rich(inner, q.deep); }
    d.appendChild(inner);
    out.appendChild(d);
  }
  footerInto(out, q);
}

function bar(q) {
  if (s.phase === 'recall') {
    const b = el('button', 'btn-start', '○× で確かめる');
    b.type = 'button';
    b.addEventListener('click', () => startCards(q));
    R.bar.appendChild(b);
  } else if (s.phase === 'cards') {
    const o = el('button', 'mark-btn o');
    o.type = 'button';
    o.setAttribute('aria-label', '○');
    o.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="13"/></svg>';
    o.addEventListener('click', () => say(true));
    const x = el('button', 'mark-btn x');
    x.type = 'button';
    x.setAttribute('aria-label', '×');
    x.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M9 9 L31 31 M31 9 L9 31"/></svg>';
    x.addEventListener('click', () => say(false));
    R.bar.append(o, x);
  } else if (s.phase === 'pick') {
    const b = el('button', 'btn-start', '答え合わせ');
    b.type = 'button';
    b.dataset.r = 'check';
    b.disabled = !s.picked.size;
    b.addEventListener('click', check);
    R.bar.appendChild(b);
  } else {
    const b = el('button', 'btn-start', '次へ');
    b.type = 'button';
    b.addEventListener('click', next);
    R.bar.appendChild(b);
  }
}

function finish() {
  const box = el('div', 'daily-finish');
  box.appendChild(el('h3', 'daily-finish-title', '今日の分はおしまい'));
  box.appendChild(el('p', 'strong', '段が上がった ' + totals.passed + '問・明日もう一度 ' + totals.failed + '問'));
  if (totals.graduated > 0) box.appendChild(el('p', 'strong yellow', '今日の卒業 ' + totals.graduated + '問（これまでに ' + graduatedCount(run.deck) + '問）'));
  box.appendChild(el('p', 'dim', '外した問題は明日、当たった問題は少し先にまた戻ってきます。'));
  if (run.overflow > 0) box.appendChild(el('p', 'dim', 'ほかに ' + run.overflow + '問、出番が来ている問題があります。明日の分に回しました。'));
  const last = el('div', 'daily-recall solid');
  last.appendChild(el('b', '', 'さいごに1つ'));
  last.appendChild(el('p', '', '今日いちばん覚えたことを、何も見ずに1つ思い出してみてください。書かなくて大丈夫です。'));
  box.appendChild(last);
  out.appendChild(box);
  const b = el('button', 'btn-start', 'ホームへ');
  b.type = 'button';
  b.addEventListener('click', () => nav.back());
  R.bar.appendChild(b);
}

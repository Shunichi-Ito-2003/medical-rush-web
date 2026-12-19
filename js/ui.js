// 1分と3分で共通の部品：判子・時計・カウントダウン・知らせ
import { GRADE } from './cards.js';

export function stampMarkup() {
  return `<div class="stamp" aria-hidden="true">
    <svg viewBox="0 0 260 260">
      <g class="s-ring" filter="url(#chalk)">
        <circle class="halo ring-halo" cx="130" cy="130" r="98" transform="rotate(-90 130 130)"/>
        <circle class="ring" cx="130" cy="130" r="98" transform="rotate(-90 130 130)"/>
      </g>
      <g class="s-cross" filter="url(#chalk)">
        <path class="halo" d="M48 48 L212 212 M212 48 L48 212"/>
        <path class="xl x1" d="M48 48 L212 212"/>
        <path class="xl x2" d="M212 48 L48 212"/>
      </g>
      <g class="kanji">
        <text class="k-halo" x="130" y="130" dy=".36em"></text>
        <text class="k-edge" x="130" y="130" dy=".36em"></text>
        <text class="k-fill" x="130" y="130" dy=".36em"></text>
      </g>
    </svg>
    <span class="pts num"></span>
    <span class="rv-ok">リベンジ成功</span>
  </div>`;
}

export function hudMarkup(startText) {
  return `<header class="hud">
      <div class="hud-time"><span class="hud-label">のこり</span><span class="num time" data-r="time">${startText}</span><span class="num hud-minus" data-r="minus" aria-hidden="true"></span></div>
      <div class="hud-score"><span class="num score" data-r="score">0</span><span class="hud-sub" data-r="sub"></span></div>
    </header>
    <div class="timebar" data-r="timebar" role="progressbar" aria-label="残り時間" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100"><b data-r="ghost"></b><i data-r="fill"></i></div>`;
}

/** data-r の付いた要素を集める */
export function refs(root) {
  const out = {};
  for (const e of root.querySelectorAll('[data-r]')) out[e.dataset.r] = e;
  return out;
}

export function showStamp(stampEl, grade, pts, revengeHit) {
  const word = GRADE[grade].label;
  for (const t of stampEl.querySelectorAll('text')) t.textContent = word;
  stampEl.querySelector('.pts').textContent = pts ? '+' + Math.round(pts).toLocaleString('ja-JP') : '';
  stampEl.className = 'stamp ' + grade + (revengeHit ? ' rv' : '');
  void stampEl.offsetWidth;
  stampEl.classList.add('go');
}

export function flashCard(cardEl, grade) {
  cardEl.classList.remove('deal', 'f-yu', 'f-ryo', 'f-ka', 'f-fuka');
  void cardEl.offsetWidth;
  cardEl.classList.add('f-' + grade);
}

export function setTicks(box, level) {
  if (box.children.length !== 10) {
    box.textContent = '';
    for (let i = 0; i < 10; i++) box.appendChild(document.createElement('i'));
  }
  for (let i = 0; i < 10; i++) box.children[i].className = i < level ? 'on' : '';
}

/** 外した時の「−10秒」：数字が赤く跳ねて、横に −10 が出て、帯の赤い所が縮む */
export function penaltyFx(r, from, to, seconds) {
  r.minus.textContent = '−' + seconds;
  r.minus.classList.remove('go');
  r.time.classList.remove('hit');
  void r.time.offsetWidth;
  r.minus.classList.add('go');
  r.time.classList.add('hit');
  const g = r.ghost;
  g.style.transition = 'none';
  g.style.opacity = '1';
  g.style.transform = 'scaleX(' + Math.max(0, from).toFixed(4) + ')';
  void g.offsetWidth;
  g.style.transition = 'transform .55s ease-in .15s, opacity .2s linear .75s';
  g.style.transform = 'scaleX(' + Math.max(0, to).toFixed(4) + ')';
  g.style.opacity = '0';
}

export function overlay(screen) {
  let o = screen.querySelector('.overlay');
  if (!o) {
    o = document.createElement('div');
    o.className = 'overlay';
    o.hidden = true;
    o.appendChild(document.createElement('span'));
    screen.appendChild(o);
  }
  return {
    show(text, word) {
      o.hidden = false;
      const old = o.firstChild;
      const n = old.cloneNode(false);
      n.textContent = text;
      n.className = word ? 'word' : '';
      o.replaceChild(n, old);
    },
    hide() { o.hidden = true; },
  };
}

let toastTimer = 0;
export function toast(text, ms = 3200) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

export function announce(text) {
  document.getElementById('live').textContent = text;
}

/** 回ごとの予約。回が替わったら（やめる・時間切れ）、前の回の予約は動かさない */
export class Later {
  constructor() { this.ids = []; this.gen = 0; }
  run(seconds, fn) {
    const gen = this.gen;
    const id = setTimeout(() => { if (gen === this.gen) fn(); }, seconds * 1000);
    this.ids.push(id);
    return id;
  }
  cancel() { this.gen++; this.ids.forEach(clearTimeout); this.ids = []; }
}

/** 遊んでいる回の結果の並び：外した問題を先に */
export function missesFirst(log) {
  return [...log.filter((x) => !x.hit), ...log.filter((x) => x.hit)];
}

export function gapText(old, up, first, score, fmt) {
  if (up) return old > 0 ? '更新！ 前は ' + fmt(old) : first;
  return old > score ? 'あと ' + fmt(old - score) + ' 点' : old > 0 ? '並びました' : '';
}

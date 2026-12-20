// 「くわしく」：下から出る紙に、解説（なぜそうなるか・まとめ・つなげて覚える・図）を出す。並びは iPhone 版と同じ。
import { bank, whysFor, department } from './bank.js';
import { rich, el } from './text.js';
import { renderFigures, imageURL, openGallery, MISSING, UNSUPPORTED } from './images.js';

const wrap = document.getElementById('sheet');
const body = document.getElementById('sheetBody');
const title = document.getElementById('sheetTitle');
let closeCb = null;

export function sheetOpen() { return !wrap.hidden; }

function open(heading, onClose) {
  title.textContent = heading;
  body.textContent = '';
  body.scrollTop = 0;
  wrap.hidden = false;
  closeCb = onClose || null;
  document.getElementById('sheetClose').focus({ preventScroll: true });
}

export function closeSheet() {
  if (wrap.hidden) return false;
  wrap.hidden = true;
  body.textContent = '';
  const cb = closeCb;
  closeCb = null;
  if (cb) cb();
  return true;
}

document.getElementById('sheetClose').addEventListener('click', () => {
  // 戻るボタン（Android）と同じ道を通す
  if (history.state && history.state.sheet) history.back(); else closeSheet();
});
wrap.addEventListener('click', (e) => { if (e.target === wrap) document.getElementById('sheetClose').click(); });

let target = body; // 書き込む先（ふだんは「くわしく」の紙。用語ページ・今日の復習からも使う）

function section(heading, fill) {
  const s = el('section', 'blk');
  s.appendChild(el('h3', '', heading));
  fill(s);
  target.appendChild(s);
  return s;
}

export function lines(box, list, small) {
  for (const line of list) rich(box, '・' + line, { className: small ? 'muted' : '' });
}

export function questionFigureNames(q) {
  if (Array.isArray(q.figures)) return q.figures;
  return q.image ? [q.image] : [];
}

export function anatomyInto(box, q) {
  const keep = target;
  target = box;
  try { anatomy(q); } finally { target = keep; }
}

function anatomy(q) {
  const list = Array.isArray(q.anatomy) ? q.anatomy.filter((a) => a && a.image) : [];
  if (!list.length) return;
  section('解剖の図', (s) => {
    const row = el('div', 'figs');
    row.style.setProperty('--fig-h', '180px');
    row.style.justifyContent = 'flex-start';
    s.appendChild(row);
    Promise.all(list.map((a) => imageURL(a.image))).then((urls) => {
      urls.forEach((u, i) => {
        if (u === MISSING || u === UNSUPPORTED) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.style.flexDirection = 'column';
        const img = document.createElement('img');
        img.src = u;
        img.alt = '解剖の図 ' + (list[i].caption || '');
        b.appendChild(img);
        if (list[i].caption) b.appendChild(el('small', 'muted', list[i].caption));
        b.addEventListener('click', () => openGallery(urls.filter((x) => x !== MISSING && x !== UNSUPPORTED), i));
        row.appendChild(b);
      });
    });
  });
}

function whySections(q) {
  for (const w of whysFor(q)) {
    section('なぜ？', (s) => {
      const box = el('div', 'why');
      box.appendChild(el('b', '', w.prompt || ''));
      if (w.core) rich(box, w.core);
      if (w.explanation) rich(box, w.explanation, { className: 'muted' });
      s.appendChild(box);
    });
  }
}

export function footerInto(box, q) {
  box.appendChild(el('p', 'foot', (q.source || '') + '　答え：' + (q.basis || '') + '　解説：AI作成'));
}

function footer(q) {
  target.appendChild(el('p', 'foot', (q.source || '') + '　答え：' + (q.basis || '') + '　解説：AI作成'));
}

function cardWhy(q, index) {
  let text = null;
  if (index >= 0) text = q.cardExtras && q.cardExtras[String(index)] && q.cardExtras[String(index)].why;
  else if (index > -1000) text = q.pairs && q.pairs.why;
  else text = (q.variants || []).find((v) => v.n === -index)?.why;
  return text || null;
}

function cardDeep(q, index) {
  let text = null;
  if (index >= 0) text = q.cardExtras && q.cardExtras[String(index)] && q.cardExtras[String(index)].deep;
  else if (index <= -1000) text = (q.variants || []).find((v) => v.n === -index)?.deep;
  return text || null;
}

/** 1分 ○× のカードの「くわしく」 */
export function showCardDetail(card, onClose) {
  const q = bank.byId.get(card.qid);
  open('くわしく', onClose);
  const top = el('div', 'cardblk');
  if (card.figures.length) {
    const f = el('div');
    top.appendChild(f);
    renderFigures(f, card.figures, { height: 220 });
  }
  top.appendChild(el('p', '', card.stem));
  top.appendChild(el('p', 'c-choice', card.choice));
  const ans = el('p', 'ans');
  ans.append('正解は', el('b', '', card.ans ? '○' : '×'));
  top.appendChild(ans);
  if (card.note) rich(top, card.note);
  target.appendChild(top);
  if (!q) return;
  const why = cardWhy(q, card.index);
  const deep = cardDeep(q, card.index);
  if (why) section('なぜそうなるか', (s) => rich(s, why));
  else if (q.explanation) section(card.index < 0 ? 'なぜそうなるか（もとの問題の解説）' : 'なぜそうなるか', (s) => rich(s, q.explanation));
  if (!why && q.summary.length) section('まとめ', (s) => lines(s, q.summary));
  const deepText = deep || q.deep;
  if (deepText) section('つなげて覚える', (s) => rich(s, deepText));
  anatomy(q);
  whySections(q);
  section('もとの問題', (s) => {
    s.appendChild(el('p', '', q.prompt));
    if (!card.figures.length) {
      const names = questionFigureNames(q);
      if (names.length) { const f = el('div'); s.appendChild(f); renderFigures(f, names, { height: 220 }); }
    }
    const ul = el('ul', 'opts');
    q.choices.forEach((text, i) => {
      const isAnswer = q.answers.includes(i);
      const li = el('li');
      li.appendChild(el('span', 'm' + (isAnswer ? ' ok' : ''), isAnswer ? '●' : '・'));
      li.appendChild(el('span', 't' + (isAnswer || i === card.index ? ' em' : '') + (i === card.index ? ' mine' : ''), text + (isAnswer ? '（この問題の答え）' : '')));
      if (q.notes[i]) { const n = el('div', 'nt'); rich(n, q.notes[i]); li.appendChild(n); }
      ul.appendChild(li);
    });
    s.appendChild(ul);
    if (why && q.explanation) { s.appendChild(el('b', 'muted', 'もとの問題の解説')); rich(s, q.explanation, { className: 'muted' }); }
    if (why && q.summary.length) { s.appendChild(el('b', 'muted', 'もとの問題のまとめ')); lines(s, q.summary, true); }
    if (deep && q.deep) { s.appendChild(el('b', 'muted', 'もとの問題のつなげて覚える')); rich(s, q.deep, { className: 'muted' }); }
  });
  footer(q);
}

/** 3分ラッシュの1問の「くわしく」。selection＝自分が選んだ番号 */
export function showQuestionDetail(q, selection, onClose) {
  open('くわしく', onClose);
  const top = el('div', 'blk');
  top.appendChild(el('p', 'ans', q.prompt));
  const names = questionFigureNames(q);
  if (names.length) { const f = el('div'); top.appendChild(f); renderFigures(f, names, { height: 220 }); }
  const ul = el('ul', 'opts');
  q.choices.forEach((text, i) => {
    const correct = q.answers.includes(i);
    const picked = selection.includes(i);
    const li = el('li');
    li.appendChild(el('span', 'm' + (correct ? ' ok' : picked ? ' ng' : ''), correct ? '○' : picked ? '✕' : '・'));
    li.appendChild(el('span', 't' + (correct || picked ? ' em' : ''), letter(i) + '. ' + text + (picked ? '（選んだ）' : '')));
    if (q.notes[i]) { const n = el('div', 'nt'); rich(n, q.notes[i]); li.appendChild(n); }
    ul.appendChild(li);
  });
  top.appendChild(ul);
  target.appendChild(top);
  if (q.explanation) section('なぜそうなるか', (s) => rich(s, q.explanation));
  if (q.summary.length) section('まとめ', (s) => lines(s, q.summary));
  if (q.deep) section('つなげて覚える', (s) => rich(s, q.deep));
  anatomy(q);
  whySections(q);
  footer(q);
}

export function letter(i) { return 'abcdefgh'[i] || String(i + 1); }

/** 問題1問を、答えつきで box に並べる（用語ページの「この用語が出てくる問題」から開いた時） */
export function questionInto(box, q) {
  const keep = target;
  target = box;
  try {
    const top = el('div', 'blk');
    top.appendChild(el('p', 'muted', department(q)));
    top.appendChild(el('p', 'ans', q.prompt));
    const names = questionFigureNames(q);
    if (names.length) { const f = el('div'); top.appendChild(f); renderFigures(f, names, { height: 220 }); }
    const ul = el('ul', 'opts');
    q.choices.forEach((text, i) => {
      const isAnswer = q.answers.includes(i);
      const li = el('li');
      li.appendChild(el('span', 'm' + (isAnswer ? ' ok' : ''), isAnswer ? '●' : '・'));
      li.appendChild(el('span', 't' + (isAnswer ? ' em' : ''), text + (isAnswer ? '（この問題の答え）' : '')));
      ul.appendChild(li);
    });
    top.appendChild(ul);
    target.appendChild(top);
    if (q.explanation) section('なぜそうなるか', (s) => rich(s, q.explanation));
    anatomy(q);
    if (q.summary.length) section('まとめ', (s) => lines(s, q.summary));
    if (q.deep) section('つなげて覚える', (s) => rich(s, q.deep));
    footer(q);
  } finally { target = keep; }
}

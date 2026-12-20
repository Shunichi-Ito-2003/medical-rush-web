// 用語ページ（iPhone 版 Terms.swift と同じ中身・同じ決まり）。データは terms/Terms.json（App Store 版に入っている物の写し）。
// 解説の文の中の言葉に、その場でリンクを付ける（問題ファイルには書き込まない＝解説→用語の一方通行）。
import { bank, department } from './bank.js';
import { el, rich, setLinker } from './text.js';
import { openGallery } from './images.js';
import { questionInto } from './detail.js';
import { toast } from './ui.js';

let book = null;
let loading = null;

/** 用語データを読む（はじめて要る時に1回だけ） */
export function loadTerms() {
  if (book) return Promise.resolve(book);
  if (!loading) {
    loading = fetch('terms/Terms.json')
      .then((r) => { if (!r.ok) throw new Error('terms ' + r.status); return r.json(); })
      .then((d) => {
        const terms = Array.isArray(d.terms) ? d.terms : [];
        const links = (Array.isArray(d.links) ? d.links : []).filter((x) => Array.isArray(x) && x.length === 2).map(([w, id]) => ({ w, id }));
        const byFirst = new Map();
        for (const l of links) {
          if (!l.w) continue;
          if (!byFirst.has(l.w[0])) byFirst.set(l.w[0], []);
          byFirst.get(l.w[0]).push(l);
        }
        book = { terms, byId: new Map(terms.map((t) => [t.id, t])), links, byFirst };
        setLinker((parent, text) => linkInto(parent, text));
        return book;
      })
      .catch((err) => { console.warn(err); loading = null; return null; });
  }
  return loading;
}

export function termCount() { return book ? book.terms.length : 0; }

// ── 解説の文にリンクを付ける ──
const NEGATING = new Set(['非', '副', '偽', '傍', '亜']);
const ASCII_WORD = /[A-Za-z0-9]/;

function match(text, i) {
  // 「非ホジキンリンパ腫」「副甲状腺」のように、前の1字で別の物になる所には付けない
  if (i > 0 && NEGATING.has(text[i - 1])) return null;
  const list = book.byFirst.get(text[i]);
  if (!list) return null;
  for (const l of list) {
    if (!text.startsWith(l.w, i)) continue;
    // 英字の言葉は、前後が英数字でない時だけ（「PPIs」などの途中で切らない）
    if (ASCII_WORD.test(l.w[0]) && i > 0 && ASCII_WORD.test(text[i - 1])) continue;
    const end = i + l.w.length;
    if (ASCII_WORD.test(l.w[l.w.length - 1]) && end < text.length && ASCII_WORD.test(text[end])) continue;
    return l;
  }
  return null;
}

/** 文の中の用語にリンクを付けて parent に足す。長い言葉が先。except＝今開いているページ自身（リンクにしない） */
export function linkInto(parent, text, except = null) {
  if (!book) { parent.appendChild(document.createTextNode(text)); return; }
  let plain = '';
  let i = 0;
  const flush = () => { if (plain) { parent.appendChild(document.createTextNode(plain)); plain = ''; } };
  while (i < text.length) {
    const hit = match(text, i);
    if (hit) {
      // id が空＝止めの言葉。中の短い言葉にも付けずに読み飛ばす
      if (!hit.id || hit.id === except) plain += hit.w;
      else {
        flush();
        parent.appendChild(termLink(hit.w, hit.id, hit.w));
      }
      i += hit.w.length;
    } else {
      plain += text[i];
      i++;
    }
  }
  flush();
}

function termLink(label, id, word) {
  const a = el('a', 'term', label);
  a.href = '#term-' + id;
  a.dataset.term = id;
  if (word) a.dataset.q = word;
  return a;
}

// どこで押されても、用語ページを開く
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a.term');
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  openTerm(a.dataset.term, a.dataset.q || null);
});

// ── 用語ページの画面（下から出る紙の上に重ねる。ページを重ねて進み、戻るで1つずつ戻る） ──
const wrap = document.getElementById('termView');
const body = document.getElementById('termBody');
const title = document.getElementById('termTitle');
const backBtn = document.getElementById('termBack');
const pages = [];

export function termOpen() { return !wrap.hidden; }
export function termDepth() { return pages.length; }

function push(page) {
  if (pages.length) pages[pages.length - 1].scroll = body.scrollTop;
  pages.push(page);
  wrap.hidden = false;
  history.pushState({ ...(history.state || {}), term: pages.length }, '');
  render();
}

/** 用語ページを開く（word＝押した言葉。題名と違えば、その言葉の所まで送って色を付ける） */
export async function openTerm(id, word = null) {
  if (!book) await loadTerms();
  push({ kind: 'term', id, word });
}

/** ホームから：用語の一覧と検索 */
export async function openTermList() {
  if (!book) await loadTerms();
  if (!book) { toast('用語ページを読み込めませんでした。電波のある所でもう一度開いてください。', 4500); return; }
  push({ kind: 'list', query: '' });
}

/** 戻る（履歴）に合わせて、開いているページの数をそろえる。何か変えたら true */
export function syncTerms(depth) {
  if (pages.length <= depth) return false;
  pages.length = depth;
  if (!depth) { wrap.hidden = true; body.textContent = ''; return true; }
  render(pages[pages.length - 1].scroll || 0);
  return true;
}

backBtn.addEventListener('click', () => history.back());
document.getElementById('termClose').addEventListener('click', () => history.go(-pages.length));

function render(scroll = 0) {
  const page = pages[pages.length - 1];
  body.textContent = '';
  backBtn.hidden = pages.length < 2;
  if (page.kind === 'list') renderList(page);
  else if (page.kind === 'q') renderQuestion(page);
  else renderTerm(page);
  body.scrollTop = scroll;
}

// ── 一覧と検索 ──
const compact = (s) => String(s).replace(/\s+/g, '').toLowerCase();

function renderList(page) {
  title.textContent = '用語ページ（' + book.terms.length.toLocaleString('ja-JP') + '語）';
  const box = el('div', 'term-search');
  const input = el('input');
  input.type = 'search';
  input.placeholder = '病名・略語・別名で検索';
  input.value = page.query || '';
  input.setAttribute('aria-label', '用語を検索');
  box.appendChild(input);
  body.appendChild(box);
  const out = el('div', 'term-list');
  body.appendChild(out);
  const draw = () => {
    page.query = input.value;
    out.textContent = '';
    const q = compact(input.value);
    if (!q) {
      out.appendChild(el('p', 'muted', '解説の中の下線の言葉を押すと、その用語のページが開きます。ページの中の言葉から、さらに次の用語へたどれます。中身は AI の下書きで、まだ確かめていません。'));
      const fields = [];
      for (const t of book.terms) if (!fields.includes(t.field)) fields.push(t.field);
      for (const f of fields) {
        out.appendChild(el('h3', '', f));
        const ul = el('ul', 'term-rows');
        for (const t of book.terms.filter((x) => x.field === f).sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0))) {
          ul.appendChild(row(t.title, null, () => push({ kind: 'term', id: t.id, word: null })));
        }
        out.appendChild(ul);
      }
      return;
    }
    const hits = [];
    for (const t of book.terms) {
      const ct = compact(t.title);
      if (ct.startsWith(q)) hits.push({ t, alias: null, rank: 0 });
      else if (ct.includes(q)) hits.push({ t, alias: null, rank: 1 });
      else {
        const alias = (t.aliases || []).find((a) => compact(a).includes(q));
        if (alias) hits.push({ t, alias, rank: 2 });
        else if (compact(t.field).includes(q)) hits.push({ t, alias: null, rank: 3 });
      }
    }
    hits.sort((a, b) => (a.rank - b.rank) || (a.t.title < b.t.title ? -1 : a.t.title > b.t.title ? 1 : 0));
    out.appendChild(el('h3', '', '検索結果（' + hits.length + '語）'));
    if (!hits.length) { out.appendChild(el('p', 'muted', '一致する用語が見つかりません。')); return; }
    const ul = el('ul', 'term-rows');
    for (const h of hits.slice(0, 300)) {
      ul.appendChild(row(h.t.title, h.alias ? h.t.field + ' ・ 別名: ' + h.alias : h.t.field, () => push({ kind: 'term', id: h.t.id, word: h.alias })));
    }
    out.appendChild(ul);
  };
  let timer = 0;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 120); });
  draw();
}

function row(main, sub, onClick) {
  const li = el('li');
  const b = el('button', 'term-row');
  b.type = 'button';
  b.appendChild(el('span', '', main));
  if (sub) b.appendChild(el('small', '', sub));
  b.addEventListener('click', onClick);
  li.appendChild(b);
  return li;
}

// ── 用語のページ ──
const statusLabel = (s) => (s === 'AI下書き' ? 'AI作成・未確認' : s);
const MD = /\*\*(.+?)\*\*|\[([^\]]+)\]\(mrterm:\/\/([^)?\s]+)(?:\?[^)]*)?\)/g;

/** 用語ページの文：「**太字**」と「[言葉](mrterm://ID)」が書いてある */
function md(parent, text, mark) {
  let last = 0;
  const plain = (s) => { if (s) appendMarked(parent, s, mark); };
  // matchAll は正規表現を写して使うので、太字の中で md() を呼び直しても位置がずれない
  for (const m of String(text).matchAll(MD)) {
    plain(text.slice(last, m.index));
    if (m[1] != null) {
      const b = el('b');
      md(b, m[1], mark);
      parent.appendChild(b);
    } else {
      const a = termLink('', m[3], m[2]);
      appendMarked(a, m[2], mark);
      parent.appendChild(a);
    }
    last = m.index + m[0].length;
  }
  plain(text.slice(last));
}

function markRegex(word) {
  const chars = [...String(word).replace(/\s+/g, '')];
  if (!chars.length) return null;
  return new RegExp(chars.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'gi');
}

function appendMarked(parent, text, mark) {
  if (!mark) { parent.appendChild(document.createTextNode(text)); return; }
  mark.lastIndex = 0;
  let last = 0;
  let m;
  while ((m = mark.exec(text))) {
    if (!m[0]) { mark.lastIndex++; continue; }
    if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    parent.appendChild(el('mark', '', m[0]));
    last = m.index + m[0].length;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}

function plainForCopy(t) {
  const clean = (s) => String(s).replace(/\*\*/g, '').replace(/\[([^\]]+)\]\(mrterm:\/\/[^)]+\)/g, '$1');
  const head = [t.title];
  if (t.aliases && t.aliases.length) head.push(t.aliases.join('・'));
  head.push(t.field + '　' + statusLabel(t.status) + '　確かめた日 ' + t.checked);
  const out = [head.join('\n')];
  for (const s of t.sections) {
    const texts = s.blocks.map((b) => (b.text ? clean(b.text) : '')).filter(Boolean);
    if (texts.length) out.push('【' + s.heading + '】\n' + texts.join('\n'));
  }
  return out.join('\n\n');
}

function whyKeys(t, word = null) {
  const keys = new Set();
  const re = word ? markRegex(word) : null;
  for (const s of t.sections) for (const b of s.blocks) for (const it of b.items || []) {
    if (!it.more || !it.more.length) continue;
    if (re && !it.more.some((x) => { re.lastIndex = 0; return re.test(x.replace(/\*\*/g, '')); })) continue;
    keys.add(it.text);
  }
  return keys;
}

function renderTerm(page) {
  const t = book.byId.get(page.id);
  if (!t) {
    title.textContent = '用語';
    body.appendChild(el('p', '', 'この用語のページは、この版には入っていません。'));
    return;
  }
  title.textContent = t.title;
  const word = page.word && compact(page.word) !== compact(t.title) ? page.word.trim() : null;
  const mark = word ? markRegex(word) : null;
  if (!page.open) page.open = word ? whyKeys(t, word) : new Set();

  const head = el('div', 'term-head');
  head.appendChild(el('h2', '', t.title));
  if (t.aliases && t.aliases.length) head.appendChild(el('p', 'muted', t.aliases.join('・')));
  head.appendChild(el('p', 'muted small', t.field + '　' + statusLabel(t.status) + '　確かめた日 ' + t.checked));
  const tools = el('div', 'term-tools');
  const copy = el('button', 'pill', 'コピー');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(plainForCopy(t)); toast('このページの文をコピーしました'); } catch { toast('コピーできませんでした'); }
  });
  tools.appendChild(copy);
  const keys = whyKeys(t);
  let allBtn = null;
  if (keys.size) {
    allBtn = el('button', 'pill');
    allBtn.type = 'button';
    const label = () => { allBtn.textContent = [...keys].every((k) => page.open.has(k)) ? 'なぜを全部閉じる' : 'なぜを全部開く'; };
    label();
    allBtn.addEventListener('click', () => {
      const all = [...keys].every((k) => page.open.has(k));
      page.open = all ? new Set() : new Set(keys);
      for (const r of body.querySelectorAll('.why-row')) setRow(r, page.open.has(r.dataset.key));
      label();
    });
    allBtn.refresh = label;
    tools.appendChild(allBtn);
  }
  head.appendChild(tools);
  body.appendChild(head);
  if (word) body.appendChild(el('p', 'term-redirect', '「' + word + '」はこのページにまとめています'));

  let target = null;
  t.sections.forEach((s) => {
    const sec = el('section', 'blk term-sec');
    sec.appendChild(el('h3', '', s.heading));
    for (const b of s.blocks) {
      if (b.image) {
        const btn = el('button', 'term-fig');
        btn.type = 'button';
        btn.setAttribute('aria-label', '図（押すと大きく見られます）');
        const img = el('img');
        img.src = 'terms/' + b.image;
        img.alt = '';
        img.loading = 'lazy';
        btn.appendChild(img);
        btn.addEventListener('click', () => openGallery([img.src], 0));
        sec.appendChild(btn);
      } else if (b.items) {
        sec.appendChild(whyList(b.items, page, mark, allBtn));
      } else if (b.text) {
        rich(sec, b.text, { inline: (p, x) => md(p, x, mark) });
      }
      if (!target && word && b.text) { mark.lastIndex = 0; if (mark.test(b.text.replace(/\*\*/g, ''))) target = sec; }
    }
    body.appendChild(sec);
  });
  body.appendChild(mentions(t, page));
  if (target && !page.scrolled) {
    page.scrolled = true;
    setTimeout(() => { body.scrollTop = Math.max(0, target.offsetTop - 8); }, 60);
  }
}

function setRow(rowEl, open) {
  rowEl.classList.toggle('open', open);
  rowEl.querySelector('.why-toggle').setAttribute('aria-expanded', String(open));
  rowEl.querySelector('.why-toggle').setAttribute('aria-label', open ? 'なぜを閉じる' : 'なぜを開く');
}

function whyList(items, page, mark, allBtn) {
  const box = el('div', 'why-list');
  for (const it of items) {
    if (!it.more || !it.more.length) { rich(box, it.text, { inline: (p, x) => md(p, x, mark) }); continue; }
    const r = el('div', 'why-row');
    r.dataset.key = it.text;
    const line = el('div', 'why-line');
    const txt = el('div', 'why-text');
    rich(txt, it.text, { inline: (p, x) => md(p, x, mark) });
    const tg = el('button', 'why-toggle', '›');
    tg.type = 'button';
    line.append(txt, tg);
    const more = el('div', 'why-more');
    for (const m of it.more) {
      const p = el('p');
      const colon = m.indexOf('：');
      if (colon > 0 && (m.startsWith('なぜ') || m.startsWith('つながり'))) {
        p.appendChild(el('b', 'why-label', m.slice(0, colon + 1)));
        md(p, m.slice(colon + 1), mark);
      } else md(p, m, mark);
      more.appendChild(p);
    }
    r.append(line, more);
    const toggle = () => {
      const open = !page.open.has(it.text);
      if (open) page.open.add(it.text); else page.open.delete(it.text);
      setRow(r, open);
      if (allBtn && allBtn.refresh) allBtn.refresh();
    };
    tg.addEventListener('click', toggle);
    txt.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      if (String(getSelection && getSelection()).length) return; // 範囲を選んでいる時は開け閉めしない
      toggle();
    });
    setRow(r, page.open.has(it.text));
    box.appendChild(r);
  }
  return box;
}

/** その用語が出てくる問題（今入っている問題の、解説・まとめ・つなげて覚えるから逆引き） */
function mentions(t, page) {
  const sec = el('section', 'blk term-sec');
  sec.appendChild(el('h3', '', 'この用語が出てくる問題'));
  const words = new Set([t.title, ...(t.aliases || [])].filter((w) => !w.includes('（')));
  for (const l of book.links) if (l.id === t.id) words.add(l.w);
  const list = bank.questions.filter((q) => {
    const text = [q.explanation || '', q.deep || '', ...(q.summary || [])].join('\n');
    for (const w of words) if (text.includes(w)) return true;
    return false;
  });
  if (!list.length) { sec.appendChild(el('p', 'muted', '今入っている問題の解説には出てきません。')); return sec; }
  sec.appendChild(el('p', 'muted', '今入っている問題の解説から探しました（' + list.length + '問）。'));
  const ul = el('ul', 'term-rows');
  const draw = (all) => {
    ul.textContent = '';
    for (const q of all ? list : list.slice(0, 10)) {
      const li = el('li');
      const b = el('button', 'term-row q');
      b.type = 'button';
      b.appendChild(el('small', '', department(q)));
      b.appendChild(el('span', 'clamp2', q.prompt));
      b.addEventListener('click', () => push({ kind: 'q', qid: q.id }));
      li.appendChild(b);
      ul.appendChild(li);
    }
  };
  draw(page.showAll);
  sec.appendChild(ul);
  if (list.length > 10 && !page.showAll) {
    const more = el('button', 'btn-link', '残りの' + (list.length - 10) + '問も見る');
    more.type = 'button';
    more.addEventListener('click', () => { page.showAll = true; draw(true); more.remove(); });
    sec.appendChild(more);
  }
  return sec;
}

function renderQuestion(page) {
  title.textContent = '問題';
  const q = bank.byId.get(page.qid);
  if (!q) { body.appendChild(el('p', '', 'この問題は、今入っている問題ファイルにはありません。')); return; }
  questionInto(body, q);
}

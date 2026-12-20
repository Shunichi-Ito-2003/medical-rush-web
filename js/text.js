// 解説の文を画面に出す。「**」は外し、表（| で始まる行が2行以上）は表にする（iPhone 版 RichPart と同じ決まり）。
// 用語ページの言葉には、terms.js が差し込む linker でリンクを付ける（解説→用語の一方通行）。

let linker = null;
/** 用語ページの言葉にリンクを付ける関数を差し込む（用語データを読み終えた時） */
export function setLinker(fn) { linker = fn; }

let custom = null; // rich() に inline を渡された時だけ使う（用語ページの文：太字とリンクがもう書いてある）

function inline(parent, text) {
  if (custom) { custom(parent, text); return; }
  if (linker) { linker(parent, text); return; }
  parent.appendChild(document.createTextNode(text));
}

function isRow(line) {
  const t = line.trim();
  return t.startsWith('|') && t.indexOf('|', 1) > 0;
}

function cells(line) {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((c) => c.trim());
}

function isSeparator(line) {
  return cells(line).every((c) => /^:?-{2,}:?$/.test(c));
}

/** text を box の中に、段落と表で並べる。inline を渡すと、文の中はその関数で描く（「**」も外さない） */
export function rich(box, text, { className = '', inline: fn = null } = {}) {
  const keep = custom;
  custom = fn;
  try { richBody(box, text, className, !!fn); } finally { custom = keep; }
}

function richBody(box, text, className, keepBold) {
  const raw = String(text || '');
  const lines = (keepBold ? raw : raw.replace(/\*\*/g, '')).split('\n');
  let i = 0;
  let para = [];
  const flush = () => {
    const joined = para.join('\n').trim();
    para = [];
    if (!joined) return;
    const p = document.createElement('p');
    p.style.whiteSpace = 'pre-line';
    if (className) p.className = className;
    inline(p, joined);
    box.appendChild(p);
  };
  while (i < lines.length) {
    if (isRow(lines[i])) {
      let j = i;
      while (j < lines.length && isRow(lines[j])) j++;
      if (j - i >= 2) {
        flush();
        const rows = lines.slice(i, j);
        const table = document.createElement('table');
        let start = 0;
        if (rows.length >= 2 && isSeparator(rows[1])) {
          const tr = document.createElement('tr');
          for (const c of cells(rows[0])) { const th = document.createElement('th'); inline(th, c); tr.appendChild(th); }
          const thead = document.createElement('thead');
          thead.appendChild(tr);
          table.appendChild(thead);
          start = 2;
        }
        const tbody = document.createElement('tbody');
        for (const r of rows.slice(start)) {
          if (isSeparator(r)) continue;
          const tr = document.createElement('tr');
          for (const c of cells(r)) { const td = document.createElement('td'); inline(td, c); tr.appendChild(td); }
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        box.appendChild(table);
        i = j;
        continue;
      }
    }
    para.push(lines[i]);
    i++;
  }
  flush();
}

export function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

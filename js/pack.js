// 問題ファイル（JSON）の読み込み。ファイルはこの端末の中だけで読み、どこにも送らない。
// 総合試験の問題ファイルは 180MB 近く（ほとんどが画像）あるので、一度に JSON.parse せず、少しずつ読みながら
// 「questions・why・note」はそのまま、「images」は1枚ずつ取り出して IndexedDB にしまう（スマホでもメモリが足りるように）。
import * as db from './db.js';

const CHUNK = 4 * 1024 * 1024;

function isWs(c) { return c === 32 || c === 10 || c === 13 || c === 9; }
function skipWs(s, i) { while (i < s.length && isWs(s.charCodeAt(i))) i++; return i; }
function skipWsComma(s, i) { while (i < s.length && (isWs(s.charCodeAt(i)) || s.charCodeAt(i) === 44)) i++; return i; }
function bad() { return new Error('shape'); }

/** 一番上がオブジェクト（または問題の配列）の JSON を、少しずつ読む */
class Scanner {
  constructor(onValue, onImage) {
    this.onValue = onValue;
    this.onImage = onImage;
    this.state = 'start';
    this.next = '';
    this.key = '';
    this.sbuf = '';
    this.sesc = false;
    this.parts = [];
    this.depth = 0;
    this.inStr = false;
    this.esc = false;
    this.rawKind = '';
    this.imgName = '';
    this.imgParts = [];
    this.imgHasEsc = false;
    this.topArray = false;
  }

  get finished() { return this.state === 'done'; }

  /** 短い文字列（名前）を読む。終わりの " の次の位置を返す。途中で切れたら -1 */
  readStr(s, i) {
    let j = i;
    while (j < s.length) {
      const c = s.charCodeAt(j);
      if (this.sesc) this.sesc = false;
      else if (c === 92) this.sesc = true;
      else if (c === 34) { this.sbuf += s.slice(i, j); return j + 1; }
      j++;
    }
    this.sbuf += s.slice(i);
    return -1;
  }

  /** 値をそのままの文字で集める。終わった次の位置を返す。途中で切れたら -1 */
  readRaw(s, i) {
    const start = i;
    let j = i;
    if (this.rawKind === 'prim') {
      while (j < s.length) {
        const c = s.charCodeAt(j);
        if (c === 44 || c === 125 || c === 93 || isWs(c)) { this.parts.push(s.slice(start, j)); return j; }
        j++;
      }
      this.parts.push(s.slice(start));
      return -1;
    }
    while (j < s.length) {
      const c = s.charCodeAt(j);
      if (this.inStr) {
        if (this.esc) this.esc = false;
        else if (c === 92) this.esc = true;
        else if (c === 34) {
          this.inStr = false;
          if (this.depth === 0) { j++; this.parts.push(s.slice(start, j)); return j; }
        }
      } else if (c === 34) this.inStr = true;
      else if (c === 123 || c === 91) this.depth++;
      else if (c === 125 || c === 93) {
        this.depth--;
        if (this.depth === 0) { j++; this.parts.push(s.slice(start, j)); return j; }
      }
      j++;
    }
    this.parts.push(s.slice(start));
    return -1;
  }

  /** 画像の中身（長い base64 の文字列）を読む。ふつうは \ を含まないので、" を探して一気に進む */
  readImgStr(s, i) {
    let j = i;
    for (;;) {
      if (this.sesc) {
        if (j >= s.length) return -1;
        this.imgParts.push(s[j]);
        j++;
        this.sesc = false;
        continue;
      }
      const q = s.indexOf('"', j);
      const end = q < 0 ? s.length : q;
      const seg = s.slice(j, end);
      const b = seg.indexOf('\\');
      if (b >= 0) {
        this.imgHasEsc = true;
        this.imgParts.push(seg.slice(0, b + 1));
        j += b + 1;
        this.sesc = true;
        continue;
      }
      this.imgParts.push(seg);
      if (q < 0) return -1;
      return q + 1;
    }
  }

  feed(s) {
    let i = 0;
    const n = s.length;
    while (i < n) {
      switch (this.state) {
        case 'start':
          i = skipWs(s, i);
          if (i >= n) return;
          if (s[i] === '[') { this.topArray = true; this.key = 'questions'; this.state = 'value'; break; }
          if (s[i] !== '{') throw bad();
          i++;
          this.state = 'key';
          break;
        case 'key':
          i = skipWsComma(s, i);
          if (i >= n) return;
          if (s[i] === '}') { this.state = 'done'; return; }
          if (s[i] !== '"') throw bad();
          i++;
          this.sbuf = ''; this.sesc = false;
          this.state = 'keyStr';
          break;
        case 'keyStr': {
          const r = this.readStr(s, i);
          if (r < 0) return;
          i = r;
          this.key = JSON.parse('"' + this.sbuf + '"');
          this.state = 'colon'; this.next = 'value';
          break;
        }
        case 'colon':
          i = skipWs(s, i);
          if (i >= n) return;
          if (s[i] !== ':') throw bad();
          i++;
          this.state = this.next;
          break;
        case 'value': {
          i = skipWs(s, i);
          if (i >= n) return;
          const c = s[i];
          if (this.key === 'images' && c === '{') { i++; this.state = 'imgKey'; break; }
          this.parts = []; this.depth = 0; this.inStr = false; this.esc = false;
          this.rawKind = c === '{' || c === '[' || c === '"' ? 'nest' : 'prim';
          this.state = 'raw';
          break;
        }
        case 'raw': {
          const r = this.readRaw(s, i);
          if (r < 0) return;
          i = r;
          const text = this.parts.join('');
          this.parts = [];
          this.onValue(this.key, text);
          this.state = this.topArray ? 'done' : 'key';
          if (this.topArray) return;
          break;
        }
        case 'imgKey':
          i = skipWsComma(s, i);
          if (i >= n) return;
          if (s[i] === '}') { i++; this.state = 'key'; break; }
          if (s[i] !== '"') throw bad();
          i++;
          this.sbuf = ''; this.sesc = false;
          this.state = 'imgKeyStr';
          break;
        case 'imgKeyStr': {
          const r = this.readStr(s, i);
          if (r < 0) return;
          i = r;
          this.imgName = JSON.parse('"' + this.sbuf + '"');
          this.state = 'colon'; this.next = 'imgValue';
          break;
        }
        case 'imgValue': {
          i = skipWs(s, i);
          if (i >= n) return;
          const c = s[i];
          if (c === '"') { i++; this.imgParts = []; this.imgHasEsc = false; this.sesc = false; this.state = 'imgStr'; break; }
          this.parts = []; this.depth = 0; this.inStr = false; this.esc = false;
          this.rawKind = c === '{' || c === '[' ? 'nest' : 'prim';
          this.state = 'imgRaw';
          break;
        }
        case 'imgRaw': {
          const r = this.readRaw(s, i);
          if (r < 0) return;
          i = r;
          this.parts = [];
          this.state = 'imgKey';
          break;
        }
        case 'imgStr': {
          const r = this.readImgStr(s, i);
          if (r < 0) return;
          i = r;
          let value = this.imgParts.join('');
          this.imgParts = [];
          if (this.imgHasEsc) value = JSON.parse('"' + value + '"');
          this.onImage(this.imgName, value);
          this.state = 'imgKey';
          break;
        }
        default:
          return;
      }
    }
  }
}

function base64Bytes(text) {
  let b64 = text;
  if (b64.startsWith('data:')) b64 = b64.slice(b64.indexOf(',') + 1);
  b64 = b64.replace(/\s+/g, '');
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 画像の種類を、中身の頭から見分ける（名前の拡張子より確か） */
export function sniffType(bytes, name = '') {
  const at = (i) => bytes[i] || 0;
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png';
  if (at(0) === 0xff && at(1) === 0xd8) return 'image/jpeg';
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46) return 'image/gif';
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57) return 'image/webp';
  if (String.fromCharCode(at(4), at(5), at(6), at(7)) === 'ftyp') {
    const brand = String.fromCharCode(at(8), at(9), at(10), at(11));
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    return 'image/heic';
  }
  if (/\.svg$/i.test(name)) return 'image/svg+xml';
  if (/\.hei[cf]$/i.test(name)) return 'image/heic';
  return 'application/octet-stream';
}

function cleanQuestions(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const q of list) {
    if (!q || typeof q !== 'object') continue;
    if (q.id == null || typeof q.prompt !== 'string' || !Array.isArray(q.choices) || !Array.isArray(q.answers)) continue;
    q.id = String(q.id);
    q.choices = q.choices.map((c) => String(c));
    q.answers = q.answers.map(Number).filter((a) => Number.isInteger(a) && a >= 0 && a < q.choices.length);
    if (!Array.isArray(q.notes)) q.notes = [];
    if (!Array.isArray(q.summary)) q.summary = [];
    if (typeof q.subject !== 'string') q.subject = '';
    out.push(q);
  }
  return out;
}

/**
 * 選んだファイル（1つでも、問題と画像の2つでも）を読む。
 * onProgress(割合0〜1, 画像の枚数)。終わったら { pack, images, hadQuestions } を返す
 */
export async function importFiles(files, onProgress = () => {}) {
  const total = files.reduce((a, f) => a + f.size, 0) || 1;
  let readBytes = 0;
  let images = 0;
  let cleared = false;
  let pack = null;
  for (const file of files) {
    const got = { questions: null, why: null, note: null };
    const pending = [];
    const scanner = new Scanner(
      (key, text) => {
        if (key === 'questions' || key === 'why' || key === 'note') got[key] = JSON.parse(text);
      },
      (name, text) => {
        if (typeof text !== 'string' || !text) return;
        const bytes = base64Bytes(text);
        pending.push([name, new Blob([bytes], { type: sniffType(bytes, name) })]);
      },
    );
    const decoder = new TextDecoder('utf-8');
    const flush = async () => {
      if (!pending.length) return;
      if (!cleared) {
        // 新しい画像が来たら、前の画像と、直した画像の控えは入れ替える
        await db.clear('images');
        await db.clear('decoded');
        cleared = true;
      }
      const batch = pending.splice(0);
      await db.putMany('images', batch);
      images += batch.length;
    };
    for (let pos = 0; pos < file.size; pos += CHUNK) {
      const buf = await file.slice(pos, pos + CHUNK).arrayBuffer();
      scanner.feed(decoder.decode(buf, { stream: true }));
      await flush();
      readBytes += buf.byteLength;
      onProgress(readBytes / total, images);
    }
    scanner.feed(decoder.decode());
    await flush();
    if (!scanner.finished) throw new Error('truncated');
    if (got.questions) {
      const questions = cleanQuestions(got.questions);
      if (!questions.length) throw new Error('empty');
      pack = {
        questions,
        why: Array.isArray(got.why) ? got.why : [],
        note: typeof got.note === 'string' ? got.note : '',
        fileName: file.name,
        importedAt: Date.now(),
      };
    }
  }
  if (pack) await db.put('kv', 'pack', pack);
  return { pack, images, hadQuestions: !!pack };
}

export async function loadImported() {
  try { return (await db.get('kv', 'pack')) || null; } catch { return null; }
}

export async function loadSample() {
  const res = await fetch('data/sample.json');
  const data = await res.json();
  return { questions: cleanQuestions(data.questions), why: data.why || [], note: data.note || '', fileName: '', importedAt: 0 };
}

export async function removeImported() {
  await db.del('kv', 'pack');
  await db.clear('images');
  await db.clear('decoded');
}

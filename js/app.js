// 医学ラッシュ Web版の入口：ホーム・画面の切り替え（Android の戻るボタンにも合わせる）・問題ファイルの読み込み・記録の書き出し。
import { bank, setBank, effectiveChoice, bestCaption, fmt, imagesAvailable } from './bank.js';
import { importFiles, loadImported, loadSample, removeImported } from './pack.js';
import { exportRecords, importRecords } from './store.js';
import { audioInit } from './sound.js';
import * as db from './db.js';
import { forget as forgetImages, closeGallery, prepareAll, needsConversion } from './images.js';
import { closeSheet, sheetOpen } from './detail.js';
import { initMaru, refreshTitle as refreshMaru, bestFor as maruBest, quit as quitMaru, playing as maruPlaying } from './maru.js';
import { initRush, refreshTitle as refreshRush, homeInfo as rushInfo, quit as quitRush, playing as rushPlaying } from './rush.js';
import { initReview, openReview, stopReview, status as reviewStatus } from './review.js';
import { loadTerms, openTermList, termCount, syncTerms } from './terms.js';
import { el } from './text.js';
import { toast } from './ui.js';

const screens = {
  home: document.getElementById('scrHome'),
  mbTitle: document.getElementById('scrMbTitle'),
  mbGame: document.getElementById('scrMbGame'),
  mbResult: document.getElementById('scrMbResult'),
  rushTitle: document.getElementById('scrRushTitle'),
  rushGame: document.getElementById('scrRushGame'),
  rushResult: document.getElementById('scrRushResult'),
  review: document.getElementById('scrReview'),
};
let current = 'home';

function display(name) {
  if (current === 'review' && name !== 'review') stopReview();
  current = name;
  for (const [k, s] of Object.entries(screens)) s.hidden = k !== name;
  if (name === 'home') renderHome();
  if (name === 'mbTitle') refreshMaru();
  if (name === 'rushTitle') refreshRush();
  const s = screens[name];
  if (s && (name.endsWith('Title') || name === 'home')) s.scrollTop = 0;
}

/** 画面の移り変わりは、ブラウザの履歴に積む（Android の戻るボタンで、1つ前の画面へ） */
const nav = {
  show(name, { replace = false } = {}) {
    const state = { screen: name };
    // 成績表から「もう1回」の時は、成績表の所に積み直す（戻るで成績表に戻らないように）
    if (current.endsWith('Result') && name.endsWith('Game')) replace = true;
    if (replace) history.replaceState(state, '');
    else if (current !== name) history.pushState(state, '');
    display(name);
  },
  back() { history.back(); },
  openSheet(fill) {
    history.pushState({ screen: current, sheet: true }, '');
    fill();
  },
};

window.addEventListener('popstate', (e) => {
  if (closeGallery()) return;
  // 用語ページは1枚ずつ戻る
  if (syncTerms((e.state && e.state.term) || 0)) return;
  if (sheetOpen()) { closeSheet(); return; }
  const target = (e.state && e.state.screen) || 'home';
  if (target === current) return;
  // 終わった今日の復習には戻らない（進むボタンなど）
  if (target === 'review') { history.replaceState({ screen: 'home' }, ''); display('home'); return; }
  // 遊んでいる途中で戻ったら、その回はやめる（記録しない）
  if (current === 'mbGame' && quitMaru()) { display('mbTitle'); history.replaceState({ screen: 'mbTitle' }, ''); return; }
  if (current === 'rushGame' && quitRush()) { display('rushTitle'); history.replaceState({ screen: 'rushTitle' }, ''); return; }
  if (target === 'mbGame' || target === 'rushGame') {
    // 終わった回の画面には戻らない
    const title = target === 'mbGame' ? 'mbTitle' : 'rushTitle';
    history.replaceState({ screen: title }, '');
    display(title);
    return;
  }
  display(target);
});

// 画面を離れたら、遊んでいる回は打ち切る（裏で時間と音楽だけ進まないように）
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  // 回を打ち切って、1つ前（タイトル）の履歴へ戻る。くわしく・図を開いていたら、それも閉じる
  if ((maruPlaying() && quitMaru()) || (rushPlaying() && quitRush())) {
    closeGallery();
    const st = history.state || {};
    syncTerms(0);
    if (sheetOpen()) closeSheet();
    history.go(-(1 + (st.sheet ? 1 : 0) + (st.gallery ? 1 : 0) + (st.term || 0)));
  }
});

// 最初のタップで音の準備（ブラウザの決まり）
window.addEventListener('pointerdown', () => audioInit(), { once: true, capture: true });

// ── ホーム ──
let importing = false;
let prep = { running: false, done: 0, total: 0, signal: null, state: '' };
let installEvent = null;

function homeMarkup() {
  return `<header class="home-head">
    <h1 class="home-title">医学ラッシュ</h1>
    <p class="home-deck" data-r="deck"></p>
  </header>
  <button class="entry" type="button" data-r="mb" style="--tilt:-0.6deg">
    <h2>1分 ○×</h2>
    <p>選択肢は1つだけ。○か×か。</p>
    <p class="entry-best" data-r="mbBest"></p>
    <svg class="entry-mark" viewBox="0 0 200 100" aria-hidden="true"><circle class="o" cx="50" cy="50" r="34"/><path class="x" d="M120 18 L184 82 M184 18 L120 82"/></svg>
  </button>
  <button class="entry" type="button" data-r="rush" style="--tilt:0.5deg">
    <h2>3分ラッシュ</h2>
    <p>5択を3分で。どこまで解ける？</p>
    <p class="entry-best" data-r="rushBest"></p>
    <p class="entry-wait" data-r="rushWait" hidden></p>
    <svg class="entry-mark" viewBox="0 0 200 110" aria-hidden="true"><rect class="paper" x="18" y="8" width="104" height="94" rx="4"/><path class="line" d="M36 36 H104 M36 56 H104 M36 76 H84"/><circle class="ring" cx="146" cy="66" r="36"/><text x="146" y="82">優</text></svg>
  </button>
  <div class="tiles">
    <button class="tile" type="button" data-r="review">
      <svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="7" width="20" height="19" rx="3"/><path d="M4 13 H24 M10 4 V9 M18 4 V9"/><circle cx="24" cy="23" r="6.5" class="fill"/><path d="M24 20 V23.4 L26.4 24.8"/></svg>
      <b>今日の復習</b>
      <small data-r="reviewDetail"></small>
      <span class="tile-dot" data-r="reviewDot" hidden></span>
    </button>
    <button class="tile" type="button" data-r="terms">
      <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 7 C9 5.5 13 5.5 16 8 C19 5.5 23 5.5 27 7 V26 C23 24.5 19 24.5 16 27 C13 24.5 9 24.5 5 26 Z"/><path d="M16 8 V27"/></svg>
      <b>用語ページ</b>
      <small data-r="termsDetail">読み込んでいます…</small>
    </button>
  </div>
  <section class="panel">
    <h3>問題ファイル</h3>
    <p class="status" data-r="packStatus"></p>
    <div class="progress" data-r="bar" hidden><i data-r="barFill"></i></div>
    <div class="row">
      <label class="btn-ghost" data-r="pickLabel" tabindex="0" role="button">問題ファイルを読み込む<input type="file" data-r="file" accept=".json,application/json" multiple hidden></label>
      <button class="btn-ghost" type="button" data-r="useSample" hidden>見本の問題にする</button>
    </div>
    <p class="fine">学年で配られている医学ラッシュの問題ファイル（.json）を選んでください。この端末のブラウザの中だけで読み、どこにも送りません。2回目からは読み込まなくても使えます。</p>
    <p class="fine" data-r="imgStatus" hidden></p>
    <button class="btn-ghost" type="button" data-r="prep" hidden>図を先に準備する</button>
  </section>
  <section class="panel">
    <h3>記録</h3>
    <p class="fine">自己ベストや、外した問題の記録は、このブラウザの中にしまっています。機種変更やブラウザの片づけで消えないように、ときどき書き出しておくと安心です。</p>
    <div class="row">
      <button class="btn-ghost" type="button" data-r="exp">記録を書き出す</button>
      <label class="btn-ghost" tabindex="0" role="button" data-r="impLabel">記録を読み込む<input type="file" data-r="imp" accept=".json,application/json" hidden></label>
    </div>
  </section>
  <section class="panel" data-r="installBox" hidden>
    <h3>ホーム画面に置く</h3>
    <p class="fine">ホーム画面に置くと、アプリのように全画面で開けます。電波が無い所でも遊べます。</p>
    <div class="row"><button class="btn-ghost" type="button" data-r="install">ホーム画面に追加</button></div>
  </section>
  <p class="fine" style="text-align:center">医学ラッシュ Web版・見本の問題と解説は AI 作成（医師の確認前）<br>図の変換に <a href="https://github.com/catdad-experiments/libheif-js" target="_blank" rel="noopener">libheif-js</a>（<a href="vendor/libheif/LICENSE-libheif-js.txt" target="_blank">LGPL-3.0</a>）を使っています</p>`;
}

let H = {};

function renderHome() {
  const c = effectiveChoice();
  H.deck.textContent = (bank.deck === 'import' ? '取り込んだ問題 ' : '見本の問題 ') + fmt(bank.questions.length) + '問';
  const mb = maruBest();
  H.mbBest.innerHTML = '';
  if (mb > 0) H.mbBest.append(bestCaption(c) + ' ', el('b', '', fmt(mb)), '点');
  const r = rushInfo();
  H.rushBest.innerHTML = '';
  if (r.best > 0) H.rushBest.append(bestCaption(c) + ' ', el('b', '', fmt(r.best)), '点');
  H.rushWait.hidden = !r.waiting;
  H.rushWait.textContent = '間違い直し待ち ' + r.waiting + '問';
  const rv = reviewStatus();
  H.reviewDetail.textContent = rv.detail;
  H.reviewDot.hidden = !rv.waiting;
  H.review.setAttribute('aria-label', '今日の復習。' + rv.detail.replace(/\n/g, '・'));
  H.termsDetail.textContent = termCount() ? fmt(termCount()) + '語' : '読み込んでいます…';
  renderPackStatus();
  H.installBox.hidden = !installEvent;
}

function renderPackStatus() {
  if (importing) return;
  if (bank.deck === 'import') {
    const when = bank.importedAt ? new Date(bank.importedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    H.packStatus.textContent = '';
    H.packStatus.append('読み込んだ問題 ', el('b', '', fmt(bank.questions.length) + '問'), (bank.fileName ? '（' + bank.fileName + (when ? '・' + when : '') + '）' : ''));
    H.useSample.hidden = false;
  } else {
    H.packStatus.textContent = '今は見本の問題（' + bank.questions.length + '問・AI 作成）で遊べます。';
    H.useSample.hidden = true;
  }
  renderImageStatus();
}

async function renderImageStatus() {
  if (bank.deck !== 'import' || !imagesAvailable()) { H.imgStatus.hidden = true; H.prep.hidden = true; return; }
  const n = await db.count('images').catch(() => 0);
  const d = await db.count('decoded').catch(() => 0);
  H.imgStatus.hidden = false;
  if (!n) {
    H.imgStatus.textContent = '図：この問題ファイルには図が入っていません（図の入ったファイルを読み込むと、図の問題も見られます）。';
    H.prep.hidden = true;
    return;
  }
  const names = await db.keys('images').catch(() => []);
  const need = names.length ? await needsConversion(names[0]) : false;
  if (!need) {
    H.imgStatus.textContent = '図 ' + fmt(n) + '枚：そのまま見られます。';
    H.prep.hidden = true;
    return;
  }
  if (prep.running) {
    H.imgStatus.textContent = '図を準備しています… ' + fmt(prep.done) + ' / ' + fmt(prep.total) + '枚（このまま遊べます）';
  } else if (prep.state === 'unsupported') {
    H.imgStatus.textContent = '図 ' + fmt(n) + '枚：このブラウザでは、図をまだ表示できません（準備中）。図のない問題は遊べます。';
  } else {
    H.imgStatus.textContent = '図 ' + fmt(n) + '枚：準備済み ' + fmt(Math.min(d, n)) + '枚。' + (d < n ? '準備していない図は、出た時に少し待ちます。' : '');
  }
  H.prep.hidden = prep.running || d >= n || prep.state === 'unsupported';
}

async function startPrep() {
  if (prep.running) return;
  const names = await db.keys('images').catch(() => []);
  prep = { running: true, done: 0, total: names.length, signal: {}, state: '' };
  renderImageStatus();
  await prepareAll(names, (doneN, total, flag) => {
    prep.done = doneN;
    prep.total = total;
    if (flag === 'unsupported') prep.state = 'unsupported';
    if (current === 'home') renderImageStatus();
  }, prep.signal);
  prep.running = false;
  if (current === 'home') renderImageStatus();
}

async function onPick(files) {
  if (!files.length || importing) return;
  importing = true;
  H.bar.hidden = false;
  H.barFill.style.width = '0%';
  H.pickLabel.setAttribute('aria-disabled', 'true');
  H.packStatus.textContent = '読み込んでいます…（大きなファイルは1〜2分かかります。この画面のままお待ちください）';
  if (prep.signal) prep.signal.stop = true;
  try {
    const result = await importFiles(files, (ratio, images) => {
      H.barFill.style.width = Math.round(ratio * 100) + '%';
      H.packStatus.textContent = '読み込んでいます… ' + Math.round(ratio * 100) + '%' + (images ? '（図 ' + fmt(images) + '枚）' : '');
    });
    forgetImages();
    if (result.pack) {
      setBank(result.pack, 'import');
      db.askPersist();
      toast('読み込みました。' + fmt(result.pack.questions.length) + '問' + (result.images ? '・図 ' + fmt(result.images) + '枚' : ''));
    } else if (result.images) {
      toast('図 ' + fmt(result.images) + '枚を読み込みました。' + (bank.deck === 'import' ? '' : '問題のファイルも選んでください。'));
    } else {
      toast('問題が見つかりませんでした。医学ラッシュの問題ファイルか確かめてください。', 5000);
    }
  } catch (err) {
    console.warn(err);
    toast('このファイルは読み込めませんでした。医学ラッシュの問題ファイル（.json）か確かめてください。', 5000);
  } finally {
    importing = false;
    H.bar.hidden = true;
    H.pickLabel.removeAttribute('aria-disabled');
    H.file.value = '';
    renderHome();
  }
  // Chrome では、図を裏で先に直しておく
  const names = await db.keys('images').catch(() => []);
  if (names.length && bank.deck === 'import' && (await needsConversion(names[0]))) startPrep();
}

function download(name, data) {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function initHome() {
  screens.home.innerHTML = homeMarkup();
  for (const e of screens.home.querySelectorAll('[data-r]')) H[e.dataset.r] = e;
  H.mb.addEventListener('click', () => nav.show('mbTitle'));
  H.rush.addEventListener('click', () => nav.show('rushTitle'));
  H.review.addEventListener('click', () => {
    if (openReview()) return;
    toast('今日の復習はありません。' + reviewStatus().detail.split('\n')[0] + '。');
  });
  H.terms.addEventListener('click', () => openTermList());
  H.file.addEventListener('change', () => onPick([...H.file.files]));
  for (const label of [H.pickLabel, H.impLabel]) {
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); label.querySelector('input').click(); } });
  }
  H.useSample.addEventListener('click', async () => {
    if (!confirm('読み込んだ問題と図を、この端末から消して、見本の問題に戻しますか？（記録は残ります）')) return;
    if (prep.signal) prep.signal.stop = true;
    await removeImported().catch(() => {});
    forgetImages();
    setBank(await loadSample(), 'sample');
    renderHome();
  });
  H.prep.addEventListener('click', startPrep);
  H.exp.addEventListener('click', () => {
    const d = new Date();
    download('医学ラッシュ_記録_' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '.json', exportRecords());
    toast('記録を書き出しました。ダウンロードの中にあります。');
  });
  H.imp.addEventListener('change', async () => {
    const f = H.imp.files && H.imp.files[0];
    H.imp.value = '';
    if (!f) return;
    try {
      const n = importRecords(JSON.parse(await f.text()));
      toast('記録を戻しました（' + n + '件）。');
      renderHome();
    } catch {
      toast('このファイルは、医学ラッシュ Web版の記録ではないようです。', 5000);
    }
  });
  H.install.addEventListener('click', async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice.catch(() => {});
    installEvent = null;
    renderHome();
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  if (current === 'home') renderHome();
});

async function boot() {
  initHome();
  initMaru(nav);
  initRush(nav);
  initReview(nav);
  const imported = await loadImported();
  if (imported && Array.isArray(imported.questions) && imported.questions.length) setBank(imported, 'import');
  else setBank(await loadSample(), 'sample');
  history.replaceState({ screen: 'home' }, '');
  display('home');
  // 用語ページ（解説の言葉のリンクも）は、ホームを出してから裏で読む
  loadTerms().then(() => { if (current === 'home') renderHome(); });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot();

# 医学ラッシュ Web版（Android 向け）

iPhone アプリ「医学ラッシュ」（`~/Projects/medical-rush`）の遊びを、ブラウザで動くようにしたもの。
Android の Chrome で開いて「ホーム画面に追加」すると、アプリのように全画面で使える（PWA）。
最終的には Android のアプリにする予定（その時はこの Web版を包んで Play ストアに出す道がある）。

## 大事な決まり

- **学内の問題（総合試験の問題・解説・図）は、このフォルダにも公開先にも置かない。**
  使う人が、学年で配られた問題ファイル（.json）を自分で読み込む。読み込んだ中身は、その人のブラウザの中（IndexedDB）にだけしまう。どこにも送らない。
- 置いてある問題は `data/sample.json`（AI が作った見本 33問・iPhone 版 `App/Questions.json` の写し）だけ。
- 記録（自己ベスト・外した問題など）はブラウザの中（localStorage、頭に `mrw.`）。ホームの「記録を書き出す／読み込む」で JSON に出し入れできる。
- iPhone 版のフォルダ（`~/Projects/medical-rush`）は読むだけ。こちらから書き換えない。

## 中身

| ファイル | 役目 |
|---|---|
| `index.html` | 画面の器。字（Google Fonts）とチョークの線の飾り |
| `css/app.css` | 見た目（12/2 の試作 `~/Projects/medical-rush-mock` の見た目を引き継いだ） |
| `js/app.js` | 入口。ホーム・画面の切り替え（Android の戻るボタン＝履歴）・問題ファイルの読み込み・記録の出し入れ |
| `js/maru.js` | 1分 ○×（タイトル・遊ぶ・成績表）。決まりは iPhone 版 `MaruBatsuGame.swift` と同じ |
| `js/rush.js` | 3分ラッシュ。決まりは `RushGame.swift` と同じ |
| `js/cards.js` | ○× のカード作り・点数・速さの段・レベル・リベンジの段取り |
| `js/bank.js` | 読み込んだ問題の置き場・範囲（直近1年／3年／全範囲）・画像の種類・科 |
| `js/detail.js` | 「くわしく」（なぜそうなるか・まとめ・つなげて覚える・解剖の図・なぜ？・もとの問題） |
| `js/pack.js` | 大きな問題ファイル（約180MB）を少しずつ読む仕組み。図は1枚ずつ IndexedDB へ |
| `js/images.js` | 図の表示と拡大。HEIC を見せられないブラウザ（Chrome）では JPEG に直して控える |
| `js/heic.js` `js/heic-worker.js` | HEIC → JPEG（裏の作業場所で）。`vendor/libheif/`（libheif-js 1.23.7・LGPL-3.0） |
| `js/store.js` `js/db.js` | 記録（localStorage）と、問題・図の置き場（IndexedDB） |
| `js/sound.js` | 効果音と音楽（iPhone 版 `App/Sounds` の写し）・振動 |
| `sw.js` `manifest.webmanifest` `icons/` | ホーム画面に置く・電波が無くても開く |

## 手元で開く

```bash
cd ~/Projects/medical-rush-web && python3 -m http.server 8765 --bind 127.0.0.1
```

ブラウザで http://127.0.0.1:8765/ を開く。

## 新しい版を出す時

`sw.js` の `VERSION` を上げる（上げないと、ホーム画面に置いた人は前の部品のまま）。

## まだ入っていないもの（第2段）

- 今日の復習（iPhone 版 `DailyReview.swift`）
- 用語ページ（`App/Terms`）と、問題・解説の言葉からのリンク（`js/text.js` の `setLinker` に差し込む口だけある）
- 本番モード・記録と推移・苦手と得意・なぜの問い（iPhone 版のホームのタイル）

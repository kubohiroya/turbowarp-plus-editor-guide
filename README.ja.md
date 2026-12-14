# TurboWarp Plus Editor Guide

[English](README.md) | 日本語

TurboWarp Plus EditorのUIを論理名で案内する独立MPL-2.0パッケージです。Scratch拡張からガイド役のスプライトとセリフをステージ外に表示し、ユーザーの操作を待って紙芝居のシーンを進められます。

```sh
npm install @kubohiroya/turbowarp-plus-editor-guide
```

Editor側でVM・document・共有Reactを渡す組み込み機能です。機能実装はこのパッケージが所有し、Scratch GUIの内部モジュールはimportしません。

Issue: https://github.com/kubohiroya/turbowarp-plus-editor/issues/724

会話形式の講座と「とびだすガイド」: [入門講座 #5](https://github.com/kubohiroya/turbowarp-plus-guides-intro/issues/5#issuecomment-7661821655)

案内UI、対象照合、実操作待ち、Scratchブロック、破棄を所有する独立MPL-2.0パッケージ。EditorはVM・document・公開APIを渡します。

Joyride 3.2.0と共有React 16.14を使用します。GUIの内部モジュールやCSSはimportしません。起動だけでは案内を表示せず、作品の明示的な呼出しで表示します。

講座URLを指定した場合は会話画面を開きます。実スプライトを追加するのは、学習者が「とびだすガイド」にチェックを入れたときです。

## 会話形式の講座

`openGuideLesson(vm, lesson, {container?, onClose?})` は、既存のGuide接続に講座を開きます。`LessonController` が4セクションと発話位置・閲覧履歴・実スプライトの準備を管理し、`LessonView` がタイトルとチェックボックス、概要、ページャー、LINE形式の会話、前後ボタンを表示します。講座画面の中に模擬Editorを作りません。

`loadLessonManifest(source, pageURL)` は宣言的な教材JSONを読みます。`twPlusLesson=<教材JSONのURL>` をEditorのURLに付けた場合も同じ経路を使います。HTTPは同一オリジンかループバックに限定し、通常はHTTPSを使います。スプライト・画像は教材JSONと同じオリジンから取得します。教材は登録済みの対象名を指定し、CSSセレクターやJavaScriptを渡しません。

教材JSONの `isolateBroadcasts: true` は、練習スプライト内のメッセージID・名前・送信・受信を、一回の講座読み込みごとの識別子で揃えます。既存作品の同名メッセージを誤って起動しないための指定です。同じ講座画面のオン・オフでは識別子を保ちます。標準のsprite3だけを対象とし、変数・リスト・画像や既存作品は書き換えません。学習者が後からメッセージ名を既存作品と同じに変更した場合まで隔離するものではありません。

教材は `version: 1`、`id`、`title`、`summary`、練習用 `.sprite3` の `sprite`、`pura` と `moko` の `actors`、四つの `sections` を持ちます。各発話には一意の `id`、`actor`、`text`、二人の `placement` を指定し、任意で `stamp` と `links` を付けます。素材の取得は遅延し、会話を読むだけではスプライトを追加しません。入門リポジトリの `story/talk-lessons/keyword-search.json` が詳細な実例です。

プラを左、モコを右に並べ、二人を一組として配置します。話者やセリフの長さが変わっても立ち位置は変えません。教材の `placement.pura.target` と `placement.moko.target` には同じ操作場所を指定し、案内先が変わるときだけ二人を一緒に移します。以前の教材の左右・上下の交互指定は採用せず、別々の対象が指定された発話では直前の共有対象を保ちます。移動時の飛行アニメーションは使いません。画面端の補正も一組で行い、間隔と足元を揃えます。

オンにすると、公開VM APIの `addSprite` で練習用スプライトと案内役を追加し、`setEditingTarget` で練習用スプライトを選びます。固定VMの `editingTarget`、または対応ホストの `getEditingTarget` で選択を確認した後、実rendererのピクセルをGuideの表示へ出します。既存ターゲットの削除・作品全体の読み直し・緑の旗の自動実行は行いません。

`GuideSprites.move` は同じcanvasを保って別の操作場所へ移動します。移動を減らすOS設定を尊重します。講座用の案内役は `showWhenHidden` でGuide上に表示し、保存上は非表示のままにします。案内中にSB3を保存しても、再読込時に案内役がステージへ勝手に現れません。通常のGuideブロックは従来どおりVMの表示状態に従います。

オフ・全停止では案内表示だけを閉じ、練習用コード・編集内容・会話位置は保持します。再オンで同じスプライトを再利用し、削除された講座用スプライトや案内役だけを再作成できます。作成途中のオフ、二重操作、作品切り替え、破棄を区別し、前の作品の遅延インポートは、所有IDを照合して削除をホストへ依頼します。ホストの削除確認を取り消した場合は、残ったスプライトを確認する案内を表示します。作品切り替え後は以前のIDを使いません。

会話欄の末尾を読んでいる場合だけ新しい発話を追います。過去の会話を読んでいる間は閲覧位置を保ち、「会話の末尾へ」で戻れます。講座ボタン上の左右キーはアクション、上下キーはセクションを移動します。入力欄・IME・Editorのキー操作や会話欄のスクロールを取りません。会話履歴は開いている講座画面の中で保持し、ページ再読込やSB3保存をまたいで復元する機能は含みません。

作品全体からのキーワード検索を使う講座では新しいレイアウトを開きます。対象のパネルが非表示・未提供の場合や、追加・選択に失敗した場合は会話を残して状態を表示します。「次」を押すことと、実操作や課題を完了することは別です。

実Editorの検証は `GUIDE_LESSON_EDITOR_URL='http://127.0.0.1:8613/editor.html?locale=ja&twPlusStandardLayout=1&twPlusLesson=/lessons/keyword-search.json' node --test test/lesson.integration.ts` で行います。固定したEditor・GUIとビルド済みのこのパッケージを組み合わせ、画面を表示しないChromiumで検証します。テスト用VMの結果だけを実Editorの証拠にしません。

通常の保存・Undo・基本ブロックは制限しません。能力マスク、課題の編集制限、教員管理は後続の別タスクです。

## 検証と切り戻し

`npm run typecheck`、`npm test`、`npm run build`、`npm run test:browser`を変更境界に実行します。ブラウザーはヘッドレスだけを使います。

切り戻しはEditorのGuide結線と依存を戻します。作品と教材データは削除しません。

## 接続とAPI

プロジェクト読込の前に `installGuideExtension(vm)`、workspace接続時に `attachEditorGuide({vm, document, locale, getBlockly})` を呼びます。VM交換・workspace破棄時に戻り値の `dispose()` を呼びます。登録と表示を分けることで、Guideブロックを持つ保存済み作品を初期読込できます。

- `Guide.register({id, label, resolve, events})`: ホストの参照・公開portから対象を登録。重複IDを拒否します。
- `show(id, message)`: 案内を表示します。
- `showAndWait(id, message, {kind: 'click'} | {kind: 'event', event}, options)`: 実クリックまたは登録済み状態変更を待ちます。
- `notify(id, event)`: ホストから現在の対象の状態変更を通知します。
- `hide()`・`dispose()`: 表示、listener、observer、timer、待機を片付けます。
- `listTargets()`: 対象がない・隠れている・複数候補等の診断を返します。

結果は `completed / cancelled / unavailable / timeout` と理由です。人が考える待機に暗黙のtimeoutは設けません。必要な呼出しだけ `timeoutMs` または `AbortSignal` を渡します。合成クリックやJoyrideの表示だけで実操作を完了扱いにしません。

作品はCSSセレクターやHTMLを渡せません。メッセージはテキストとして表示します。同じdocument内だけを対象とし、別OSウィンドウは対象外です。悪意ある同一ページのJavaScriptを隔離する仕組みではありません。

## Scratchと最小教材

拡張IDは `kubohiroyaeditorguide`。表示、表示して待つ、閉じる、結果、理由、対象を案内できるか、次の教材へのボタン、その状態を提供します。待機ブロックのACTIONは `click` または `event:workspace.changed` 等です。作品停止・切替、対象の消滅、呼出し元のScratchスレッドだけの停止、ホスト破棄で待機を解除します。

`このスプライトを [TARGET] の [SIDE] に出し [MESSAGE] と話して [ACTION] を待つ` は、呼出し元のスプライトを論理名の指すUIの隣または中央に表示します。姿・大きさ・向き・効果は実VMのrendererの公開APIから取得し、移動は表示開始時からの相対位置を反映します。セリフはこのGuideブロックのMESSAGEをテキストとして表示します。音声合成や通常の「と言う」ブロックの移設は含みません。複数シーンは既存のbroadcast receiverから順番に呼び、操作完了後に次のシーンへ進めます。

表示中はステージ側のdrawableを一時的に隠しますが、VMの `target.visible` や保存データを書き換えません。待機完了・中断・対象消滅・ホスト破棄で、現在の可視状態に従ってステージ表示へ戻します。通常のゲーム用スプライトとの接触判定等をガイド役に兼務させず、専用の案内役を用意してください。これは表示先の一時変更であり、スプライトを別VMへ複製する仕組みではありません。

## ガイド実行中の編集と保存

スプライトとセリフは `pointer-events: none` の独立表示です。フォーカスやキーボード入力を取得せず、ユーザーは他のスクリプト、スプライト、紙芝居の別部分を編集できます。待機するのはそのGuideを呼んだスレッドで、他のスクリプトは動作を続けます。実行中のスクリプトや共有変数そのものを編集した場合の影響は通常のScratch VMと同じです。実行箇所を自動で保護する機能はありません。

作品全体のSB3保存や既存のプロジェクトフォルダ保存を妨げません。保存対象はその時点の作品データであり、スレッドの実行位置やGuide表示の一時状態を保存して途中再開するものではありません。Gitパネルの差分確認・保存済み変更のコミット等にもGuide固有の制限を追加しません。保存・Gitの競合検査や権限確認は既存の各パッケージが担当します。

デバッガのログ・変数確認等を併用できます。VM全体の一時停止・ステップ実行はガイド役のVM動作にも及びます。全停止や作品読込はGuideを解除します。チェックアウト、pull後の再読込、別作品を開く等、実行対象を置き換える操作で同じ実行の継続は保証しません。既存のフォルダ連携は実行中の外部変更適用を保留します。独立したデバッグ停止やブランチ切替後のシーン再開は別の実行状態管理が必要です。

標準対象は `editor.greenFlag`、`sprite.list`、`project.search`、`code.find`、`code.workspace`、`editor.fileMenu`、`editor.pair`、`editor.account`。最後の三つは、ファイルメニュー、ペア作業ボタン、アカウントボタンです。`code.find` はコードエリア上の「検索 (Ctrl+F)」、`project.search` は標準レイアウトのメニューバーにある作品全体からのキーワード検索です。対象が提供・表示されていない場合は `unavailable` です。実操作の完了と学習課題の達成は別です。緑の旗は作品を再開始するため、実行を維持する教材ではworkspace等を案内します。

`examples/guide-intro.ts` は、案内を待つreceiverと無関係に動き続ける時計を持つ最小SB3を生成します。紙芝居の既存 `broadcastMessageAndWait` からreceiverを呼び、Guide操作後に物語を再開します。この経路は対応版で `dsl4Runtime` と `dsl4BroadcastMessageAndWait` を明示的に有効にする必要があります。Custom Actionの30秒timeoutを延長して代用しません。会話形式の講座は前述の `openGuideLesson` を使います。

## 次の教材へのボタン

`次の教材 [PROJECT] へのボタン [LABEL] を出す（追加機能 [FEATURES]）` は、画面右下に「次の教材へ」のリンクを出します。利用者が押したときだけ移動し、作品から自動で移動しません。移動先は今開いているEditorのページで、`project_url` だけを差し替えます。言語と、今のURLにある起動フラグはそのまま引き継ぎます。

- `PROJECT`: 次のSB3。`https:`、Editorと同じオリジン、またはループバックの `http:` だけを受け付けます。相対URLはEditorのページから解決します。認証情報を含むURLは拒否します。
- `FEATURES`: 追加で有効にする起動フラグ。`twPlusLocalGit twPlusWorkspaceMinimap` のように空白かカンマで区切ります。`twPlus` で始まる名前を `1` にすることだけができ、機能を外す指定（`=0`）は拒否します。
- `LABEL`: ボタンの文字。テキストとして表示し、40文字までにします。空なら「次の教材へ」です。
- 作品停止、作品の読込・切替、「Plus Editor 案内を閉じる」、ホスト破棄でボタンを消します。
- `次の教材ボタンの状態` は `shown` または拒否の理由（`insecure-project-url`、`invalid-project-url`、`invalid-feature`、`not-attached` 等）を返します。

URLは起動構成の指定であり、学習の完了や利用権限の証明として扱いません。

## 検証条件

開発はNode 24以上を使います。ReactとReact DOMはpeerです。native ESMとwebpack 4向けCommonJS `.js` を配布し、Reactを重複搭載しません。

`GUIDE_EDITOR_BUILD=/absolute/build GUIDE_KAMISHIBAI_ROOT=/absolute/app npm run test:editor` は固定Editorの実VMと紙芝居RuntimeControllerを使うヘッドレス統合です。Appは `45f41d8bae8a0afa674d00da36a98b3090955694` の変更のないソースを使います。

この統合検証は3件です。SB3での編集・保存・中断・次作品への遷移に加え、コンパイラ有効・無効の両方で、実フォルダを開いて案内表示中のGit差分表示、フォルダ保存、選択したファイルのローカルコミットを確認します。別ファイルのステージ済み変更は維持し、無関係のスクリプトも動き続けます。実行中のブランチ切替は既存の保護により拒否されます。テスト用リポジトリにremoteは設定せず、外部へのpushは行いません。

デバッガは実際のブレークポイントから停止し、Threads表示と再開を両モードで確認します。ステップ実行はコンパイラ無効時に確認します。一時停止中にGuide対象をクリックした場合は、案内表示を閉じ、VMの再開後に紙芝居を一度だけ進めます。OSピッカーは表示せず、ヘッドレスブラウザーへテスト用フォルダのハンドルを渡します。

Gitやデバッガへのタブ切替をまたいで案内を維持する教材では、`project.search` 等の表示が残る対象を選びます。対象自体が非表示・消滅した場合は、APIの契約どおり `unavailable` で待機を終了します。

初期の統合検証はEditor main `61c2388b0a8fd4e4a03054010fdbf36918ae23d9`、GUI `60b87e2f2503206847f509285aa4de3cee3670c7`、VM `88a2c06e9deb3dd652c52c20daf4f728b387d41d` を基点に実施しました。開発中の未公開候補はローカルpreviewとして検証し、npm限定の正式配布検査を迂回して公開しません。

## 教材を開いた直後の再生

「次の教材へ」は `autoplay=1` を付けて次のSB3を開きます。現在のURLに `autoplay=0` などの明示指定があればその指定を保ちます。`screen=editor` / `player` / `fullscreen` の画面指定と言語・既存機能指定も引き継ぎます。実際の読み込み完了と1回だけの自動再生はWorkbenchが担当します。

トーク講座（`twPlusLesson`）は開くと最初の会話を表示します。会話の先送りや実操作の自動完了は行いません。「とびだすガイド」のオン・オフだけで、編集中の作品の緑の旗を実行することもありません。

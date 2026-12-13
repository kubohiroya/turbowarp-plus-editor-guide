# TurboWarp Plus Editor Guide

TurboWarp Plus EditorのUIを論理名で案内する独立MPL-2.0パッケージです。Scratch拡張からガイド役のスプライトとセリフをステージ外に表示し、ユーザーの操作を待って紙芝居のシーンを進められます。

```sh
npm install @kubohiroya/turbowarp-plus-editor-guide
```

[接続方法、ブロック、制約、検証手順（日本語）](README.ja.md)

Editor側でVM・document・共有Reactを渡す組み込み機能です。機能実装はこのパッケージが所有し、Scratch GUIの内部モジュールはimportしません。

## Starting the next tutorial

The next-lesson link adds `autoplay=1` when the current URL has no explicit autoplay setting. An explicit setting such as `autoplay=0` is preserved, together with `screen=editor`, `screen=player` or `screen=fullscreen`, the language and enabled features. Workbench starts the project once after successful loading and view preparation.

Conversation lessons (`twPlusLesson`) open at their first utterance. They do not advance past required actions automatically, and toggling the pop-out guide does not run the current project's green flag.

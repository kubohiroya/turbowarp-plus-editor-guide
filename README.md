# TurboWarp Plus Editor Guide

English | [日本語](README.ja.md)

An independent MPL-2.0 package that guides users through TurboWarp Plus Editor's UI by logical names. A Scratch extension can show a guide sprite and its lines outside the stage and advance the scenes of a kamishibai (picture-story) project after waiting for the user's action.

```sh
npm install @kubohiroya/turbowarp-plus-editor-guide
```

It is an integration feature in which the Editor passes the VM, the document and the shared React. This package owns the implementation and does not import internal modules of the Scratch GUI.

Issue: https://github.com/kubohiroya/turbowarp-plus-editor/issues/724

Conversation lessons and the pop-out guide: [Introductory lessons #5](https://github.com/kubohiroya/turbowarp-plus-guides-intro/issues/5#issuecomment-7661821655)

An independent MPL-2.0 package that owns the guide UI, target matching, waiting for real actions, the Scratch blocks and disposal. The Editor passes the VM, the document and the public APIs.

It uses Joyride 3.2.0 and the shared React 16.14. It does not import the GUI's internal modules or CSS. Merely starting does not show a guide; a project shows it through an explicit call.

When a lesson URL is given, the conversation screen opens. A real sprite is added only when the learner checks the "pop-out guide" checkbox.

## Conversation lessons

`openGuideLesson(vm, lesson, {container?, onClose?})` opens a lesson on the existing Guide connection. `LessonController` manages the four sections, the utterance position, the viewing history and the preparation of real sprites, and `LessonView` shows the title and checkbox, the summary, the pager, a LINE-style conversation and the previous and next buttons. The lesson screen does not build a mock Editor.

`loadLessonManifest(source, pageURL)` reads a declarative lesson JSON. Adding `twPlusLesson=<URL of the lesson JSON>` to the Editor's URL uses the same path. HTTP is limited to the same origin or loopback, and HTTPS is normally used. Sprites and images are fetched from the same origin as the lesson JSON. A lesson names registered targets and passes neither CSS selectors nor JavaScript.

`isolateBroadcasts: true` in the lesson JSON aligns the message IDs, names, broadcasts and receivers inside the practice sprite with an identifier that is unique to each load of the lesson. It exists so that same-named messages in an existing project are not started by mistake. The identifier is kept while the same lesson screen is toggled on and off. It applies only to a standard sprite3 and does not rewrite variables, lists, images or an existing project. It does not isolate the case where the learner later renames a message to the same name as one in the existing project.

A lesson has `version: 1`, `id`, `title`, `summary`, `sprite` (the practice `.sprite3`), `actors` for `pura` and `moko`, and four `sections`. Each utterance has a unique `id`, an `actor`, `text` and the `placement` of the two characters, with optional `stamp` and `links`. Assets are fetched lazily, and merely reading the conversation does not add a sprite. `story/talk-lessons/keyword-search.json` in the introductory repository is a detailed example.

Pura is placed on the left and Moko on the right, and the two are positioned as a pair. Their standing positions do not change when the speaker or the length of the line changes. `placement.pura.target` and `placement.moko.target` in a lesson specify the same operation place, and the two move together only when the guided destination changes. The alternating left-right and up-down specification of earlier lessons is not adopted, and an utterance that names different targets keeps the previously shared target. There is no flying animation when they move. Correction at the screen edge is also done for the pair, aligning the spacing and the feet.

When switched on, the public VM API `addSprite` adds the practice sprite and the guide characters, and `setEditingTarget` selects the practice sprite. After the selection is confirmed through the pinned VM's `editingTarget` or a supporting host's `getEditingTarget`, the pixels of the real renderer are shown in the Guide display. It does not delete existing targets, reload the whole project or run the green flag automatically.

`GuideSprites.move` moves to another operation place while keeping the same canvas. It respects the OS setting that reduces motion. The lesson's guide characters are shown on the Guide through `showWhenHidden` and stay hidden in the saved data. Saving an SB3 during a guide does not make the characters appear on the stage when it is reloaded. Normal Guide blocks keep following the VM's visibility state as before.

Switching off or stopping everything closes only the guide display and keeps the practice code, the edits and the conversation position. Switching back on reuses the same sprite and can recreate only the lesson sprite or guide characters that were deleted. It distinguishes switching off during creation, double operations, project switching and disposal, and a delayed import from a previous project asks the host to delete after matching the owner ID. If the user cancels the host's delete confirmation, a notice asks them to check the remaining sprites. Earlier IDs are not used after the project is switched.

New utterances are followed only when the end of the conversation pane is being read. While past conversation is being read the viewing position is kept, and "To the end of the conversation" returns to it. On a lesson button, the left and right keys move between actions and the up and down keys move between sections. Input fields, the IME, the Editor's key operations and scrolling of the conversation pane are not taken over. The conversation history is kept within the open lesson screen; restoring it across a page reload or an SB3 save is not included.

A lesson that uses the keyword search across the whole project opens a new layout. When the target panel is hidden or not provided, or adding or selecting fails, the conversation is kept and the state is shown. Pressing "Next" is not the same as completing a real action or an exercise.

Verification in the real Editor runs with `GUIDE_LESSON_EDITOR_URL='http://127.0.0.1:8613/editor.html?locale=ja&twPlusStandardLayout=1&twPlusLesson=/lessons/keyword-search.json' node --test test/lesson.integration.ts`. It combines the pinned Editor and GUI with the built package and verifies in Chromium without showing a window. Only the result on a test VM is not treated as evidence for the real Editor.

Normal saving, Undo and basic blocks are not restricted. Capability masks, edit restrictions for exercises and teacher management are separate later tasks.

## Verification and rollback

Run `npm run typecheck`, `npm test`, `npm run build` and `npm run test:browser` at each change boundary. The browser runs headless only.

To roll back, revert the Editor's Guide wiring and dependency. Projects and lesson data are not deleted.

## Connection and API

Call `installGuideExtension(vm)` before loading a project and `attachEditorGuide({vm, document, locale, getBlockly})` when the workspace is connected. Call the returned `dispose()` when the VM is swapped or the workspace is destroyed. Separating registration from display lets a saved project that contains Guide blocks be loaded initially.

- `Guide.register({id, label, resolve, events})`: registers a target from the host's reference and public port. Duplicate IDs are rejected.
- `show(id, message)`: shows a guide.
- `showAndWait(id, message, {kind: 'click'} | {kind: 'event', event}, options)`: waits for a real click or a registered state change.
- `notify(id, event)`: the host notifies a state change of the current target.
- `hide()` and `dispose()`: clean up the display, listeners, observers, timers and waits.
- `listTargets()`: returns diagnostics such as a missing, hidden or ambiguous target.

The result is `completed / cancelled / unavailable / timeout` with a reason. A wait that depends on a person thinking has no implicit timeout. Only the calls that need one pass `timeoutMs` or an `AbortSignal`. A synthetic click or merely showing Joyride is not counted as completing the real action.

A project cannot pass CSS selectors or HTML. Messages are shown as text. Only targets in the same document are covered, and a separate OS window is out of scope. This is not a mechanism to isolate malicious JavaScript on the same page.

## Scratch and minimal lessons

The extension ID is `kubohiroyaeditorguide`. It provides show, show and wait, close, the result, the reason, whether a target can be guided, a button to the next lesson and its state. The ACTION of a wait block is `click`, `event:workspace.changed` and so on. A wait is released by stopping or switching the project, the target disappearing, stopping only the calling Scratch thread, or the host being disposed.

`Show this sprite at [SIDE] of [TARGET] and say [MESSAGE], then wait for [ACTION]` (the Japanese block text is `このスプライトを [TARGET] の [SIDE] に出し [MESSAGE] と話して [ACTION] を待つ`) shows the calling sprite next to, or at the center of, the UI that the logical name points to. Its appearance, size, direction and effects are taken from the public API of the real VM's renderer, and movement is reflected as a position relative to where the display started. The line is the MESSAGE of this Guide block, shown as text. Speech synthesis and moving the ordinary "say" block are not included. Multiple scenes are called in order from existing broadcast receivers, and the next scene starts after the action is completed.

While shown, the stage-side drawable is hidden temporarily, but the VM's `target.visible` and the saved data are not rewritten. When a wait completes, is interrupted, the target disappears or the host is disposed, it returns to the stage according to the current visibility state. Do not make the guide character double as a normal game sprite for collision detection and the like; prepare a dedicated guide character. This is a temporary change of where it is displayed, not a mechanism that duplicates a sprite into another VM.

## Editing and saving while a guide runs

The sprite and its lines are an independent display with `pointer-events: none`. It does not take focus or keyboard input, and the user can edit other scripts, sprites and other parts of the kamishibai. What waits is the thread that called that Guide, and other scripts keep running. The effect of editing a running script or a shared variable itself is the same as in a normal Scratch VM. There is no feature that protects the running position automatically.

It does not prevent saving the whole project as SB3 or saving to an existing project folder. What is saved is the project data at that moment; it does not save the thread positions or the temporary state of the Guide display to resume midway. No Guide-specific restriction is added to the Git panel's diff review, committing saved changes and the like. Conflict checks and permission checks for saving and Git are handled by the existing packages.

The debugger's log, variable inspection and the like can be used together. Pausing or stepping the whole VM also affects the guide character's VM behavior. Stopping everything or loading a project releases the Guide. For operations that replace the running target, such as checkout, reloading after a pull and opening another project, continuing the same run is not guaranteed. The existing folder integration defers applying external changes while running. Resuming a scene after an independent debugger stop or a branch switch needs separate execution-state management.

The standard targets are `editor.greenFlag`, `sprite.list`, `project.search`, `code.find`, `code.workspace`, `editor.fileMenu`, `editor.pair` and `editor.account`. The last three are the file menu, the pair work button and the account button. `code.find` is "Search (Ctrl+F)" on the code area, and `project.search` is the keyword search across the whole project in the menu bar of the standard layout. If a target is not provided or not shown, the result is `unavailable`. Completing a real action is not the same as achieving a learning goal. The green flag restarts the project, so a lesson that keeps the run going guides the workspace or similar instead.

`examples/guide-intro.ts` generates a minimal SB3 with a receiver that waits for the guide and a clock that keeps running independently of it. It calls the receiver from kamishibai's existing `broadcastMessageAndWait` and resumes the story after the Guide action. This path requires explicitly enabling `dsl4Runtime` and `dsl4BroadcastMessageAndWait` in a supporting version. It does not substitute by extending Custom Action's 30-second timeout. A conversation lesson uses `openGuideLesson` described above.

## The button to the next lesson

`Show a button [LABEL] to the next lesson [PROJECT] (extra features [FEATURES])` (the Japanese block text is `次の教材 [PROJECT] へのボタン [LABEL] を出す（追加機能 [FEATURES]）`) shows a "Next lesson" link at the lower right of the screen. It navigates only when the user presses it, and a project never navigates automatically. The destination is the Editor page that is currently open, with only `project_url` replaced. The language and the startup flags in the current URL are carried over as they are.

- `PROJECT`: the next SB3. Only `https:`, the same origin as the Editor, or loopback `http:` is accepted. A relative URL is resolved from the Editor's page. A URL that contains credentials is rejected.
- `FEATURES`: startup flags to enable additionally. Separate them with spaces or commas, as in `twPlusLocalGit twPlusWorkspaceMinimap`. Only a name that starts with `twPlus` can be set to `1`, and a specification that turns a feature off (`=0`) is rejected.
- `LABEL`: the text of the button. It is shown as text and limited to 40 characters. If empty it is "Next lesson" (shown in Japanese as 「次の教材へ」).
- The button is removed when the project stops, when a project is loaded or switched, on "Close Plus Editor guide" (「Plus Editor 案内を閉じる」) and when the host is disposed.
- `Next lesson button state` (「次の教材ボタンの状態」) returns `shown` or a rejection reason (`insecure-project-url`, `invalid-project-url`, `invalid-feature`, `not-attached` and so on).

The URL is a startup configuration and is not treated as proof of completed learning or of usage rights.

## Verification conditions

Development uses Node 24 or later. React and React DOM are peers. It ships native ESM and CommonJS `.js` for webpack 4, and does not bundle React twice.

`GUIDE_EDITOR_BUILD=/absolute/build GUIDE_KAMISHIBAI_ROOT=/absolute/app npm run test:editor` is a headless integration that uses the pinned Editor's real VM and kamishibai's RuntimeController. The App uses the unmodified source of `45f41d8bae8a0afa674d00da36a98b3090955694`.

This integration verification has three cases. Besides editing, saving, interruption and moving to the next project with an SB3, it opens a real folder, with the compiler both enabled and disabled, and confirms the Git diff display while a guide is shown, folder saving and a local commit of the selected files. Staged changes in other files are kept, and unrelated scripts keep running. Switching branches during a run is rejected by the existing protection. No remote is set on the test repository and nothing is pushed externally.

The debugger stops at a real breakpoint, and the Threads view and resuming are confirmed in both modes. Stepping is confirmed with the compiler disabled. If a Guide target is clicked while paused, the guide display is closed and kamishibai advances once after the VM resumes. No OS picker is shown, and a handle to a test folder is passed to the headless browser.

For a lesson that keeps a guide across tab switches to Git or the debugger, choose a target that stays displayed, such as `project.search`. When the target itself is hidden or disappears, the wait ends with `unavailable`, as the API contract says.

The initial integration verification was based on Editor main `61c2388b0a8fd4e4a03054010fdbf36918ae23d9`, GUI `60b87e2f2503206847f509285aa4de3cee3670c7` and VM `88a2c06e9deb3dd652c52c20daf4f728b387d41d`. Unpublished candidates under development are verified as a local preview and are not published by bypassing the npm-only release check.

## Starting the next tutorial

The next-lesson link adds `autoplay=1` when the current URL has no explicit autoplay setting. An explicit setting such as `autoplay=0` is preserved, together with `screen=editor`, `screen=player` or `screen=fullscreen`, the language and enabled features. Workbench starts the project once after successful loading and view preparation.

Conversation lessons (`twPlusLesson`) open at their first utterance. They do not advance past required actions automatically, and toggling the pop-out guide does not run the current project's green flag.

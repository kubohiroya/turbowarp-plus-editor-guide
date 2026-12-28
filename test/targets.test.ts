// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {Guide} from '../src/core.ts';
import {editorTargets} from '../src/targets.ts';

// Markup copied from the Plus Editor standard layout (class hashes shortened).
const menu = (label: string) => `<div class="menu-bar_menu-bar-item_x"><span class="menu-bar_collapsible-label_x">${label}</span></div>`;
const panel = (active: boolean, l: Record<string, string>) => `<div class="dv-groupview ${active ? 'dv-active-group' : 'dv-inactive-group'}">
    <button class="tw-plus-sprite-layout-menu-trigger" aria-label="${l.layout}"></button>
    <div class="tw-plus-sprite-toolbar-sections">${['code', 'functions', 'calls', 'costumes', 'sounds', 'variables', 'messages']
        .map(section => `<button data-section="${section}"></button>`).join('')}</div>
    <div class="scratchCategoryMenu"><div class="scratchCategoryMenuItem scratchCategoryId-variables">${l.variables}</div></div>
    <button class="tw-palette-menu-button"></button></div>`;
const editor = (l: Record<string, string>, split = false) => `
    <details class="tw-info-menu tw-info-menu__leading"><summary aria-label="${l.info}"><img alt=""></summary></details>
    <div class="menu-bar_file-group_x">${menu(l.file)}${menu(l.edit)}${menu(l.code)}${menu(l.panels)}</div>
    <input class="input_input-form_x tw-info-menu__project-title-field">
    <input type="search" aria-label="${l.search}">
    ${'<div class="tw-project-search__option"></div>'.repeat(9)}
    <button class="editor_stageLauncherAction_x">${l.run}</button>
    <div data-gui-stage></div><div data-tab-panel-id="lesson-source"></div>
    <div class="editor_stageLauncherMenu_x"><button class="tw-icon-menu__trigger"></button></div>
    <div class="stage-display-menu_stage-display-menu_x"><button class="tw-icon-menu__trigger"></button></div>
    <div class="scratchCategoryId-events"></div><div class="scratchCategoryId-kubohiroyaeditorguide"></div>
    <button data-guide-help="notes"></button><button data-guide-help="references"></button>
    <label class="tw-lesson-toggle"></label>
    <button class="tw-pair-trigger"></button><button class="tw-pair-account-trigger"></button>
    ${split ? panel(false, l) : ''}${panel(true, l)}
    <div class="editor_drawer-view-bar_x">${['sprites', 'project', 'git-history', 'agents']
        .map(view => `<button data-drawer-view="${view}"></button>`).join('')}</div>
    <div class="editor_target-list-tools_x"><button aria-label="${l.sprites}"></button></div>
    <div class="sprite-selector_items-wrapper_x"></div><button aria-label="${l.pin}"></button>
    <img class="green-flag_green-flag_x"><input class="sa-find-input"><div id="workspace"></div><div class="tw-variable-panel"></div>
    <div class="twgit-history-view"><div class="twgit-graph"></div></div>
    <dialog open data-twpe-document-pane><div class="twpe-yaml-source-preview"><textarea></textarea></div></dialog>
    <dialog open class="tw-plus-dialog twgit-comparison"><div class="twgit-block-diff-side"></div><div class="twgit-block-diff-side"></div>
        <button data-twgit-action="open"></button></dialog>`;
const ja = {info: 'TurboWarp Plus プロジェクト情報', file: 'ファイル', edit: '編集', code: 'コード', panels: 'パネル', search: '作品全体を検索',
    run: '実行画面を開く', layout: '編集パネルのレイアウト', variables: '変数', sprites: 'スプライトを検索', pin: 'スプライト一覧を固定表示'};
const en = {info: 'TurboWarp Plus project information', file: 'File', edit: 'Edit', code: 'Code', panels: 'Panels', search: 'Search project',
    run: 'Open run view', layout: 'Editor panel layout', variables: 'Variables', sprites: 'Search sprites', pin: 'Pin sprite list'};

function resolveAll(t: TestContext, html: string) {
    const dom = new JSDOM(html);
    t.after(() => dom.window.close());
    const document = dom.window.document;
    const workspace = document.getElementById('workspace')!;
    const targets = editorTargets(document, () => ({getInjectionDiv: () => workspace}));
    const guide = new Guide(document);
    t.after(() => guide.dispose());
    for (const target of targets) guide.register(target);
    return {document, resolved: Object.fromEntries(targets.map(target => {
        const found = target.resolve();
        return [target.id, found === null ? [] : Array.isArray(found) ? found : [found]] as const;
    }))};
}

for (const [locale, labels] of [['ja', ja], ['en', en]] as const) {
    test(`every editor target resolves to exactly one element (${locale})`, t => {
        const {resolved} = resolveAll(t, editor(labels));
        assert.equal(Object.keys(resolved).length, 55);
        for (const [id, found] of Object.entries(resolved)) assert.equal(found.length, 1, id);
        assert.equal(resolved['editor.pair']![0], resolved['editor.panelMenu']![0], 'pairing starts from the Panels menu');
        assert.equal(resolved['editor.editMenu']![0]!.textContent, labels.edit);
        assert.equal(resolved['editor.codeMenu']![0]!.textContent, labels.code);
        assert.equal((resolved['panel.costumes']![0] as HTMLElement).dataset.section, 'costumes');
        assert.equal((resolved['drawer.gitHistory']![0] as HTMLElement).dataset.drawerView, 'git-history');
    });
}

test('a split editor panel points to the active panel only', t => {
    const {resolved} = resolveAll(t, editor(ja, true));
    for (const id of ['panel.layout', 'panel.code', 'panel.variables', 'palette.categories', 'palette.variables', 'palette.menu']) {
        assert.equal(resolved[id]!.length, 1, id);
        assert.ok(resolved[id]![0]!.closest('.dv-active-group'), id);
    }
});

test('existing target names stay available for published lessons', t => {
    const {resolved} = resolveAll(t, editor(ja));
    for (const id of ['editor.fileMenu', 'editor.pair', 'editor.account', 'editor.greenFlag', 'sprite.list',
        'project.search', 'code.find', 'code.workspace']) assert.ok(id in resolved, id);
});

// SPDX-License-Identifier: MPL-2.0
import type {GuideTarget} from './core.js';

/** What holds a comparison: the dialog of a link, or the Git panel. */
export const comparison = ':is(dialog.twgit-comparison[open], .twgit-element-view)';

interface WorkspaceDiv {getInjectionDiv?(): HTMLElement}

/**
 * Own GUI target matching here; callers only provide public DOM and Blockly ports.
 * Prefer stable attributes (data-section, data-drawer-view) over labels. Where a label
 * is the only handle, match both Japanese and English.
 */
export function editorTargets(document: Document, getWorkspace: () => WorkspaceDiv | undefined): GuideTarget[] {
    const all = (selector: string) => [...document.querySelectorAll(selector)];
    // A split editor panel repeats its toolbar. Point to the panel the learner is using.
    const inPanel = (selector: string) => () => {
        const found = all(selector);
        return found.length <= 1 ? found : found.filter(element => element.closest('.dv-active-group'));
    };
    const menu = (...names: string[]) => () => all('[class*="menu-bar_file-group"] [class*="menu-bar_collapsible-label"]')
        .filter(element => names.includes(element.textContent?.trim() || ''))
        .map(element => element.parentElement!).filter(Boolean);
    const shown = (selector: string) => all(selector).filter(element =>
        !element.closest('[hidden], [aria-hidden="true"], [inert]') && element.getClientRects().length > 0);
    const panelMenu = menu('パネル', 'Panels');
    /**
     * The pair programming panel is opened from the Panels menu, and its button stays in the menu bar only while
     * the work is going on. Point to the next thing to press until the panel is open, and then to the panel.
     */
    const pair = () => {
        const [panel] = shown('.tw-pair-panel');
        if (panel) return [panel];
        const name = /^(?:ペアプログラミング|Pair programming)$/i;
        const [item] = shown('.tw-project-file-menu__submenu-trigger')
            .filter(element => name.test(element.textContent?.trim() || ''));
        if (item?.getAttribute('aria-expanded') === 'true') {
            const [drawer] = shown('.tw-project-file-menu__submenu-items [role="menuitemradio"]').filter(element =>
                element.closest('.tw-project-file-menu__submenu') === item.closest('.tw-project-file-menu__submenu') &&
                /(?:引出しで表示|Show in the drawer)$/.test(element.textContent?.trim() || ''));
            if (drawer) return [drawer];
        }
        if (item) return [item];
        const button = shown('button.tw-pair-trigger');
        return button.length ? button : panelMenu();
    };
    const labelled = (...labels: string[]) => labels.map(label => `[aria-label="${label}"]`).join(', ');
    return [
        {id: 'editor.fileMenu', label: 'ファイルメニュー / File menu', resolve: menu('ファイル', 'File')},
        {id: 'editor.editMenu', label: '編集メニュー / Edit menu', resolve: menu('編集', 'Edit')},
        {id: 'editor.codeMenu', label: 'コードメニュー / Code menu', resolve: menu('コード', 'Code')},
        {id: 'editor.panelMenu', label: 'パネルメニュー / Panels menu', resolve: panelMenu},
        {id: 'editor.logo', label: 'TurboWarp Plus メニュー / TurboWarp Plus menu',
            resolve: () => all('details.tw-info-menu__leading > summary')},
        {id: 'editor.projectTitle', label: '作品のタイトル / Project title',
            resolve: () => all('input.tw-info-menu__project-title-field')},
        {id: 'editor.runView', label: '実行画面を開く / Open run view',
            resolve: () => all('button[class*="editor_stageLauncherAction"]')},
        {id: 'editor.stage', label: 'ステージ / Stage', resolve: () => all('[data-gui-stage]')},
        {id: 'editor.runMenu', label: '実行画面の開き方 / Open stage menu',
            resolve: () => all('[class*="editor_stageLauncherMenu"] > .tw-icon-menu__trigger')},
        {id: 'editor.displayMenu', label: '実行画面の表示 / Stage display',
            resolve: () => all('[class*="stage-display-menu_stage-display-menu"] > .tw-icon-menu__trigger')},
        {id: 'editor.sourceTab', label: '教材の台本 / Lesson source', resolve: () => all('[data-tab-panel-id="lesson-source"]')},
        {id: 'palette.events', label: 'イベント / Events', resolve: inPanel('.scratchCategoryId-events')},
        {id: 'palette.guide', label: 'エディター案内 / Editor guide', resolve: inPanel('.scratchCategoryId-kubohiroyaeditorguide')},
        {id: 'tutorial.references', label: '参考 / References', resolve: () => all('button[data-guide-help="references"]:enabled')},
        {id: 'tutorial.notes', label: '解説 / Explanation', resolve: () => all('button[data-guide-help="notes"]')},
        {id: 'tutorial.toggle', label: 'とびだすガイド / Pop-out guide',
            resolve: () => all('.plus-tutorial-chat header label, .tw-lesson-toggle')},
        {id: 'editor.pair', label: 'ペアプログラミング / Pair programming',
            resolve: pair},
        {id: 'editor.account', label: 'アカウント / Accounts',
            resolve: () => all('button.tw-pair-account-trigger')},
        {id: 'editor.greenFlag', label: '緑の旗 / Green flag',
            resolve: () => all('[data-testid="green-flag"], img[class*="green-flag_green-flag"]')},
        {id: 'sprite.list', label: 'スプライト一覧 / Sprites',
            resolve: () => all('[class*="sprite-selector_items-wrapper"]')},
        {id: 'sprite.search', label: 'スプライトを検索 / Search sprites',
            resolve: () => all(`[class*="target-list-tools"] :is(${labelled('スプライトを検索', 'Search sprites')})`)},
        {id: 'sprite.pin', label: 'スプライト一覧の引き出しのピン / Pin of the sprite drawer',
            resolve: () => all(labelled('スプライト一覧を固定表示', 'Pin sprite list'))},
        {id: 'document.text', label: '開いた文書のテキスト / Text of the open document',
            resolve: () => all('[data-twpe-document-pane] .twpe-yaml-source-preview textarea')},
        {id: 'drawer.sprites', label: 'スプライト一覧の引き出し / Sprite drawer',
            resolve: () => all('button[data-drawer-view="sprites"]')},
        {id: 'drawer.projectFolder', label: 'プロジェクトフォルダ / Project folder',
            resolve: () => all('button[data-drawer-view="project"]')},
        {id: 'drawer.gitHistory', label: 'Git 履歴 / Git history',
            resolve: () => all('button[data-drawer-view="git-history"]')},
        {id: 'drawer.agents', label: 'AI エージェント / AI agents',
            resolve: () => all('button[data-drawer-view="agents"]')},
        {id: 'project.search', label: '作品全体からのキーワード検索 / Project-wide keyword search',
            resolve: () => all('input[aria-label="作品全体を検索"], input[aria-label="Search project"]')},
        // Results are numbered because a guide target must be exactly one element.
        ...Array.from({length: 9}, (_, index) => ({id: 'project.searchResult.' + (index + 1),
            label: `検索結果 ${index + 1} / Search result ${index + 1}`, resolve: () => all('.tw-project-search__option').slice(index, index + 1)})),
        {id: 'git.history', label: '作品の履歴 / Project history', resolve: () => all('.twgit-history-view .twgit-graph')},
        // The comparison a link opens with `compare_url`, or the Git panel shows for a version.
        // point.ts finds the changed blocks in it, which are SVG.
        ...([['before', '変更前のブロック / Blocks before', 0], ['after', '変更後のブロック / Blocks after', 1]] as const).map(([side, label, index]) =>
            ({id: 'diff.' + side, label, resolve: () => all(`${comparison} .twgit-block-diff-side`).slice(index, index + 1)})),
        {id: 'diff.close', label: '作品を見る / View project',
            resolve: () => all('dialog.twgit-comparison[open] button[data-twgit-action="open"]')},
        {id: 'panel.layout', label: '編集パネルのレイアウト / Editor panel layout',
            resolve: inPanel('button.tw-plus-sprite-layout-menu-trigger')},
        ...([['code', '自由配置 / Free layout'], ['functions', 'ハット・関数一覧 / Hats and functions'],
            ['calls', '呼び出し関係 / Calls'], ['costumes', 'コスチューム画像 / Costumes'], ['sounds', '音 / Sounds'],
            ['variables', '変数 / Variables'], ['messages', 'メッセージ / Messages']] as const).map(([section, label]) =>
            ({id: 'panel.' + section, label, resolve: inPanel(`button[data-section="${section}"]`)})),
        {id: 'palette.categories', label: 'ブロックのカテゴリ / Block categories', resolve: () =>
            inPanel('.scratchCategoryMenu')().map(menu => menu.closest('.blocklyToolboxDiv') ?? menu)},
        {id: 'palette.variables', label: '変数のカテゴリ / Variables category', resolve: inPanel('.scratchCategoryId-variables')},
        {id: 'palette.menu', label: 'ブロックパレットの設定 / Block palette settings', resolve: inPanel('button.tw-palette-menu-button')},
        {id: 'variables.panel', label: '変数パネル / Variable panel', resolve: () => all('.tw-variable-panel')},
        {id: 'code.find', label: 'コードの検索 / Find in code',
            resolve: () => all('input.sa-find-input')},
        {id: 'code.workspace', label: 'コード / Code', events: ['workspace.changed'],
            resolve: () => getWorkspace()?.getInjectionDiv?.() || null}
    ];
}

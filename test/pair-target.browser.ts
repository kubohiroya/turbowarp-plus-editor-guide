// SPDX-License-Identifier: MPL-2.0
// `editor.pair` follows the learner from the Panels menu to the open panel. Markup copied from Plus Editor 0.5.14.
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const entry = (label: string, id: number, [drawer, tab, none]: readonly string[]) => `<li class="menu_menu-item_x">
    <div class="tw-project-file-menu__submenu"><button type="button" class="tw-project-file-menu__submenu-trigger"
        aria-expanded="false" aria-controls="tw-project-file-submenu-${id}"><img alt="">${label}</button>
    <ul id="tw-project-file-submenu-${id}" class="tw-project-file-menu__submenu-items" hidden>${[drawer, tab, none].map(text =>
        `<li><button class="tw-edit-menu__command" type="button" role="menuitemradio" aria-checked="false">
            <span class="tw-code-menu__check" aria-hidden="true">${text === none ? '✓' : ''}</span><span>${text}</span></button></li>`).join('')}</ul></div></li>`;
const languages = {
    ja: {panels: 'パネル', pair: 'ペアプログラミング', other: 'デバッガー', places: ['引出しで表示', 'タブで表示', '表示しない']},
    en: {panels: 'Panels', pair: 'Pair programming', other: 'Debugger', places: ['Show in the drawer', 'Show in a tab', 'Do not show']}
} as const;

test('the pair target leads from the Panels menu to the panel in the drawer', async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `
        import {Guide} from './src/core.ts';
        import {editorTargets} from './src/targets.ts';
        const guide = new Guide(document);
        for (const target of editorTargets(document, () => undefined)) guide.register(target);
        window.where = () => {
            const found = guide.resolveTarget('editor.pair');
            return 'element' in found ? found.element.dataset.name ?? found.element.textContent.trim().replace(/^✓/, '') : found.reason;
        };
    `}, bundle: true, write: false, platform: 'browser'});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    for (const [locale, words] of Object.entries(languages)) {
        const page = await browser.newPage();
        await page.setContent(`<div class="menu-bar_file-group_x"><div data-name="menu"><span class="menu-bar_collapsible-label_x">${words.panels}</span></div></div>
            <ul id="list" hidden>${entry(words.other, 1, words.places)}${entry(words.pair, 2, words.places)}</ul>
            <button class="tw-pair-trigger" data-name="button" hidden>2</button>
            <aside data-panel-drawer="pair-programming" hidden><div class="tw-pair-panel" data-name="panel">…</div></aside>`);
        await page.addScriptTag({content: bundle.outputFiles[0]!.text});
        const where = () => page.evaluate(() => (window as any).where());
        const set = (selector: string, hidden: boolean) => page.locator(selector).evaluate((element, value) => {
            (element as HTMLElement).hidden = value;
            if (element.matches('.tw-project-file-menu__submenu-items')) element.previousElementSibling!.setAttribute('aria-expanded', String(!value));
        }, hidden);
        assert.equal(await where(), 'menu', `${locale}: nothing is open`);
        await set('#list', false);
        assert.equal(await where(), words.pair, `${locale}: the menu is open`);
        await set('#tw-project-file-submenu-1', false);
        assert.equal(await where(), words.pair, `${locale}: the places of another panel do not count`);
        await set('#tw-project-file-submenu-1', true);
        await set('#tw-project-file-submenu-2', false);
        assert.equal(await where(), words.places[0], `${locale}: the places of the panel are open`);
        await set('#list', true);
        await set('aside', false);
        assert.equal(await where(), 'panel', `${locale}: the panel is open`);
        await set('aside', true);
        await set('.tw-pair-trigger', false);
        assert.equal(await where(), 'button', `${locale}: the work is going on and the panel is closed`);
        await set('aside', false);
        assert.equal(await where(), 'panel', `${locale}: the panel is open during the work`);
        await page.close();
    }
});

// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

async function openLesson(t: TestContext) {
    const bundle = await build({stdin: {loader: 'tsx', resolveDir: process.cwd(), contents: `
        import React from 'react';
        import ReactDOM from 'react-dom';
        import {LessonView} from './src/lesson-view';
        import {LessonController} from './src/lesson';
        const load = async () => {throw new Error('Unexpected sprite import')};
        const actor = name => ({name, icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>', load});
        const root = document.querySelector('main');
        const urls = ['https://help.test/a', 'https://help.test/a', 'https://help.test/b', 'javascript:alert(1)'];
        window.mount = (mode) => {
            ReactDOM.unmountComponentAtNode(root);
            const links = urls.slice(mode === 'none' ? -1 : 0, mode === 'one' ? 2 : undefined)
                .map((url, i) => ({url, label:'資料'+i}));
            const lesson = {id:'test', title:'練習の進め方', summary:'この単元の要点', sprite:{load},
                actors:{pura:actor('プラ'),moko:actor('モコ')},
                simulator: mode === 'linked' ? 'https://help.test/turbowarp-plus-guides-git/history-lab.html#branch' :
                    mode === 'git' ? 'https://help.test/history-lab.html?unit=8#branch' : undefined,
                diagrams: mode === 'git' ? ['Gitの機能','Git・GitHubの用語','Plus Editorの機能','FAQ']
                    .map((category,i) => ({category, title:'図'+i,
                        description:['この単元の要点','変更前 → 編集中 → 変更後','説明2','説明3'][i],
                        src:'https://help.test/assets/'+i+'.gif', captions:['変更前','編集中','変更後']})) : undefined,
                sections:['動機','機能','使い方','補足'].map((title,i)=>({id:String(i),title,
                steps:Array.from({length:5},(_,j)=>({id:i+'-'+j,actor:'pura',text:title+'の例'+j+'。'.repeat(15),
                    placement:{pura:{target:'code.workspace'},moko:{target:'sprite.list'}},links:i===2?links:[]}))}))};
            const c = new LessonController(lesson,{runtime:{targets:[]},addSprite:load,setEditingTarget(){}},{});
            ReactDOM.render(<LessonView controller={c} onClose={()=>{window.closedLesson=true}}/>,root);
        };
        window.addEventListener('keydown', e => {
            if(e.key==='Escape' && !e.target.closest('[role="dialog"]')){
                e.preventDefault(); e.stopImmediatePropagation(); window.settingsOpened=true;
            }
        }, true);
        window.mount('many');
    `}, bundle: true, write: false, platform: 'browser', define: {'process.env.NODE_ENV': '"production"'}});
    const browser = await chromium.launch({headless:true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 320, height: 610}});
    page.setDefaultTimeout(4500);
    await page.context().route('https://help.test/**', r => r.fulfill({contentType: 'text/html', body: 'OK'}));
    await page.goto('https://help.test/editor.html');
    await page.setContent('<!doctype html><meta charset="utf-8"><main style="width:100%;height:580px"></main>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const button = (name: string) => page.getByRole('button', {name, exact:true});
    const dialog = page.getByRole('dialog');
    const line = page.locator('[data-line-id][aria-current=true]');
    const log = page.locator('.tw-lesson-log');
    return {page, button, dialog, line, log};
}

test('lesson help keeps the current line and scroll, isolates keys and opens safe links in new tabs', async t => {
    const {page, button, dialog, line, log} = await openLesson(t);
    for (let i=0; i<9; i++) await button('次 →').click();
    const current = await line.getAttribute('data-line-id');
    await log.evaluate(el => {el.scrollTop = 30; el.dispatchEvent(new Event('scroll'));});
    const before = await log.evaluate(el => el.scrollTop);
    await button('解説').press('Enter');
    await dialog.waitFor();
    assert.equal(await dialog.locator('figure').count(), 0);
    assert.match(await dialog.innerText(), /この単元の要点[\s\S]*操作の流れ[\s\S]*確認すること/);
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    assert.equal(await page.evaluate(() => !!((window as any).closedLesson || (window as any).settingsOpened)), false);
    assert.equal(await button('解説').evaluate(el => el === document.activeElement),true);
    assert.equal(await line.getAttribute('data-line-id'),current);
    assert.equal(await log.evaluate(el=>el.scrollTop),before);
    await button('参考').click();
    assert.equal(await dialog.locator('a').count(),2);
    const [reference] = await Promise.all([page.waitForEvent('popup'), dialog.locator('a').last().click()]);
    await reference.waitForLoadState();
    assert.equal(reference.url(),'https://help.test/b');
    assert.equal(await reference.evaluate(() => window.opener === null), true);
    await reference.close();
    await button('閉じる').click();
    assert.equal(await line.getAttribute('data-line-id'),current);
    await page.evaluate(() => (window as any).mount('one'));
    const [single] = await Promise.all([page.waitForEvent('popup'), button('参考').click()]);
    await single.waitForLoadState();
    assert.equal(single.url(),'https://help.test/a');
    assert.equal(await single.evaluate(() => window.opener === null), true);
    await single.close();
    assert.equal(await dialog.count(),0);
    await page.evaluate(() => (window as any).mount('none'));
    assert.ok(await button('参考').isDisabled());
    assert.ok(await page.locator('.tw-lesson-footer').evaluate(el => el.scrollWidth <= el.clientWidth));
});

test('only the selected diagram loads in notes, with automatic animation, reduced motion and caption fallback', async t => {
    const {page, button, dialog, line, log} = await openLesson(t);
    const requests: string[] = [];
    await page.route('https://help.test/assets/*.gif', route => {
        const url = route.request().url();
        requests.push(url);
        if (url.endsWith('3.gif')) return route.fulfill({status: 404});
        return route.fulfill({contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')});
    });
    await page.evaluate(() => (window as any).mount('git'));
    for (let i = 0; i < 9; i++) await button('次 →').click();
    const current = await line.getAttribute('data-line-id');
    await log.evaluate(el => {el.scrollTop = 30; el.dispatchEvent(new Event('scroll'));});
    const before = await log.evaluate(el => el.scrollTop);
    await button('参考').click();
    await dialog.locator('a').first().waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(requests, []);
    await button('解説').press('Enter');
    const image = dialog.getByRole('img');
    await image.evaluate(el => (el as HTMLImageElement).decode());
    assert.deepEqual(requests, ['https://help.test/assets/0.gif']);
    assert.equal(await image.getAttribute('alt'), '変更前 → 編集中 → 変更後');
    assert.equal(await dialog.getByText('この単元の要点', {exact:true}).count(), 1);
    assert.equal(await dialog.locator('figure button').count(), 4);
    assert.equal(await dialog.locator('figure a[download]').count(), 0);
    await page.emulateMedia({reducedMotion: 'reduce'});
    const still = dialog.locator('canvas');
    await still.waitFor();
    assert.equal(await dialog.locator('img').count(), 0);
    await button('Git・GitHubの用語').press('Enter');
    await still.waitFor();
    assert.equal(await button('Git・GitHubの用語').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(await dialog.locator('figcaption li').allTextContents(), ['変更前','編集中','変更後']);
    assert.doesNotMatch(await dialog.locator('figcaption').innerText(), /→/);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await image.evaluate(el => (el as HTMLImageElement).decode());
    assert.ok((await image.getAttribute('src'))!.endsWith('1.gif'));
    assert.equal(await dialog.locator('figcaption').innerText(), '変更前 → 編集中 → 変更後');
    await page.emulateMedia({reducedMotion: 'reduce'});
    await still.waitFor();
    await button('FAQ').click();
    await dialog.getByRole('status').waitFor();
    assert.match(await dialog.innerText(), /図解を読み込めませんでした[\s\S]*変更後[\s\S]*説明3[\s\S]*要点/);
    await button('Plus Editorの機能').press('Space');
    await still.waitFor();
    assert.ok(await dialog.locator('.tw-help-body').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press('Escape');
    assert.equal(await line.getAttribute('data-line-id'), current);
    assert.equal(await log.evaluate(el => el.scrollTop), before);
    await button('解説').click();
    await still.waitFor();
    assert.equal(await dialog.locator('img').count(), 0);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await image.waitFor();
    await button('閉じる').click();
    assert.equal(await dialog.count(), 0);
});

test('practice opens the unit in a separate tab without moving the current line', async t => {
    const {page, line} = await openLesson(t);
    const trigger = page.locator('[data-guide-help="simulator"]');
    assert.equal(await trigger.count(), 0);
    await page.evaluate(() => (window as any).mount('git'));
    const before = await line.getAttribute('data-line-id');
    const opened = page.context().waitForEvent('page');
    await trigger.click();
    const tab = await opened;
    await tab.waitForURL('https://help.test/history-lab.html?unit=8#branch');
    assert.equal(await tab.evaluate(() => window.opener === null), true);
    await tab.close();
    assert.equal(await line.getAttribute('data-line-id'), before);
    await page.evaluate(() => (window as any).mount('none'));
    assert.equal(await trigger.count(), 0);
});

test('a matching simulator result adds a reflection and lets the learner continue once', async t => {
    const {page, dialog, line} = await openLesson(t);
    await page.evaluate(() => (window as any).mount('linked'));
    const before = await line.getAttribute('data-line-id');
    const opened = page.context().waitForEvent('page');
    await page.locator('[data-guide-help=simulator]').click();
    const tab = await opened;
    await tab.waitForLoadState();
    await tab.evaluate(() => {
        const channel = new BroadcastChannel('git-practice-' + new URL(location.href).searchParams.get('practice'));
        channel.postMessage({route: location.pathname + '#merge', prompt: 'wrong unit'});
        channel.postMessage({route: location.pathname + location.hash, prompt: '枝の出発点はどこ？'});
        channel.close();
    });
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /枝の出発点/);
    assert.equal(await line.getAttribute('data-line-id'), before);
    await dialog.locator('[data-guide-result] button').click();
    assert.notEqual(await line.getAttribute('data-line-id'), before);
    assert.equal(await dialog.count(), 0);
});

test('the English help buttons share one row with the stage button in a narrow run view', async t => {
    const bundle = await build({stdin: {loader: 'tsx', resolveDir: process.cwd(), contents: `
        import React from 'react';
        import ReactDOM from 'react-dom';
        import {LessonHelp} from './src/lesson-help-view';
        const lesson = {id:'test', title:'Test', summary:'', sections:[]};
        window.show = (ja, simulator) => ReactDOM.render(<LessonHelp lesson={{...lesson, simulator}} ja={ja}/>, document.querySelector('.plus-tutorial-toolbar > span'));
    `}, bundle: true, write: false, platform: 'browser', define: {'process.env.NODE_ENV': '"production"'}});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    // Practising needs an origin; its page opens in a new tab and is not part of this test.
    await page.context().route('https://help.test/**', route => route.fulfill({contentType: 'text/html', body: ''}));
    await page.goto('https://help.test/');
    // The toolbar and its rules follow the editor (turbowarp-plus-editor-workbench, src/editor.css).
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
        .plus-tutorial-toolbar{container-type:inline-size;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;white-space:nowrap}
        .plus-tutorial-toolbar button{font:600 12px/1.6 sans-serif;border:1px solid;border-radius:16px;padding:4px 10px;flex:0 0 auto}
        .plus-tutorial-toolbar>button{order:1;min-inline-size:7em}
        label{display:inline-flex;align-items:center;gap:4px;min-height:28px;font:600 12px/1.4 sans-serif}label input{margin:0}
        @container (max-width:340px){label span span{display:none}}
        @container (max-width:290px){label span{display:none}label::after{content:"↗"}}
        </style><div class="plus-tutorial-toolbar"><button>Stage</button><span></span><label><span><span>Pop-out </span>guide</span><input type="checkbox"></label></div>`);
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    for (const ja of [false, true]) for (const width of [259, 288, 368, 440]) {
        await page.evaluate(({ja, width}) => {
            document.querySelector<HTMLElement>('.plus-tutorial-toolbar')!.style.width = width + 'px';
            (window as any).show(ja);
        }, {ja, width});
        const rows = await page.locator('.plus-tutorial-toolbar').locator('button, label').evaluateAll(items =>
            items.map(item => {const {y, height} = item.getBoundingClientRect(); return y + height / 2;}));
        assert.equal(rows.length, 4);
        assert.ok(Math.max(...rows) - Math.min(...rows) < 1, `${ja ? 'ja' : 'en'} ${width}px: ${rows}`);
        // The references lose their visible label only where it does not fit, never their name.
        const references = page.getByRole('button', {name: ja ? '参考' : 'References', exact: true});
        assert.equal((await references.locator('span').boundingBox())!.width > 1, ja || width > 285);
        const explanation = (await page.getByRole('button', {name: ja ? '解説' : 'Explanation', exact: true}).boundingBox())!;
        assert.ok(explanation.width > 40 && Math.abs((await references.boundingBox())!.height - explanation.height) < 3);
    }
    for (const name of ['解説', '参考']) assert.equal(await page.getByRole('button', {name}).locator('svg').isVisible(), true);
    // The Git course adds a practice button, whose label grows while practising. Everything still fits on a 1280px screen.
    const toolbar = page.locator('.plus-tutorial-toolbar');
    const stage = toolbar.locator('> button');
    for (const ja of [true, false]) for (const width of [259, 288, 310, 345, 368, 425, 440, 476, 560]) {
        const where = `${ja ? 'ja' : 'en'} with practice ${width}px`;
        // The label of this test's checkbox is English, so the Japanese row is only right where that label is hidden.
        if (ja && width > 288) continue;
        await page.evaluate(({ja, width}) => {
            document.querySelector<HTMLElement>('.plus-tutorial-toolbar')!.style.width = width + 'px';
            (window as any).show(ja, 'https://help.test/turbowarp-plus-guides-git/history-lab.html?' + ja + width);
        }, {ja, width});
        const practice = page.locator('[data-guide-help=simulator]');
        // The Japanese row is full at 259px while practising, so whether it fits there depends on the font.
        for (const waiting of ja ? [false] : [false, true]) {
            if (waiting) await practice.click();
            const label = ja ? '練習 ↗' : waiting ? 'Practicing ↗' : 'Practice ↗';
            await page.getByRole('button', {name: label, exact: true}).waitFor();
            const places: number[] = [];
            for (const text of ja ? ['会話に戻る', 'ステージ'] : ['Show chat', 'Stage']) {
                await stage.evaluate((button, text) => {button.textContent = text;}, text);
                const rows = await toolbar.locator('button, label').evaluateAll(items =>
                    items.map(item => {const {y, height} = item.getBoundingClientRect(); return y + height / 2;}));
                assert.equal(rows.length, 5);
                assert.ok(Math.max(...rows) - Math.min(...rows) < 1, `${where} ${label}: ${rows}`);
                places.push((await stage.boundingBox())!.x);
            }
            assert.ok(Math.abs(places[0]! - places[1]!) < 1.5, `${where} ${label}: ${places}`);
        }
        // The lessons mention these two by name, so nothing hides or cuts their words.
        if (!ja) for (const name of ['simulator', 'notes']) {
            assert.equal(await page.locator(`[data-guide-help=${name}]`).evaluate(button => {
                const word = document.createRange();
                word.selectNode([...button.childNodes].find(node => node.nodeType === 3)!);
                const inner = word.getBoundingClientRect(), outer = button.getBoundingClientRect();
                return inner.width > 40 && inner.left >= outer.left && inner.right <= outer.right;
            }), true, `${where} ${name}`);
        }
        await page.getByRole('button', {name: ja ? '参考' : 'References', exact: true}).waitFor();
    }
});

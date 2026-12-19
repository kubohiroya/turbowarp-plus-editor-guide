// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('lesson help keeps the current line and scroll, isolates keys and opens safe links in new tabs', async t => {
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
    await page.setContent('<!doctype html><meta charset="utf-8"><main style="width:100%;height:580px"></main>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const button = (name: string) => page.getByRole('button', {name, exact:true});
    const dialog = page.getByRole('dialog');
    const line = page.locator('[data-line-id][aria-current=true]');
    const log = page.locator('.tw-lesson-log');
    for (let i=0; i<9; i++) await button('次 →').click();
    const current = await line.getAttribute('data-line-id');
    await log.evaluate(el => {el.scrollTop = 30; el.dispatchEvent(new Event('scroll'));});
    const before = await log.evaluate(el => el.scrollTop);
    await button('解説').press('Enter');
    await dialog.waitFor();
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

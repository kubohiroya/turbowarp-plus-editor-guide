// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('conversation preserves reading position, reveals section changes and survives a narrow viewport', async t => {
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'tsx', contents: `
        import React from 'react'; import ReactDOM from 'react-dom';
        import {LessonController} from './src/lesson'; import {LessonView} from './src/lesson-view';
        const load = async () => {throw new Error('Reading must not import sprites');};
        const actors = {pura:{name:'プラ',icon:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',load},
            moko:{name:'モコ',icon:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',load}};
        const controller = new LessonController({id:'reading',title:'会話とエディタを読み比べる',summary:'会話を読み返しながら、実際の操作場所を確認します。',
            actors,sprite:{load},sections:Array.from({length:4},(_,s)=>({id:String(s),title:String(s),
                steps:Array.from({length:4},(_,a)=>({id:s+':'+a,actor:a%2?'pura':'moko',
                    text:s+':'+a+' 会話を読みながら、エディタで操作する場所と期待する結果を確認します。'.repeat(4),
                    placement:{pura:{target:'code.workspace'},moko:{target:'sprite.list'}}}))}))},
            {runtime:{targets:[]},addSprite:load,setEditingTarget(){}},{});
        ReactDOM.render(<LessonView controller={controller}/>,document.getElementById('root'));
    `}, bundle: true, write: false, platform: 'browser', target: 'es2017', define: {'process.env.NODE_ENV': '"production"'}});
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1000, height: 900}});
    await page.setContent('<!doctype html><meta charset="utf-8"><div id="root" style="width:min(560px,calc(100vw - 32px));height:680px"></div>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const log = page.locator('.tw-lesson-log');
    const next = page.getByRole('button', {name: '次 →', exact: true});
    for (let i = 0; i < 8; i++) await next.click();
    await log.evaluate(element => {element.scrollTop = 40; element.dispatchEvent(new Event('scroll'));});
    const before = await log.evaluate(element => element.scrollTop);
    await next.click();
    assert.ok(Math.abs(await log.evaluate(element => element.scrollTop) - before) < 2);
    for (let i = 0; i < 5; i++) await next.click();
    await page.getByRole('button', {name: '1 動機', exact: true}).click();
    await page.getByRole('button', {name: '1 動機', exact: true}).press('ArrowDown');
    assert.equal(await page.getByRole('button', {name: '2 機能', exact: true}).evaluate(element => document.activeElement === element), true);
    const visible = () => page.waitForFunction(() => {
        const current = document.querySelector('.tw-lesson-message[aria-current=true] .tw-lesson-bubble')!.getBoundingClientRect();
        const log = document.querySelector('.tw-lesson-log')!.getBoundingClientRect();
        return current.top >= log.top && current.top < log.bottom;
    });
    await visible();
    await page.setViewportSize({width: 390, height: 844}); await visible();
    assert.ok(await page.locator('.tw-lesson').evaluate(element => element.scrollWidth <= element.clientWidth));
    assert.equal(await page.getByRole('checkbox', {name: 'とびだすガイド'}).isChecked(), false);
    await page.getByRole('button', {name: '会話の末尾へ ↓'}).click();
    await page.setViewportSize({width: 1000, height: 900});
    await page.waitForFunction(() => {
        const log = document.querySelector('.tw-lesson-log')!;
        return log.scrollHeight - log.scrollTop - log.clientHeight < 2;
    });
});

test('a pending, declined or superseded layout switch never mounts a lesson or imports sprites', async t => {
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'tsx', contents: `
        import {attachEditorGuide, openGuideLesson} from './src/host';
        const decisions = [];
        const load = async () => {throw new Error('Unexpected import');};
        const vm = {runtime: {targets: []}, addSprite: load, editingTarget: {}, setEditingTarget() {},
            extensionManager: {addBuiltinExtension() {}, isExtensionLoaded: () => true}};
        const attachment = attachEditorGuide({vm, document, targets: [], locale: 'ja',
            requestTutorialLayout: current => new Promise(resolve => decisions.push({resolve, current}))});
        const open = id => openGuideLesson(vm, {id, title: id, summary: '概要', sprite: {load},
            actors: {pura: {name: 'プラ', load}, moko: {name: 'モコ', load}},
            sections: [0,1,2,3].map(s => ({id: String(s), title: String(s), steps: [
                {id: String(s), actor: 'pura', text: '案内', placement: {pura: {target:'a'}, moko: {target:'b'}}}
            ]}))});
        window.testLayout = {open, decisions, attachment};
    `}, bundle: true, write: false, platform: 'browser', target: 'es2017', define: {'process.env.NODE_ENV': '"production"'}});
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent('<body></body>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const result = await page.evaluate(async () => {
        const {open, decisions, attachment} = (window as any).testLayout;
        await attachment.ready;
        const visible = () => !!document.querySelector('[data-tw-guide-lesson-window]');
        open('first');
        const pending = visible();
        decisions[0].resolve(false); await Promise.resolve();
        const cancelled = visible();
        open('second'); open('third');
        decisions[1].resolve(true); await Promise.resolve();
        const superseded = visible() || decisions[1].current();
        decisions[2].resolve(true); await Promise.resolve();
        const accepted = visible() && document.body.innerText.includes('third');
        attachment.dispose();
        return [pending, cancelled, superseded, accepted, visible()];
    });
    assert.deepEqual(result, [false, false, false, true, false]);
});

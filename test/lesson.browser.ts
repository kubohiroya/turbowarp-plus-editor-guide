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

test('a lesson URL launches the pair from chat, retargets in flight and respects reduced motion', async t => {
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `
        import {attachEditorGuide} from './src/host';
        const targets = [{id:'stage', isStage:true}];
        const vm = {
            runtime: {targets, renderer:{canvas:document.createElement('canvas'),
                getBounds:()=>({left:0,right:70,bottom:0,top:80}), updateDrawableVisible(){},
                extractDrawableScreenSpace:()=>({imageData:new ImageData(70,80)})}},
            async addSprite(){targets.push({id:String(targets.length),drawableID:targets.length,visible:false})},
            editingTarget:null, setEditingTarget(id){vm.editingTarget={id}},
            extensionManager:{addBuiltinExtension(){},isExtensionLoaded:()=>true}
        };
        let now = 0;
        performance.now = () => now;
        const host = attachEditorGuide({vm, document, locale:'ja', targets:['a','b'].map(id=>({
            id, label:id, resolve:()=>document.getElementById(id)
        }))});
        window.advance = ms => {now += ms; host.sprites.afterExecute()};
    `}, bundle: true, write: false, platform: 'browser', target: 'es2017', define: {'process.env.NODE_ENV': '"production"'}});
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1400, height: 850}, reducedMotion: 'no-preference'});
    page.setDefaultTimeout(5000);
    const actor = {name: 'actor', icon: 'image.png', sprite: 'actor.sprite3'};
    const lesson = {version: 1, id: 'test', title: 'Test', summary: 'Test', sprite: 'practice.sprite3',
        actors: {pura: actor, moko: actor}, sections: ['a', 'a', 'b', 'a'].map((target, i) => ({
            id: String(i), title: String(i), steps: [{id: String(i), actor: i % 2 ? 'pura' : 'moko', text: 'Line ' + i,
                placement: {pura: {target}, moko: {target}}}]
        }))};
    let imports = 0;
    await page.route('**/*', route => {
        const url = route.request().url();
        if (url.endsWith('.sprite3')) imports++;
        if (new URL(url).pathname.endsWith('.json')) return route.fulfill({json: lesson, headers: {'access-control-allow-origin': '*'}});
        return route.fulfill({contentType: 'text/html', body: '<button id="a">A</button><button id="b" style="position:absolute;top:450px;left:480px">B</button>'});
    });
    const open = async (url: string) => {
        await page.goto('https://editor.test/?twPlusLesson=' + encodeURIComponent(url));
        await page.addScriptTag({content: bundle.outputFiles[0]!.text});
        await page.locator('.tw-lesson').waitFor();
    };
    await open('/course.json');
    const toggle = page.getByRole('checkbox');
    const actors = page.locator('[data-tw-guide-sprite]');
    const advance = (ms: number) => page.evaluate(ms => (window as any).advance(ms), ms);
    const position = () => actors.first().boundingBox().then(box => box!);
    const next = () => page.getByRole('button', {name: '次 →'}).click();
    await actors.first().waitFor();
    assert.ok(await toggle.isChecked());
    assert.equal(imports, 3);
    const chat = (await page.locator('.tw-lesson-log').boundingBox())!;
    const start = await position();
    assert.ok(start.x > chat.x && start.x < chat.x + chat.width && start.y > chat.y && start.y < chat.y + chat.height);
    await advance(300);
    const middle = await position();
    await advance(400);
    const end = await position();
    assert.ok(start.x > middle.x && middle.x > end.x && start.width < end.width);
    assert.equal(await page.locator('[data-tw-guide-speech]:visible').count(), 1);
    await next();
    assert.deepEqual(await position(), end);
    await next();
    await advance(200);
    const moving = await position();
    assert.ok(moving.x > end.x && moving.x < 480);
    await next();
    // Chromium rounds each new layout origin to fractional CSS pixels before applying the transform.
    const retargeted = await position();
    assert.ok(Math.hypot(retargeted.x - moving.x, retargeted.y - moving.y) < 0.05, 'retarget without a visible jump');
    await advance(500);
    assert.deepEqual(await position(), end);
    await toggle.uncheck();
    assert.equal(await actors.count(), 0);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await toggle.check();
    await actors.first().waitFor();
    assert.deepEqual(await position(), end);
    await page.getByRole('button', {name: '← 前'}).click();
    assert.ok((await position()).x > 390);
    assert.equal(imports, 3);
    await open('https://external.test/course.json');
    assert.equal(await toggle.isChecked(), false);
    assert.equal(imports, 3);
});

test('the lesson window makes room for a pointed panel that it would cover', async t => {
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `
        import {attachEditorGuide} from './src/host';
        const targets = [{id:'stage', isStage:true}];
        const vm = {
            runtime: {targets, renderer:{canvas:document.createElement('canvas'),
                getBounds:()=>({left:0,right:70,bottom:0,top:80}), updateDrawableVisible(){},
                extractDrawableScreenSpace:()=>({imageData:new ImageData(70,80)})}},
            async addSprite(){targets.push({id:String(targets.length),drawableID:targets.length,visible:false})},
            editingTarget:null, setEditingTarget(id){vm.editingTarget={id}},
            extensionManager:{addBuiltinExtension(){},isExtensionLoaded:()=>true}
        };
        const host = attachEditorGuide({vm, document, locale:'ja'});
        window.draw = () => host.sprites.afterExecute();
    `}, bundle: true, write: false, platform: 'browser', target: 'es2017', define: {'process.env.NODE_ENV': '"production"'}});
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const actor = {name: 'actor', icon: 'image.png', sprite: 'actor.sprite3'};
    const lesson = {version: 1, id: 'test', title: 'Test', summary: 'Test', sprite: 'practice.sprite3',
        actors: {pura: actor, moko: actor}, sections: [0, 1, 2, 3].map(i => ({
            id: String(i), title: String(i), steps: [{id: String(i), actor: i % 2 ? 'moko' : 'pura', text: 'Line ' + i,
                ...(i === 1 ? {point: 'editor.pair'} : {}), placement: {pura: {target: 'editor.fileMenu'}, moko: {target: 'editor.fileMenu'}}}]
        }))};
    for (const [width, moves] of [[1440, true], [900, false]] as const) {
        const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'});
        page.setDefaultTimeout(5000);
        await page.route('**/*', route => new URL(route.request().url()).pathname.endsWith('.json') ?
            route.fulfill({json: lesson, headers: {'access-control-allow-origin': '*'}}) :
            route.fulfill({contentType: 'text/html; charset=utf-8', body: `<body style="margin:0"><div class="menu-bar_file-group_x">
                <div style="display:inline-block"><span class="menu-bar_collapsible-label_x">ファイル</span></div>
                <div style="display:inline-block"><span class="menu-bar_collapsible-label_x">パネル</span></div></div>
                <aside hidden style="position:fixed;inset:48px 0 0 auto;width:420px"><div class="tw-pair-panel" style="height:100%"></div></aside>`}));
        await page.goto('https://editor.test/?twPlusLesson=' + encodeURIComponent('https://editor.test/lesson.json'));
        await page.addScriptTag({content: bundle.outputFiles[0]!.text});
        const surface = page.locator('[data-tw-guide-lesson-window]');
        await surface.waitFor();
        const settle = async () => {
            for (let i = 0; i < 5; i++) await page.evaluate(() => new Promise(resolve => {(window as any).draw(); requestAnimationFrame(resolve);}));
            return Math.round((await surface.boundingBox())!.x);
        };
        await page.locator('[data-tw-guide-sprite]').first().waitFor({state: 'attached'});
        const home = await settle();
        await surface.getByRole('button', {name: '次 →', exact: true}).click();
        await page.waitForFunction(() => {(window as any).draw(); return document.querySelector('[data-tw-guide-point]');});
        assert.equal(await settle(), home, 'the menu is not under the window');
        await page.locator('aside').evaluate(element => element.removeAttribute('hidden'));
        assert.equal(await settle(), moves ? 16 : home, `${width}: the open panel`);
        if (moves) {
            const [window, panel] = [(await surface.boundingBox())!, (await page.locator('aside').boundingBox())!];
            assert.ok(window.x + window.width <= panel.x, 'the conversation and the panel stand side by side');
        }
        await surface.getByRole('button', {name: '次 →', exact: true}).click();
        assert.equal(await settle(), home, 'the next line without a point brings the window back');
        await page.close();
    }
});

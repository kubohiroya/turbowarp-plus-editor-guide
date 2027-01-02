// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('a separate costume follows the key, keeps speech out of the chat and leaves clicks to the stage', async t => {
    const bundle = await build({entryPoints: ['src/stage.ts'], format: 'iife', globalName: 'api', bundle: true, write: false});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent('<style>body{margin:0}main{width:480px;height:360px;position:relative}button{position:absolute;left:230px;top:170px;width:20px;height:20px}</style><main><button>鍵</button></main>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const result = await page.evaluate(async () => {
        const {StageGuide, createStageView} = (window as any).api;
        const layer = document.querySelector('main')!;
        const listeners = new Map();
        const runtime = {on: (name: string, fn: Function) => listeners.set(name, fn), off: (name: string) => listeners.delete(name)};
        const speaker = Object.freeze({id: 'hidden', visible: false});
        let x = 0;
        const key = {id: 'key', getBounds: () => ({left: x - 10, right: x + 10, bottom: -10, top: 10})};
        let pixels = new ImageData(22, 24);
        const guide = new StageGuide({runtime, target: (id: string) => id === 'key' ? key : speaker,
            createView: () => createStageView({layer, image: () => ({pixels, size: {width: 40, height: 42}})}),
            visible: () => ({left: -240, right: 240, top: 180, bottom: -180}),
            occupied: () => [{left: 24, right: 240, bottom: -80, top: 80}],
            listen: (_: string, pick: Function) => {
                const click = () => pick(key);
                document.querySelector('button')!.addEventListener('click', click);
                return () => document.querySelector('button')!.removeEventListener('click', click);
            }});
        const shown = await guide.show({speakerId: 'hidden', anchor: {kind: 'sprite', targetId: 'key'},
            text: '隠れている鍵を拾ってください。ここを押して次へ進みましょう。'});
        const before = guide.current(shown.value);
        const free = document.elementFromPoint(240, 180)?.tagName;
        x = -211;
        pixels = new ImageData(45, 37);
        listeners.get('AFTER_EXECUTE')();
        const width = document.querySelector('canvas')?.width;
        const after = guide.current(shown.value);
        x = 0;
        listeners.get('AFTER_EXECUTE')();
        const waiting = guide.wait(shown.value, 'select', new AbortController().signal);
        document.querySelector('button')!.click();
        const end = await waiting;
        guide.dispose();
        return [before.value?.side, after.value?.side, width, free, end.value, document.querySelectorAll('[data-stage-guide]').length];
    });
    assert.deepEqual(result, ['left', 'right', 45, 'BUTTON', 'selected', 0]);
});

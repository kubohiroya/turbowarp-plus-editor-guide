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

test('the stage host uses the live viewport, current caller, clone identity and renderer picking', async t => {
    const bundle = await build({entryPoints: ['src/stage.ts'], format: 'iife', globalName: 'api', bundle: true, write: false});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent('<main style="position:relative"><canvas width="480" height="360"></canvas></main>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const result = await page.evaluate(async () => {
        const {createStageGuideHost, createStageGuideExtension} = (window as any).api;
        const canvas = document.querySelector('canvas')!;
        const listeners = new Map<string, Set<Function>>();
        const emit = (name: string, target?: object) => listeners.get(name)?.forEach(fn => fn(target));
        const calls: string[] = [];
        const getBounds = () => ({left: -10, right: 10, bottom: -10, top: 10});
        let drawable = false;
        const me = {id: 'guide', isOriginal: true, drawableID: 1, getBounds, currentCostume: 0, visible: false};
        const key = {id: 'key', getName: () => '鍵', isOriginal: true, drawableID: 2, getBounds, currentCostume: 0};
        const targets = [me, key];
        const runtime = {
            targets, stageWidth: 480, stageHeight: 360,
            on(name: string, fn: Function) {
                if (!listeners.has(name)) listeners.set(name, new Set());
                listeners.get(name)!.add(fn);
            },
            off(name: string, fn: Function) {listeners.get(name)?.delete(fn);},
            getTargetById: (id: string) => targets.find(t => t.id === id),
            getSpriteTargetByName: (value: string) => value === '鍵' ? key : undefined,
            getTargetByDrawableId: (id: number) => targets.find(t => t.drawableID === id),
            renderer: {
                canvas, addOverlay: (node: HTMLElement) => canvas.parentNode!.appendChild(node),
                removeOverlay: (node: HTMLElement) => node.remove(),
                updateDrawableVisible(_: number, value: boolean) {drawable = value;},
                extractDrawableScreenSpace(id: number) {
                    if (!drawable || me.visible) throw new Error('Hidden costume unavailable');
                    calls.push('image:' + id);
                    return {imageData: new ImageData(20, 20)};
                },
                pick(x: number, y: number) {return x === 240 && y === 180 ? 2 : 1;}
            },
            [Symbol.for('@kubohiroya/turbowarp-events/events/v1')]: {
                forTarget: (t: typeof me) => ({
                    bind: () => ({ok: true, value: () => calls.push('release:' + t.id)}),
                    tryEmit(_: object, data: {reason: string}) {
                        calls.push(t.id + ':' + data.reason);
                        return {accepted: 1, full: 0, unavailable: 0};
                    }
                })
            },
            [Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1')]: {
                async callResult(name: string, _: unknown[], id: string) {
                    calls.push(id + ':' + name);
                    return {ok: true, value: true};
                }
            },
            [Symbol.for('@kubohiroya/turbowarp-actors/actors/v1')]: {
                forTarget: (t: typeof me) => ({self: () => t.id, valid: () => targets.includes(t)})
            }
        };
        const layout = {rect: () => ({ok: true, value: {left: -200, right: 180, top: 160, bottom: -145}})};
        const guide = createStageGuideHost({runtime}, layout);
        const extension = new (createStageGuideExtension(guide))();
        const util = {thread: {}, target: me};
        extension.stageEndEvent({EVENT: 'done'}, util);
        const name = extension.stageTargets()[1].value;
        const first = extension.stageWait({SUBJECT: name, UNTIL: 'select', MESSAGE: '鍵'}, util);
        const layer = document.querySelector<HTMLElement>('[data-stage-guide]')!.parentElement!;
        emit('AFTER_EXECUTE');
        me.currentCostume++;
        emit('AFTER_EXECUTE');
        canvas.dispatchEvent(new PointerEvent('pointerdown', {clientX: 10, clientY: 5}));
        const before = extension.stageVisible({}, util);
        canvas.dispatchEvent(new PointerEvent('pointerdown', {clientX: 248, clientY: 188}));
        await first;
        const selected = extension.stageResult({}, util);
        const second = extension.stageCondition({SUBJECT: 'key', FUNCTION: 'ready', MESSAGE: '待機'}, util);
        emit('AFTER_EXECUTE');
        await second;
        const checked = extension.stageResult({}, util);
        const next = extension.stageWait({SUBJECT: 'key', UNTIL: 'continue', MESSAGE: '次へ'}, util);
        const input = document.createElement('input');
        document.body.appendChild(input);
        const enter = () => new KeyboardEvent('keydown', {code: 'Enter', bubbles: true, cancelable: true});
        input.dispatchEvent(enter());
        const retained = extension.stageVisible({}, util);
        let leaked = false;
        document.addEventListener('keydown', () => {leaked = true;}, true);
        canvas.dispatchEvent(enter());
        await next;
        const confirmed = extension.stageResult({}, util);
        await extension.stageClone({REF: 'copy'}, util);
        const missing = extension.stageResult({}, util);
        const copy = {...key, id: 'copy', isOriginal: false};
        emit('targetWasCreated', copy);
        targets.push(copy);
        await extension.stageClone({REF: 'copy'}, util);
        const cloned = extension.stageResult({}, util);
        emit('targetWasRemoved', copy);
        targets.pop();
        emit('AFTER_EXECUTE');
        guide.dispose();
        return {calls, name, drawable, retained, confirmed, leaked, before, selected, checked, missing, cloned, left: layer.style.left, width: layer.style.width,
            cleaned: [...listeners.values()].every(set => !set.size) && !document.querySelector('[data-stage-guide]')};
    });
    assert.deepEqual(result, {name: '鍵', drawable: false, retained: true, confirmed: 'confirmed', leaked: false, before: true, selected: 'selected', checked: 'condition', missing: 'NOT_FOUND', cloned: 'shown',
        left: '40px', width: '380px', cleaned: true, calls: ['image:1', 'image:1', 'guide:selected', 'image:1',
            'guide:ready', 'guide:condition', 'image:1', 'guide:confirmed', 'image:1', 'guide:lost', 'release:guide']});
});

test('Bubble images use a detached SVG and reuse the two width measurements while following', async t => {
    const bundle = await build({entryPoints: ['src/stage.ts'], format: 'iife', globalName: 'api', bundle: true, write: false});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent('<main style="position:relative;width:480px;height:360px"></main>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    const result = await page.evaluate(async () => {
        const {createStageView} = (window as any).api;
        const layer = document.querySelector('main')!;
        const measured: number[] = [];
        const view = createStageView({layer, image: () => ({pixels: new ImageData(16, 16), size: {width: 16, height: 16}}),
            render: (_: string, maxWidth: number, measure: (s: string, font: string) => number) => {
                if (measure('A', '14px sans-serif') <= 0) throw Error('No font metrics');
                measured.push(maxWidth);
                return {width: maxWidth, height: 50, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${maxWidth}" height="50"/>`};
            }});
        const text = '<script>do not parse</script>';
        const area = {left: -240, right: 240, bottom: -180, top: 180};
        const layout = {speech: {left: 0, right: 192, bottom: 50, top: 100}, sprite: {left: 80, right: 96, bottom: 30, top: 46}};
        for (let i = 0; i < 4; i++) {
            view.measure({text}, {}, area, false);
            view.measure({text}, {}, area, true);
            view.draw(layout);
        }
        const image = layer.querySelector('img')!;
        await image.decode();
        const stats = [measured, image.naturalWidth, image.alt === text, getComputedStyle(image).pointerEvents,
            layer.querySelectorAll('img').length, layer.querySelectorAll('script').length];
        view.dispose();
        return [...stats, layer.childElementCount];
    });
    assert.deepEqual(result, [[300, 192], 192, true, 'none', 1, 0, 0]);
});

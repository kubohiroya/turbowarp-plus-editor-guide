// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {unzipSync} from 'fflate';

test('talk lessons add and select real sprites in the fixed Editor and preserve editing and history', {
    timeout: 120000, skip: !process.env.GUIDE_LESSON_EDITOR_URL
}, async t => {
    assert.notEqual(process.env.E2E_HEADED, '1'); assert.notEqual(process.env.E2E_NATIVE, '1');
    assert.notEqual(process.env.TW_PLUS_NATIVE_INPUT, '1');
    const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader',
        ...(process.platform === 'darwin' ? ['--single-process', '--no-zygote', '--disable-crash-reporter'] : [])]});
    const context = await browser.newContext({viewport: {width: 1600, height: 1000}});
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if (message.type() === 'error' && !message.text().startsWith('Warning:')) console.log('Console:', message.text().slice(0, 220));});
    await fs.mkdir('.host', {recursive: true});
    t.after(async () => {
        if (!page.isClosed()) await page.screenshot({path: '.host/lesson-editor-final.png'}).catch(() => {});
        if (errors.length) console.log('Page errors:', errors);
        await browser.close();
    });
    // Capture the original project before automatic sprite import.
    let resume!: () => void;
    const ready = new Promise<void>(resolve => {resume = resolve;});
    await page.route('**/*.sprite3', async route => {await ready; await route.continue();}, {times: 1});
    await page.goto(process.env.GUIDE_LESSON_EDITOR_URL!);
    await page.waitForFunction(() => Boolean((window as any).vm?.runtime?.getTargetForStage()), undefined, {timeout: 20000});
    const lesson = page.locator('.tw-lesson');
    try {await lesson.waitFor({timeout: 20000});} catch (error) {
        console.log('Startup:', await page.evaluate(() => ({text: document.body.innerText.slice(-2500),
            guide: !!document.querySelector('[data-tw-editor-guide]'), url: location.href,
            requests: performance.getEntriesByType('resource').filter(entry => entry.name.includes('lessons')).map(entry => entry.name)})));
        throw error;
    }
    const checkbox = lesson.getByRole('checkbox', {name: 'とびだすガイド'});
    assert.equal(await checkbox.isChecked(), true);
    const original = await page.evaluate(() => (window as any).vm.runtime.targets.map((target: any) => ({id: target.id,
        name: target.getName(), blocks: JSON.stringify(target.blocks._blocks), visible: target.visible})));
    assert.equal(await lesson.locator('canvas,iframe,[class*=blockly]').count(), 0);
    assert.equal(await lesson.getByRole('heading', {level: 2}).textContent(), '作品全体からのキーワード検索');
    resume();
    await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2, undefined, {timeout: 20000});
    await page.waitForFunction(() => (window as any).vm.editingTarget?.getName() === '講座：作品全体からのキーワード検索');
    await page.waitForFunction(() => (window as any).ScratchBlocks?.getMainWorkspace().getAllBlocks().some((block: any) => block.type === 'data_changevariableby'));
    const ids = await page.evaluate(() => (window as any).vm.runtime.targets.map((target: any) => target.id));
    assert.equal(ids.length, original.length + 3);
    const savedWhileOn = await page.evaluate(async () => [...new Uint8Array(await (await (window as any).vm.saveProjectSb3()).arrayBuffer())]);
    const onProject = JSON.parse(new TextDecoder().decode(unzipSync(Uint8Array.from(savedWhileOn))['project.json']));
    assert.ok(onProject.targets.filter((target: any) => ['プラ（講座）', 'モコ（講座）'].includes(target.name)).every((target: any) => !target.visible));
    const actors = page.locator('[data-tw-guide-sprite]');
    for (const actor of await actors.all()) {
        assert.equal(await actor.evaluate((canvas: HTMLCanvasElement) => {
            const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
            return pixels.some((value, index) => index % 4 === 3 && value > 0);
        }), true);
    }
    const actorIds = await actors.evaluateAll(elements => elements.map(element => element.getAttribute('data-tw-guide-sprite')));
    await page.locator('[data-tw-guide-speech]:visible').first().waitFor();
    const before = await actors.first().boundingBox();
    await lesson.getByRole('button', {name: '次 →', exact: true}).click();
    const current = lesson.locator('.tw-lesson-message[aria-current=true] .tw-lesson-bubble');
    await page.waitForFunction(text => [...document.querySelectorAll('[data-tw-guide-speech]')].some(element => element.textContent === text), await current.textContent());
    assert.equal(await page.evaluate(position => {
        const rect = document.querySelector('[data-tw-guide-sprite]')!.getBoundingClientRect();
        return Math.abs(rect.x - position!.x) < 1 && Math.abs(rect.y - position!.y) < 1;
    }, before), true);
    assert.deepEqual(await actors.evaluateAll(elements => elements.map(element => element.getAttribute('data-tw-guide-sprite'))), actorIds);
    // Change the actual Blockly field and verify that the actual VM and saved SB3 retain it.
    await page.evaluate(() => {
        const workspace = (window as any).ScratchBlocks.getMainWorkspace();
        const change = workspace.getAllBlocks().find((block: any) => block.type === 'data_changevariableby');
        change.getInputTargetBlock('VALUE').setFieldValue('7', 'NUM');
    });
    await page.waitForFunction(() => Object.values((window as any).vm.editingTarget.blocks._blocks)
        .some((block: any) => block.fields?.NUM?.value === '7'));
    await lesson.getByRole('button', {name: '3 使い方', exact: true}).click();
    const search = page.locator('input[aria-label="作品全体を検索"]');
    await search.fill('点数');
    const step = await lesson.locator('.tw-lesson-message[aria-current=true]').getAttribute('data-line-id');
    await search.press('ArrowLeft');
    assert.equal(await lesson.locator('.tw-lesson-message[aria-current=true]').getAttribute('data-line-id'), step);
    await page.waitForFunction(() => [...document.querySelectorAll('[role=option], [class*=project-search]')].some(element =>
        element.textContent?.includes('点数') && element.textContent?.includes('講座：')));
    await search.press('Escape');
    await page.screenshot({path: '.host/lesson-editor-popout.png'});
    await checkbox.uncheck();
    assert.equal(await actors.count(), 0); assert.equal(await lesson.count(), 1);
    assert.equal(await search.inputValue(), '点数');
    await checkbox.check();
    await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
    assert.deepEqual(await page.evaluate(() => (window as any).vm.runtime.targets.map((target: any) => target.id)), ids);
    await checkbox.uncheck();
    for (let i = 0; i < 5; i++) await lesson.getByRole('button', {name: '次 →', exact: true}).click();
    const log = lesson.locator('.tw-lesson-log');
    await log.evaluate(element => {element.scrollTop = 35; element.dispatchEvent(new Event('scroll'));});
    const top = await log.evaluate(element => element.scrollTop);
    await lesson.getByRole('button', {name: '次 →', exact: true}).click();
    assert.ok(Math.abs(await log.evaluate(element => element.scrollTop) - top) < 3);
    await lesson.getByRole('button', {name: '会話の末尾へ ↓'}).click();
    assert.ok(await log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight) < 2);
    const saved = await page.evaluate(async () => [...new Uint8Array(await (await (window as any).vm.saveProjectSb3()).arrayBuffer())]);
    const project = JSON.parse(new TextDecoder().decode(unzipSync(Uint8Array.from(saved))['project.json']));
    const practice = project.targets.find((target: any) => target.name.startsWith('講座：'));
    const change: any = Object.values(practice.blocks).find((block: any) => block.opcode === 'data_changevariableby');
    assert.equal(change.inputs.VALUE[1][1], '7');
    assert.ok(project.targets.filter((target: any) => ['プラ（講座）', 'モコ（講座）'].includes(target.name)).every((target: any) => !target.visible));
    for (const expected of original) {
        assert.deepEqual(await page.evaluate(id => {
            const target = (window as any).vm.runtime.targets.find((target: any) => target.id === id);
            return {id: target.id, name: target.getName(), blocks: JSON.stringify(target.blocks._blocks), visible: target.visible};
        }, expected.id), expected);
    }
    await lesson.getByRole('button', {name: '1 動機', exact: true}).click(); await checkbox.check();
    await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
    await page.evaluate(() => (window as any).vm.stopAll());
    await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 0);
    assert.equal(await checkbox.isChecked(), false);
    await checkbox.check();
    await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
    page.once('dialog', dialog => dialog.accept());
    await page.evaluate(() => {
        const vm = (window as any).vm;
        const actor = vm.runtime.targets.find((target: any) => target.getName() === 'モコ（講座）');
        vm.deleteSprite(actor.id);
    });
    try {await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 0);} catch (error) {
        console.log('Delete state:', await page.evaluate(() => ({
            targets: (window as any).vm.runtime.targets.map((target: any) => ({id: target.id, name: target.getName()})),
            canvases: [...document.querySelectorAll('[data-tw-guide-sprite]')].map(element => element.getAttribute('data-tw-guide-sprite')),
            visible: document.visibilityState, notices: [...document.querySelectorAll('.tw-lesson-notice')].map(element => element.textContent)
        })));
        throw error;
    }
    assert.equal(await checkbox.isChecked(), false);
    await checkbox.check();
    await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
    assert.equal(await page.evaluate(() => (window as any).vm.runtime.targets.length), ids.length);
    await checkbox.uncheck();
    await lesson.getByRole('button', {name: '1 動機', exact: true}).press('ArrowDown');
    assert.equal(await lesson.locator('.tw-lesson-sections [aria-current=step]').textContent(), '2 機能');
    assert.ok(await current.evaluate(element => {
        const message = element.getBoundingClientRect();
        const log = element.closest('.tw-lesson-log')!.getBoundingClientRect();
        return message.top >= log.top && message.top < log.bottom;
    }), 'A section jump reveals its current message even after reading later messages');
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForFunction(() => {
        const message = document.querySelector('.tw-lesson-message[aria-current=true] .tw-lesson-bubble')!.getBoundingClientRect();
        const log = document.querySelector('.tw-lesson-log')!.getBoundingClientRect();
        return message.top >= log.top && message.top < log.bottom;
    });
    assert.ok(await lesson.evaluate(element => element.scrollWidth <= element.clientWidth));
    await page.screenshot({path: '.host/lesson-editor-narrow.png'});
    assert.deepEqual(errors, []);

    // Open a generated lesson through the real catalogue and verify the shared practice sprite too.
    const catalogue = await page.context().newPage();
    await catalogue.setViewportSize({width: 1600, height: 1000});
    const base = new URL(process.env.GUIDE_LESSON_EDITOR_URL!).origin;
    await catalogue.goto(base + '/features/search/');
    const toc = catalogue.locator('.page-toc a');
    await toc.first().focus(); await toc.first().press('ArrowDown');
    assert.equal(await toc.nth(1).evaluate(element => document.activeElement === element), true);
    await catalogue.goto(base + '/lessons/index.html?editor=/editor.html');
    await catalogue.locator('#chapter-04 a').click();
    await catalogue.locator('.tw-lesson').waitFor();
    const practiceBox = catalogue.getByRole('checkbox', {name: 'とびだすガイド'});
    assert.equal(await practiceBox.isChecked(), true);
    await catalogue.locator('[data-tw-guide-speech]:visible').first().waitFor();
    await catalogue.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
    assert.equal(await catalogue.evaluate(() => (window as any).vm.editingTarget.getName()), '関数れんしゅう');
    assert.equal(await catalogue.evaluate(() => (window as any).vm.runtime.targets.length), ids.length);
    const speaker = catalogue.locator('[data-tw-guide-sprite]').first();
    const initial = await speaker.boundingBox();
    await catalogue.getByRole('button', {name: '次 →', exact: true}).click();
    assert.equal(await catalogue.evaluate(before => {
        const box = document.querySelector('[data-tw-guide-sprite]')!.getBoundingClientRect();
        return Math.abs(box.x - before!.x) < 1 && Math.abs(box.y - before!.y) < 1;
    }, initial), true);
    await catalogue.screenshot({path: '.host/lesson-editor-catalogue.png'});
    await catalogue.close();
});

// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {chromium, type Page} from '@playwright/test';
import {strFromU8, unzipSync} from 'fflate';

const courseIds = ['functions', 'git', 'extension-authoring', 'pair-programming', 'debugging', 'state-design',
    'events', 'playtesting', 'remix', 'distribution', 'kamishibai-authoring'];
async function runKey(page: Page, key: string) {
    return page.evaluate(key => {
        const vm = (window as any).vm;
        return vm.runtime.startHats('event_whenkeypressed', {KEY_OPTION: key}, vm.editingTarget).length;
    }, key);
}
async function variables(page: Page) {
    return page.evaluate(() => Object.fromEntries(Object.values((window as any).vm.editingTarget.variables)
        .map((variable: any) => [variable.name, variable.value])));
}
async function expectValues(page: Page, values: Record<string, unknown>) {
    await page.waitForFunction(values => {
        const target = (window as any).vm.editingTarget;
        return Object.entries(values).every(([name, expected]) => Object.values(target.variables).some((variable: any) =>
            variable.name === name && (typeof expected === 'number' ? Number(variable.value) === expected : JSON.stringify(variable.value) === JSON.stringify(expected))));
    }, values, {timeout: 5000});
}
async function editNumber(page: Page, opcode: string, input: string, value: string, index = 0) {
    await page.evaluate(({opcode, input, value, index}) => {
        const workspace = (window as any).ScratchBlocks.getMainWorkspace();
        const blocks = workspace.getAllBlocks().filter((block: any) => block.type === opcode).sort((a: any, b: any) => a.getRelativeToSurfaceXY().y - b.getRelativeToSurfaceXY().y);
        const shadow = blocks[index].getInputTargetBlock(input);
        const field = shadow.getField('NUM') ? 'NUM' : 'TEXT';
        shadow.setFieldValue(value, field);
    }, {opcode, input, value, index});
    await page.waitForFunction(({opcode, value}) => Object.values((window as any).vm.editingTarget.blocks._blocks).some((block: any) =>
        Object.values(block.fields || {}).some((field: any) => String(field.value) === value)), {opcode, value});
}

test('all specialty lessons use the shared talk UI and actual Editor sprites, with executable practice results', {
    timeout: 900000, skip: !process.env.GUIDE_SPECIALIST_EDITOR_URL
}, async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader',
        ...(process.platform === 'darwin' ? ['--single-process', '--no-zygote', '--disable-crash-reporter'] : [])]});
    const context = await browser.newContext({viewport: {width: 1600, height: 1000}});
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const errors: string[] = [], results: any[] = [], duplicateKeys: string[] = [];
    const consoleCounts: Record<string, number> = {};
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() !== 'error') return;
        if (message.text().includes('Encountered two children with the same key')) duplicateKeys.push(current + ': ' + message.text());
        const key = message.text().includes('Unexpected input recieved in replaceUnsafeChars') ? 'existing VM replaceUnsafeChars warning' : message.text().slice(0, 180);
        consoleCounts[key] = (consoleCounts[key] || 0) + 1;
    });
    await fs.mkdir('.host', {recursive: true});
    let current = 'catalog';
    t.after(async () => {
        if (!page.isClosed()) await page.screenshot({path: '.host/specialists-final.png'}).catch(() => {});
        await fs.writeFile('.host/specialists-results' + (process.env.GUIDE_SPECIALIST_COURSES ? '-selected' : '') + '.json', JSON.stringify({tested: results.length, current, results, errors, duplicateKeys, consoleCounts}, null, 2));
        await browser.close();
    });
    const base = new URL(process.env.GUIDE_SPECIALIST_EDITOR_URL!);
    const selected = process.env.GUIDE_SPECIALIST_COURSES?.split(',') || courseIds;
    for (const course of selected) {
        const root = new URL('/specialists/' + course + '/talk-lessons/', base);
        const catalog = await (await page.request.get(new URL('index.json', root).href)).json();
        const checks = await (await page.request.get(new URL('practice-checks.json', root).href)).json();
        assert.equal(catalog.lessons.length, 6);
        for (const item of catalog.lessons) {
            current = item.id;
            const data = await (await page.request.get(new URL(item.file, root).href)).json();
            const url = new URL(base); url.searchParams.set('locale', 'ja'); url.searchParams.set('twPlusStandardLayout', '1');
            url.searchParams.set('twPlusLesson', new URL(item.file, root).href);
            // Capture the original project before automatic sprite import.
            let resume!: () => void;
            const ready = new Promise<void>(resolve => {resume = resolve;});
            await page.route('**/*.sprite3', async route => {await ready; await route.continue();}, {times: 1});
            await page.goto(url.href, {waitUntil: 'domcontentloaded'});
            const lesson = page.locator('.tw-lesson'); await lesson.waitFor({timeout: 30000});
            await page.waitForFunction(() => Boolean((window as any).vm?.runtime?.getTargetForStage()));
            const checkbox = lesson.getByRole('checkbox', {name: 'とびだすガイド'});
            assert.equal(await checkbox.isChecked(), true, current);
            assert.equal(await lesson.locator('h2').textContent(), data.title);
            assert.equal(await lesson.locator('.tw-lesson-summary').textContent(), data.summary);
            assert.equal(await lesson.locator('canvas,iframe,[class*=blockly]').count(), 0);
            assert.deepEqual(await lesson.locator('nav button').allTextContents(), ['1 動機', '2 機能', '3 使い方', '4 補足']);
            const original = await page.evaluate(() => (window as any).vm.runtime.targets.map((target: any) => ({id: target.id,
                blocks: JSON.stringify(target.blocks._blocks), visible: target.visible,
                variables: Object.values(target.variables).filter((variable: any) => variable.type !== 'broadcast_msg').map((variable: any) => ({name: variable.name, value: variable.value}))})));
            resume();
            await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2 && (window as any).vm.editingTarget?.getName().startsWith('講座：'), undefined, {timeout: 20000});
            const targetId = await page.evaluate(() => (window as any).vm.editingTarget.id);
            const ids = await page.evaluate(() => (window as any).vm.runtime.targets.map((target: any) => target.id));
            assert.equal(ids.length, original.length + 3, current + ' exactly three additions');
            assert.ok((await page.locator('[data-tw-guide-sprite]').evaluateAll(elements => elements.map(element => {
                const canvas = element as HTMLCanvasElement;
                return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 3 && value > 0);
            }))).every(Boolean), current + ' actual actor pixels');
            await page.waitForFunction(() => (window as any).ScratchBlocks?.getMainWorkspace().getAllBlocks().some((block: any) => block.type === 'event_whenkeypressed'));
            for (let section = 0; section < data.sections.length; section++) {
                await lesson.locator('nav button').nth(section).click();
                const count = section === 2 ? data.sections[section].steps.length : 1;
                for (let step = 0; step < count; step++) {
                    if (step) await lesson.getByRole('button', {name: '次 →', exact: true}).click();
                    assert.equal(await checkbox.isChecked(), true, current + ' guide target at ' + section + '/' + step);
                    await page.waitForFunction(text => [...document.querySelectorAll('[data-tw-guide-speech]')].some(element => element.textContent === text), data.sections[section].steps[step].text);
                }
            }
            assert.equal(await lesson.locator('.tw-lesson-avatar').first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0), true);
            assert.equal(await lesson.locator('.tw-lesson-stamp img').first().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0), true);
            const check = checks.find((entry: any) => entry.id === item.id);
            assert.ok(await runKey(page, check.key), current + ' practice hat started');
            const expected = {...check.variables, ...check.lists};
            await expectValues(page, expected);
            const observed = await variables(page);
            const extra: Record<string, unknown> = {};
            if (course === 'debugging' && item.unit === 'regression') {
                await runKey(page, 't'); await expectValues(page, {'確認結果': '失敗'});
                await editNumber(page, 'data_changevariableby', 'VALUE', '0', 1);
                await runKey(page, 't'); await expectValues(page, {'得点': 1, '確認結果': '成功'});
                extra.repair = 'real Blockly edit: B +1 to +0 changes failure into success';
            }
            if (course === 'functions' && item.unit === 'testing') {
                await runKey(page, 't'); await expectValues(page, {'料金の記録': [0, 120, 360]});
                extra.boundaries = [0, 120, 360];
            }
            if (course === 'remix' && item.unit === 'adapt') {
                await runKey(page, 'h'); await expectValues(page, {'表示した数': 3, '最後の個数': 3}); extra.alternative = 3;
            }
            if (course === 'events' && item.unit === 'parallel') {
                await runKey(page, 'a'); await expectValues(page, {'受信完了': 1, '送信後の値': 0});
                extra.nonblockingSend = 0;
            }
            if (course === 'events' && ['race', 'ownership'].includes(item.unit)) {
                await runKey(page, 'c');
                await expectValues(page, {'試合中': 0, '受信完了': 1, '星の数': item.unit === 'race' ? 1 : 0});
                extra.afterEnd = item.unit === 'race' ? 1 : 0;
            }
            if (course === 'kamishibai-authoring' && item.unit === 'guide') {
                await runKey(page, 'a');
                await page.getByText('エディタ上部の作品全体からのキーワード検索欄をクリックしてください。', {exact: true}).waitFor();
                assert.equal((await variables(page))['案内結果'], '未実行');
                await lesson.getByRole('button', {name: '次 →', exact: true}).click();
                assert.equal((await variables(page))['案内結果'], '未実行');
                await page.locator('input[aria-label="作品全体を検索"]').click();
                await expectValues(page, {'案内結果': 'completed'});
                extra.guideWait = 'conversation navigation does not complete the real search click wait';
            }
            // Stop native practice without closing the lesson; all original project targets remain untouched.
            await page.evaluate(() => (window as any).vm.stopAll());
            await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 0);
            await checkbox.check();
            await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
            assert.equal(await page.evaluate(() => (window as any).vm.editingTarget.id), targetId);
            assert.deepEqual(await page.evaluate(() => (window as any).vm.runtime.targets.map((target: any) => target.id)), ids, current + ' no duplicate sprites');
            for (const before of original) assert.deepEqual(await page.evaluate(id => {
                const target = (window as any).vm.runtime.targets.find((target: any) => target.id === id);
                return {id: target.id, blocks: JSON.stringify(target.blocks._blocks), visible: target.visible,
                    variables: Object.values(target.variables).filter((variable: any) => variable.type !== 'broadcast_msg').map((variable: any) => ({name: variable.name, value: variable.value}))};
            }, before.id), before, current + ' original project preserved');
            if (['roles', 'guide', 'regression'].includes(item.unit)) {
                const zip = await page.evaluate(async () => [...new Uint8Array(await (await (window as any).vm.saveProjectSb3()).arrayBuffer())]);
                const project = JSON.parse(strFromU8(unzipSync(new Uint8Array(zip))['project.json']!));
                assert.ok(project.targets.filter((target: any) => ['プラ（講座）', 'モコ（講座）'].includes(target.name)).every((target: any) => !target.visible));
                await page.screenshot({path: '.host/specialist-' + current + '.png'});
            }
            await checkbox.uncheck();
            assert.equal(await page.locator('[data-tw-guide-sprite]').count(), 0);
            assert.ok(await lesson.locator('.tw-lesson-message').count() >= 8);
            results.push({id: item.id, status: 'passed', observed, ...extra});
            await fs.writeFile('.host/specialists-results' + (process.env.GUIDE_SPECIALIST_COURSES ? '-selected' : '') + '.json', JSON.stringify({tested: results.length, current, results, errors, duplicateKeys, consoleCounts}, null, 2));
            console.log('SPECIALIST PASS', results.length, item.id);
        }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(duplicateKeys, []);
    assert.equal(results.length, selected.length * 6);
});

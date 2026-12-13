// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {chromium, type Page} from '@playwright/test';

async function run(page: Page, key: string) {
    assert.ok(await page.evaluate(key => {
        const vm = (window as any).vm;
        return vm.runtime.startHats('event_whenkeypressed', {KEY_OPTION: key}, vm.editingTarget).length;
    }, key));
}
test('specialty practice preserves unrelated broadcasts and validates visible clones, edits and narrow talk history', {
    timeout: 120000, skip: !process.env.GUIDE_SPECIALIST_EDITOR_URL
}, async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader',
        ...(process.platform === 'darwin' ? ['--single-process', '--no-zygote', '--disable-crash-reporter'] : [])]});
    const context = await browser.newContext({viewport: {width: 1600, height: 1000}});
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const checks: string[] = [], errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await fs.mkdir('.host', {recursive: true});
    t.after(async () => {
        await page.screenshot({path: '.host/specialist-boundaries-final.png'}).catch(() => {});
        await fs.writeFile('.host/specialist-boundaries.json', JSON.stringify({checks, errors}, null, 2));
        await browser.close();
    });
    const base = new URL(process.env.GUIDE_SPECIALIST_EDITOR_URL!);
    const open = async (course: string, unit: string) => {
        const url = new URL(base); url.searchParams.set('locale', 'ja'); url.searchParams.set('twPlusStandardLayout', '1');
        url.searchParams.set('twPlusLesson', new URL('/specialists/' + course + '/talk-lessons/' + unit + '.json', base).href);
        await page.goto(url.href, {waitUntil: 'domcontentloaded'});
        await page.locator('.tw-lesson').waitFor();
    };
    const enable = async () => {
        await page.getByRole('checkbox', {name: 'とびだすガイド'}).check();
        await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
        await page.waitForFunction(() => (window as any).ScratchBlocks.getMainWorkspace().getAllBlocks().some((block: any) => block.type === 'event_whenkeypressed'));
    };
    const catalog = new URL('/lessons/specialists.html?editor=/editor.html', base);
    await page.goto(catalog.href);
    assert.equal(await page.locator('[data-course]').count(), 11);
    for (const link of await page.locator('[data-course]').all()) {
        const href = await link.getAttribute('href'); assert.ok(href?.startsWith(base.origin + '/specialists/'));
        const response = await page.request.get(href!); assert.equal(response.status(), 200);
    }
    await page.locator('[data-course=functions]').click();
    assert.equal(await page.locator('[data-lesson]').count(), 6);
    await page.locator('[data-lesson="role.json"]').click(); await page.locator('.tw-lesson').waitFor();
    await enable(); await run(page, 'g');
    await page.waitForFunction(() => (window as any).vm.editingTarget.sprite.clones.filter((target: any) => !target.isOriginal && target.visible).length === 5);
    checks.push('catalog links open real Editor lessons; five visible native clones');
    await page.waitForFunction(() => (window as any).vm.editingTarget.sprite.clones.length === 1);
    const field = await page.evaluate(() => {
        const workspace = (window as any).ScratchBlocks.getMainWorkspace();
        const call = workspace.getAllBlocks().find((block: any) => block.type === 'procedures_call');
        const argument = call.inputList.find((input: any) => input.connection)?.connection.targetBlock();
        const field = argument.getField('NUM') ? 'NUM' : 'TEXT';
        argument.setFieldValue('7', field); return {id: argument.id, field};
    });
    await page.waitForFunction(({id, field}) => String((window as any).vm.editingTarget.blocks.getBlock(id)?.fields[field]?.value) === '7', field);
    await run(page, 'g');
    await page.waitForFunction(() => (window as any).vm.editingTarget.sprite.clones.filter((target: any) => !target.isOriginal && target.visible).length === 7);
    checks.push('editing the actual procedure input creates seven visible native clones');

    await open('events', 'guard');
    const baselineId = await page.evaluate(() => {
        const vm = (window as any).vm, target = vm.runtime.targets.find((target: any) => !target.isStage), stage = vm.runtime.getTargetForStage();
        target.createVariable('existing-count', '既存作品の受信回数', '');
        for (const [index, name] of ['開始', '終了'].entries()) {
            stage.createVariable('existing-message-' + index, name, 'broadcast_msg');
            const id = 'existing-' + index;
            target.blocks.createBlock({id, opcode: 'event_whenbroadcastreceived', next: id + '-change', parent: null,
                inputs: {}, fields: {BROADCAST_OPTION: {name: 'BROADCAST_OPTION', value: name, id: 'existing-message-' + index}}, shadow: false, topLevel: true, x: 40, y: 40 + index * 160});
            target.blocks.createBlock({id: id + '-change', opcode: 'data_changevariableby', next: null, parent: id,
                inputs: {VALUE: {name: 'VALUE', block: id + '-value', shadow: id + '-value'}},
                fields: {VARIABLE: {name: 'VARIABLE', value: '既存作品の受信回数', id: 'existing-count'}}, shadow: false, topLevel: false});
            target.blocks.createBlock({id: id + '-value', opcode: 'math_number', next: null, parent: id + '-change',
                inputs: {}, fields: {NUM: {name: 'NUM', value: '1'}}, shadow: true, topLevel: false});
        }
        vm.runtime.startHats('event_whenbroadcastreceived', {BROADCAST_OPTION: '開始'}, target);
        return target.id;
    });
    await page.waitForFunction(id => (window as any).vm.runtime.getTargetById(id).variables['existing-count'].value === 1, baselineId);
    await page.evaluate(id => {(window as any).vm.runtime.getTargetById(id).variables['existing-count'].value = 0;}, baselineId);
    await enable(); await run(page, 'c');
    const expected = async (value: number) => page.waitForFunction(value => {
        const vars = Object.fromEntries(Object.values((window as any).vm.editingTarget.variables).map((variable: any) => [variable.name, variable.value]));
        return Number(vars['試合中']) === 0 && Number(vars['受信完了']) === 1 && Number(vars['星の数']) === value;
    }, value);
    await expected(1);
    assert.equal(await page.evaluate(id => (window as any).vm.runtime.getTargetById(id).variables['existing-count'].value, baselineId), 0);
    checks.push('actual existing same-name broadcast handlers work, but isolated lesson messages do not trigger them');
    const guardId = await page.evaluate(() => {
        const vm = (window as any).vm, workspace = (window as any).ScratchBlocks.getMainWorkspace();
        const literal = (block: any) => block?.getFieldValue(block.getField('NUM') ? 'NUM' : 'TEXT');
        const equal = workspace.getAllBlocks().find((block: any) => block.type === 'operator_equals' &&
            literal(block.getInputTargetBlock('OPERAND1')) === '1' && literal(block.getInputTargetBlock('OPERAND2')) === '1');
        const variable = Object.values(vm.editingTarget.variables).find((variable: any) => variable.name === '試合中') as any;
        const xml = document.createElement('block'); xml.setAttribute('type', 'data_variable');
        const field = document.createElement('field'); field.setAttribute('name', 'VARIABLE');
        field.setAttribute('id', variable.id); field.setAttribute('variabletype', ''); field.textContent = variable.name; xml.appendChild(field);
        const reporter = (window as any).ScratchBlocks.Xml.domToBlock(xml, workspace);
        equal.getInput('OPERAND1').connection.connect(reporter.outputConnection);
        return equal.id;
    });
    await page.waitForFunction(id => {
        const blocks = (window as any).vm.editingTarget.blocks;
        return blocks.getBlock(blocks.getBlock(id)?.inputs.OPERAND1.block)?.opcode === 'data_variable';
    }, guardId);
    await run(page, 'c'); await expected(0);
    await run(page, 'b');
    await page.waitForFunction(() => Object.values((window as any).vm.editingTarget.variables).some((variable: any) => variable.name === '星の数' && Number(variable.value) === 1));
    assert.equal(await page.evaluate(id => (window as any).vm.runtime.getTargetById(id).variables['existing-count'].value, baselineId), 0);
    checks.push('real Blockly guard edit suppresses the post-end star and retains normal-start behavior');

    await open('kamishibai-authoring', 'navigate'); await enable(); await run(page, 'h');
    await page.waitForFunction(() => Object.values((window as any).vm.editingTarget.variables).some((variable: any) => variable.name === '場面' && variable.value === 'find'));
    await run(page, 'g');
    await page.waitForFunction(() => Object.values((window as any).vm.editingTarget.variables).some((variable: any) => variable.name === '場面' && variable.value === 'greet'));
    checks.push('native scene sample moves to find and returns to greet');
    await page.getByRole('checkbox', {name: 'とびだすガイド'}).uncheck();
    const lesson = page.locator('.tw-lesson');
    for (let i = 0; i < 12; i++) await lesson.getByRole('button', {name: '次 →', exact: true}).click();
    await page.setViewportSize({width: 390, height: 844});
    const log = lesson.locator('.tw-lesson-log');
    await log.evaluate(element => {element.scrollTop = 30; element.dispatchEvent(new Event('scroll'));});
    const top = await log.evaluate(element => element.scrollTop);
    await lesson.getByRole('button', {name: '次 →', exact: true}).click();
    assert.ok(Math.abs(await log.evaluate(element => element.scrollTop) - top) < 3);
    const rect = await lesson.boundingBox(); assert.ok(rect && rect.x >= 0 && rect.x + rect.width <= 391);
    assert.ok(await lesson.locator('.tw-lesson-footer').isVisible());
    await page.screenshot({path: '.host/specialist-narrow.png'});
    checks.push('390px talk viewport preserves reading position with accessible navigation');
    assert.deepEqual(errors, []);
    console.log(checks.join('\n'));
});

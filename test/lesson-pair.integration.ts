// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('real lesson companions stay side by side and do not move when the speaker changes', {
    timeout: 120000, skip: !process.env.GUIDE_PAIR_EDITOR_URL
}, async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader',
        ...(process.platform === 'darwin' ? ['--single-process', '--no-zygote', '--disable-crash-reporter'] : [])]});
    const context = await browser.newContext({viewport: {width: 1600, height: 1000}});
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const results: any[] = [], errors: string[] = [];
    page.on('pageerror', error => errors.push(error.stack || error.message));
    await fs.mkdir('.host', {recursive: true});
    t.after(async () => {
        await fs.writeFile('.host/lesson-pair-results.json', JSON.stringify({results, errors}, null, 2));
        await page.screenshot({path: '.host/lesson-pair-final.png'}).catch(() => {});
        await browser.close();
    });
    for (const source of ['/specialists/functions/talk-lessons/role.json', '/lessons/keyword-search.json', '/specialists/git/talk-lessons/remote.json']) {
        const url = new URL(process.env.GUIDE_PAIR_EDITOR_URL!);
        url.searchParams.set('locale', 'ja'); url.searchParams.set('twPlusStandardLayout', '1'); url.searchParams.set('twPlusLesson', new URL(source, url).href);
        const data = await (await page.request.get(new URL(source, url).href)).json();
        await page.goto(url.href, {waitUntil: 'domcontentloaded'});
        const lesson = page.locator('.tw-lesson'); await lesson.waitFor();
        const toggle = lesson.getByRole('checkbox', {name: 'とびだすガイド'});
        assert.equal(await toggle.isChecked(), true);
        await page.locator('[data-tw-guide-speech]:visible').first().waitFor();
        await page.waitForFunction(() => [...document.querySelectorAll('[data-tw-guide-sprite]')].filter(element => (element as HTMLElement).style.display !== 'none').length === 2);
        const positions = () => page.locator('[data-tw-guide-sprite]').evaluateAll(elements => elements.map(element => {
            const rect = element.getBoundingClientRect(); return {id: element.getAttribute('data-tw-guide-sprite'),
                x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom};
        }));
        const location = (step: any) => JSON.stringify([step.placement.pura.target, step.point]);
        let previous = await positions(), anchor = location(data.sections[0].steps[0]);
        let stationary = 0, relocated = 0;
        const ids = previous.map(position => position.id);
        for (const [index, step] of data.sections.flatMap((section: any) => section.steps).entries()) {
            if (index) await lesson.getByRole('button', {name: '次 →', exact: true}).click();
            await page.waitForFunction(text => [...document.querySelectorAll('[data-tw-guide-speech]')].some(element => element.textContent === text && (element as HTMLElement).style.display !== 'none'), step.text);
            const current = await positions();
            assert.deepEqual(current.map(position => position.id), ids);
            assert.ok(Math.abs(current[1]!.x - current[0]!.right - 12) < 1, data.id + ' spacing');
            assert.ok(Math.abs(current[0]!.bottom - current[1]!.bottom) < 1, data.id + ' baseline');
            assert.equal(await toggle.isChecked(), true);
            if (location(step) === anchor) {assert.deepEqual(current, previous, step.id + ' speech must not move actors'); stationary++;}
            else {
                assert.ok(Math.abs((current[0]!.x - previous[0]!.x) - (current[1]!.x - previous[1]!.x)) < 1);
                assert.ok(Math.abs((current[0]!.y - previous[0]!.y) - (current[1]!.y - previous[1]!.y)) < 1);
                relocated++;
            }
            anchor = location(step); previous = current;
            if (data.id === 'functions-role' && index === 2) await page.screenshot({path: '.host/lesson-pair-functions.png'});
        }
        const beforeOff = previous;
        await toggle.uncheck(); await toggle.check();
        await page.waitForFunction(() => document.querySelectorAll('[data-tw-guide-sprite]').length === 2);
        await page.locator('[data-tw-guide-speech]:visible').first().waitFor();
        assert.deepEqual(await positions(), beforeOff);
        results.push({lesson: data.id, stationary, relocated});
    }
    assert.deepEqual(errors, []);
});

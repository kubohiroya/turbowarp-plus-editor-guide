// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {build} from 'esbuild';
import {chromium, type BrowserContextOptions} from '@playwright/test';

// A search field that redraws its results and a block that exists only once its sprite is open.
async function editor(t: TestContext, options: BrowserContextOptions = {}) {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `
        import {Guide} from './src/core.ts';
        import {editorTargets} from './src/targets.ts';
        import {playTour} from './src/tour.ts';
        const pane = document.querySelector('main'), field = document.querySelector('input'), list = document.querySelector('ul');
        const workspace = window.workspace = {getInjectionDiv:()=>pane, getBlockById:id=>{const g=pane.querySelector('[data-id="'+id+'"]');return g&&{getSvgRoot:()=>g};}};
        const guide = new Guide(document);
        for (const target of editorTargets(document, () => workspace)) guide.register(target);
        window.editing = 'star'; window.events = []; window.clicks = 0;
        document.addEventListener('tw-plus-tour', event => window.events.push(event.detail.name || event.detail.type));
        field.addEventListener('input', () => {list.innerHTML = field.value === 'Score' ? '<li class="tw-project-search__option">Stage</li>' : '';});
        list.addEventListener('click', () => {window.clicks++; select('stage');});
        const select = id => {window.editing = id; pane.innerHTML = '<svg width="300" height="200"><g data-id="' + id + '-score"><path class="blocklyPath" d="M20 20h90v30h-90Z"/></g></svg>';};
        window.play = (script, options) => {window.tour = playTour(script, {guide, locale: 'en', workspace: () => workspace,
            targets: () => [{id:'stage',isStage:true},{id:'star',getName:()=>'Star'}], editing: () => window.editing, select},
            {...options, onTry: () => {window.tried = true;}}); window.tour.finished.then(value => {window.result = value;});};
    `}, bundle: true, write: false, platform: 'browser'});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const context = await browser.newContext({viewport: {width: 1100, height: 700}, reducedMotion: 'reduce', ...options});
    const page = await context.newPage();
    await page.route(/^https:/, route => route.abort());
    await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}main{position:absolute;top:120px;left:0;width:350px;height:400px}</style>' +
        '<input type="search" aria-label="Search project"><ul></ul><main></main>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    return page;
}
const script = `moko Two points?
pura @search Search for Score
mark search
type search Score
click result
mark found
pura @Stage/stage-score Here it is`;
const value = (page: Awaited<ReturnType<typeof editor>>, name: string) => page.evaluate(key => (window as any)[key], name);
const play = (page: Awaited<ReturnType<typeof editor>>, text: string, options = {}) =>
    page.evaluate(([source, chosen]) => (window as any).play(source, chosen), [text, options] as const);

test('a listener can hold the tour until it is ready', async t => {
    const page = await editor(t);
    await page.evaluate(() => document.addEventListener('tw-plus-tour-ready', event =>
        (event as CustomEvent).detail.wait(new Promise((_, reject) => {(window as any).release = reject;})), {once: true}));
    await play(page, 'pura Hello');
    await page.waitForTimeout(200);
    assert.deepEqual(await value(page, 'events'), []);
    // Even a preparation that fails lets the reader see the tour.
    await page.evaluate(() => (window as any).release(new Error('not ready')));
    await page.waitForFunction(() => (window as any).events.includes('end'));
    // Closing a tour that is still waiting ends it.
    await page.evaluate(() => {(window as any).events = []; (window as any).result = undefined;
        document.addEventListener('tw-plus-tour-ready', event => (event as CustomEvent).detail.wait(new Promise(() => {})), {once: true});});
    await play(page, 'pura Hello');
    await page.evaluate(() => (window as any).tour.close());
    await page.waitForFunction(() => (window as any).result === 'stopped');
});

test('a movie operates the editor, reports its marks and offers a try', async t => {
    const page = await editor(t);
    await play(page, script);
    await page.getByRole('button', {name: 'Try it yourself'}).waitFor();
    assert.deepEqual(await value(page, 'events'), ['start', 'step', 'step', 'search', 'step', 'step', 'found', 'step', 'end']);
    assert.equal(await value(page, 'clicks'), 1);
    assert.equal(await page.locator('.bubble .said').textContent(), 'Here it is');
    const mark = await page.locator('[data-tw-guide-point]').boundingBox(), block = await page.locator('.blocklyPath').boundingBox();
    assert.ok(mark && block && Math.abs(mark.x + 5 - block.x) < 1 && Math.abs(mark.y + 5 - block.y) < 1);
    // Offline, the names stand in for the pictures.
    assert.deepEqual(await page.locator('.actor').allTextContents(), ['Pura', 'Moko']);
    await page.getByRole('button', {name: 'Try it yourself'}).click();
    await page.waitForFunction(() => (window as any).result === 'ended');
    assert.equal(await value(page, 'tried'), true);
    assert.equal(await page.locator('[data-tw-guide-tour]').count(), 0);
});

test('together waits for real input, and leaves the editor usable', async t => {
    const page = await editor(t);
    await play(page, script, {mode: 'together'});
    await page.getByRole('button', {name: 'Next'}).click();
    const task = page.locator('.task');
    await task.getByText('Type “Score”').waitFor();
    await page.locator('input').evaluate((input: HTMLInputElement) => {input.value = 'Score'; input.dispatchEvent(new Event('input', {bubbles: true}));});
    await page.waitForTimeout(300);
    assert.equal(await task.textContent(), 'Type “Score”');
    await page.locator('input').fill('');
    await page.locator('input').click();
    await page.keyboard.type('Score');
    await task.getByText('Click here').waitFor();
    await page.locator('li').evaluate((item: HTMLElement) => {item.outerHTML = item.outerHTML;});
    await page.locator('li').click();
    await page.locator('.bubble .said', {hasText: 'Here it is'}).waitFor({state: 'attached'});
    await page.getByRole('button', {name: 'End tour'}).click();
    await page.waitForFunction(() => (window as any).result);
    assert.equal(await page.locator('[data-tw-guide-tour]').count(), 0);
});

test('starting at a mark rebuilds the editor without the conversation', async t => {
    const page = await editor(t);
    await play(page, script, {from: 'found'});
    await page.locator('.bubble .said', {hasText: 'Here it is'}).waitFor({state: 'attached'});
    assert.deepEqual([await value(page, 'editing'), await page.locator('input').inputValue()], ['stage', 'Score']);
    assert.deepEqual((await value(page, 'events')).slice(0, 5), ['start', 'search', 'step', 'step', 'found']);
    await page.evaluate(() => (window as any).tour.close());
    assert.equal(await page.locator('[data-tw-guide-tour]').count(), 0);
    await assert.rejects(play(page, script, {from: 'nowhere'}), /mark/);
    assert.equal(await page.locator('[data-tw-guide-tour]').count(), 0);
});

test('a tour from elsewhere names its source and waits, and keeps saying so', async t => {
    const page = await editor(t);
    await play(page, script, {outside: {script: 'evil.test', project: '<b>x</b>'}});
    const warning = page.locator('.warn');
    await warning.getByText('This is not an official tour').waitFor();
    assert.match((await warning.textContent())!, /Script: evil\.test.*Project: <b>x<\/b>/);
    await page.waitForTimeout(600);
    assert.deepEqual([await value(page, 'events'), await page.locator('.bubble').isVisible(), await page.locator('input').inputValue()], [[], false, '']);
    await page.getByRole('button', {name: 'Start the tour'}).click();
    await page.getByRole('button', {name: 'Try it yourself'}).waitFor();
    assert.equal(await warning.textContent(), 'Not an official tour');
    assert.equal(await warning.isVisible(), true);
    assert.equal((await value(page, 'events')).at(-1), 'end');
    // Leaving instead of starting plays nothing.
    await page.evaluate(() => (window as any).tour.close());
    await page.evaluate(() => {(window as any).events = [];});
    await play(page, script, {outside: {}});
    await page.getByRole('button', {name: 'End tour'}).click();
    await page.waitForFunction(() => (window as any).result === 'stopped');
    assert.ok(!(await value(page, 'events')).includes('step'));
});

test('only the viewer runs the project, even in a movie or before the starting mark', async t => {
    const page = await editor(t);
    await page.evaluate(() => {
        const flag = document.createElement('button');
        flag.dataset.testid = 'green-flag'; flag.textContent = 'Flag'; flag.style.cssText = 'position:absolute;left:500px;top:10px';
        flag.onclick = () => {(window as any).runs = ((window as any).runs || 0) + 1;};
        document.body.append(flag);
    });
    for (const [runs, options] of [[1, {}], [2, {from: 'after'}]] as const) {
        await play(page, 'click flag\nmark after\npura It ran', options);
        await page.locator('.task', {hasText: 'Click here'}).waitFor();
        await page.waitForTimeout(1200);
        assert.equal(await page.evaluate(() => (window as any).runs || 0), runs - 1);
        await page.getByRole('button', {name: 'Flag'}).click();
        await page.locator('.bubble .said', {hasText: 'It ran'}).waitFor({state: 'attached'});
        assert.equal(await value(page, 'runs'), runs);
        await page.evaluate(() => (window as any).tour.close());
    }
});

test('a missing place ends the tour with an explanation', async t => {
    const page = await editor(t);
    await play(page, 'open Star\npura @Star/gone Hello');
    await page.locator('.bubble .said', {hasText: 'I cannot find the next place'}).waitFor({state: 'attached', timeout: 12000});
    assert.equal((await value(page, 'events')).at(-1), 'error');
    await page.getByRole('button', {name: 'End tour'}).click();
    await page.waitForFunction(() => (window as any).result === 'failed');
});

test('the pointer stays above results that open in the top layer', async t => {
    const page = await editor(t);
    await page.evaluate(() => {
        const list = document.querySelector('ul')!;
        list.popover = 'manual';
        document.querySelector('input')!.addEventListener('input', () => {if (!list.matches(':popover-open')) list.showPopover();});
    });
    await play(page, 'type search Score\npura @result Here');
    await page.getByRole('button', {name: 'Try it yourself'}).waitFor();
    // The pointer ignores the mouse, so ask what is painted on top with that switched off.
    assert.equal(await page.evaluate(() => {
        const mark = document.querySelector('[data-tw-guide-tour]')!.shadowRoot!.querySelector<HTMLElement>('[data-tw-guide-point]')!;
        const box = mark.getBoundingClientRect();
        mark.style.pointerEvents = 'auto';
        return document.elementFromPoint(box.x + 1, box.y + box.height / 2)?.hasAttribute('data-tw-guide-tour');
    }), true);
});

test('a phone moves to a place beyond the edge of its screen', async t => {
    const page = await editor(t, {viewport: {width: 390, height: 600}, hasTouch: true, isMobile: true});
    await page.locator('main').evaluate(pane => {pane.style.left = '600px'; document.body.style.minWidth = '1024px';});
    await play(page, 'open Star\npura @Star/star-score Over here');
    await page.getByRole('button', {name: 'Try it yourself'}).waitFor();
    assert.equal(await page.evaluate(() => {
        const {left, width} = document.querySelector('.blocklyPath')!.getBoundingClientRect(), view = visualViewport!;
        const centre = left + width / 2 - view.offsetLeft;
        return centre > 0 && centre < view.width;
    }), true);
});

test('a narrow window scrolls to a block beyond its edge', async t => {
    const page = await editor(t, {viewport: {width: 500, height: 600}});
    await page.locator('main').evaluate(pane => {pane.style.left = '600px'; document.body.style.minWidth = '1024px';});
    await play(page, 'open Star\npura @Star/star-score Over here');
    await page.getByRole('button', {name: 'Try it yourself'}).waitFor();
    const block = await page.locator('.blocklyPath').boundingBox();
    assert.ok(block && block.x >= 0 && block.x + block.width <= 500);
});

test('the pair stays inside a narrow screen and off the place it points at', async t => {
    const page = await editor(t, {viewport: {width: 390, height: 600}, hasTouch: true, isMobile: true});
    await play(page, 'open Star\npura @Star/star-score Here is the block');
    await page.getByRole('button', {name: 'Try it yourself'}).waitFor();
    for (const selector of ['.bubble', '.actors', '.bar']) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 600, selector);
    }
    const block = await page.locator('.blocklyPath').boundingBox(), bubble = await page.locator('.bubble').boundingBox();
    assert.ok(block!.y + block!.height < bubble!.y);
});

test('a tour explains a comparison inside its modal dialog and goes on after it closes', async t => {
    const page = await editor(t);
    // The markup and the scrolling of the dialog a `compare_url` link opens.
    await page.evaluate(() => {
        const side = (name: string, block: string) => `<div class="twgit-block-diff-side" style="height:220px"><h4>${name}</h4><div class="injectionDiv">
            <svg width="300" height="150"><g class="${block}"><path class="blocklyPath" d="M20 20h90v30h-90Z"/></g></svg></div></div>`;
        document.body.insertAdjacentHTML('beforeend', `<dialog class="twgit-comparison" style="width:700px;height:360px;padding:0;overflow:hidden">
            <div id="scroll" style="height:300px;overflow:auto"><div style="height:500px"></div>${side('Before', 'twgit-block-diff-removed')}${side('After', '')}</div>
            <button data-twgit-action="open">View Project</button></dialog>`);
        const dialog = document.querySelector('dialog')!;
        dialog.querySelector('button')!.onclick = () => {dialog.close(); dialog.remove();};
        dialog.showModal();
    });
    await play(page, `pura @before Before
moko @removed This block is gone
pura @after After
click project
pura @Star/star-score Back in the project`, {mode: 'together'});
    await page.evaluate(() => (window as any).editing === 'star' && (document.querySelector('main')!.innerHTML =
        '<svg width="300" height="200"><g data-id="star-score"><path class="blocklyPath" d="M20 20h90v30h-90Z"/></g></svg>'));
    // The marker surrounds the block, which had to be scrolled into view.
    const next = page.getByRole('button', {name: 'Next'});
    await next.click();
    await page.getByText('This block is gone').first().waitFor();
    await next.waitFor();
    const marker = (await page.locator('[data-tw-guide-point]').boundingBox())!, block = (await page.locator('.twgit-block-diff-removed path').boundingBox())!;
    const scroll = (await page.locator('#scroll').boundingBox())!;
    assert.ok(block.y >= scroll.y && block.y + block.height <= scroll.y + scroll.height, JSON.stringify({block, scroll}));
    assert.ok(marker.x <= block.x && marker.x + marker.width >= block.x + block.width, JSON.stringify({marker, block}));
    await next.click();
    await page.getByText('Click here').waitFor();
    await page.getByRole('button', {name: 'View Project'}).click();
    // Removing the dialog took the tour with it. It comes back and still can be closed.
    await page.waitForFunction(() => (window as any).events.includes('end'));
    await page.getByRole('button', {name: 'End tour'}).click();
    assert.equal(await page.evaluate(() => (window as any).result), 'ended');
    assert.equal(await page.locator('[data-tw-guide-tour]').count(), 0);
});

test('the pair leaves the button of a comparison free, but first of all what it talks about', async t => {
    const page = await editor(t);
    await page.evaluate(() => {
        const side = (name: string, left: number) => `<div class="twgit-block-diff-side" style="position:absolute;left:${left}px;top:20px;width:400px;height:200px"><h4>${name}</h4></div>`;
        document.body.insertAdjacentHTML('beforeend', `<dialog class="twgit-comparison" style="box-sizing:border-box;width:1060px;height:660px;max-width:none;max-height:none">
            ${side('Before', 20)}${side('After', 600)}<button data-twgit-action="open" style="position:absolute;right:30px;bottom:20px">View Project</button></dialog>`);
        document.querySelector('dialog')!.showModal();
    });
    const overlaps = (selector: string) => page.evaluate(chosen => {
        const box = (element: Element) => element.getBoundingClientRect(), place = box(document.querySelector(chosen)!);
        const talk = box(document.querySelector('[data-tw-guide-tour]')!.shadowRoot!.querySelector('.talk')!);
        return talk.left < place.right && talk.right > place.left && talk.top < place.bottom && talk.bottom > place.top;
    }, selector);
    const next = page.getByRole('button', {name: 'Next'}), exit = 'dialog button[data-twgit-action="open"]';
    await play(page, 'pura @after After\npura @before Before\nclick project', {mode: 'together'});
    await next.waitFor();
    assert.equal(await overlaps(exit), false);
    await next.click();
    await page.getByText('Before', {exact: true}).last().waitFor();
    // The place being talked about now reaches the lower left corner, so the pair has only the right one.
    await page.locator('.twgit-block-diff-side').first().evaluate(place => {place.style.height = '600px';});
    await page.waitForFunction(() => !(document.querySelector('[data-tw-guide-tour]')!.shadowRoot!.querySelector('.talk') as HTMLElement).dataset.side);
    assert.equal(await overlaps('.twgit-block-diff-side'), false);
    assert.equal(await overlaps(exit), true);
});

for (const width of [390, 360]) test(`on a phone ${width} wide the pair stands between the button of a comparison and its own`, async t => {
    const page = await editor(t, {viewport: {width, height: 700}, hasTouch: true, isMobile: true});
    await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', `<dialog class="twgit-comparison" style="box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none">
            <div class="twgit-block-diff-side" style="height:200px"><h4>Before</h4></div><div class="twgit-block-diff-side" style="height:200px"><h4>After</h4></div>
            <button data-twgit-action="open" style="position:absolute;right:16px;bottom:16px;width:104px;height:48px">View Project</button></dialog>`);
        document.querySelector('dialog')!.showModal();
    });
    await play(page, 'moko @before Before\npura @after After\nclick project\npura Done', {mode: 'together'});
    const next = page.getByRole('button', {name: 'Next'});
    for (const speaker of ['moko', 'pura']) {
        await page.waitForFunction(actor => (document.querySelector('[data-tw-guide-tour]')!.shadowRoot!.querySelector('.bubble') as HTMLElement).dataset.actor === actor, speaker);
        // The line before a click goes on by itself.
        if (speaker === 'moko') await next.waitFor();
        const state = await page.evaluate(async () => {
            // The tail follows in the next frame.
            for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
            const root = document.querySelector('[data-tw-guide-tour]')!.shadowRoot!, box = (element: Element) => element.getBoundingClientRect();
            const bubble = root.querySelector('.bubble')!, on = box(root.querySelector('.actor.on')!), tail = getComputedStyle(bubble, '::after');
            const actors = [...root.querySelectorAll('.actor')].map(box);
            return {left: Math.min(...actors.map(actor => actor.left)), right: Math.max(...actors.map(actor => actor.right)), width: on.width,
                own: box(root.querySelector('.bar')!).right, exit: box(document.querySelector('dialog button[data-twgit-action="open"]')!).left,
                tail: box(bubble).right - 3 - parseFloat(tail.right) - parseFloat(tail.width) / 2, centre: on.left + on.width / 2};
        });
        assert.ok(state.left >= state.own && state.right <= state.exit && state.width >= 48, JSON.stringify(state));
        // The bubble still points at the one who speaks.
        assert.ok(Math.abs(state.tail - state.centre) < 4, JSON.stringify(state));
        if (speaker === 'moko') await next.click();
    }
    await page.getByRole('button', {name: 'View Project'}).click();
    await page.evaluate(() => document.querySelector('dialog')!.remove());
    // Out of the comparison the pair is back at the edge and in its size.
    await page.waitForFunction(edge => {
        const last = document.querySelector('[data-tw-guide-tour]')?.shadowRoot!.querySelector('.actors')!.lastElementChild as HTMLElement | undefined;
        return !!last && last.offsetWidth === 80 && last.getBoundingClientRect().right > edge - 20;
    }, width);
});

test('on a phone the frame around a tall place closes above the bubble, not over its words', async t => {
    const page = await editor(t, {viewport: {width: 390, height: 700}, hasTouch: true, isMobile: true});
    await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', `<dialog class="twgit-comparison" style="box-sizing:border-box;width:100%;height:100%;max-width:none;max-height:none">
            <div class="twgit-block-diff-side" style="height:200px"><h4>Before</h4></div><div class="twgit-block-diff-side" style="height:360px"><h4>After</h4></div></dialog>`);
        document.querySelector('dialog')!.showModal();
    });
    await play(page, 'moko @before Before\npura @after After', {mode: 'together'});
    const next = page.getByRole('button', {name: 'Next'});
    const state = (index: number) => page.evaluate(async chosen => {
        for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
        const root = document.querySelector('[data-tw-guide-tour]')!.shadowRoot!, box = (element: Element) => element.getBoundingClientRect();
        const mark = box(root.querySelector('[data-tw-guide-point]')!), place = box(document.querySelectorAll('.twgit-block-diff-side')[chosen]!);
        return {top: mark.top, bottom: mark.bottom, left: mark.left, right: mark.right, words: box(root.querySelector('.bubble')!).top,
            place: {top: place.top, bottom: place.bottom, left: place.left, right: place.right}};
    }, index);
    await next.waitFor();
    // A place that the bubble leaves free keeps its whole frame.
    const free = await state(0);
    assert.ok(free.place.bottom < free.words && Math.abs(free.bottom - free.place.bottom - 5) < 1, JSON.stringify(free));
    await next.click();
    await page.getByText('After', {exact: true}).last().waitFor();
    const covered = await state(1);
    assert.ok(covered.place.bottom > covered.words, JSON.stringify(covered));
    assert.ok(covered.bottom < covered.words && covered.bottom > covered.words - 20, JSON.stringify(covered));
    assert.ok(covered.top < covered.place.top && covered.left < covered.place.left && covered.right > covered.place.right, JSON.stringify(covered));
});

/** A block whose menu also holds items that a tour must not touch, as the editor's menu does. */
const withMenu = (page: Awaited<ReturnType<typeof editor>>, items: string) => page.evaluate(html => {
    const pane = document.querySelector('main')!, block = '<svg width="300" height="200"><g data-id="send"><path class="blocklyPath" d="M20 20h90v30h-90Z"/></g></svg>';
    pane.innerHTML = block; (window as any).chosen = [];
    pane.addEventListener('mousedown', event => {
        if (event.button !== 2 || !(event.target as Element).closest('[data-id=send]')) return;
        document.querySelector('.blocklyContextMenu')?.remove();
        document.body.insertAdjacentHTML('beforeend', `<div class="blocklyContextMenu" role="menu" style="position:absolute;left:60px;top:170px">${html}</div>`);
        for (const item of document.querySelectorAll<HTMLElement>('.blocklyContextMenu [role=menuitem]')) item.onmouseup = click => {
            if (click.button) return;
            (window as any).chosen.push(item.textContent); document.querySelector('.blocklyContextMenu')!.remove();
            pane.innerHTML = block.replace('data-id="send"', 'data-id="hat"');
        };
    });
}, items);
const item = (text: string, more = '') => `<div role="menuitem" ${more}>${text}</div>`;

test('a movie jumps from a block through its menu and touches no other item', async t => {
    const page = await editor(t);
    await withMenu(page, item('Cut Block') + item('Jump to message receiver'));
    await play(page, 'jump Star/send\npura @Star/hat Received here');
    await page.waitForFunction(() => (window as any).events.includes('end'));
    assert.deepEqual(await value(page, 'chosen'), ['Jump to message receiver']);
});

test('a jump with several destinations or none ends the tour without choosing', async t => {
    const page = await editor(t);
    await withMenu(page, item('Cut Block') + item('Jump to message receiver', 'aria-haspopup="menu"'));
    await play(page, 'jump Star/send');
    await page.waitForFunction(() => (window as any).events.includes('error'), null, {timeout: 15000});
    assert.deepEqual(await value(page, 'chosen'), []);
});

test('the reader opens the menu and jumps, and may try again', async t => {
    const page = await editor(t);
    await withMenu(page, item('Cut Block') + item('Jump to function definition'));
    await play(page, 'jump Star/send\npura @Star/hat Defined here', {mode: 'together'});
    const block = page.locator('[data-id=send] path'), hint = page.getByText('Right-click here');
    await hint.waitFor();
    await block.click({button: 'right', position: {x: 8, y: 15}});
    await page.getByText('Click here').waitFor();
    // Closing the menu asks for it again.
    await page.evaluate(() => document.querySelector('.blocklyContextMenu')!.remove());
    await hint.waitFor();
    // A quick reader chooses before the tour has looked at the menu.
    await block.click({button: 'right', position: {x: 8, y: 15}});
    const place = (await page.getByRole('menuitem', {name: 'Jump to function definition'}).boundingBox())!;
    await page.mouse.click(place.x + 5, place.y + 5);
    await page.getByText('Defined here').first().waitFor();
    assert.deepEqual(await value(page, 'chosen'), ['Jump to function definition']);
});

/** The Panels menu, with a separate window that a tour must not choose. */
const withPanels = (page: Awaited<ReturnType<typeof editor>>, view = 'Run view') => page.evaluate(view => {
    (window as any).chosen = [];
    document.body.insertAdjacentHTML('beforeend', `<div class="menu-bar_file-group" style="position:absolute;left:500px;top:20px">
        <div id="panels"><span class="menu-bar_collapsible-label">Panels</span><div id="open" hidden>
        <button class="tw-project-file-menu__submenu-trigger">${view}</button><ul class="tw-project-file-menu__submenu-items" hidden>
        ${['Show in the drawer', 'Show in a tab', 'Show in a separate window'].map(text => `<li><button role="menuitemradio"><span></span><span>${text}</span></button></li>`).join('')}</ul></div></div></div>`);
    const open = document.getElementById('open')!, list = open.querySelector('ul')!;
    document.querySelector<HTMLElement>('.menu-bar_collapsible-label')!.onclick = () => {open.hidden = !open.hidden; list.hidden = true;};
    document.getElementById('panels')!.onclick = event => {if (event.target === event.currentTarget) open.hidden = !open.hidden;};
    open.querySelector('button')!.onclick = () => {list.hidden = false;};
    for (const item of list.querySelectorAll('button')) item.onclick = () => {(window as any).chosen.push(item.textContent); open.hidden = true;};
}, view);

test('a movie moves the stage through the Panels menu', async t => {
    for (const view of ['Run view', '実行画面', 'Stage']) {
        const page = await editor(t);
        await withPanels(page, view);
        await play(page, 'show stage tab');
        await page.waitForFunction(() => (window as any).events.includes('end'));
        assert.deepEqual(await value(page, 'chosen'), ['Show in a tab'], view);
    }
});

test('the reader opens the menu step by step, and may start over', async t => {
    const page = await editor(t);
    await withPanels(page);
    await play(page, 'show stage drawer', {mode: 'together'});
    const label = page.getByText('Panels'), stage = page.getByRole('button', {name: 'Run view'});
    const over = (selector: string) => page.waitForFunction(css => {
        const mark = document.querySelector('[data-tw-guide-tour]')!.shadowRoot!.querySelector('[data-tw-guide-point]')!.getBoundingClientRect();
        const box = document.querySelector(css)!.getBoundingClientRect();
        return box.width && Math.abs(mark.x + mark.width / 2 - box.x - box.width / 2) < 2 && Math.abs(mark.y + mark.height / 2 - box.y - box.height / 2) < 2;
    }, selector);
    await over('#panels');
    await label.click(); await over('.tw-project-file-menu__submenu-trigger');
    await label.click(); await over('#panels');
    await label.click(); await stage.click(); await over('[role=menuitemradio]');
    await page.getByText('Show in the drawer').click();
    await page.waitForFunction(() => (window as any).events.includes('end'));
    assert.deepEqual(await value(page, 'chosen'), ['Show in the drawer']);
});

test('a stranger\'s link cannot change the project', async t => {
    const page = await editor(t);
    for (const line of ['copy Star/star-score Cloud', 'check stage Score', 'edit a => b']) {
        const problem = await play(page, line, {outside: {}}).then(() => 'played', error => String(error));
        assert.match(problem, /Tour script: edit/, line);
    }
    assert.equal(await page.locator('[data-tw-guide-tour]').count(), 0);
});

test('a movie checks only the named variable and column', async t => {
    const page = await editor(t);
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<table style="position:absolute;top:100px;left:500px">' +
        ['Score', 'Score 2'].map(name => `<tr>${[`Show ${name} in the variable list`, `Show ${name} in the Run view (Stage)`].map(label =>
            `<td class="tw-sprite-variables__monitor"><input type="checkbox" aria-label="${label}"></td>`).join('')}</tr>`).join('') + '</table>'));
    await play(page, 'check stage Score\ncheck panel Score 2');
    await page.waitForFunction(() => (window as any).events.includes('end'));
    assert.deepEqual(await page.locator('td input').evaluateAll(all => all.map(input => (input as HTMLInputElement).checked)), [false, true, true, false]);
});

test('a movie shows the minimap, drags its frame and hides it again', async t => {
    const page = await editor(t);
    await page.evaluate(() => {
        document.querySelector('main')!.innerHTML = '<svg width="300" height="200"><g data-id="far"><path class="blocklyPath" d="M20 20h90v30h-90Z"/></g></svg>' +
            '<svg class="tw-workspace-overview" aria-hidden="true" viewBox="0 0 1000 1000" style="position:absolute;left:200px;top:250px;width:100px;height:100px"><rect class="tw-workspace-overview-viewport" width="200" height="200"/></svg>';
        document.head.insertAdjacentHTML('beforeend', '<style>.tw-workspace-overview{visibility:hidden}</style>');
        const map = document.querySelector<SVGElement>('.tw-workspace-overview')!; (window as any).drag = [];
        for (const type of ['pointerdown', 'pointerup']) map.addEventListener(type, event => (window as any).drag.push([type, Math.round((event as PointerEvent).clientX),
            Math.round((event as PointerEvent).clientY), getComputedStyle(map).visibility]));
        const block = (window as any).workspace.getBlockById;
        (window as any).workspace.getBlockById = (id: string) => ({...block(id), getRelativeToSurfaceXY: () => ({x: 700, y: 800}), getHeightWidth: () => ({width: 100, height: 100})});
    });
    await play(page, 'pura @minimap Everything is here\nmap Star/far\npura Done');
    await page.waitForFunction(() => (window as any).events.includes('end'));
    // From the centre of the frame to the centre of the block, a tenth of its size.
    assert.deepEqual(await value(page, 'drag'), [['pointerdown', 210, 380, 'visible'], ['pointerup', 275, 455, 'visible']]);
    assert.equal(await page.locator('.tw-workspace-overview').evaluate(map => getComputedStyle(map).visibility), 'hidden');
});

test('a tour picks a sprite in the list and unpins its drawer', async t => {
    for (const mode of ['movie', 'together'] as const) {
        const page = await editor(t);
        // As in the editor, the unpinned drawer closes once neither the pointer nor the focus is in it.
        await page.evaluate(() => {
            document.body.insertAdjacentHTML('beforeend', `<div id="drawer" style="position:absolute;top:120px;left:400px;width:120px"><button aria-label="Pin sprite list">pin</button>
                <div class="sprite-selector_items-wrapper_x"><div class="sprite-selector-item_sprite-selector-item_x"><div class="sprite-selector-item_sprite-name_x">Star</div></div></div></div>`);
            const drawer = document.getElementById('drawer')!, pin = drawer.querySelector('button')!;
            let pinned = true;
            const update = () => {drawer.hidden = !pinned && !drawer.matches(':hover') && !drawer.contains(document.activeElement);};
            pin.onclick = () => {pinned = !pinned; update();};
            drawer.addEventListener('pointerleave', update); drawer.addEventListener('focusout', () => setTimeout(update));
            (window as any).editing = 'stage'; (window as any).aimed = false;
            const item = drawer.querySelector('.sprite-selector-item_sprite-selector-item_x')!, sprite = item.getBoundingClientRect();
            const watch = () => {
                const mark = document.querySelector('[data-tw-guide-tour]')?.shadowRoot?.querySelector('[data-tw-guide-point]')?.getBoundingClientRect();
                if (mark?.width && Math.abs(mark.y + mark.height / 2 - sprite.y - sprite.height / 2) < 2) (window as any).aimed = true;
                requestAnimationFrame(watch);
            };
            watch();
        });
        await play(page, 'open Star\nclick pin', {mode});
        if (mode === 'together') {
            await page.getByText('Click here').waitFor();
            await page.getByRole('button', {name: 'Pin sprite list'}).click();
            await page.mouse.move(800, 600);
        }
        await page.waitForFunction(() => (window as any).events.includes('end'));
        assert.equal(await value(page, 'editing'), 'star');
        assert.equal(await value(page, 'aimed'), mode === 'movie');
        await page.waitForFunction(() => document.getElementById('drawer')!.hidden);
    }
});

/** A block whose icon opens a document in a tab, as the document editor does: on release, before the click. Saving a `bad` text is refused. */
const withDocument = (page: Awaited<ReturnType<typeof editor>>, source: string) => page.evaluate(source => {
    (window as any).editing = 'stage'; (window as any).source = source; (window as any).opened = 0;
    document.querySelector('main')!.innerHTML = '<svg width="300" height="200"><g data-id="root"><path class="blocklyPath" d="M20 20h90v30h-90Z"/>' +
        '<g data-twpe-yaml-hat-icon tabindex="0"><rect x="25" y="25" width="20" height="20"/></g></g></svg>';
    const icon = document.querySelector<SVGGElement>('[data-twpe-yaml-hat-icon]')!;
    const open = () => {
        (window as any).opened++;
        document.body.insertAdjacentHTML('beforeend', '<dialog open data-twpe-document-pane style="position:absolute;margin:0;left:0;top:100px;width:420px;height:300px">' +
            '<div class="twpe-yaml-source-preview"><textarea readonly style="width:380px;height:120px"></textarea></div><button class="twpe-yaml-save">Save</button></dialog>');
        const pane = document.querySelector('dialog')!, text = pane.querySelector('textarea')!;
        setTimeout(() => {text.value = (window as any).source; text.readOnly = false;}, 100);
        pane.querySelector('button')!.onclick = () => {if (text.value.includes('bad')) return; (window as any).source = text.value; pane.remove();};
    };
    icon.addEventListener('pointerup', event => {if (event.isTrusted) open();});
    icon.addEventListener('keydown', event => {if (event.key === 'Enter') open();});
}, source);
const lines = `${'# note\n'.repeat(20)}star: Good evening\nhero: Hello\n`;

test('a movie opens a document, replaces one text and saves it', async t => {
    const page = await editor(t);
    await withDocument(page, lines);
    await play(page, 'document Stage/root\nmoko @text Words\nedit Good evening => Shall we play?');
    // The mark is on the text itself, which was below the visible lines.
    await page.waitForFunction(() => {
        const text = document.querySelector('textarea')?.getBoundingClientRect();
        const mark = document.querySelector('[data-tw-guide-tour]')?.shadowRoot?.querySelector('[data-tw-guide-point]')?.getBoundingClientRect();
        return text && mark && mark.width > 20 && mark.width < 200 && mark.top > text.top && mark.bottom < text.bottom;
    });
    await page.waitForFunction(() => (window as any).events.includes('end'));
    assert.equal(await value(page, 'source'), lines.replace('Good evening', 'Shall we play?'));
    assert.equal(await value(page, 'opened'), 1);
});

test('a text that is missing or not the only one ends the tour without a change', async t => {
    for (const before of ['Good night', '# note']) {
        const page = await editor(t);
        await withDocument(page, lines);
        await play(page, `document Stage/root\nedit ${before} => x`);
        await page.waitForFunction(() => (window as any).events.includes('error'), undefined, {timeout: 20000});
        assert.deepEqual([await value(page, 'source'), await page.locator('textarea').inputValue()], [lines, lines], before);
    }
});

test('the reader opens the document, writes any line and saves it', async t => {
    const page = await editor(t);
    await withDocument(page, lines);
    await play(page, 'document Stage/root\nedit Good evening => Shall we play?', {mode: 'together'});
    await page.getByText('Click here').waitFor();
    await page.locator('[data-twpe-yaml-hat-icon]').click();
    await page.getByText('Change “Good evening” to “Shall we play?”').waitFor();
    const ready = page.getByText('Click here when it is ready'), save = page.getByRole('button', {name: 'Save'});
    await page.locator('textarea').fill(lines.replace('Good evening', 'bad'));
    await ready.waitFor();
    // A text that does not pass the check stays open, and the tour waits for the next save.
    await save.click();
    await page.waitForTimeout(200);
    assert.equal((await value(page, 'events') as string[]).includes('end'), false);
    await page.locator('textarea').fill(lines.replace('Good evening', 'My own line'));
    await save.click();
    await page.waitForFunction(() => (window as any).events.includes('end'));
    assert.equal(await value(page, 'source'), lines.replace('Good evening', 'My own line'));
});

/** The history and the Git panel, in a layout that must not shift: its page does not scroll. */
const withHistory = (page: Awaited<ReturnType<typeof editor>>) => page.evaluate(() => {
    (window as any).pressed = [];
    document.body.insertAdjacentHTML('beforeend', `<div id="layout" style="position:absolute;inset:0;height:600px;overflow:hidden;background:white">
        <button data-drawer-view="git-history">History</button>
        <div class="twgit-history-view" hidden><div class="twgit-graph">${['Make it faster', 'Add to the score', 'Keep score'].map((subject, index) =>
            `<button class="twgit-graph-commit"><span class="twgit-graph-subject"><span>▸</span>${index ? '' : '<span>main</span>'}${subject}</span><span>Author</span></button>`).join('')}</div></div>
        <div id="panel" style="height:300px;overflow:auto" hidden></div><div style="height:900px"></div></div>`);
    const panel = document.getElementById('panel')!;
    const section = (name: string) => `<section><h4 class="twgit-element-target"><span class="twgit-element-thumbnail"></span><span>${name}</span></h4>
        <button data-git-element="data">Data</button><button data-git-element="code">Code</button></section>`;
    document.addEventListener('click', event => {
        const button = (event.target as Element).closest('#layout button');
        if (!button) return;
        (window as any).pressed.push(button.textContent!.replace(/^▸(main)?|Author$/g, ''));
        if (button.matches('[data-drawer-view]')) document.querySelector<HTMLElement>('.twgit-history-view')!.hidden = false;
        else if (button.matches('.twgit-graph-commit')) {
            panel.hidden = false;
            panel.innerHTML = `<div class="twgit-element-list">${section('Star')}${section('Stage')}</div>`;
        } else if (button.matches('[data-git-element="code"]')) panel.insertAdjacentHTML('beforeend', '<div class="twgit-element-view"><div style="height:500px"></div>' +
            ['removed', 'added'].map(kind => '<div class="twgit-block-diff-side"><svg width="200" height="80"><g class="twgit-block-diff-' + kind +
                '"><path class="blocklyPath" d="M20 20h90v30h-90Z"/></g></svg></div>').join('') + '</div>');
    });
});

test('a movie goes back through the history to the changes of a version', async t => {
    const page = await editor(t);
    await withHistory(page);
    await play(page, 'history\nhistory Add to the score\nchanges ステージ\nmoko @added A block that was added');
    await page.waitForFunction(() => {
        const added = document.querySelector('.twgit-block-diff-added path')?.getBoundingClientRect();
        const mark = document.querySelector('[data-tw-guide-tour]')?.shadowRoot?.querySelector('[data-tw-guide-point]')?.getBoundingClientRect();
        return added && mark && Math.abs(mark.left + 5 - added.left) < 2 && Math.abs(mark.top + 5 - added.top) < 2;
    });
    assert.deepEqual(await value(page, 'pressed'), ['History', 'Add to the score', 'Code']);
    // Only the list scrolls to the block. The layout stays where it was.
    assert.equal(await page.evaluate(() => document.getElementById('layout')!.scrollTop), 0);
    await page.waitForFunction(() => (window as any).events.includes('end'));
});

test('the reader chooses the version', async t => {
    const page = await editor(t);
    await withHistory(page);
    await play(page, 'history Add to the score\nchanges Star', {mode: 'together'});
    await page.getByText('Click here').waitFor();
    await page.locator('[data-drawer-view]').click();
    const hint = page.getByText('Click here');
    await page.getByRole('button', {name: 'Add to the score'}).click();
    await hint.waitFor({state: 'hidden'});
    await hint.waitFor();
    await page.locator('[data-git-element="code"]').first().click();
    await page.waitForFunction(() => (window as any).events.includes('end'));
});

test('a version that is not there ends the tour', async t => {
    const page = await editor(t);
    await withHistory(page);
    await play(page, 'history Add');
    await page.waitForFunction(() => (window as any).events.includes('error'), undefined, {timeout: 20000});
    assert.deepEqual(await value(page, 'pressed'), ['History']);
});

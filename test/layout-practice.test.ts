// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {Guide} from '../src/core.ts';
import {layoutRequest, layoutTarget} from '../src/layout-practice.ts';

function exercise(t: TestContext) {
    const {window} = new JSDOM('<div></div>', {pretendToBeVisual: true});
    const pane = window.document.querySelector('div')!;
    pane.getClientRects = () => [{width: 400, height: 400}] as unknown as DOMRectList;
    const guide = new Guide(window.document);
    t.after(() => {guide.dispose(); window.close();});
    const points = new Map([['key', {x: 10, y: 0}], ['cloned', {x: 10, y: 80}]]);
    const workspace = {getInjectionDiv: () => pane, getBlockById: (id: string) =>
        points.has(id) ? {getRelativeToSurfaceXY: () => points.get(id)!} : null};
    let target = 'practice';
    guide.register(layoutTarget(() => workspace, () => target));
    return {guide, pane, points, setTarget: (id: string) => {target = id;},
        wait: (event: string) => guide.showAndWait('code.layout', 'Exercise', {kind: 'event', event}),
        send: (action: string, ...ids: string[]) =>
            pane.dispatchEvent(new window.CustomEvent('tw-plus-layout-action', {detail: {action, ids}}))};
}

test('layout actions validate operands and distinguish gesture, endpoint order and exact selection', () => {
    for (const event of ['click', 'toggle', 'toggle..key', 'clear.key', 'jump.def', 'pin.key.def', 'toggle.key.key']) {
        assert.equal(layoutRequest(event), undefined);
    }
    const match = (event: string, action: string, ...ids: string[]) => layoutRequest(event)!.matches({action, ids});
    assert.ok(match('toggle.key.def', 'toggle', 'def', 'key'));
    assert.ok(!match('marquee.key.def', 'toggle', 'def', 'key'));
    assert.ok(!match('exclude.key', 'exclude', 'key', 'def'));
    assert.ok(!match('move.key.cloned', 'move', 'cloned', 'key'));
    assert.ok(!match('jump.call.def', 'jump', 'def', 'call'));
    assert.ok(!match('addAll.key.def', 'add', 'key', 'def'));
    assert.ok(match('add.key.key.def', 'add', 'key', 'def', 'key'));
});

test('a different sprite cannot advance a wait and a wrong selection can be retried', async t => {
    const {guide, pane, wait, send, setTarget} = exercise(t);
    const pending = wait('toggle.key');
    assert.ok(pane.hasAttribute('data-tw-layout-practice'));
    setTarget('other');
    send('toggle', 'key');
    assert.ok(guide.snapshot());
    setTarget('practice');
    send('toggle', 'cloned');
    assert.equal(guide.snapshot()?.retry, true);
    send('toggle', 'key');
    assert.equal((await pending).status, 'completed');
    assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
    const back = wait('back.call.def');
    send('jump', 'call', 'def');
    assert.ok(guide.snapshot() && !guide.snapshot()?.retry);
    guide.cancelPresentation(guide.snapshot()!.generation);
    assert.equal((await back).status, 'cancelled');
    assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
});

test('move requires a common displacement and restore checks both original positions', {timeout: 3000}, async t => {
    const {guide, wait, send, points} = exercise(t);
    assert.equal((await wait('restore.key.cloned')).status, 'unavailable');
    const moved = wait('move.key.cloned');
    points.get('key')!.x += 30;
    send('move', 'key', 'cloned');
    assert.equal(guide.snapshot()?.retry, true);
    points.get('cloned')!.x += 30;
    send('move', 'key', 'cloned');
    assert.equal((await moved).status, 'completed');
    const restored = wait('restore.cloned.key');
    points.get('key')!.x -= 30;
    await new Promise(resolve => setTimeout(resolve, 160));
    assert.ok(guide.snapshot());
    points.get('cloned')!.x -= 30;
    assert.equal((await restored).status, 'completed');
});

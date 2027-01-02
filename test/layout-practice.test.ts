// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import type {PointWorkspace} from '../src/point.ts';
import {Guide} from '../src/core.ts';
import {layoutRequest, layoutTarget} from '../src/layout-practice.ts';

function exercise(t: TestContext) {
    const {window} = new JSDOM('<div></div>', {pretendToBeVisual: true});
    const pane = window.document.querySelector('div')!;
    pane.getClientRects = () => [{width: 400, height: 400}] as unknown as DOMRectList;
    const guide = new Guide(window.document);
    t.after(() => {guide.dispose(); window.close();});
    const points = new Map([['key', {x: 10, y: 0}], ['cloned', {x: 10, y: 80}]]);
    const workspace: PointWorkspace = {getInjectionDiv: () => pane, getBlockById: (id: string) =>
        points.has(id) ? {getRelativeToSurfaceXY: () => points.get(id)!} : null};
    let target = 'practice';
    guide.register(layoutTarget(() => workspace, () => target));
    return {guide, pane, points, workspace, setTarget: (id: string) => {target = id;},
        wait: (event: string) => guide.showAndWait('code.layout', 'Exercise', {kind: 'event', event}),
        send: (action: string, ...ids: string[]) =>
            pane.dispatchEvent(new window.CustomEvent('tw-plus-layout-action', {detail: {action, ids}}))};
}

test('layout actions validate operands and distinguish gesture, endpoint order and exact selection', () => {
    for (const event of ['click', 'toggle', 'toggle..key', 'clear.key', 'jump.def', 'pin.key.def', 'toggle.key.key',
        'detach.key.position.cloned', 'moveFrom.key.key.cloned', 'deleteUnlocked.key', 'restoreUnlocked.key.key']) {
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

test('advanced exercises require the exact operation, sprite and script set', async t => {
    const {guide, wait, send} = exercise(t);
    for (const invalid of ['escape', 'copy.練習相手.key', 'copy.a.b.b', 'copy.a!.b.c',
        'jumpAcross.send', 'unpinAll.key', 'unpinAll.key.key']) {
        assert.equal((await wait(invalid)).status, 'unavailable');
    }
    const clear = wait('escape.key');
    send('clear');
    send('escape', 'cloned');
    assert.ok(guide.snapshot()?.retry);
    send('escape', 'key');
    assert.equal((await clear).status, 'completed');

    const copy = wait('copy.練習相手.cloned.receiver');
    send('copy', '別の星', 'receiver', 'cloned');
    send('copy', '練習相手', 'cloned');
    assert.ok(guide.snapshot()?.retry);
    send('copy', '練習相手', 'receiver', 'cloned');
    assert.equal((await copy).status, 'completed');

    const release = wait('unpinAll.key.def');
    send('unpin', 'key');
    send('unpinAll', 'def');
    send('unpinAll', 'key', 'def', 'receiver');
    assert.ok(guide.snapshot()?.retry);
    send('unpinAll', 'def', 'key');
    assert.equal((await release).status, 'completed');
});

test('only arrival from the named source at a different sprite can finish a cross-sprite jump', async t => {
    const {guide, pane, send, setTarget, wait} = exercise(t);
    const pending = wait('jumpAcross.send.partner');
    send('jumpAcross', 'send', 'partner');
    assert.ok(guide.snapshot()?.retry);
    setTarget('other');
    send('jump', 'send', 'partner');
    send('jumpAcross', 'send', 'receiver');
    assert.ok(guide.snapshot());
    send('jumpAcross', 'send', 'partner');
    assert.equal((await pending).status, 'completed');
    assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
});

test('arrow waits require the requested kind and visibility, copies require the exact chain', async t => {
    const {guide, pane, wait, send} = exercise(t);
    for (const invalid of ['arrowsOn.key', 'arrowsOff', 'delete.key', 'copyBelow.call', 'copyWhole.other.key.call',
        'copyBelow.call.call', 'copyWhole.call.key.call.call']) assert.equal(layoutRequest(invalid), undefined);
    const hidden = wait('arrowsOff.function');
    send('arrowsOn', 'function');
    send('arrowsOff', 'message');
    assert.ok(guide.snapshot()?.retry);
    send('arrowsOff', 'function');
    assert.equal((await hidden).status, 'completed');
    const below = wait('copyBelow.call.send');
    send('copyBelow', 'send', 'call');
    send('copyBelow', 'call');
    send('copyWhole', 'call', 'key', 'call', 'send');
    assert.ok(guide.snapshot()?.retry);
    send('copyBelow', 'call', 'send');
    assert.equal((await below).status, 'completed');
    const whole = wait('copyWhole.call.key.call.send');
    send('copyWhole', 'key', 'key', 'call', 'send');
    send('copyWhole', 'call', 'key', 'call');
    assert.ok(guide.snapshot()?.retry);
    send('copyWhole', 'call', 'key', 'call', 'send');
    assert.equal((await whole).status, 'completed');
    assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
});

test('deleting two scripts requires both to disappear and undo restores both original positions', async t => {
    const {guide, pane, points, wait, send} = exercise(t);
    const pending = wait('delete.key.cloned');
    points.delete('key');
    send('delete', 'key', 'cloned');
    assert.ok(guide.snapshot()?.retry);
    points.delete('cloned');
    send('delete', 'key');
    assert.ok(guide.snapshot());
    send('delete', 'cloned', 'key');
    assert.equal((await pending).status, 'completed');
    assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
    const undo = wait('restore.cloned.key');
    points.set('key', {x: 10, y: 0});
    points.set('cloned', {x: 10, y: 90});
    await new Promise(resolve => setTimeout(resolve, 160));
    assert.ok(guide.snapshot());
    points.get('cloned')!.y = 80;
    assert.equal((await undo).status, 'completed');
});

test('locking or unlocking the wrong script cannot pass a lock exercise', async t => {
    const {guide, pane, wait, send} = exercise(t);
    for (const invalid of ['lock', 'unlock.key.cloned', 'deleteBlocked.key', 'deleteBlocked.key.key']) {
        assert.equal(layoutRequest(invalid), undefined);
    }
    for (const action of ['lock', 'unlock']) {
        const pending = wait(action + '.key');
        send(action, 'cloned');
        send(action === 'lock' ? 'unlock' : 'lock', 'key');
        assert.ok(guide.snapshot()?.retry);
        send(action, 'key');
        assert.equal((await pending).status, 'completed');
        assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
    }
});

test('a dismissed deletion warning requires the exact restored stacks and their original positions', async t => {
    const {guide, pane, points, wait, send} = exercise(t);
    const pending = wait('deleteBlocked.key.cloned');
    send('delete', 'key', 'cloned');
    send('deleteBlocked', 'key', 'other');
    assert.ok(guide.snapshot()?.retry);
    points.delete('key');
    send('deleteBlocked', 'key', 'cloned');
    assert.ok(guide.snapshot());
    points.set('key', {x: 20, y: 0});
    send('deleteBlocked', 'key', 'cloned');
    assert.ok(guide.snapshot());
    points.get('key')!.x = 10;
    send('deleteBlocked', 'cloned', 'key');
    assert.equal((await pending).status, 'completed');
    assert.ok(!pane.hasAttribute('data-tw-layout-practice'));
});

test('cut and undo verify both edges, the active sprite and the original block', {timeout: 3000}, async t => {
    const {window} = new JSDOM('<div></div>', {pretendToBeVisual: true});
    const pane = window.document.querySelector('div')!;
    pane.getClientRects = () => [{width: 400, height: 400}] as unknown as DOMRectList;
    const guide = new Guide(window.document);
    t.after(() => {guide.dispose(); window.close();});
    let locked = false;
    let sprite = 'practice';
    let list = ['hat', 'mid', 'below'];
    let wrongParent = false;
    const blocks = new Map<string, Block>();
    class Block {
        readonly id: string;
        constructor(id: string) {this.id = id;}
        getParent(): Block | null {
            if (wrongParent && this.id === 'below') return null;
            return blocks.get(list[list.indexOf(this.id) - 1]) ?? null;
        }
        getNextBlock(): Block | null {return blocks.get(list[list.indexOf(this.id) + 1]) ?? null;}
        isDeletable() {return !locked;}
    }
    list.forEach(id => blocks.set(id, new Block(id)));
    const workspace = {getInjectionDiv: () => pane, getBlockById: (id: string) =>
        list.includes(id) ? blocks.get(id)! : null};
    guide.register(layoutTarget(() => workspace, () => sprite));
    const wait = (event: string) => guide.showAndWait('code.layout', 'Exercise', {kind: 'event', event});
    const send = (action: string) =>
        pane.dispatchEvent(new window.CustomEvent('tw-plus-layout-action', {detail: {action, ids: ['mid']}}));
    assert.equal((await wait('restoreCut.mid')).status, 'unavailable');
    const copy = wait('copyLocked.mid');
    send('copyLocked');
    assert.equal(guide.snapshot()?.retry, true);
    locked = true;
    send('copyLocked');
    assert.equal((await copy).status, 'completed');
    locked = false;
    const cut = wait('cut.mid');
    send('cut');
    assert.equal(guide.snapshot()?.retry, true);
    list = ['hat', 'below'];
    wrongParent = true;
    send('cut');
    assert.ok(guide.snapshot());
    wrongParent = false;
    send('cut');
    assert.equal((await cut).status, 'completed');
    const undo = wait('restoreCut.mid');
    blocks.set('mid', new Block('mid'));
    list = ['hat', 'mid', 'below'];
    wrongParent = true;
    await new Promise(resolve => setTimeout(resolve, 170));
    assert.ok(guide.snapshot());
    sprite = 'other';
    wrongParent = false;
    await new Promise(resolve => setTimeout(resolve, 170));
    assert.ok(guide.snapshot());
    sprite = 'practice';
    assert.equal((await undo).status, 'completed');
    assert.equal((await wait('restoreCut.mid')).status, 'unavailable');
});

function linkedScripts(t: TestContext) {
    const lesson = exercise(t);
    const {pane, points, workspace} = lesson;
    const view = pane.ownerDocument.defaultView!;
    const state = {split: false, broken: false, locked: false};
    const stack = ['key', 'position', 'call', 'send'];
    const blocks = new Map<string, Block>();
    class Block {
        readonly id: string;
        readonly root = pane.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
        constructor(id: string) {
            this.id = id;
            this.root.dataset.id = id;
            pane.append(this.root);
        }
        getParent(): Block | null {
            if (state.split && this.id === 'position' || state.broken && this.id === 'send') return null;
            return blocks.get(stack[stack.indexOf(this.id) - 1]) ?? null;
        }
        getNextBlock(): Block | null {
            if (this.id === 'cloned' || state.split && this.id === 'key') return null;
            return blocks.get(stack[stack.indexOf(this.id) + 1]) ?? null;
        }
        getSvgRoot() {return this.root;}
        isDeletable() {return this.id !== 'key' || !state.locked;}
        getRelativeToSurfaceXY() {return points.get(this.id)!;}
    }
    for (const id of [...stack, 'cloned']) blocks.set(id, new Block(id));
    workspace.getBlockById = id => id === 'cloned' && !points.has(id) ? null : blocks.get(id) ?? null;
    const down = (id: string, shiftKey = false) => blocks.get(id)!.root.dispatchEvent(
        new view.MouseEvent('mousedown', {bubbles: true, shiftKey}));
    const drop = () => view.dispatchEvent(new view.MouseEvent('mouseup', {clientX: 45}));
    return {...lesson, down, drop, state, blocks};
}

const tick = () => new Promise(resolve => setTimeout(resolve, 160));

test('detachment needs a plain drag of the specified block and undo must restore the entire chain', async t => {
    const {wait, guide, down, drop, state, points} = linkedScripts(t);
    const ids = '.key.position.call.send.cloned';
    assert.equal((await wait('rejoin' + ids)).status, 'unavailable');
    const pending = wait('detach' + ids);
    for (const [id, shift, broken] of [['key', false, false], ['position', true, false], ['position', false, true]] as const) {
        down(id, shift);
        state.split = true;
        state.broken = broken;
        drop();
        await tick();
        assert.equal(guide.snapshot()?.retry, true);
        state.split = state.broken = false;
    }
    down('position');
    state.split = true;
    drop();
    assert.equal((await pending).status, 'completed');
    const undo = wait('rejoin' + ids);
    state.split = false;
    points.get('cloned')!.x++;
    await tick();
    assert.ok(guide.snapshot());
    points.get('cloned')!.x--;
    assert.equal((await undo).status, 'completed');
    assert.equal((await wait('rejoin' + ids)).status, 'unavailable');
});

test('moving from the middle requires Shift and equal movement of both scripts', async t => {
    const {wait, guide, down, send, points} = linkedScripts(t);
    const pending = wait('moveFrom.position.key.cloned');
    const move = (id: string, shift: boolean, dx: number) => {
        down(id, shift);
        points.get('key')!.x += 10;
        points.get('cloned')!.x += dx;
        send('move', 'key', 'cloned');
    };
    move('key', true, 10);
    assert.equal(guide.snapshot()?.retry, true);
    move('position', false, 10);
    assert.ok(guide.snapshot());
    move('position', true, 0);
    assert.ok(guide.snapshot());
    move('position', true, 10);
    assert.equal((await pending).status, 'completed');
});

test('mixed deletion needs both selected, only the unlocked script removed, and the original lock on undo', async t => {
    const {wait, guide, state, send, points, blocks, pane} = linkedScripts(t);
    state.locked = true;
    const pending = wait('deleteUnlocked.key.cloned');
    assert.match(pane.getAttribute('data-tw-layout-practice')!, /^delete-/);
    points.delete('cloned');
    send('delete', 'cloned');
    assert.equal(guide.snapshot()?.retry, true);
    points.set('cloned', {x: 10, y: 80});
    for (const id of ['key', 'cloned']) blocks.get(id)!.root.classList.add('tw-plus-script-selected');
    send('toggle', 'key', 'cloned');
    send('delete', 'cloned');
    assert.ok(guide.snapshot());
    points.delete('cloned');
    send('delete', 'key');
    assert.ok(guide.snapshot());
    send('delete', 'cloned');
    assert.equal((await pending).status, 'completed');
    assert.equal((await wait('restore.key.cloned')).status, 'unavailable');
    const undo = wait('restoreUnlocked.key.cloned');
    points.set('cloned', {x: 10, y: 80});
    state.locked = false;
    await tick();
    assert.ok(guide.snapshot());
    state.locked = true;
    assert.equal((await undo).status, 'completed');
});

test('the pane asks for an operation with a distinct ID even when the same exercise repeats', async t => {
    const {pane, wait, send, guide} = exercise(t);
    const report = (requestId: string) => pane.dispatchEvent(new pane.ownerDocument.defaultView!.CustomEvent(
        'tw-plus-layout-action', {detail: {requestId, action: 'escape', ids: ['key']}}));
    const first = wait('escape.key');
    const oldId = pane.dataset.twLayoutRequest!;
    assert.ok(oldId);
    assert.equal(pane.dataset.twLayoutAction, 'escape');
    send('escape', 'key'); // Previous provider, without an ID.
    await first;
    const second = wait('escape.key');
    const next = pane.dataset.twLayoutRequest!;
    assert.notEqual(next, oldId);
    report(oldId);
    assert.ok(guide.snapshot());
    report(next);
    await second;
    assert.equal(pane.dataset.twLayoutRequest, undefined);
    assert.equal(pane.dataset.twLayoutAction, undefined);
});

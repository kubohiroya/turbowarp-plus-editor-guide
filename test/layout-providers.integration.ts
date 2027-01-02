// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {JSDOM} from 'jsdom';
import {Guide} from '../src/core.ts';
import {layoutTarget} from '../src/layout-practice.ts';

// Supply two built packages without making the guide depend on either at runtime.
const views = process.env.TWPE_CODE_VIEWS;
const transfer = process.env.TWPE_SCRIPT_TRANSFER;

test('free layout lessons accept both providers and ignore late or duplicate results', {
    skip: !views && !transfer ? 'Set TWPE_CODE_VIEWS and TWPE_SCRIPT_TRANSFER to the built package roots' : false,
    timeout: 5000
}, async t => {
    assert.ok(views && transfer);
    const {layoutReport} = await import(pathToFileURL(resolve(views, 'dist/layout-action.js')).href);
    const {transferAction} = await import(pathToFileURL(resolve(transfer, 'dist/transfer-action.js')).href);
    const {window} = new JSDOM('<div></div><div></div>', {pretendToBeVisual: true});
    const [pane, other] = window.document.querySelectorAll('div');
    pane.getClientRects = () => [{width: 400, height: 400}] as unknown as DOMRectList;
    const guide = new Guide(window.document);
    t.after(() => {guide.dispose(); window.close();});
    let sprite = 'sprite';
    let stack = ['hat', 'mid', 'below'];
    class Block {
        id: string;
        constructor(id: string) {this.id = id;}
        getParent(): Block | null {return blocks.get(stack[stack.indexOf(this.id) - 1]) ?? null;}
        getNextBlock(): Block | null {return blocks.get(stack[stack.indexOf(this.id) + 1]) ?? null;}
    }
    const blocks = new Map(stack.map(id => [id, new Block(id)]));
    const workspace = {getInjectionDiv: () => pane, getBlockById: (id: string) =>
        stack.includes(id) ? blocks.get(id)! : null};
    guide.register(layoutTarget(() => workspace, () => sprite));
    const wait = (event: string) => guide.showAndWait('code.layout', 'Exercise', {kind: 'event', event});
    for (const instruction of ['escape.hat', 'copyBelow.mid.below', 'copyWhole.mid.hat.mid.below',
        'copy.Destination.hat.below', 'cut.mid', 'jumpAcross.mid.below']) {
        const [action, ...ids] = instruction.split('.');
        const report = () => ['cut', 'copyBelow', 'copyWhole'].includes(action) ?
            transferAction(pane).notify : layoutReport(pane, action);
        const cancelled = wait(instruction);
        const stale = report();
        guide.hide();
        assert.equal((await cancelled).status, 'cancelled');
        const pending = wait(instruction);
        const send = report();
        assert.equal(layoutReport(other, action), undefined);
        assert.equal(transferAction(other), undefined);
        if (action === 'cut') stack = ['hat', 'below'];
        if (action === 'jumpAcross') sprite = 'other';
        stale(action, ids);
        assert.ok(guide.snapshot());
        send(action, ids);
        assert.equal((await pending).status, 'completed');
        const next = wait('escape.hat');
        send(action, ids);
        assert.ok(guide.snapshot());
        // A previous provider sends the original event without a request ID.
        pane.dispatchEvent(new window.CustomEvent('tw-plus-layout-action', {detail: {action: 'escape', ids: ['hat']}}));
        assert.equal((await next).status, 'completed');
    }
});

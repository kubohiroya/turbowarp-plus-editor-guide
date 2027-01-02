// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {StageGuide, type Spec, type StagePorts, type Target} from '../src/stage-guide.ts';
import {createGuideExtensionClass} from '../src/extension.ts';
import {createStageGuideExtension} from '../src/stage-blocks.ts';
import {positionGuide, type Placement} from '../src/stage-layout.ts';
import {cloneReferences} from '../src/stage-view.ts';

const turn = () => new Promise(resolve => setImmediate(resolve));
const view = {left: -240, right: 240, top: 180, bottom: -180};
const spec: Spec = {speakerId: 'me', anchor: {kind: 'sprite', targetId: 'key'}, text: '鍵'};
const abort = () => new AbortController().signal;
function fixture(override: Partial<StagePorts> = {}) {
    const runtime = new EventEmitter();
    const me = Object.freeze({id: 'me', visible: false});
    let x = 0, disposed = 0, picks = 0;
    const key = {id: 'key', isOriginal: true, getBounds: () => ({left: x - 8, right: x + 8, top: 10, bottom: -10})};
    const frames: Placement[] = [];
    let pick: ((target?: Target) => void) | undefined;
    const guide = new StageGuide({runtime, target: id => id === 'me' ? me : id === 'key' ? key : undefined,
        visible: () => view, listen(_, receive) {picks++; pick = receive; return () => {picks--;};},
        createView: () => ({measure: () => ({sprite: {width: 40, height: 40}, speech: {width: 80, height: 28}}),
            draw(p) {frames.push(p);}, dispose() {disposed++;}}), ...override});
    return {guide, runtime, me, key, frames, move(value: number) {x = value;},
        pick(t?: Target) {pick?.(t);}, disposed: () => disposed, picks: () => picks,
        tick() {runtime.emit('AFTER_EXECUTE');}};
}
test('stage coordinates keep the guide and speech visible and off the object in narrow and wide windows', () => {
    for (const w of [101.25, 240]) for (const h of [135, 180]) for (const x of [-w, 0, w]) for (const y of [-h, 0, h]) {
        const p = positionGuide({left: -w, right: w, top: h, bottom: -h},
            {left: x, right: x, top: y, bottom: y}, {width: 44, height: 48}, {width: 76, height: 42}, 12, 'auto');
        assert.ok(p);
        for (const b of [p.sprite, p.speech]) {
            assert.ok(b.left >= -w && b.right <= w && b.top <= h && b.bottom >= -h);
            assert.ok(b.left >= x + 12 || b.right <= x - 12 || b.top <= y - 12 || b.bottom >= y + 12);
        }
    }
});
test('follows bounds, freezes on demand, preserves a viable side and never moves the hidden original', async () => {
    const f = fixture();
    const id = await f.guide.show(spec); assert.ok(id.ok);
    assert.equal(f.frames.at(-1)?.side, 'right');
    f.move(220); f.tick();
    assert.equal(f.frames.at(-1)?.side, 'left');
    f.move(0); f.tick();
    assert.equal(f.frames.at(-1)?.side, 'left');
    f.guide.update(id.value, {follow: false});
    const last = f.frames.at(-1);
    f.move(-220); f.tick();
    assert.deepEqual(f.frames.at(-1), last);
    assert.deepEqual(f.me, {id: 'me', visible: false});
    f.guide.update(id.value, {follow: true});
    assert.equal(f.frames.at(-1)?.side, 'right');
    f.guide.dispose();
});
test('failed preparations preserve the prior handle and a stale completion cannot close the next guide', async () => {
    const f = fixture();
    const id = await f.guide.show(spec); assert.ok(id.ok);
    const result = f.guide.wait(id.value, 'select', abort());
    assert.deepEqual(await f.guide.show({...spec, speakerId: 'key'}), {ok: false, code: 'SAME_TARGET'});
    assert.deepEqual(await f.guide.show({...spec, gap: 1000}), {ok: false, code: 'NO_SPACE'});
    const next = await f.guide.show({...spec, anchor: {kind: 'point', x: 10, y: 5}}); assert.ok(next.ok);
    assert.deepEqual(await result, {ok: true, value: 'replaced'});
    f.pick(f.key); f.guide.hide(id.value);
    assert.equal(f.guide.current(next.value).ok, true);
    assert.deepEqual(await f.guide.wait(next.value, 'select', abort()), {ok: false, code: 'INVALID_WAIT'});
    const confirmed = f.guide.wait(next.value, 'continue', abort());
    f.pick(); f.pick();
    assert.deepEqual(await confirmed, {ok: true, value: 'confirmed'});
    assert.equal(f.picks(), 0);
    assert.equal(f.disposed(), 4);
    f.guide.dispose();
});
test('a deleted clone is lost even when a replacement has the same key and tracking was frozen', async () => {
    const clone = {isOriginal: false, id: 'old', getBounds: () => ({left: 1, right: 3, bottom: 5, top: 10})};
    const live = new Set(['old']);
    const index = cloneReferences({forTarget: (t: typeof clone) => ({self: () => t.id, valid: ref => live.has(ref)})});
    index.add(clone);
    const f = fixture({clone: index.resolve});
    const id = await f.guide.show({...spec, follow: false, anchor: {kind: 'clone', ref: 'old'}}); assert.ok(id.ok);
    const result = f.guide.wait(id.value, 'select', abort());
    live.delete('old'); live.add('new'); index.add({...clone, id: 'new'});
    f.tick();
    assert.deepEqual(await result, {ok: true, value: 'lost'});
    assert.equal(f.picks(), 0);
    assert.equal(f.disposed(), 1);
    f.guide.dispose();
});
test('selection uses the frontmost target and notifies once even when one recipient is full', async () => {
    const sent: string[] = [];
    let released = 0;
    const f = fixture({events: {
        bind: () => ({ok: true, value: () => {released++;}}),
        tryEmit(_, data) {sent.push(data.reason); return {accepted: 1, full: 1, unavailable: 0};}
    }});
    f.guide.bindEnd('done');
    const id = await f.guide.show(spec); assert.ok(id.ok);
    const pending = f.guide.wait(id.value, 'select', abort());
    f.pick(f.me); assert.equal(f.picks(), 1);
    f.pick(f.key); f.pick(f.key);
    assert.deepEqual(await pending, {ok: true, value: 'selected'});
    assert.deepEqual(sent, ['selected']);
    assert.equal(f.guide.lastDelivery?.full, 1);
    const next = await f.guide.show(spec); assert.ok(next.ok);
    const stopped = f.guide.wait(next.value, 'continue', abort());
    f.runtime.emit('PROJECT_STOP_ALL');
    assert.deepEqual(await stopped, {ok: true, value: 'cancelled'});
    assert.deepEqual(sent, ['selected']);
    assert.equal(released, 1);
    f.guide.dispose();
    assert.equal(f.runtime.eventNames().length, 0);
});
test('one asynchronous condition at a time, obsolete results ignored and non-booleans rejected', async () => {
    let calls = 0, complete!: (v: unknown) => void;
    const f = fixture({evaluate: () => {calls++; return new Promise(resolve => {complete = resolve;});}});
    const first = await f.guide.show(spec); assert.ok(first.ok);
    const pending = f.guide.waitUntil(first.value, 'predicate', abort());
    f.tick(); f.tick(); assert.equal(calls, 1);
    const next = await f.guide.show(spec); assert.ok(next.ok);
    complete(true); await turn();
    assert.deepEqual(await pending, {ok: true, value: 'replaced'});
    const invalid = f.guide.waitUntil(next.value, 'predicate', abort());
    f.tick(); complete(1);
    assert.deepEqual(await invalid, {ok: false, code: 'INVALID_RESULT'});
    const last = await f.guide.show(spec); assert.ok(last.ok);
    const success = f.guide.waitUntil(last.value, 'predicate', abort());
    f.tick(); complete(true);
    assert.deepEqual(await success, {ok: true, value: 'condition'});
    f.guide.dispose();
});
test('editor and player share stage opcodes, waits and outcomes stay with their threads', async () => {
    const f = fixture();
    const player = new (createStageGuideExtension(f.guide))();
    const editor = new (createGuideExtensionClass(() => null, () => 'ja', undefined, undefined, undefined, f.guide))();
    const old = new (createGuideExtensionClass(() => null))().getInfo();
    assert.equal(player.getInfo().id, old.id);
    assert.deepEqual(editor.getInfo().blocks.map(b => b.opcode),
        [...old.blocks, ...player.getInfo().blocks].map(b => b.opcode));
    const a = {target: f.me, thread: {}}, b = {target: f.me, thread: {}};
    const waiting = player.stageWait({SUBJECT: 'key', MESSAGE: 'Click'}, a);
    await turn(); f.pick(f.key); await waiting;
    await player.stageClone({REF: 'old'}, b);
    assert.equal(player.stageResult({}, a), 'selected');
    assert.equal(player.stageResult({}, b), 'UNAVAILABLE');
    f.guide.dispose();
});

test('a second command in the same VM step settles the first waiting block as replaced', async () => {
    const f = fixture();
    const blocks = new (createStageGuideExtension(f.guide))();
    const one = {target: f.me, thread: {}}, two = {target: f.me, thread: {}};
    const pending = blocks.stageWait({SUBJECT: 'key'}, one);
    await blocks.stagePoint({X: 0, Y: 0}, two);
    await pending;
    assert.equal(blocks.stageResult({}, one), 'replaced');
    assert.equal(blocks.stageVisible({}, two), true);
    assert.equal(f.picks(), 0);
    f.guide.dispose();
});

test('stopping the caller cancels its pending wait and script restart clears the session', async () => {
    const f = fixture();
    Object.assign(f.runtime, {isActiveThread: () => false});
    const id = await f.guide.show(spec); assert.ok(id.ok);
    const pending = f.guide.wait(id.value, 'select', abort(), {});
    f.tick();
    assert.deepEqual(await pending, {ok: true, value: 'cancelled'});
    assert.equal(f.picks(), 0);
    for (const event of ['PROJECT_START', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']) {
        const next = await f.guide.show(spec); assert.ok(next.ok);
        f.runtime.emit(event);
        assert.equal(f.guide.current(next.value).ok, false);
    }
    f.guide.dispose();
});

test('a failed style change preserves the guide, per-sprite styles survive waits but not stop', async () => {
    const frames: string[] = [];
    const f = fixture({
        speech: name => name === 'hint' ? () => ({width: 100, height: 60, svg: 'hint'}) : undefined,
        createView: render => ({
            measure(spec) {
                frames.push(render?.(spec.text, 130, () => 1).svg ?? 'default');
                return {sprite: {width: 40, height: 40}, speech: {width: 100, height: 60}};
            },
            draw() {}, dispose() {}
        })
    });
    const blocks = new (createStageGuideExtension(f.guide))();
    const caller = {thread: {}, target: f.me};
    blocks.stageStyle({STYLE: 'hint'}, caller);
    assert.equal(blocks.stageResult({}, caller), 'updated');
    const wait = blocks.stageWait({SUBJECT: 'key', MESSAGE: 'click'}, caller);
    const id = f.guide.owned(f.me.id);
    assert.equal(frames.at(-1), 'hint');
    blocks.stageStyle({STYLE: 'missing'}, caller);
    assert.equal(blocks.stageResult({}, caller), 'NOT_FOUND');
    assert.equal(f.guide.owned(f.me.id), id);
    blocks.stageStyle({STYLE: ''}, caller);
    assert.equal(frames.at(-1), 'default');
    f.pick(f.key);
    await wait;
    assert.equal(blocks.stageResult({}, caller), 'selected');
    blocks.stageStyle({STYLE: 'hint'}, caller);
    await blocks.stagePoint({X: 0, Y: 0}, {target: f.key, thread: {}});
    assert.equal(frames.at(-1), 'default');
    await blocks.stagePoint({X: 0, Y: 0}, caller);
    assert.equal(frames.at(-1), 'hint');
    f.runtime.emit('PROJECT_STOP_ALL');
    await blocks.stagePoint({X: 0, Y: 0}, caller);
    assert.equal(frames.at(-1), 'default');
    f.guide.dispose();
});

test('a pending condition cannot close a replacement or deliver after stop', async () => {
    const sent: string[] = [];
    let complete!: (value: boolean) => void;
    const f = fixture({
        evaluate: () => new Promise(resolve => {complete = resolve;}),
        events: {
            bind: () => ({ok: true, value() {}}),
            tryEmit(_, data) {sent.push(data.reason); return {accepted: 0, full: 1, unavailable: 1};}
        }
    });
    assert.deepEqual(f.guide.setStyle(f.me, 'hint'), {ok: false, code: 'UNAVAILABLE'});
    f.guide.bindEnd('done');
    const first = f.guide.open(spec); assert.ok(first.ok);
    const pending = f.guide.waitUntil(first.value, 'condition', abort());
    f.tick();
    const next = f.guide.open(spec); assert.ok(next.ok);
    complete(true); await turn();
    assert.deepEqual(await pending, {ok: true, value: 'replaced'});
    assert.deepEqual(f.guide.lastDelivery, {accepted: 0, full: 1, unavailable: 1});
    assert.ok(f.guide.current(next.value).ok);
    const waiting = f.guide.waitUntil(next.value, 'condition', abort());
    f.tick();
    f.runtime.emit('PROJECT_STOP_ALL');
    complete(true); await turn();
    assert.deepEqual(await waiting, {ok: true, value: 'cancelled'});
    assert.deepEqual(sent, ['replaced']);
    f.guide.dispose();
});

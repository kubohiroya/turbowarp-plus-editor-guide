// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {LessonController, type GuideLesson, type LessonVm} from '../src/lesson.ts';
import type {SpritePlaceOptions} from '../src/sprites.ts';

function fixture() {
    const listeners = new Map<string, Set<() => void>>();
    const targets = [{id: 'original', drawableID: 0, visible: true, setVisible(value: boolean) {this.visible = value;}}];
    let selected = 'original', imports = 0, pending: (() => Promise<void>) | null = null, serial = 0;
    const calls: string[] = [];
    const presentations: Array<{spriteId: string; targetId: string; options: SpritePlaceOptions}> = [];
    const vm: LessonVm = {
        runtime: {targets},
        async addSprite() {
            imports++; await pending?.();
            const id = `created-${imports}`;
            targets.push({id, drawableID: imports, visible: true, setVisible(value: boolean) {this.visible = value;}});
            selected = id; calls.push(`added:${id}`);
        },
        setEditingTarget(id) {selected = id; calls.push(`selected:${id}`);},
        getEditingTarget: () => ({id: selected}),
        on(event, listener) {if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event)!.add(listener);},
        off(event, listener) {listeners.get(event)?.delete(listener);}
    };
    const leases = new Map<number, {id: number; spriteId: string}>();
    const presenter = {
        async place(spriteId: string, targetId: string, options: SpritePlaceOptions) {
            presentations.push({spriteId, targetId, options});
            const lease = {id: ++serial, spriteId}; leases.set(lease.id, lease);
            options.signal?.addEventListener('abort', () => leases.delete(lease.id));
            calls.push(`presented:${selected}:${spriteId}:${options.message}`);
            return {lease, result: {status: 'completed' as const, targetId, reason: 'sprite-presented'}};
        },
        move(_lease: {id: number; spriteId: string}, targetId: string, options: SpritePlaceOptions) {
            presentations.push({spriteId: _lease.spriteId, targetId, options});
            calls.push(`moved:${targetId}:${options.message}`);
            return {status: 'completed' as const, targetId, reason: 'sprite-presented'};
        },
        release(lease: {id: number; spriteId: string}) {leases.delete(lease.id);}
    };
    const source = {load: async () => new Uint8Array([1])};
    const lesson: GuideLesson = {id: 'search', title: 'Keyword search', summary: 'Find a keyword across a project.', sprite: source,
        actors: {pura: {...source, name: 'Pura', icon: 'pura.png'}, moko: {...source, name: 'Moko', icon: 'moko.png'}},
        sections: Array.from({length: 4}, (_, section) => ({id: String(section), title: `Section ${section}`, steps: [0, 1].map(action => ({
            id: `${section}:${action}`, actor: action ? 'pura' : 'moko', text: `Line ${section}:${action}`,
            placement: {pura: {target: action ? 'project.search' : 'code.workspace'}, moko: {target: 'sprite.list'}}
        }))}))};
    const controller = new LessonController(lesson, vm, presenter);
    return {controller, vm, presenter, calls, presentations, targets, leases, listeners, get imports() {return imports;},
        delay(callback: () => Promise<void>) {pending = callback;}, emit(event: string) {for (const listener of listeners.get(event) || []) listener();}};
}

test('only enabling imports real VM targets, and presentation follows selection of the lesson target', async () => {
    const f = fixture();
    assert.equal(f.imports, 0);
    await f.controller.setEnabled(true);
    assert.equal(f.imports, 3);
    assert.equal(f.vm.getEditingTarget!()!.id, 'created-1');
    assert.ok(f.calls.indexOf('selected:created-1') > f.calls.indexOf('added:created-3'));
    assert.ok(f.calls.filter(call => call.startsWith('presented:')).every(call => call.startsWith('presented:created-1:')));
    assert.equal(f.controller.snapshot().status, 'on');
    assert.equal(f.targets[0]!.visible, true);
    f.controller.dispose();
});

test('the pair follows costume names across jumps, backtracking and re-enabling', async () => {
    const f = fixture();
    const {controller} = f;
    const steps = controller.lesson.sections.flatMap(section => section.steps);
    steps[0]!.costumes = {pura: 'Idle', moko: 'Think'};
    steps[1]!.costumes = {pura: 'Explain', moko: 'Idle'};
    steps[2]!.costumes = {pura: 'Missing', moko: 'Celebrate'};
    await controller.setEnabled(true);
    const poses = ['Idle', 'Think', 'Explain', 'Celebrate'];
    const current = ['Idle', 'Idle'];
    f.targets.slice(2).forEach((target, i) => Object.assign(target, {
        getCostumeIndexByName: (name: string) => poses.indexOf(name),
        setCostume: (index: number) => {current[i] = poses[index]!;}
    }));
    controller.action(1);
    assert.deepEqual(current, ['Explain', 'Idle']);
    controller.section(1);
    assert.deepEqual(current, ['Explain', 'Celebrate']);
    controller.action(-1);
    assert.deepEqual(current, ['Explain', 'Idle']);
    await controller.setEnabled(false);
    controller.section(0);
    await controller.setEnabled(true);
    assert.deepEqual(current, ['Idle', 'Think']);
    assert.equal(f.imports, 3);
    controller.dispose();
});

test('off and on preserve the conversation and practice target without duplicate imports', async () => {
    const f = fixture(); await f.controller.setEnabled(true);
    f.controller.action(1);
    assert.ok(f.calls.some(call => call.startsWith('moved:code.workspace:Line 0:1')));
    const history = f.controller.snapshot().history;
    await f.controller.setEnabled(false);
    assert.equal(f.leases.size, 0);
    assert.equal(f.targets[1]!.visible, true);
    assert.ok(f.targets.slice(2).every(target => !target.visible));
    await f.controller.setEnabled(true);
    assert.equal(f.imports, 3);
    assert.deepEqual(f.controller.snapshot().history, history);
    assert.equal(f.controller.snapshot().action, 1);
    f.controller.dispose();
});

test('only the visible external speech can dim the current line', async () => {
    const f = fixture(); await f.controller.setEnabled(true);
    const outside = () => f.controller.snapshot().speechOutside;
    const first = f.presentations.at(-1)!.options.pair!.onSpeechVisible!;
    assert.equal(outside(), false);
    first(true);
    assert.equal(outside(), true);
    f.controller.action(1);
    first(true);
    assert.equal(outside(), false);
    const next = f.presentations.at(-2)!.options.pair!.onSpeechVisible!;
    next(true);
    assert.equal(outside(), true);
    next(false);
    assert.equal(outside(), false);
    next(true);
    await f.controller.setEnabled(false);
    next(true);
    assert.equal(outside(), false);
});

test('speakers share an ordered pair and only a shared operation target moves them', async () => {
    const f = fixture(); await f.controller.setEnabled(true);
    const row = () => f.presentations.slice(-2);
    assert.deepEqual(row().map(item => item.options.pair?.index), [0, 1]);
    assert.equal(row()[0]!.options.pair?.id, row()[1]!.options.pair?.id);
    assert.deepEqual(row().map(item => item.targetId), ['code.workspace', 'code.workspace']);
    f.controller.action(1);
    assert.deepEqual(row().map(item => item.targetId), ['code.workspace', 'code.workspace']);
    assert.deepEqual(row().map(item => item.options.message), ['Line 0:1', '']);
    const step = f.controller.lesson.sections[1]!.steps[0]!;
    step.placement = {pura: {target: 'project.search', side: 'top'}, moko: {target: 'project.search', side: 'left'}};
    f.controller.section(1);
    assert.deepEqual(row().map(item => item.targetId), ['project.search', 'project.search']);
    assert.deepEqual(row().map(item => item.options.side), ['bottom', 'bottom']);
    f.controller.action(1);
    assert.deepEqual(row().map(item => item.targetId), ['project.search', 'project.search']);
    f.controller.section(0);
    assert.deepEqual(row().map(item => item.targetId), ['code.workspace', 'code.workspace']);
    f.controller.dispose();
});

test('off while an import is pending restores the previous selection and does not start the guide', async () => {
    const f = fixture(); let release!: () => void;
    f.delay(() => new Promise<void>(resolve => {release = resolve;}));
    const pending = f.controller.setEnabled(true);
    await new Promise(resolve => setImmediate(resolve));
    await f.controller.setEnabled(false); release(); await pending;
    assert.equal(f.imports, 1);
    assert.equal(f.vm.getEditingTarget!()!.id, 'original');
    assert.equal(f.leases.size, 0);
    assert.equal(f.controller.snapshot().status, 'off');
    f.delay(async () => {});
    await f.controller.setEnabled(true);
    assert.equal(f.imports, 3);
    f.controller.dispose();
});

test('repeated enable requests share preparation and only the current request presents actors', async () => {
    const f = fixture();
    await Promise.all([f.controller.setEnabled(true), f.controller.setEnabled(true)]);
    assert.equal(f.imports, 3);
    assert.equal(f.calls.filter(call => call.startsWith('presented:')).length, 2);
    f.controller.dispose();
});

test('selection failure never presents the actors or claims guide activation', async () => {
    const f = fixture(); f.vm.setEditingTarget = () => {};
    await f.controller.setEnabled(true);
    assert.equal(f.leases.size, 0);
    assert.equal(f.controller.snapshot().error, 'sprite-selection');
    assert.equal(f.controller.snapshot().enabled, false);
    assert.equal(f.targets[0]!.visible, true);
    f.controller.dispose();
});

test('history contains visited steps once and navigation clamps at section boundaries', () => {
    const f = fixture(); f.controller.action(-1);
    assert.equal(f.controller.current().id, '0:0');
    f.controller.section(2); f.controller.action(1); f.controller.action(-1);
    assert.deepEqual(f.controller.snapshot().history, ['0:0', '2:0', '2:1']);
    f.controller.action(-1); assert.equal(f.controller.current().id, '1:1');
    f.controller.section(3); f.controller.action(1); f.controller.action(1);
    assert.equal(f.controller.current().id, '3:1');
    f.controller.dispose();
});

test('stop and disposal clean up only this lesson and preserve its practice code', async () => {
    const f = fixture(); await f.controller.setEnabled(true); f.emit('PROJECT_STOP_ALL');
    assert.equal(f.leases.size, 0); assert.equal(f.targets.length, 4);
    assert.equal(f.controller.snapshot().enabled, false);
    await f.controller.setEnabled(true); assert.equal(f.imports, 3);
    f.controller.dispose();
    assert.equal(f.leases.size, 0);
    assert.ok([...f.listeners.values()].every(set => set.size === 0));
    assert.equal(f.targets[0]!.visible, true);
});

test('the public editingTarget property works without a getter method', async () => {
    const f = fixture();
    delete f.vm.getEditingTarget;
    f.vm.setEditingTarget = id => {f.vm.editingTarget = f.targets.find(target => target.id === id);};
    await f.controller.setEnabled(true);
    assert.equal(f.vm.editingTarget?.id, 'created-1');
    assert.equal(f.controller.snapshot().status, 'on');
    f.controller.dispose();
});

test('presentation failure leaves the readable lesson available and permits retry', async () => {
    const f = fixture(); const place = f.presenter.place;
    f.presenter.place = async () => {throw new Error('Renderer unavailable');};
    await f.controller.setEnabled(true);
    assert.equal(f.controller.snapshot().error, 'guide-target');
    assert.equal(f.controller.snapshot().enabled, false);
    assert.ok(f.targets.slice(2).every(target => !target.visible));
    f.presenter.place = place;
    await f.controller.setEnabled(true);
    assert.equal(f.imports, 3); assert.equal(f.controller.snapshot().status, 'on');
    f.controller.dispose();
});

test('deleting the practice sprite stops the guide and retry restores only the missing sprite', async () => {
    const f = fixture(); await f.controller.setEnabled(true);
    const practice = f.controller.targetIds().get('lesson');
    f.targets.splice(f.targets.findIndex(target => target.id === practice), 1);
    f.emit('targetsUpdate');
    assert.equal(f.controller.snapshot().error, 'guide-sprite'); assert.equal(f.leases.size, 0);
    await f.controller.setEnabled(true);
    assert.equal(f.imports, 4); assert.equal(f.targets.length, 4);
    assert.equal(f.vm.getEditingTarget!()!.id, 'created-4');
    f.controller.dispose();
});

test('a project switch during import removes only the late lesson sprite', async () => {
    const f = fixture(); let release!: () => void;
    const deleted: string[] = [];
    f.vm.deleteSprite = id => {deleted.push(id); f.targets.splice(f.targets.findIndex(target => target.id === id), 1);};
    f.delay(() => new Promise<void>(resolve => {release = resolve;}));
    const pending = f.controller.setEnabled(true);
    await new Promise(resolve => setImmediate(resolve));
    f.targets.splice(0, f.targets.length, {id: 'new-project', drawableID: 20, visible: true, setVisible(value) {this.visible = value;}});
    f.emit('PROJECT_LOADED'); release(); await pending;
    assert.deepEqual(deleted, ['created-1']);
    assert.deepEqual(f.targets.map(target => target.id), ['new-project']);
    assert.equal(f.leases.size, 0); assert.equal(f.controller.targetIds().size, 0);
    assert.equal(f.controller.snapshot().enabled, false);
    f.controller.dispose();
});

test('declining cleanup after a project switch is reported without deleting other targets', async () => {
    const f = fixture(); let release!: () => void;
    f.vm.deleteSprite = () => {};
    f.delay(() => new Promise<void>(resolve => {release = resolve;}));
    const pending = f.controller.setEnabled(true); await new Promise(resolve => setImmediate(resolve));
    f.emit('PROJECT_LOADED'); release(); await pending;
    assert.equal(f.controller.snapshot().error, 'project-changed');
    assert.equal(f.controller.snapshot().enabled, false); assert.equal(f.leases.size, 0);
    assert.equal(f.targets[0]!.visible, true); assert.equal(f.targets[1]!.visible, false);
    f.controller.dispose();
});

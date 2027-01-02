// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {StageGuide} from '../src/stage-guide.ts';
import {cloneReferences} from '../src/stage-view.ts';

const {E2E_GUI_ROOT, CLONES_DIR} = process.env;
for (const enabled of [false, true]) test('an expired reference does not follow its reused key, compiler ' + enabled,
    {skip: !E2E_GUI_ROOT || !CLONES_DIR}, async t => {
        const source = createRequire(resolve(E2E_GUI_ROOT!, 'node_modules/scratch-vm/package.json'));
        const VM = source('./src/virtual-machine');
        const Sprite = source('./src/sprites/sprite');
        const Blocks = source('./src/engine/blocks');
        const {installClones} = await import(pathToFileURL(resolve(CLONES_DIR!, 'lib-module/bundle-module.js')).href);
        const vm = new VM();
        vm.setCompilerOptions({enabled});
        const runtime = vm.runtime;
        const sprite = (name: string) => {
            const owner = new Sprite(new Blocks(runtime), runtime);
            owner.name = name;
            const target = owner.createClone();
            runtime.addTarget(target);
            return target;
        };
        const me = sprite('guide'), key = sprite('key');
        const service = installClones(runtime);
        const refs = cloneReferences(service);
        function add() {
            const clone = key.makeClone();
            runtime.addTarget(clone);
            clone.getBounds = () => ({left: -10, right: 10, bottom: -10, top: 10});
            assert.ok(service.forTarget(clone).registerKey('seat').ok);
            refs.add(clone);
            return clone;
        }
        const first = add();
        const lookup = () => service.forTarget(me).getByKey({ownerId: key.id}, 'seat').value;
        const ref = lookup();
        assert.equal(refs.resolve(ref), first);
        let removed = 0;
        const guide = new StageGuide({runtime, target: id => runtime.getTargetById(id), clone: refs.resolve,
            visible: () => ({left: -240, right: 240, bottom: -180, top: 180}),
            listen: () => () => {},
            createView: () => ({measure: () => ({sprite: {width: 44, height: 44}, speech: {width: 100, height: 24}}),
                draw() {}, dispose() {removed++;}})});
        t.after(() => {guide.dispose(); service.dispose(); vm.quit();});
        const result = await guide.show({speakerId: me.id, anchor: {kind: 'clone', ref}, text: 'key'});
        assert.ok(result.ok);
        const end = guide.wait(result.value, 'select', new AbortController().signal);
        runtime.disposeTarget(first);
        const replacement = add();
        assert.notEqual(lookup(), ref);
        assert.equal(refs.resolve(lookup()), replacement);
        runtime.emit('AFTER_EXECUTE');
        assert.deepEqual(await end, {ok: true, value: 'lost'});
        assert.equal(refs.resolve(ref), undefined);
        assert.equal(removed, 1);
    });

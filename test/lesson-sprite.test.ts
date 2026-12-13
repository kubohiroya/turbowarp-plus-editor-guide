// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {strFromU8, strToU8, unzipSync, zipSync} from 'fflate';
import {isolateLessonBroadcasts} from '../src/lesson-sprite.ts';

const archive = () => zipSync({'sprite.json': strToU8(JSON.stringify({isStage: false, name: 'Practice',
    broadcasts: {start: '開始'}, variables: {score: ['開始', 0]}, blocks: {
        send: {inputs: {BROADCAST_INPUT: [1, [11, '開始', 'start']]}},
        receive: {fields: {BROADCAST_OPTION: ['開始', 'start']}},
        menu: {fields: {BROADCAST_OPTION: ['開始', 'start']}},
        unrelated: {fields: {VARIABLE: ['開始', 'score']}}
    }})), 'costume.svg': strToU8('<svg/>')});

test('lesson broadcasts are isolated consistently while variables and assets retain their values', () => {
    const bytes = archive();
    const result = unzipSync(isolateLessonBroadcasts(bytes.buffer as ArrayBuffer, 'lesson1'));
    const sprite = JSON.parse(strFromU8(result['sprite.json']!));
    assert.deepEqual(sprite.broadcasts, {'lesson1:start': '開始（講座 lesson1）'});
    assert.deepEqual(sprite.blocks.send.inputs.BROADCAST_INPUT, [1, [11, '開始（講座 lesson1）', 'lesson1:start']]);
    assert.deepEqual(sprite.blocks.receive.fields.BROADCAST_OPTION, ['開始（講座 lesson1）', 'lesson1:start']);
    assert.deepEqual(sprite.blocks.menu.fields.BROADCAST_OPTION, sprite.blocks.receive.fields.BROADCAST_OPTION);
    assert.deepEqual(sprite.blocks.unrelated.fields.VARIABLE, ['開始', 'score']);
    assert.deepEqual(sprite.variables, {score: ['開始', 0]});
    assert.equal(strFromU8(result['costume.svg']!), '<svg/>');
    assert.notDeepEqual(result['sprite.json'], unzipSync(isolateLessonBroadcasts(bytes.buffer as ArrayBuffer, 'lesson2'))['sprite.json']);
});

test('a project or a stage cannot be imported through the isolated lesson sprite path', () => {
    const cases: Array<Record<string, Uint8Array>> = [{'project.json': strToU8('{}')},
        {'sprite.json': strToU8('{"isStage":true,"blocks":{},"broadcasts":{}}')}];
    for (const files of cases) {
        const bytes = zipSync(files);
        assert.throws(() => isolateLessonBroadcasts(bytes.buffer as ArrayBuffer, 'test'));
    }
});

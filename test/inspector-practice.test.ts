import assert from 'node:assert/strict';
import test from 'node:test';
import {inspectorRequest, matchesInspector} from '../src/inspector-practice.ts';

const state = {sprite: 'Lab', name: 'numbers', countsOnly: false, recording: false,
    last: 2, position: 2, values: [2, 1, 3], tab: 'tab-values'};
test('recording requires the right sprite, data name and retained frames', () => {
    for (const diff of [{sprite: 'Stage'}, {name: 'other'}, {countsOnly: true}, {recording: false}])
        assert.equal(matchesInspector('record.Lab.numbers', {...state, recording: true, ...diff}), false);
    assert.ok(matchesInspector('record.Lab.numbers', {...state, recording: true}));
    for (const invalid of ['record.Lab.numbers.1-2', 'stop.Lab.numbers', 'record.#Lab.x', 'next.Lab.numbers'])
        assert.equal(inspectorRequest(invalid), undefined);
});
test('check the array, cursor and tab, including a snapshot before the first mutation', () => {
    assert.ok(matchesInspector('stop.Lab.numbers.2-1-3', state));
    assert.ok(!matchesInspector('stop.Lab.numbers.2-1-3', {...state, recording: true}));
    assert.ok(!matchesInspector('previous.Lab.numbers.2-1-3', state));
    const earlier = {...state, last: 3, position: 2, values: [3, 1, 2]};
    assert.ok(matchesInspector('previous.Lab.numbers.3-1-2', earlier));
    assert.ok(!matchesInspector('previous.Lab.numbers.2-1-3', earlier));
    assert.ok(matchesInspector('latest.Lab.numbers.2-1-3', state));
    assert.ok(!matchesInspector('history.Lab.numbers.2-1-3', state));
    assert.ok(matchesInspector('history.Lab.numbers.2-1-3', {...state, tab: 'tab-events'}));
    assert.ok(!matchesInspector('history.Lab.numbers.2-1-3', {...state, position: 1, tab: 'tab-events'}));
    assert.ok(matchesInspector('metrics.Lab.numbers.2-1-3', {...state, tab: 'tab-stats'}));
});

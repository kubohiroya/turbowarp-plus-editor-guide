// SPDX-License-Identifier: MPL-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadLessonManifest} from '../src/lesson-manifest.ts';
import {strToU8, strFromU8, zipSync, unzipSync} from 'fflate';

const manifest = () => ({version: 1, id: 'sample', title: 'Sample', summary: 'Practice with a real sprite.', sprite: 'practice.sprite3',
    actors: {pura: {name: 'Pura', icon: 'pura.png', sprite: 'pura.sprite3'}, moko: {name: 'Moko', icon: 'moko.png', sprite: 'moko.sprite3'}},
    sections: ['motivation', 'feature', 'practice', 'more'].map(id => ({id, title: id, steps: [{id, actor: 'moko', text: 'Try this.',
        links: [{label: 'Steps', url: '../features/search/#project-search'}],
        placement: {pura: {target: 'project.search'}, moko: {target: 'code.workspace'}}}]}))});

test('speech cues are logical controls or practice blocks, never arbitrary selectors', async () => {
    const open = (point: unknown) => {
        const data = manifest();
        Object.assign(data.sections[0]!.steps[0]!, {point});
        return loadLessonManifest('/sample.json', 'https://example.org/', async () => new Response(JSON.stringify(data)));
    };
    for (const point of ['project.search', {block: 'call'}, {block: 'call', input: 'count'}]) {
        assert.deepEqual((await open(point)).sections[0]!.steps[0]!.point, point);
    }
    for (const point of ['#search', 'body > input', null, {input: 'count'}, {block: 'a', selector: 'body'}]) {
        await assert.rejects(open(point), /Invalid lesson point/);
    }
});

test('costume cues name only lesson actors and never supply asset paths to the VM', async () => {
    const open = (costumes: unknown) => {
        const data = manifest();
        Object.assign(data.sections[0]!.steps[0]!, {costumes});
        return loadLessonManifest('/sample.json', 'https://example.org/', async () => new Response(JSON.stringify(data)));
    };
    const costumes = {pura: 'PuraIdle', moko: 'MokoCelebrate'};
    assert.deepEqual((await open(costumes)).sections[0]!.steps[0]!.costumes, costumes);
    for (const invalid of [null, [], 1, {other: 'pose'}, {pura: ''}, {moko: 0}]) {
        await assert.rejects(open(invalid), /Invalid lesson costumes/);
    }
});

test('loading the manifest alone fetches no sprites', async () => {
    const requests: string[] = [];
    const request: typeof fetch = async input => {
        requests.push(String(input));
        return new Response(String(input).endsWith('.json') ? JSON.stringify(manifest()) : new Uint8Array([1, 2]));
    };
    const lesson = await loadLessonManifest('/lessons/sample.json', 'https://example.org/editor.html', request);
    assert.deepEqual(requests, ['https://example.org/lessons/sample.json']);
    assert.equal(lesson.actors.pura!.icon, 'https://example.org/lessons/pura.png');
    assert.equal(lesson.sections[2]!.steps[0]!.links![0]!.url, 'https://example.org/features/search/#project-search');
    assert.deepEqual([...new Uint8Array(await lesson.sprite.load() as ArrayBuffer)], [1, 2]);
    assert.equal(requests.at(-1), 'https://example.org/lessons/practice.sprite3');
});

test('optional diagrams use lesson-relative GIFs without eagerly fetching them or breaking legacy lessons', async () => {
    const item = {category: 'Gitの機能', title: '履歴', description: '作品の状態を記録します。',
        src: 'assets/record.gif', captions: ['版A', '変更', '版B']};
    const calls: string[] = [];
    const load = (diagrams?: unknown) => loadLessonManifest('/lessons/a.json', 'https://course.test/', async source => {
        calls.push(String(source));
        return new Response(JSON.stringify({...manifest(), diagrams}));
    });
    const unsafe = ['https://other.test/p.gif', 'https://user@course.test/p.gif', 'data:image/gif;base64,AA==',
        'javascript:alert(1)', 'bad.svg?file=.gif', 'https://['].map(src => ({...item, src}));
    const result = await load([null, ...unsafe, {...item, captions: [{}]}, {...item, title: ' '}, item]);
    assert.deepEqual(calls, ['https://course.test/lessons/a.json']);
    assert.deepEqual(result.diagrams, [{...item, src: 'https://course.test/lessons/assets/record.gif'}]);
    for (const value of [undefined, {}, [null], unsafe]) {
        const lesson = await load(value);
        assert.equal(lesson.diagrams, undefined);
        assert.equal(lesson.sections.length, 4);
    }
});

test('a blank reference cannot turn into a link to the manifest itself', async () => {
    const data = manifest();
    data.sections[0]!.steps[0]!.links = [{label: 'Steps', url: ' '}, {label: '', url: '/help'}];
    const lesson = await loadLessonManifest('/sample.json', 'https://example.org/', async () => new Response(JSON.stringify(data)));
    assert.deepEqual(lesson.sections[0]!.steps[0]!.links, []);
});

test('manifest loading rejects credentials, insecure remote URLs and executable references', async () => {
    const request: typeof fetch = async () => new Response(JSON.stringify(manifest()));
    for (const source of ['javascript:alert(1)', 'https://user:pass@example.org/a.json', 'http://remote.org/a.json']) {
        await assert.rejects(loadLessonManifest(source, 'https://example.org/editor.html', request), /Invalid lesson URL/);
    }
    const data = manifest(); data.sections[0]!.steps[0]!.links[0]!.url = 'javascript:alert(1)';
    await assert.rejects(loadLessonManifest('/sample.json', 'https://example.org/editor.html', async () => new Response(JSON.stringify(data))), /reference URL/);
    data.sections[0]!.steps[0]!.links[0]!.url = '/guide'; data.actors.pura.sprite = 'https://other.org/sprite3';
    await assert.rejects(loadLessonManifest('/sample.json', 'https://example.org/editor.html', async () => new Response(JSON.stringify(data))), /asset URL/);
});

test('malformed lessons cannot masquerade as an actor through inherited object properties', async () => {
    const data = manifest(); data.sections[0]!.steps[0]!.actor = 'constructor';
    await assert.rejects(loadLessonManifest('/sample.json', 'https://example.org/editor.html', async () => new Response(JSON.stringify(data))), /Invalid lesson step/);
    await assert.rejects(loadLessonManifest('/sample.json', 'https://example.org/editor.html', async () => new Response('null')), /Invalid lesson manifest/);
});

test('a lesson keeps its broadcast namespace across toggles and isolates another opening', async () => {
    const data = {...manifest(), isolateBroadcasts: true};
    const bytes = zipSync({'sprite.json': strToU8(JSON.stringify({isStage: false, broadcasts: {start: '開始'},
        blocks: {receive: {fields: {BROADCAST_OPTION: ['開始', 'start']}}}}))});
    const request: typeof fetch = async input => new Response(String(input).endsWith('.json') ? JSON.stringify(data) : bytes);
    const first = await loadLessonManifest('/sample.json', 'https://example.org/editor.html', request);
    const second = await loadLessonManifest('/sample.json', 'https://example.org/editor.html', request);
    const message = async (lesson: typeof first) => JSON.parse(strFromU8(unzipSync(new Uint8Array(await lesson.sprite.load() as ArrayBuffer))['sprite.json']!)).broadcasts;
    assert.deepEqual(await message(first), await message(first));
    assert.notDeepEqual(await message(first), await message(second));
});

test('simulators resolve within the lesson site, preserving query and hash', async () => {
    const open = (simulator: unknown) => loadLessonManifest('talk-lessons/u.json', 'https://example.org/',
        async () => new Response(JSON.stringify({...manifest(), simulator})));
    assert.equal((await open('../lab.html?unit=3#commit')).simulator, 'https://example.org/lab.html?unit=3#commit');
    for (const value of [undefined, 'javascript:alert(1)', '//other.example/a.html', '/a.zip', true, 'https://u@example.org/a.html']) {
        assert.equal((await open(value)).simulator, undefined);
    }
});

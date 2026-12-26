// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {editsProject, packTour, parseTour, readTourRequest, tourLink, TourScriptError, unpackTour} from '../src/tour-script.ts';

const page = 'https://example.org/editor.html';
const script = `# 犯人さがし
モコ 星は1つなのに、2点も増えた！
プラ @検索 「スコア」を作品全体から探そう
入力 検索 スコア
クリック 結果:2
印 発見
プラ @ステージ/stage-score 犯人はここ！
開く ほし 2
モコ @"ほし 2/a)b" うん
待つ 1.5`;

test('a script reads as steps, in Japanese or English', () => {
    assert.deepEqual(parseTour(script), [
        {op: 'say', actor: 'moko', text: '星は1つなのに、2点も増えた！'},
        {op: 'say', actor: 'pura', text: '「スコア」を作品全体から探そう', point: 'project.search'},
        {op: 'type', target: 'project.search', text: 'スコア'},
        {op: 'click', target: 'project.searchResult.2'},
        {op: 'mark', name: '発見'},
        {op: 'say', actor: 'pura', text: '犯人はここ！', point: {sprite: 'ステージ', block: 'stage-score'}},
        {op: 'open', sprite: 'ほし 2'},
        {op: 'say', actor: 'moko', text: 'うん', point: {sprite: 'ほし 2', block: 'a)b'}},
        {op: 'wait', seconds: 1.5}
    ]);
    assert.deepEqual(parseTour('moko @panel.functions Look\r\ntype search Score\nclick result'), [
        {op: 'say', actor: 'moko', text: 'Look', point: 'panel.functions'},
        {op: 'type', target: 'project.search', text: 'Score'},
        {op: 'click', target: 'project.searchResult.1'}
    ]);
});

test('a mistake names its line before anything plays', () => {
    for (const [line, problem] of [['飛ぶ 検索', 'command'], ['constructor a', 'command'], ['プラ', 'text'], ['プラ @検索', 'text'],
        ['プラ @<img> a', 'target'], ['入力 検索', 'text'], ['待つ 61', 'seconds'], ['待つ 0', 'seconds'], ['待つ 1e1', 'seconds'],
        ['印', 'mark'], ['印 a\n印 a', 'mark'], ['クリック', 'target'], ['クリック 結果:0', 'target']] as const) {
        assert.throws(() => parseTour('モコ やあ\n' + line), error => error instanceof TourScriptError &&
            error.problem === problem && error.line === line.split('\n').length + 1, line);
    }
    assert.throws(() => parseTour('# \n印 a'), {problem: 'empty'});
    assert.throws(() => parseTour('待つ 1\n'.repeat(101)), {problem: 'too-long'});
});

test('a link cannot operate accounts, menus, Git, agents or arbitrary elements', () => {
    for (const target of ['editor.account', 'editor.pair', 'editor.fileMenu', 'drawer.gitHistory', 'drawer.agents',
        'drawer.projectFolder', 'editor.projectTitle', 'code.workspace', 'project.searchResult']) {
        if (target !== 'project.searchResult') assert.throws(() => parseTour('クリック ' + target), {problem: 'operation'}, target);
        assert.throws(() => parseTour('入力 ' + target + ' a'), {problem: 'operation'}, target);
    }
    assert.throws(() => parseTour('クリック .button'), {problem: 'target'});
});

test('a script survives a link and an expanding one is refused', async () => {
    const link = new URL(await tourLink({editor: page, project: 'samples/a.sb3', script, lang: 'ja', mode: 'together', from: '発見'}));
    assert.match(link.searchParams.get('tour')!, /^[\w-]+$/);
    assert.equal(link.searchParams.get('project_url'), 'https://example.org/samples/a.sb3');
    const request = readTourRequest(link.href)!;
    assert.deepEqual([request.mode, request.from], ['together', '発見']);
    assert.equal(await request.read(() => assert.fail('no request')), script);
    await assert.rejects(tourLink({editor: page, project: 'a.sb3', script, from: 'ない'}), {problem: 'mark'});
    await assert.rejects(packTour('x'), {problem: 'command'});
    const bomb = await new Response(new Blob(['a'.repeat(5_000_000)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer();
    await assert.rejects(unpackTour(Buffer.from(bomb).toString('base64url')), {problem: 'too-long'});
    await assert.rejects(unpackTour('!!'));
});

test('only a script and a project from this site play without asking', () => {
    const outside = (query: Record<string, string>) => readTourRequest(page + '?' + new URLSearchParams(query))!.outside;
    const project_url = 'https://example.org/samples/a.sb3', tour_url = 'tours/a.txt';
    assert.equal(outside({project_url, tour_url}), undefined);
    assert.deepEqual(outside({project_url: 'https://evil.test/a.sb3', tour_url}), {script: 'example.org', project: 'evil.test'});
    assert.deepEqual(outside({project_url, tour_url: 'https://evil.test/a.txt'}), {script: 'evil.test', project: 'example.org'});
    // The link's own script wins over a file, so naming an official file beside it changes nothing.
    assert.deepEqual(outside({project_url, tour_url, tour: 'abc'}), {project: 'example.org'});
    assert.deepEqual(outside({tour_url}), {script: 'example.org'});
    // The editor reads these as host names, not as paths on this site.
    assert.deepEqual(outside({project_url: 'samples/a.sb3', tour_url}), {script: 'example.org', project: 'samples'});
    assert.deepEqual(outside({project_url: '//evil.test/a.sb3', tour_url})?.project, 'evil.test');
    assert.ok(outside({project_url: 'data:text/plain,a', tour_url}));
    assert.ok(outside({project_url: 'https://example.org.evil.test/a', tour_url}));
    assert.ok(outside({project_url: 'http://example.org/a', tour_url}));
    assert.ok(outside({project_url: 'https://example.org@evil.test/a', tour_url}));
    assert.ok(outside({project_url, tour_url: 'https://'}));
});

test('a script file is read without credentials, over HTTPS', async () => {
    assert.equal(readTourRequest(page + '?project_url=a'), undefined);
    const seen: unknown[] = [];
    const reply = (async (url: string, init: RequestInit) => {seen.push([url, init.credentials, init.redirect]); return new Response('モコ やあ');}) as typeof fetch;
    assert.equal(await readTourRequest(page + '?tour_url=tours/a.txt')!.read(reply), 'モコ やあ');
    assert.deepEqual(seen, [['https://example.org/tours/a.txt', 'omit', 'error']]);
    for (const url of ['http://other.example/a.txt', 'https://a:b@example.org/a.txt', 'data:text/plain,a']) {
        await assert.rejects(readTourRequest(page + '?tour_url=' + encodeURIComponent(url))!.read(() => assert.fail('no request')));
    }
});

test('a script names the places of a comparison in both languages and may only close it', () => {
    const ja = parseTour('プラ @変更前 a\nプラ @変更後 b\nモコ @追加 c\nモコ @削除 d\nモコ @変更 e\nクリック 作品を見る');
    assert.deepEqual(ja, parseTour('pura @before a\npura @after b\nmoko @added c\nmoko @removed d\nmoko @updated e\nclick project'));
    assert.deepEqual(ja.at(-1), {op: 'click', target: 'diff.close'});
    for (const place of ['変更前', '変更後', '追加', '削除', '変更']) assert.throws(() => parseTour('クリック ' + place), {problem: 'operation'}, place);
});

test('a jump needs a sprite and a block', () => {
    assert.deepEqual(parseTour('ジャンプ ほし 2/a/b'), [{op: 'jump', sprite: 'ほし 2', block: 'a/b'}]);
    assert.deepEqual(parseTour('jump Star/send'), [{op: 'jump', sprite: 'Star', block: 'send'}]);
    for (const place of ['', 'Star', '/send', 'Star/', 'code']) assert.throws(() => parseTour('jump ' + place), {problem: 'target'}, place);
});

test('a script arranges the screen and changes the project only through named operations', () => {
    assert.deepEqual(parseTour('表示 ステージ 引出し\nshow variables none\n分割 横\nsplit below\n地図 ほし 2/a\nクリック ほし/fn\n写す ほし 2/a くも 1\ncheck panel My list'), [
        {op: 'show', view: 'stage', place: 'drawer'},
        {op: 'show', view: 'variables', place: 'none'},
        {op: 'split', side: 'right'},
        {op: 'split', side: 'below'},
        {op: 'map', sprite: 'ほし 2', block: 'a'},
        {op: 'node', sprite: 'ほし', block: 'fn'},
        {op: 'copy', sprite: 'ほし 2', block: 'a', to: 'くも 1'},
        {op: 'check', column: 'panel', name: 'My list'}
    ]);
    for (const line of ['show debugger tab', 'show stage window', 'show stage tab now', 'show constructor tab', 'split', 'split left',
        'map Star', 'copy Star/a', 'copy Star Cloud', 'check code a']) assert.throws(() => parseTour(line), {problem: 'target'}, line);
    assert.throws(() => parseTour('check panel'), {problem: 'text'});
    assert.equal(editsProject(parseTour('show stage tab\nsplit right\nmap Star/a\nclick Star/a\ndocument Stage/a')), false);
    for (const line of ['copy Star/a Cloud', 'check stage a', 'edit a => b']) assert.equal(editsProject(parseTour(line)), true, line);
});

test('a script opens a document and replaces one text in it', () => {
    assert.deepEqual(parseTour('文書 ステージ/root\n書き換える こんばんは → いっしょに あそぼう\ndocument Stage/root\nedit Good evening => Shall we play?\nmoko @台本 a\nmoko @text a'), [
        {op: 'document', sprite: 'ステージ', block: 'root'},
        {op: 'edit', before: 'こんばんは', after: 'いっしょに あそぼう'},
        {op: 'document', sprite: 'Stage', block: 'root'},
        {op: 'edit', before: 'Good evening', after: 'Shall we play?'},
        {op: 'say', actor: 'moko', text: 'a', point: 'document.text'},
        {op: 'say', actor: 'moko', text: 'a', point: 'document.text'}
    ]);
    assert.throws(() => parseTour('document Stage'), {problem: 'target'});
    for (const line of ['edit', 'edit a', 'edit a =>', 'edit => b', 'edit a => a']) assert.throws(() => parseTour(line), {problem: 'text'}, line);
    // A document cannot be typed into or clicked as a plain place.
    for (const line of ['type text a', 'click text']) assert.throws(() => parseTour(line), {problem: 'operation'}, line);
});

test('a script shows a version of the history and its changes, which reads only', () => {
    const steps = parseTour('履歴\n履歴 合図を受けて、スコアを足す\n差分 ステージ\nhistory Keep score\nchanges Stage\nmoko @履歴 a\nclick drawer');
    assert.deepEqual(steps, [
        {op: 'history'},
        {op: 'history', version: '合図を受けて、スコアを足す'},
        {op: 'changes', sprite: 'ステージ'},
        {op: 'history', version: 'Keep score'},
        {op: 'changes', sprite: 'Stage'},
        {op: 'say', actor: 'moko', text: 'a', point: 'git.history'},
        {op: 'click', target: 'drawer.sprites'}
    ]);
    assert.equal(editsProject(steps), false);
    assert.throws(() => parseTour('changes'), {problem: 'text'});
    for (const line of ['click history', 'click drawer.gitHistory']) assert.throws(() => parseTour(line), {problem: 'operation'}, line);
});

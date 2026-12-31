// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {lessonNotes, lessonReferences, tutorialManifest} from '../src/lesson-help.ts';
import type {LessonStep} from '../src/lesson.ts';

const step = (id: string, text = id, actor = 'pura', links?: LessonStep['links']): LessonStep =>
    ({id, actor, text, links, placement: {}});

test('notes separate the key points, concrete actions and checks without quiz answers', () => {
    const sections = [[], [step('capability', '保存とコミット'), step('example', '実例'), step('how', '質問', 'moko')],
        [step('prepare'), step('entry', '一覧を開く'), step('try', '項目を選ぶ', 'moko')],
        [step('question'), step('explanation'), step('caution', '対象を確認'), step('caution-1', '差分を確認', 'moko')]]
        .map((steps, i) => ({id: String(i), title: '', steps}));
    assert.deepEqual(lessonNotes({title: 'Git', summary: '保存とコミット', sections}), {
        points: ['保存とコミット', '実例'], actions: ['一覧を開く', '項目を選ぶ'], cautions: ['対象を確認', '差分を確認']
    });
});

test('links preserve anchors, collapse duplicates and exclude unsafe programmatic URLs', () => {
    const page = 'https://example.org/lesson/test.json';
    const steps = [step('entry', '', 'pura', ['../guide/#one', 'https://example.org/guide/#one', '../guide/#two',
        'javascript:alert(1)', 'data:text/html,hello', 'http://external.example/', 'https://user:password@example.com',
        'https://[', ' '].map(url => ({label: '資料', url})))];
    assert.deepEqual(lessonReferences(steps, page).map(link => link.url),
        ['https://example.org/guide/#one', 'https://example.org/guide/#two']);
    assert.deepEqual(lessonReferences([], page), []);
});

test('editor help uses the current guide for chapters, numbered parts and keyword search', () => {
    for (const unit of ['chapter_01', 'chapter_11_2', 'chapter_11_3', 'chapter_11_4', 'chapter_11_5',
        'chapter_16_2', 'keyword-search']) {
        assert.equal(tutorialManifest(unit),
            `https://kubohiroya.github.io/turbowarp-plus-guides-editor/talk-lessons/${unit}.json`);
    }
});

test('the tutorial identifier selects a known course and can never supply a host or path', () => {
    for (const [unit, course, file] of [
        ['git-snapshot', 'git', 'snapshot'], ['state-design-model', 'state-design', 'model'],
        ['vibe-intro', 'vibe-coding', 'intro'], ['vibe-review-diff', 'vibe-coding', 'review-diff'],
        ['vibe-showcase', 'vibe-coding', 'showcase'],
        ['extension-authoring-first', 'extension-authoring', 'first']] as const) {
        assert.equal(tutorialManifest(unit), `https://kubohiroya.github.io/turbowarp-plus-guides-${course}/talk-lessons/${file}.json`);
    }
    for (const id of ['ordinary', 'https://example.org/lesson', 'git-../../edit', 'git-x?test', 'git-%2f', 'git-',
        'chapter_1', 'chapter_11_', 'chapter_11_0', 'chapter_11_2_3', 'chapter_11_2/evil', 'chapter_11_2?x',
        'editor-chapter_01', 'intro-chapter_01', 'vibe-', 'vibe-../intro', 'vibe-%2f', 'vibe-intro?x', 'vibe-coding']) {
        assert.equal(tutorialManifest(id), undefined);
    }
});

// The buttons share the page with the editor. A button styled after `:has([...])` makes the browser check every block of
// a large project each time anything is added anywhere.
test('the help buttons are styled by classes of their row', async () => {
    const source = await readFile(new URL('../src/lesson-help-view.tsx', import.meta.url), 'utf8');
    assert.match(source, /tw-help-practice/);
    for (const [, argument] of source.matchAll(/^[^/\n]*:has\(([^)]*)\)/gm)) assert.match(argument!, /^\.[\w-]+$/);
});

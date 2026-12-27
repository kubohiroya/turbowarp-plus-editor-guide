// SPDX-License-Identifier: MPL-2.0
import type {GuideLesson, LessonStep} from './lesson.js';

export type HelpContent = Pick<GuideLesson, 'title' | 'summary' | 'sections' | 'diagrams' | 'simulator'>;
export type Reference = NonNullable<LessonStep['links']>[number];

// The same material is often linked from both the exercise and the review.
// Keep distinct anchors within a document and preserve the author's order.
export function lessonReferences(steps: readonly LessonStep[], page: string): Reference[] {
    const links = new Map<string, Reference>();
    for (const step of steps) {
        for (const link of step.links || []) {
            if (!link.label.trim() || !link.url.trim()) continue;
            try {
                const url = new URL(link.url, page);
                const local = url.origin === new URL(page).origin || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
                if (url.username || url.password || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) continue;
                if (!links.has(url.href)) links.set(url.href, {label: link.label, url: url.href});
            } catch {
                // A malformed programmatic link must not interrupt the conversation.
            }
        }
    }
    return [...links.values()];
}

// Use the lesson's own explanations, without disclosing the answer to its quiz.
export function lessonNotes(lesson: HelpContent) {
    const seen = new Set<string>();
    const take = (texts: string[], limit = Infinity) => {
        const lines: string[] = [];
        for (const text of texts) {
            const line = text.trim();
            if (!line || seen.has(line)) continue;
            lines.push(line);
            seen.add(line);
            if (lines.length === limit) break;
        }
        return lines;
    };
    const [, feature, practice, review] = lesson.sections;
    const examples = feature?.steps.filter(s => s.actor === 'pura').map(s => s.text) || [];
    const points = take([lesson.summary, ...examples], 3);
    // Moko performs parts of the exercise, such as typing the actual search keyword.
    const steps = practice?.steps || [];
    const actions = take(steps.filter(s => s.id !== 'prepare' || steps.length === 1).map(s => s.text));
    const cautions = take((review?.steps || []).filter(s =>
        s.id !== 'question' && s.id !== 'explanation' && (s.actor === 'pura' || s.id.startsWith('caution'))
    ).map(s => s.text));
    return {points, actions, cautions};
}

// Resolve only official unit identifiers. An SB3 file cannot supply a fetch URL.
const prefixes = ['functions', 'git', 'vibe', 'extension-authoring', 'pair-programming', 'debugging', 'state-design',
    'events', 'playtesting', 'remix', 'distribution', 'kamishibai-authoring'];
export function tutorialManifest(unit: string): string | undefined {
    const editorUnit = unit === 'keyword-search' || /^chapter_\d{2}(?:_[1-9]\d*)?$/.test(unit);
    const prefix = editorUnit ? 'editor' : prefixes.find(name => unit.startsWith(name + '-'));
    // Vibe Coding uses vibe- for units and vibe-coding for the combined project.
    if (!prefix || unit === 'vibe-coding') return;
    const course = prefix === 'vibe' ? 'vibe-coding' : prefix;
    const file = editorUnit ? unit : unit.slice(prefix.length + 1);
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(file)) return;
    return `https://kubohiroya.github.io/turbowarp-plus-guides-${course}/talk-lessons/${file}.json`;
}

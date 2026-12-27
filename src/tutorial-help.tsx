// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import ReactDOM from 'react-dom';
import type {EventPort} from './host.js';
import {tutorialManifest} from './lesson-help.js';
import {LessonHelp} from './lesson-help-view.js';
import {loadLessonManifest} from './lesson-manifest.js';

interface StageUnit {
    unit: string;
    title: string;
    summary: string;
    locale: string;
    container: HTMLElement;
    signal: AbortSignal;
}

// Workbench owns the stage and the lifetime of its slot. Guide owns both
// presentations of the same material, including resolution of relative links.
export function registerTutorialHelp(runtime: EventPort) {
    const mounted = new Set<() => void>();
    const attach = (event: unknown) => {
        const {unit, title, summary, locale, container, signal} = event as StageUnit;
        const source = tutorialManifest(unit);
        if (!source || signal.aborted) return;
        const ja = locale.startsWith('ja');
        const fallback = {title, summary, sections: []};
        const abort = new AbortController();
        const dispose = () => {
            signal.removeEventListener('abort', dispose);
            mounted.delete(dispose);
            abort.abort();
            ReactDOM.unmountComponentAtNode(container);
        };
        signal.addEventListener('abort', dispose, {once: true});
        mounted.add(dispose);
        const load = async () => {
            ReactDOM.render(<LessonHelp ja={ja} lesson={fallback} loading/>, container);
            try {
                const lesson = await loadLessonManifest(source, source, (url, options) =>
                    fetch(url, {...options, signal: abort.signal, referrerPolicy: 'no-referrer'}));
                if (abort.signal.aborted) return;
                if (lesson.id !== unit) throw new Error('Mismatched tutorial unit');
                // Wait for the modal to close before the stage keymap handles nextAction.
                // A replaced unit must never advance the new story.
                const continueLesson = () => queueMicrotask(() => {
                    const doc = container.ownerDocument;
                    if (abort.signal.aborted || !container.isConnected || !doc.defaultView) return;
                    const view = doc.defaultView;
                    for (const type of ['keydown', 'keyup']) {
                        doc.body.dispatchEvent(new view.KeyboardEvent(type, {
                            key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true
                        }));
                    }
                });
                ReactDOM.render(<LessonHelp ja={ja} lesson={lesson} continueLesson={continueLesson}/>, container);
            } catch {
                if (!abort.signal.aborted) ReactDOM.render(<LessonHelp ja={ja} lesson={fallback} retry={load}/>, container);
            }
        };
        void load();
    };
    runtime.on?.('TW_PLUS_TUTORIAL_HELP', attach);
    runtime.emit?.('TW_PLUS_TUTORIAL_HELP_READY');
    return () => {
        (runtime.off || runtime.removeListener)?.call(runtime, 'TW_PLUS_TUTORIAL_HELP', attach);
        for (const dispose of mounted) dispose();
    };
}

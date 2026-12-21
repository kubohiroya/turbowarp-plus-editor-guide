// SPDX-License-Identifier: MPL-2.0
import {isGuidePoint} from './point.ts';
import type {GuideSprites, SpriteRuntimePort} from './sprites.js';
import type {EventPort} from './host.js';

interface TutorialPoint {
    signal: AbortSignal;
    actors: [string, string];
    speaker: 'left' | 'right';
    practice: {name: string; prefix: string};
    point: unknown;
    text: string;
    origin?(): DOMRect | undefined;
    onSpeechVisible?(visible: boolean): void;
}

/** The stage owns the speech lifetime. Borrow its actors without importing another sprite. */
export function registerTutorialPoint(runtime: EventPort & SpriteRuntimePort, sprites: GuideSprites) {
    let release: (() => void) | undefined;
    const show = (raw: unknown) => {
        const cue = raw as TutorialPoint;
        if (!cue?.signal || cue.signal.aborted || !isGuidePoint(cue.point) || !Array.isArray(cue.actors) ||
            cue.actors.length !== 2 || cue.actors[0] === cue.actors[1] || typeof cue.text !== 'string' ||
            typeof cue.practice?.name !== 'string' || typeof cue.practice.prefix !== 'string') return;
        release?.();
        const targets = runtime.targets?.filter(t => !t.isStage && t.getName?.() === cue.practice.name);
        if (targets?.length !== 1) return;
        const point = cue.point;
        const binding = {point, practiceId: targets[0]!.id, prefix: cue.practice.prefix};
        const controller = new AbortController();
        const close = () => {
            if (controller.signal.aborted) return;
            cue.signal.removeEventListener('abort', close);
            if (release === close) release = undefined;
            controller.abort();
        };
        cue.signal.addEventListener('abort', close, {once: true});
        release = close;
        const anchor = typeof point === 'string' ? point : 'code.workspace';
        for (const index of [0, 1] as const) {
            const speaking = cue.speaker === (index ? 'right' : 'left');
            void sprites.place(cue.actors[index], anchor, {
                signal: controller.signal, onLost: close, showWhenHidden: true,
                pair: {id: 'tutorial:' + binding.practiceId, index, cue: binding,
                    ...(typeof cue.origin === 'function' ? {origin: cue.origin} : {}),
                    ...(speaking && typeof cue.onSpeechVisible === 'function' ? {onSpeechVisible: cue.onSpeechVisible} : {})},
                message: speaking ? cue.text : ''
            }).then(result => {if (!('lease' in result)) close();}, close);
        }
    };
    runtime.on?.('TW_PLUS_TUTORIAL_POINT', show);
    return () => {
        release?.();
        (runtime.off || runtime.removeListener)?.call(runtime, 'TW_PLUS_TUTORIAL_POINT', show);
    };
}

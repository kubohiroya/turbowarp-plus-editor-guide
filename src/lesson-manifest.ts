// SPDX-License-Identifier: MPL-2.0
import type {GuideLesson, LessonActor, LessonSection} from './lesson.js';
import {isolateLessonBroadcasts} from './lesson-sprite.ts';

export interface LessonManifest {
    version: 1;
    id: string;
    title: string;
    summary: string;
    sprite: string;
    isolateBroadcasts?: boolean;
    actors: Record<string, {name: string; icon: string; sprite: string}>;
    sections: LessonSection[];
}
function assetURL(value: string, base: URL) {
    const url = new URL(value, base);
    if (url.username || url.password || url.origin !== base.origin ||
        !['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid lesson asset URL');
    return url.href;
}
function referenceURL(value: string, base: URL) {
    const url = new URL(value, base);
    if (url.username || url.password || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && url.origin === base.origin))) throw new Error('Invalid lesson reference URL');
    return url.href;
}
/** Public lesson assets carry data only; they cannot supply selectors or JavaScript callbacks. */
export async function loadLessonManifest(source: string, pageURL: string, request: typeof fetch = fetch): Promise<GuideLesson> {
    const url = new URL(source, pageURL);
    const page = new URL(pageURL);
    if (url.username || url.password || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && (url.origin === page.origin || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))))) {
        throw new Error('Invalid lesson URL');
    }
    const response = await request(url.href, {credentials: 'omit'});
    if (!response.ok) throw new Error('Lesson download failed');
    const manifest: LessonManifest = await response.json();
    if (!manifest || manifest.version !== 1 || typeof manifest.id !== 'string' || typeof manifest.title !== 'string' ||
        typeof manifest.summary !== 'string' || typeof manifest.sprite !== 'string' || !manifest.actors ||
        !Array.isArray(manifest.sections) || manifest.sections.length !== 4 ||
        (manifest.isolateBroadcasts !== undefined && typeof manifest.isolateBroadcasts !== 'boolean')) throw new Error('Invalid lesson manifest');
    const namespace = globalThis.crypto?.randomUUID?.().slice(0, 8) || Math.random().toString(36).slice(2, 10);
    const load = (path: string, isolate = false) => {
        const href = assetURL(path, url);
        return async () => {
            const result = await request(href, {credentials: 'omit'});
            if (!result.ok) throw new Error('Lesson sprite download failed');
            const data = await result.arrayBuffer();
            return isolate ? isolateLessonBroadcasts(data, namespace) : data;
        };
    };
    const actors: Record<string, LessonActor> = {};
    for (const [id, actor] of Object.entries(manifest.actors)) {
        if (!actor || !['pura', 'moko'].includes(id) || typeof actor.name !== 'string' || typeof actor.icon !== 'string' ||
            typeof actor.sprite !== 'string') throw new Error('Invalid lesson actor');
        actors[id] = {name: actor.name, icon: assetURL(actor.icon, url), load: load(actor.sprite)};
    }
    if (!actors.pura || !actors.moko) throw new Error('Missing lesson actors');
    const sections = manifest.sections.map(section => {
        if (!section || typeof section.id !== 'string' || typeof section.title !== 'string' || !Array.isArray(section.steps)) throw new Error('Invalid lesson section');
        return {...section, steps: section.steps.map(step => {
            if (!step || typeof step.id !== 'string' || typeof step.text !== 'string' || !Object.prototype.hasOwnProperty.call(actors, step.actor) ||
                !step.placement || Object.keys(actors).some(actor => !step.placement[actor] ||
                    typeof step.placement[actor]!.target !== 'string')) throw new Error('Invalid lesson step');
            if (step.stamp && (typeof step.stamp.src !== 'string' || typeof step.stamp.alt !== 'string')) throw new Error('Invalid lesson stamp');
            if (step.links !== undefined && (!Array.isArray(step.links) || step.links.some((link: {label: string; url: string}) => !link ||
                typeof link.label !== 'string' || typeof link.url !== 'string'))) throw new Error('Invalid lesson references');
            return {...step, ...(step.stamp ? {stamp: {...step.stamp, src: assetURL(step.stamp.src, url)}} : {}),
                ...(step.links ? {links: step.links
                    .filter((link: {label: string; url: string}) => link.label.trim() && link.url.trim())
                    .map((link: {label: string; url: string}) => ({label: link.label, url: referenceURL(link.url, url)}))} : {})};
        })};
    });
    return {id: manifest.id, title: manifest.title, summary: manifest.summary, actors,
        sprite: {load: load(manifest.sprite, manifest.isolateBroadcasts)}, sections};
}

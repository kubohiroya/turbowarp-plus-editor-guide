// SPDX-License-Identifier: MPL-2.0
import {StageGuide, type StagePorts, type Target, type Result, type StageView, type SpeechRenderer} from './stage-guide.ts';
import {cloneReferences, createStageView} from './stage-view.ts';
import type {SpriteRendererPort, SpriteTargetPort} from './sprites.js';
import type {Rect} from './stage-layout.ts';

const speechKey = Symbol.for('@kubohiroya/turbowarp-bubble/speech/v1');
const cloneKey = Symbol.for('@kubohiroya/turbowarp-actors/actors/v1');
const eventsKey = Symbol.for('@kubohiroya/turbowarp-events/events/v1');
const callsKey = Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1');

type Sprite = Target & SpriteTargetPort;
interface Renderer extends SpriteRendererPort {
    addOverlay(element: HTMLElement, mode: 'scale'): unknown;
    removeOverlay(element: HTMLElement): void;
    pick(x: number, y: number): number;
}
type Events = NonNullable<StagePorts['events']>;
type Runtime = StagePorts['runtime'] & {
    targets: Sprite[];
    getTargetById(id: string): Sprite | undefined;
    getSpriteTargetByName?(name: string): Sprite | undefined;
    getTargetByDrawableId(id: number): Sprite | undefined;
    renderer: Renderer;
    stageWidth: number;
    stageHeight: number;
    [speechKey]?: {get(name: string): SpeechRenderer | undefined};
    [cloneKey]?: Parameters<typeof cloneReferences<Sprite>>[0];
    [eventsKey]?: {forTarget(target: Target): Events};
    [callsKey]?: {callResult(name: string, args: unknown[], caller: string, options: {signal: AbortSignal}): Promise<Result<unknown>>};
};
interface Layout {rect(area: 'visible'): Result<Rect>}

/** A renderer scale overlay is already in native stage units. Clip it to the actual viewport. */
function overlay(runtime: Runtime, render?: SpeechRenderer): StageView {
    const renderer = runtime.renderer;
    const layer = renderer.canvas.ownerDocument.createElement('div');
    layer.style.cssText = 'position:absolute;overflow:hidden;pointer-events:none';
    let pixels: ImageData, last: string;
    const view = createStageView({layer, render, image(target) {
        const speaker = target as Sprite;
        const costume = speaker.getCostumes?.()[speaker.currentCostume ?? 0];
        const key = JSON.stringify([speaker.drawableID, speaker.currentCostume, costume?.asset?.assetId,
            costume?.md5ext, speaker.direction, speaker.size, speaker.rotationStyle, speaker.effects,
            renderer.canvas.width, runtime.stageWidth]);
        if (key !== last) {
            // The renderer skips hidden drawables even in its private extraction framebuffer.
            const hidden = speaker.visible === false;
            if (hidden) renderer.updateDrawableVisible(speaker.drawableID, true);
            try {
                pixels = renderer.extractDrawableScreenSpace(speaker.drawableID).imageData;
                last = key;
            } finally {
                if (hidden) renderer.updateDrawableVisible(speaker.drawableID, false);
            }
        }
        const scale = runtime.stageWidth / renderer.canvas.width;
        return {pixels, size: {width: pixels.width * scale, height: pixels.height * scale}};
    }});
    renderer.addOverlay(layer, 'scale');
    return {
        measure(spec, speaker, rect, wrap) {
            if (renderer !== runtime.renderer) throw new Error('Renderer replaced');
            Object.assign(layer.style, {
                left: rect.left + runtime.stageWidth / 2 + 'px', top: runtime.stageHeight / 2 - rect.top + 'px',
                width: rect.right - rect.left + 'px', height: rect.top - rect.bottom + 'px'
            });
            return view.measure(spec, speaker, rect, wrap);
        },
        draw: view.draw,
        dispose() {view.dispose(); renderer.removeOverlay(layer);}
    };
}

function occupied({renderer: {canvas}, stageWidth, stageHeight}: Runtime): Rect[] {
    const chat = canvas.ownerDocument.querySelectorAll('[data-tw-chat-ui]');
    if (!chat.length) return [];
    const box = canvas.getBoundingClientRect();
    const x = (client: number) => (client - box.left) * stageWidth / box.width - stageWidth / 2;
    const y = (client: number) => stageHeight / 2 - (client - box.top) * stageHeight / box.height;
    return [...chat].flatMap(node => {
        const r = node.getBoundingClientRect();
        return r.width && r.height ? [{left: x(r.left), right: x(r.right), bottom: y(r.bottom), top: y(r.top)}] : [];
    });
}

const hosts = new WeakMap<Runtime, StageGuide>();

/** Register before loading the project. The renderer and optional extension ports may appear later. */
export function createStageGuideHost(vm: {runtime: Runtime}, layout?: Layout): StageGuide | undefined {
    const runtime = vm.runtime;
    if (!layout || !runtime?.on || !runtime.off) return;
    const existing = hosts.get(runtime);
    if (existing) return existing;
    let service: Runtime[typeof cloneKey];
    let refs: ReturnType<typeof cloneReferences<Sprite>> | undefined;
    const pending = new Set<Sprite>();
    const clear = () => {pending.clear(); refs = service = undefined;};
    // Creation precedes VM insertion. Resolve the new references only when Clones can see them.
    const created = (target?: Sprite) => {if (refs && target?.isOriginal === false) pending.add(target);};
    const removed = (target?: Sprite) => {
        if (target) {pending.delete(target); refs?.remove(target); guide.unbindEnd(target);}
    };
    const listeners: [string, () => void][] = [
        ['targetWasCreated', created], ['targetWasRemoved', removed], ['PROJECT_START', clear],
        ['PROJECT_STOP_ALL', clear], ['PROJECT_LOADED', clear], ['RUNTIME_DISPOSED', clear]
    ];
    for (const [name, fn] of listeners) runtime.on(name, fn);
    const guide = new StageGuide({
        runtime,
        target: id => runtime.getTargetById(id),
        // SB3 persists sprite names. Resolve the chosen name once, then track the runtime identity.
        spriteId: value => runtime.getSpriteTargetByName?.(value)?.id ?? value,
        originals: () => runtime.targets.filter(t => !t.isStage && t.isOriginal).map(t => {
            const name = t.getName?.() ?? t.id;
            return {text: name, value: name};
        }),
        clone(ref) {
            const current = runtime[cloneKey];
            if (!current) return;
            if (current !== service || !refs) {
                service = current;
                refs = cloneReferences(current);
                runtime.targets.forEach(refs.add);
            } else pending.forEach(refs.add);
            pending.clear();
            return refs.resolve(ref);
        },
        visible() {
            const rect = layout.rect('visible');
            return rect.ok ? rect.value : undefined;
        },
        occupied: () => occupied(runtime),
        speech: name => runtime[speechKey] ? runtime[speechKey].get(name) : null,
        createView: render => overlay(runtime, render),
        listen(mode, receive) {
            const {renderer} = runtime;
            const {canvas} = renderer;
            const clicked = (e: PointerEvent) => {
                if (e.button !== 0 || e.defaultPrevented) return;
                if (mode === 'continue') return receive();
                const rect = canvas.getBoundingClientRect();
                const id = renderer.pick(e.clientX - rect.left, e.clientY - rect.top);
                receive(runtime.getTargetByDrawableId(id));
            };
            const confirm = (event: KeyboardEvent) => {
                if (event.code !== 'Enter' && event.code !== 'NumpadEnter') return;
                if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing ||
                    event.repeat || event.keyCode === 229 || !(event.target as Element)?.contains?.(canvas) ||
                    (event.target as HTMLElement)?.isContentEditable) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                receive();
            };
            const view = canvas.ownerDocument.defaultView;
            if (mode === 'continue') view?.addEventListener('keydown', confirm, true);
            canvas.addEventListener('pointerdown', clicked);
            return () => {
                canvas.removeEventListener('pointerdown', clicked);
                view?.removeEventListener('keydown', confirm, true);
            };
        },
        async evaluate(name, state, signal, speaker) {
            const result = speaker && await runtime[callsKey]?.callResult(name, [state], speaker.id, {signal});
            if (!result?.ok) throw new Error('Condition unavailable');
            return result.value;
        },
        eventsFor: target => runtime[eventsKey]?.forTarget(target),
        dispose() {
            for (const [name, fn] of listeners) runtime.off(name, fn);
            clear();
            hosts.delete(runtime);
        }
    });
    hosts.set(runtime, guide);
    return guide;
}

// SPDX-License-Identifier: MPL-2.0
import type {StageView, Target, SpeechRenderer} from './stage-guide.js';
import type {Rect, Size} from './stage-layout.js';

interface Overlay {
    /** A positioned stage-only element clipped to the visible rectangle. */
    layer: HTMLElement;
    image(target: Target): {pixels: ImageData; size: Size};
    /** A host may connect an existing Bubble renderer. Only plain text comes from the project. */
    render?: SpeechRenderer;
    bubble?(text: string, style?: string): HTMLElement;
}

/** The stage API sees Scratch units. Only the view converts them to local CSS coordinates. */
export function createStageView({layer, image, bubble, render}: Overlay): StageView {
    const doc = layer.ownerDocument;
    const canvas = doc.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    const root = doc.createElement('div');
    root.dataset.stageGuide = '';
    root.style.cssText = 'position:absolute;inset:0;pointer-events:none;visibility:hidden;overflow:hidden';
    canvas.style.cssText = 'position:absolute;pointer-events:none';
    root.appendChild(canvas);
    let speech: HTMLElement | undefined;
    // The layout may try both full and wrapped widths on every VM step.
    const frames = new Map<boolean, {max: number; image: HTMLImageElement; size: Size}>();
    let area: Rect, sx = 1, sy = 1, previous: ImageData | undefined;
    let lastWidth = -1, speechSize: Size;
    function place(element: HTMLElement, box: Rect) {
        const style = element.style;
        style.left = (box.left - area.left) * sx + 'px';
        style.top = (area.top - box.top) * sy + 'px';
        style.width = (box.right - box.left) * sx + 'px';
        style.height = (box.top - box.bottom) * sy + 'px';
    }
    return {
        measure(spec, speaker, view, wrap) {
            if (!root.parentNode) layer.appendChild(root);
            area = view;
            sx = layer.clientWidth / (area.right - area.left);
            sy = layer.clientHeight / (area.top - area.bottom);
            if (!(sx > 0 && sy > 0)) throw new Error('Empty stage');
            const {pixels, size} = image(speaker);
            if (pixels !== previous) {
                canvas.width = pixels.width;
                canvas.height = pixels.height;
                context.putImageData(pixels, 0, 0);
                previous = pixels;
            }
            const max = Math.min(300, layer.clientWidth * (wrap ? .4 : 1));
            if (render) {
                let frame = frames.get(wrap);
                if (frame?.max !== max) {
                    const {svg, width, height} = render(spec.text, max, (text, font) => {
                        if (context.font !== font) context.font = font;
                        return context.measureText(text).width;
                    });
                    const img = doc.createElement('img');
                    img.alt = spec.text;
                    img.draggable = false;
                    img.style.cssText = 'position:absolute;pointer-events:none';
                    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
                    frame = {max, image: img, size: {width, height}};
                    frames.set(wrap, frame);
                }
                speech = frame.image;
                return {sprite: size, speech: {width: frame.size.width / sx, height: frame.size.height / sy}};
            }
            if (!speech) {
                speech = bubble?.(spec.text, spec.style) ?? doc.createElement('div');
                if (!bubble) {
                    speech.textContent = spec.text;
                    speech.style.cssText = 'background:white;color:#222;border:2px solid #6852b8;border-radius:14px;padding:6px 10px;font:14px/1.4 sans-serif;white-space:pre-wrap;overflow-wrap:anywhere';
                }
                Object.assign(speech.style, {position: 'absolute', pointerEvents: 'none', boxSizing: 'border-box'});
                root.appendChild(speech);
            }
            if (max !== lastWidth) {
                speech.style.width = 'max-content';
                speech.style.height = 'auto';
                speech.style.maxWidth = max + 'px';
                speechSize = {width: speech.offsetWidth, height: speech.offsetHeight};
                lastWidth = max;
            }
            return {sprite: size, speech: {width: speechSize.width / sx, height: speechSize.height / sy}};
        },
        draw(position) {
            place(canvas, position.sprite);
            if (render && speech!.parentNode !== root) root.replaceChildren(canvas, speech!);
            place(speech!, position.speech);
            root.style.visibility = 'visible';
        },
        dispose() {root.remove();}
    };
}

/** Populate once for existing clones, then on creation/removal. Never scan sprites during tracking. */
export function cloneReferences<T extends Target>(service: {forTarget(target: T): {self(): string | null; valid(ref: string): boolean}}) {
    const targets = new Map<string, T>();
    const refs = new WeakMap<T, string>();
    function remove(target: T) {
        const ref = refs.get(target);
        if (ref && targets.get(ref) === target) targets.delete(ref);
        refs.delete(target);
    }
    return {
        add(target: T) {
            if (target.isOriginal !== false || target.isStage) return;
            remove(target);
            const ref = service.forTarget(target).self();
            if (ref) {targets.set(ref, target); refs.set(target, ref);}
        },
        remove,
        resolve(ref: string): T | undefined {
            const target = targets.get(ref);
            if (!target) return;
            const port = service.forTarget(target);
            if (port.self() === ref && port.valid(ref)) return target;
            remove(target);
        },
        clear() {targets.clear();}
    };
}

// SPDX-License-Identifier: MPL-2.0
import type {Guide, GuideResult} from './core.js';
import {createPointer, pointBounds, pointLayout, type PointBinding, type PointWorkspace} from './point.ts';

export type SpriteSide = 'left' | 'right' | 'top' | 'bottom' | 'center';
export interface SpriteTargetPort {
    id: string; isStage?: boolean; drawableID: number; visible: boolean;
    x?: number; y?: number; size?: number; direction?: number; rotationStyle?: string;
    currentCostume?: number; effects?: Record<string, number>;
    getName?(): string;
    getCostumes?(): Array<{asset?: {assetId?: string}; md5ext?: string}>;
}
export interface SpriteRendererPort {
    canvas: HTMLCanvasElement;
    getNativeSize?(): number[];
    getBounds(id: number): {left: number; right: number; top: number; bottom: number};
    extractDrawableScreenSpace(id: number): {imageData: ImageData};
    updateDrawableVisible(id: number, visible: boolean): void;
}
export interface SpriteRuntimePort {
    targets?: readonly SpriteTargetPort[];
    renderer?: SpriteRendererPort;
    requestRedraw?(): void;
}
export interface SpriteLease {id: number; spriteId: string}
export interface SpritePlaceOptions {side?: SpriteSide; offsetX?: number; offsetY?: number; message?: string;
    signal?: AbortSignal; onLost?(reason: string): void; showWhenHidden?: boolean;
    pair?: {id: string; index: 0 | 1; origin?: () => DOMRect | undefined; onPoint?(rect?: DOMRect): void; cue?: PointBinding; onSpeechVisible?(visible: boolean): void}}
interface PointEditor {workspace(): PointWorkspace | undefined; editing(): string | undefined}
interface Pose {x: number; y: number; scale: number}
interface Binding {
    location?: string;
    pose?: Pose;
    flight?: {from: Pose; start: number; duration: number};
    lease: SpriteLease; target: SpriteTargetPort; element: HTMLElement; anchorId: string;
    canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; bubble: HTMLDivElement; tail: HTMLDivElement;
    shadow?: HTMLCanvasElement;
    side: SpriteSide; offsetX: number; offsetY: number; originX: number; originY: number;
    signature: string; width: number; height: number; suppressed: boolean; started: number;
    showWhenHidden: boolean;
    pair?: SpritePlaceOptions['pair'];
    pointer?: ReturnType<typeof createPointer>;
    speechVisible?: boolean;
    settle?: (result: GuideResult) => void;
    onLost?: (reason: string) => void; removeAbort?: () => void;
}

/** Cache each costume's alpha silhouette in a presentation-only sprite. */
function paintShadow(binding: Binding) {
    const {canvas} = binding;
    if (!binding.shadow) {
        const shadow = binding.shadow = canvas.ownerDocument.createElement('canvas');
        shadow.dataset.twGuideShadow = binding.target.id;
        shadow.setAttribute('aria-hidden', 'true');
        shadow.style.cssText = 'position:fixed;display:none;pointer-events:none;transform:translate(3px,5px);filter:blur(3px);';
        canvas.parentElement!.prepend(shadow);
    }
    const shadow = binding.shadow;
    shadow.width = canvas.width; shadow.height = canvas.height;
    shadow.style.width = binding.width + 'px'; shadow.style.height = binding.height + 'px';
    const context = shadow.getContext('2d');
    if (!context) return;
    context.drawImage(canvas, 0, 0);
    context.globalCompositeOperation = 'source-in';
    context.fillStyle = 'rgba(18, 26, 54, .56)';
    context.fillRect(0, 0, shadow.width, shadow.height);
}

/** Pair speakers keep the chat log's colours: the first on pale blue, the second on green. */
const speechColours = [{background: '#e2efff', border: '#6852b8'}, {background: '#92ef88', border: '#3f7a36'}] as const;
function paintSpeech(binding: Binding) {
    const colour = speechColours[binding.pair?.index ?? 0];
    for (const element of [binding.bubble, binding.tail]) {
        element.style.background = colour.background;
        element.style.borderColor = colour.border;
    }
    binding.bubble.dataset.twGuideSpeaker = String(binding.pair?.index ?? 0);
}
function hideSpeech(binding: Binding) {
    binding.bubble.style.display = 'none';
    binding.tail.style.display = 'none';
}
/** Room for the tail's tip (about 10px past the bubble edge) plus clear space before the speaker. */
const speechGap = 20;
/** Point the tail from the bubble edge at the speaker, so the companion's silence is unambiguous. */
function placeTail(binding: Binding, bubble: {x: number; y: number; width: number; height: number},
    speaker: {x: number; y: number}) {
    const {tail} = binding;
    const size = 14, inset = 18;
    if (bubble.width < inset * 2) {tail.style.display = 'none'; return;}
    const down = bubble.y + bubble.height / 2 < speaker.y;
    const x = Math.max(bubble.x + inset, Math.min(bubble.x + bubble.width - inset, speaker.x));
    const edge = down ? bubble.y + bubble.height - 1 : bubble.y + 1;
    tail.style.left = x - size / 2 + 'px'; tail.style.top = edge - size / 2 + 'px';
    tail.style.borderWidth = down ? '0 2px 2px 0' : '2px 0 0 2px';
    tail.dataset.twGuideSpeechTail = down ? 'down' : 'up';
    tail.style.display = 'block';
}

function showActor(binding: Binding, visible: boolean) {
    binding.canvas.style.display = visible ? 'block' : 'none';
    if (binding.shadow) binding.shadow.style.display = binding.canvas.style.display;
}

/** Clamp the whole row so companions keep their order, gap and shared baseline at viewport edges. */
export function spritePairPositions(rect: {left: number; top: number; right: number; bottom: number},
    sizes: readonly [{width: number; height: number}, {width: number; height: number}],
    viewport: {width: number; height: number}) {
    const gap = 12, margin = 12;
    const width = sizes[0].width + gap + sizes[1].width, height = Math.max(sizes[0].height, sizes[1].height);
    let x = (rect.left + rect.right - width) / 2, y = rect.bottom + gap;
    if (rect.right - rect.left >= width + margin * 2 && rect.bottom - rect.top >= height * 2 + margin * 2) {
        x = rect.left + margin;
        y = Math.min(rect.bottom, viewport.height) - height - margin;
    } else if (y + height > viewport.height && rect.top - height - gap >= margin) {
        y = rect.top - height - gap;
    }
    x = Math.max(margin, Math.min(Math.max(margin, viewport.width - width - margin), x));
    y = Math.max(margin, Math.min(Math.max(margin, viewport.height - height - margin), y));
    return {positions: [{x, y: y + height - sizes[0].height}, {x: x + sizes[0].width + gap, y: y + height - sizes[1].height}],
        bounds: {left: x, right: x + width, top: y, bottom: y + height}};
}

/** Use one clock and one centre for the two costumes and their shadows. */
function flyPair(first: Binding, row: ReturnType<typeof spritePairPositions>, view: Window) {
    const {left, right, top, bottom} = row.bounds;
    const x = (left + right) / 2, y = (top + bottom) / 2;
    const location = JSON.stringify([first.anchorId, first.pair!.cue?.point]);
    const now = view.performance.now();
    if (first.location !== location) {
        const chat = !first.pose && first.pair!.origin?.();
        const from = first.pose ?? (chat && chat.width && chat.height ?
            {x: chat.left + chat.width / 2, y: chat.top + chat.height / 2, scale: 0.4} : undefined);
        first.location = location;
        first.flight = from && Math.hypot(from.x - x, from.y - y) > 2 ?
            {from, start: now, duration: first.pose ? 420 : 620} : undefined;
    }
    const flight = first.flight;
    if (!flight || now >= flight.start + flight.duration || view.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        first.flight = undefined;
        first.pose = {x, y, scale: 1};
        return;
    }
    const {from} = flight;
    const t = (now - flight.start) / flight.duration;
    const ease = t * t * (3 - 2 * t);
    const lift = Math.min(70, Math.hypot(from.x - x, from.y - y) * 0.14) * 4 * ease * (1 - ease);
    const scale = from.scale + (1 - from.scale) * (1 - (1 - t) ** 3);
    first.pose = {x: from.x + (x - from.x) * ease,
        y: Math.max((y - top) * scale, from.y + (y - from.y) * ease - lift), scale};
    return {x: first.pose.x - x, y: first.pose.y - y, scale};
}

function validPair(pair: SpritePlaceOptions['pair']) {
    return pair === undefined || !!pair && typeof pair.id === 'string' && pair.id.length > 0 && [0, 1].includes(pair.index);
}
export function spritePosition(rect: {left: number; top: number; right: number; bottom: number},
    width: number, height: number, side: SpriteSide, viewport: {width: number; height: number}, dx = 0, dy = 0, gap = 12) {
    let x = (rect.left + rect.right - width) / 2;
    let y = (rect.top + rect.bottom - height) / 2;
    if (side === 'left') x = rect.left - width - gap;
    if (side === 'right') x = rect.right + gap;
    if (side === 'top') y = rect.top - height - gap;
    if (side === 'bottom') y = rect.bottom + gap;
    if (side === 'left' && x < 0 && rect.right + gap + width <= viewport.width) x = rect.right + gap;
    if (side === 'right' && x + width > viewport.width && rect.left - gap - width >= 0) x = rect.left - gap - width;
    if (side === 'top' && y < 0 && rect.bottom + gap + height <= viewport.height) y = rect.bottom + gap;
    if (side === 'bottom' && y + height > viewport.height && rect.top - gap - height >= 0) y = rect.top - gap - height;
    return {x: Math.max(0, Math.min(Math.max(0, viewport.width - width), x + dx)),
        y: Math.max(0, Math.min(Math.max(0, viewport.height - height), y + dy))};
}

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

function clearOfChat(box: Box, chat: readonly Box[]) {
    return chat.every(rect => box.right <= rect.left || box.left >= rect.right ||
        box.bottom <= rect.top || box.top >= rect.bottom);
}

/** Shift the whole row to the closest available edge, keeping paired speakers together. */
function avoidChat(box: Box, chat: readonly Box[], view: Window) {
    if (clearOfChat(box, chat)) return {x: 0, y: 0};
    const gap = 12;
    let best: {x: number; y: number} | undefined;
    for (const rect of chat) {
        const candidates = [{x: 0, y: rect.top - gap - box.bottom}, {x: 0, y: rect.bottom + gap - box.top},
            {x: rect.left - gap - box.right, y: 0}, {x: rect.right + gap - box.left, y: 0}];
        for (const {x, y} of candidates) {
            const left = box.left + x, right = box.right + x, top = box.top + y, bottom = box.bottom + y;
            if (left < 0 || top < 0 || right > view.innerWidth || bottom > view.innerHeight) continue;
            if (best && Math.hypot(best.x, best.y) <= Math.hypot(x, y)) continue;
            if (clearOfChat({left, top, right, bottom}, chat)) best = {x, y};
        }
    }
    return best;
}

/** The VM still runs the actor; only its presentation destination changes during a lease. */
export class GuideSprites {
    private bindings = new Map<number, Binding>();
    private serial = 0;
    private frame: number | null = null;
    private disposed = false;
    private root: HTMLDivElement | null = null;
    private result: GuideResult | null = null;
    private readonly guide: Guide;
    private readonly runtime: SpriteRuntimePort;
    private readonly document: Document;
    private readonly editor?: PointEditor;
    constructor(guide: Guide, runtime: SpriteRuntimePort, editor?: PointEditor) {
        this.editor = editor;
        this.guide = guide; this.runtime = runtime; this.document = guide.document;
    }
    lastResult() {return this.result;}
    private record(status: GuideResult['status'], targetId: string, reason: string): GuideResult {
        return this.result = {status, targetId, reason};
    }
    private anchor(id: string, pair?: SpritePlaceOptions['pair']) {
        // A tab can unmount Blockly. Keep a pointed pair in the document until its line
        // ends and resolve its actual control or block anew in pointBounds.
        return pair?.cue ? {element: this.document.documentElement} : this.guide.resolveTarget(id);
    }
    async place(spriteId: string, anchorId: string, options: SpritePlaceOptions = {}):
        Promise<{lease: SpriteLease; result: GuideResult} | {result: GuideResult}> {
        if (this.disposed) return {result: this.record('unavailable', anchorId, 'disposed')};
        if (options.signal?.aborted) return {result: this.record('cancelled', anchorId, 'aborted')};
        const renderer = this.runtime.renderer;
        if (!renderer?.extractDrawableScreenSpace || !renderer.getBounds || !renderer.updateDrawableVisible) {
            return {result: this.record('unavailable', anchorId, 'sprite-renderer-unavailable')};
        }
        const anchor = this.anchor(anchorId, options.pair);
        if (!('element' in anchor)) return {result: this.record('unavailable', anchorId, anchor.reason)};
        const matches = this.runtime.targets?.filter(target => target.id === spriteId && !target.isStage) || [];
        if (matches.length !== 1) return {result: this.record('unavailable', anchorId, 'sprite-unavailable')};
        const side = options.side ?? 'right';
        if (!['left', 'right', 'top', 'bottom', 'center'].includes(side) ||
            !validPair(options.pair) ||
            ![options.offsetX ?? 0, options.offsetY ?? 0].every(Number.isFinite) ||
            (options.message !== undefined && (typeof options.message !== 'string' || options.message.length > 4096))) {
            return {result: this.record('unavailable', anchorId, 'invalid-sprite-placement')};
        }
        const target = matches[0]!;
        for (const binding of [...this.bindings.values()]) {
            if (binding.target === target) this.release(binding.lease, 'superseded');
        }
        const canvas = this.document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) return {result: this.record('unavailable', anchorId, 'sprite-surface-unavailable')};
        if (!this.root) {
            this.root = this.document.createElement('div');
            this.root.dataset.twGuideSprites = 'true';
            this.root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147482995;';
            this.document.body.appendChild(this.root);
        }
        canvas.dataset.twGuideSprite = target.id;
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', target.getName?.() || target.id);
        canvas.style.cssText = 'position:fixed;pointer-events:none;display:none;';
        this.root.appendChild(canvas);
        const bubble = this.document.createElement('div');
        bubble.dataset.twGuideSpeech = target.id;
        bubble.setAttribute('role', 'status');
        bubble.style.cssText = 'position:fixed;display:none;pointer-events:none;box-sizing:border-box;max-width:min(300px,100vw);max-height:40vh;overflow:auto;padding:12px 16px;border:2px solid;border-radius:18px;color:#222;font:16px/1.5 sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;';
        bubble.textContent = options.message || '';
        this.root.appendChild(bubble);
        const tail = this.document.createElement('div');
        tail.setAttribute('aria-hidden', 'true');
        tail.style.cssText = 'position:fixed;display:none;pointer-events:none;box-sizing:border-box;width:14px;height:14px;border-style:solid;transform:rotate(45deg);';
        this.root.appendChild(tail);
        const lease = {id: ++this.serial, spriteId: target.id};
        const binding: Binding = {lease, target, element: anchor.element, anchorId, canvas, context, bubble, tail, side,
            offsetX: options.offsetX ?? 0, offsetY: options.offsetY ?? 0, originX: target.x ?? 0, originY: target.y ?? 0,
            signature: '', width: 0, height: 0, suppressed: false, started: this.document.defaultView!.performance.now(),
            showWhenHidden: options.showWhenHidden === true, pair: options.pair, onLost: options.onLost};
        paintSpeech(binding);
        const pending = new Promise<GuideResult>(resolve => {binding.settle = resolve;});
        this.bindings.set(lease.id, binding);
        if (options.signal) {
            const abort = () => this.release(lease, 'aborted');
            options.signal.addEventListener('abort', abort, {once: true});
            binding.removeAbort = () => options.signal!.removeEventListener('abort', abort);
        }
        this.update(binding);
        this.schedule();
        const result = await pending;
        return result.status === 'completed' && this.bindings.has(lease.id) ? {lease, result} : {result};
    }
    /** Move an existing actor without replacing its canvas or restarting its VM script. */
    move(lease: SpriteLease, anchorId: string, options: SpritePlaceOptions = {}): GuideResult {
        const binding = this.bindings.get(lease.id);
        if (!binding || binding.lease !== lease) return this.record('unavailable', anchorId, 'sprite-unavailable');
        const anchor = this.anchor(anchorId, options.pair ?? binding.pair);
        if (!('element' in anchor)) return this.record('unavailable', anchorId, anchor.reason);
        const side = options.side ?? binding.side;
        if (!['left', 'right', 'top', 'bottom', 'center'].includes(side) ||
            !validPair(options.pair) ||
            ![options.offsetX ?? 0, options.offsetY ?? 0].every(Number.isFinite) ||
            (options.message !== undefined && (typeof options.message !== 'string' || options.message.length > 4096))) {
            return this.record('unavailable', anchorId, 'invalid-sprite-placement');
        }
        binding.anchorId = anchorId; binding.element = anchor.element; binding.side = side;
        binding.offsetX = options.offsetX ?? 0; binding.offsetY = options.offsetY ?? 0;
        binding.originX = binding.target.x ?? 0; binding.originY = binding.target.y ?? 0;
        binding.bubble.textContent = options.message ?? '';
        if (options.showWhenHidden !== undefined) binding.showWhenHidden = options.showWhenHidden === true;
        if (options.pair !== undefined) {
            binding.pair = options.pair;
            binding.speechVisible = undefined;
            paintSpeech(binding);
        }
        const transition = binding.pair || this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? '' : 'left 300ms ease, top 300ms ease';
        binding.canvas.style.transition = transition; binding.bubble.style.transition = transition; binding.tail.style.transition = transition;
        this.update(binding);
        return this.bindings.has(lease.id) ? this.record('completed', anchorId, 'sprite-presented') :
            this.record('unavailable', anchorId, 'sprite-unavailable');
    }
    private signature(target: SpriteTargetPort) {
        const costume = target.getCostumes?.()[target.currentCostume || 0];
        return JSON.stringify([target.currentCostume, costume?.asset?.assetId, costume?.md5ext,
            target.size, target.direction, target.rotationStyle, target.effects]);
    }
    // The chat copy must stay legible if the external bubble cannot fit.
    private reportSpeech(binding: Binding, visible: boolean) {
        if (binding.speechVisible === visible) return;
        binding.speechVisible = visible;
        binding.pair?.onSpeechVisible?.(visible);
    }
    private hideMember(binding: Binding) {
        binding.pointer?.remove(); binding.pointer = undefined;
        showActor(binding, false); hideSpeech(binding);
        this.reportSpeech(binding, false);
    }
    private chatBounds() {
        // Only inspect sections, not every block in the workspace on every frame.
        const bounds: Box[] = [];
        for (const element of this.document.getElementsByTagName('section')) {
            if (!element.hasAttribute('data-tw-chat-ui')) continue;
            const rect = element.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) bounds.push(rect);
        }
        return bounds;
    }
    private update(binding: Binding) {
        const {target, canvas} = binding;
        if (!this.runtime.targets?.includes(target)) {this.release(binding.lease, 'sprite-removed'); return;}
        const anchor = this.anchor(binding.anchorId, binding.pair);
        if (!('element' in anchor) || anchor.element !== binding.element) {
            this.release(binding.lease, 'anchor-unavailable'); return;
        }
        const renderer = this.runtime.renderer;
        if (!renderer) {this.release(binding.lease, 'sprite-renderer-unavailable'); return;}
        const signature = this.signature(target);
        try {
            if (!binding.suppressed || signature !== binding.signature || (binding.pair && !binding.shadow)) {
                // Extraction uses its own framebuffer. Never mutate the VM's visible property.
                renderer.updateDrawableVisible(target.drawableID, true);
                const bounds = renderer.getBounds(target.drawableID);
                const {imageData} = renderer.extractDrawableScreenSpace(target.drawableID);
                const scale = renderer.canvas.width / (renderer.getNativeSize?.()[0] || 0);
                const width = Number.isFinite(scale) && scale > 0 ? imageData.width / scale : bounds.right - bounds.left;
                const height = Number.isFinite(scale) && scale > 0 ? imageData.height / scale : bounds.top - bounds.bottom;
                if (!imageData.width || !imageData.height || !Number.isFinite(width + height) || width <= 0 || height <= 0) {
                    throw new Error('Sprite pixels are not ready');
                }
                canvas.width = imageData.width; canvas.height = imageData.height;
                binding.context.putImageData(imageData, 0, 0);
                binding.width = width; binding.height = height;
                binding.signature = signature; binding.suppressed = true;
                canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
                if (binding.pair) paintShadow(binding);
                this.runtime.requestRedraw?.();
                binding.settle?.(this.record('completed', binding.anchorId, 'sprite-presented'));
                binding.settle = undefined;
            }
        } catch {
            if (!binding.suppressed && this.document.defaultView!.performance.now() - binding.started > 1500) {
                this.release(binding.lease, 'sprite-pixels-unavailable'); return;
            }
        } finally {
            renderer.updateDrawableVisible(target.drawableID, binding.suppressed ? false : target.visible);
        }
        if (!binding.suppressed) return;
        const view = this.document.defaultView!;
        if (binding.pair) {
            const pair = [...this.bindings.values()].filter(other => other.pair?.id === binding.pair!.id)
                .sort((a, b) => a.pair!.index - b.pair!.index);
            if (pair.length !== 2 || pair[0]!.pair!.index !== 0 || pair[1]!.pair!.index !== 1 ||
                pair.some(other => !other.suppressed || other.anchorId !== binding.anchorId)) {
                this.hideMember(binding);
                return;
            }
            const first = pair[0]!, second = pair[1]!;
            const cue = first.pair!.cue;
            let rect: DOMRect | undefined;
            if (cue) {
                try {rect = pointBounds(this.guide, cue, this.editor?.workspace(), this.editor?.editing());}
                catch { /* A tab change may be tearing down the workspace during this frame. */ }
                if (!rect) {
                    this.hideMember(first);
                    this.hideMember(second);
                    return;
                }
            }
            // The conversation may be a window over the place to look at. Let it make room before the pair is placed.
            first.pair!.onPoint?.(rect);
            const layout = rect && pointLayout(view, rect, first.width + second.width + 12,
                Math.max(first.height, second.height), typeof cue?.point === 'string' && cue.point.startsWith('code.'),
                first.pair!.origin?.());
            if (rect && layout) {
                first.pointer ??= createPointer(this.root!);
                first.pointer.draw(rect, layout.below, layout.side);
            } else {
                first.pointer?.remove(); first.pointer = undefined;
            }
            const anchor = layout?.anchor ?? first.element.getBoundingClientRect();
            const row = spritePairPositions(anchor, [first, second], {width: view.innerWidth, height: view.innerHeight});
            const chat = this.chatBounds();
            const shift = avoidChat(row.bounds, chat, view);
            if (!shift) {
                this.hideMember(first);
                this.hideMember(second);
                return;
            }
            row.bounds.left += shift.x; row.bounds.right += shift.x;
            row.bounds.top += shift.y; row.bounds.bottom += shift.y;
            const motion = !chat.length && first.pair!.origin && flyPair(first, row, view);
            for (const [i, member] of pair.entries()) {
                const pos = row.positions[i]!;
                pos.x += shift.x; pos.y += shift.y;
                let transform = '';
                if (motion) {
                    const dx = pos.x + member.width / 2 - (row.bounds.left + row.bounds.right) / 2;
                    const dy = pos.y + member.height / 2 - (row.bounds.top + row.bounds.bottom) / 2;
                    transform = `translate(${motion.x + dx * (motion.scale - 1)}px, ${motion.y + dy * (motion.scale - 1)}px) scale(${motion.scale})`;
                }
                member.canvas.style.transform = transform;
                if (member.shadow) member.shadow.style.transform = 'translate(3px,5px) ' + transform;
                if (layout && !layout.fits) {
                    showActor(member, false); hideSpeech(member);
                } else this.render(member, pos, row.bounds, chat, layout?.below, !!motion);
                this.reportSpeech(member, member.bubble.style.display === 'block');
            }
            return;
        }
        const position = spritePosition(binding.element.getBoundingClientRect(), binding.width, binding.height, binding.side,
            {width: view.innerWidth, height: view.innerHeight},
            binding.offsetX + (target.x ?? 0) - binding.originX, binding.offsetY - (target.y ?? 0) + binding.originY);
        const chat = this.chatBounds();
        const shift = avoidChat({left: position.x, right: position.x + binding.width,
            top: position.y, bottom: position.y + binding.height}, chat, view);
        if (!shift) return this.hideMember(binding);
        position.x += shift.x; position.y += shift.y;
        if (chat.length) {
            for (const layer of [binding.canvas, binding.bubble, binding.tail]) layer.style.transition = '';
        }
        this.render(binding, position, {left: position.x, right: position.x + binding.width,
            top: position.y, bottom: position.y + binding.height}, chat);
    }
    private render(binding: Binding, position: {x: number; y: number}, speechAnchor: {left: number; right: number; top: number; bottom: number},
        chat: readonly Box[], below?: boolean, moving = false) {
        const {target, canvas} = binding;
        const view = this.document.defaultView!;
        // CSS serializes fractional positions with reduced precision. Use the same
        // source coordinates on both layers, including at non-integer zoom scales.
        const left = position.x + 'px', top = position.y + 'px';
        const opacity = String(Math.max(0, Math.min(1, 1 - (target.effects?.ghost || 0) / 100)));
        canvas.style.left = left; canvas.style.top = top; canvas.style.opacity = opacity;
        if (binding.shadow) {
            const {style} = binding.shadow;
            style.left = left; style.top = top; style.opacity = opacity;
        }
        const visible = target.visible || binding.showWhenHidden;
        showActor(binding, visible);
        const bubble = binding.bubble;
        bubble.style.display = !moving && visible && bubble.textContent ? 'block' : 'none';
        if (bubble.style.display === 'none') binding.tail.style.display = 'none';
        else {
            const available = below === undefined ? view.innerHeight : (below ? view.innerHeight - speechAnchor.bottom : speechAnchor.top) - 20;
            if (available < 54) {hideSpeech(binding); return;}
            bubble.style.maxHeight = Math.min(available, view.innerHeight * 0.4) + 'px';
            const box = bubble.getBoundingClientRect();
            const place = (down: boolean) => spritePosition(speechAnchor, box.width, box.height, down ? 'bottom' : 'top',
                {width: view.innerWidth, height: view.innerHeight}, 0, 0, speechGap);
            let speech = place(!!below);
            const clear = () => clearOfChat({left: speech.x, right: speech.x + box.width,
                top: speech.y, bottom: speech.y + box.height}, chat);
            if (!clear()) {
                speech = place(!below);
                if (!clear()) {hideSpeech(binding); return;}
            }
            bubble.style.left = speech.x + 'px'; bubble.style.top = speech.y + 'px';
            placeTail(binding, {...speech, width: box.width, height: box.height},
                {x: position.x + binding.width / 2, y: position.y + binding.height / 2});
        }
    }
    /** Suppress the native presentation again after normal VM blocks update the drawable. */
    afterExecute = () => {
        for (const binding of [...this.bindings.values()]) this.update(binding);
    };
    private schedule() {
        if (this.disposed || !this.bindings.size || this.frame !== null) return;
        this.frame = this.document.defaultView!.requestAnimationFrame(() => {
            this.frame = null;
            for (const binding of [...this.bindings.values()]) this.update(binding);
            this.schedule();
        });
    }
    release(lease: SpriteLease, reason = 'sprite-returned') {
        const binding = this.bindings.get(lease.id);
        if (!binding || binding.lease !== lease) return;
        this.bindings.delete(lease.id);
        this.reportSpeech(binding, false);
        binding.pointer?.remove();
        binding.shadow?.remove(); binding.canvas.remove(); binding.bubble.remove(); binding.tail.remove(); binding.removeAbort?.();
        if (binding.suppressed && this.runtime.targets?.includes(binding.target)) {
            this.runtime.renderer?.updateDrawableVisible(binding.target.drawableID, binding.target.visible);
            this.runtime.requestRedraw?.();
        }
        binding.settle?.(this.record('unavailable', binding.anchorId, reason));
        binding.onLost?.(reason);
        if (!this.bindings.size) {
            if (this.frame !== null) this.document.defaultView!.cancelAnimationFrame(this.frame);
            this.frame = null; this.root?.remove(); this.root = null;
        }
    }
    hideAll(reason = 'hidden') {for (const binding of [...this.bindings.values()]) this.release(binding.lease, reason);}
    dispose() {if (this.disposed) return; this.disposed = true; this.hideAll('disposed');}
}

// SPDX-License-Identifier: MPL-2.0
import {positionGuide, sides, validRect, type Rect, type Side, type Placement, type Size} from './stage-layout.ts';

export type Anchor = {kind: 'point'; x: number; y: number} | {kind: 'sprite'; targetId: string} | {kind: 'clone'; ref: string};
export type Spec = {speakerId: string; anchor: Anchor; text: string; side?: Side | 'auto'; gap?: number; follow?: boolean; style?: string};
export type End = 'condition' | 'confirmed' | 'selected' | 'hidden' | 'replaced' | 'lost' | 'cancelled';
export type Result<T> = {ok: true; value: T} | {ok: false; code: string};
type State = Readonly<{side: Side; visible: boolean}>;
type Until = 'continue' | 'select';
export interface Target {readonly id: string; readonly isStage?: boolean; readonly isOriginal?: boolean; getBounds?(): Rect | null}
export interface StageView {
    measure(spec: Spec, speaker: Target, area: Rect, wrap: boolean): {sprite: Size; speech: Size};
    draw(position: Placement): void;
    dispose(): void;
}
export type SpeechRenderer = (text: string, maxWidth: number, measure: (text: string, font: string) => number) =>
    Size & {svg: string};
export interface StagePorts {
    target(id: string): Target | undefined;
    clone?(ref: string): Target | undefined;
    spriteId?(value: string): string;
    originals?(): readonly {text: string; value: string}[];
    visible(): Rect | undefined;
    occupied?(): readonly Rect[];
    busy?(): boolean;
    /** Null when the provider is absent, undefined when the name is unknown. */
    speech?(name: string): SpeechRenderer | undefined | null;
    createView(render?: SpeechRenderer): StageView;
    /** The host reports the topmost target, not an arbitrary target under the pointer. */
    listen?(until: Until, receive: (picked?: Target) => void): () => void;
    evaluate?(ref: string, state: State, signal: AbortSignal, speaker?: Target): Promise<unknown>;
    dispose?(): void;
    eventsFor?(target: Target): StagePorts['events'];
    events?: {
        bind(source: object, event: string | {symbolId: string}): Result<() => void>;
        tryEmit(source: object, data: {handle: string; reason: End}): {accepted: number; full: number; unavailable: number};
    };
    runtime: {
        on(name: string, fn: () => void): void;
        off(name: string, fn: () => void): void;
        isActiveThread?(thread: object): boolean;
    };
}
const ok = <T>(value: T): Result<T> => ({ok: true, value});
const fail = (code: string): Result<never> => ({ok: false, code});
type Active = {
    id: string; spec: Spec; speaker: Target; subject?: Target; anchor: Rect; view: StageView; side: Side;
    pending?: {resolve(result: Result<End>): void; release(): void; check?(): void; thread?: object};
};
const stopEvents = ['PROJECT_STOP_ALL', 'PROJECT_START', 'PROJECT_LOADED', 'RUNTIME_DISPOSED'];
const safe = (fn?: () => void) => {try {fn?.();} catch { /* Shutdown is best effort if a surface has vanished. */ }};

/** One instance per VM. The owner supplies stage rendering, a visible rectangle and trusted input. */
export class StageGuide {
    private active?: Active;
    private styles = new WeakMap<Target, string>();
    private serial = 0;
    private disposed = false;
    private bindings = new Map<Target | undefined, {release(): void; source: object; events: NonNullable<StagePorts['events']>}>();
    lastDelivery?: {accepted: number; full: number; unavailable: number};
    private readonly host: StagePorts;
    constructor(host: StagePorts) {
        this.host = host;
        host.runtime.on('AFTER_EXECUTE', this.step);
        for (const name of stopEvents) host.runtime.on(name, this.stop);
    }
    spriteId(value: string) {return this.host.spriteId?.(value) ?? value;}
    originals() {return this.host.originals?.() ?? [];}
    owned(speakerId: string) {return this.active?.speaker.id === speakerId ? this.active.id : undefined;}
    /** A selected style belongs to this sprite or clone and lasts until stop. */
    setStyle(target: Target, name: string): Result<void> {
        if (this.disposed || (name && !this.host.speech)) return fail('UNAVAILABLE');
        const id = this.owned(target.id);
        if (id) {
            const result = this.update(id, {style: name});
            if (!result.ok) return result;
        } else if (name) {
            const result = this.resolveStyle(name);
            if (!result.ok) return result;
        }
        if (name) this.styles.set(target, name);
        else this.styles.delete(target);
        return ok(undefined);
    }
    private resolveStyle(name: string): Result<SpeechRenderer> {
        if (!this.host.speech) return fail('UNAVAILABLE');
        try {
            const render = this.host.speech(name);
            if (render === null) return fail('UNAVAILABLE');
            return render ? ok(render) : fail('NOT_FOUND');
        } catch {return fail('UNAVAILABLE');}
    }
    private view(spec: Spec): Result<StageView> {
        // A custom host without a speech port can still render spec.style itself.
        const style = spec.style && this.host.speech ? this.resolveStyle(spec.style) : undefined;
        if (style && !style.ok) return style;
        try {return ok(this.host.createView(style?.value));} catch {return fail('UNAVAILABLE');}
    }
    private stop = () => {
        this.styles = new WeakMap();
        if (this.active) this.finish(this.active, 'cancelled');
        for (const binding of this.bindings.values()) safe(binding.release);
        this.bindings.clear();
        this.lastDelivery = undefined;
    };
    private step = () => {
        const a = this.active;
        if (!a) return;
        if (a.pending?.thread && this.host.runtime.isActiveThread?.(a.pending.thread) === false) {
            this.finish(a, 'cancelled');
            return;
        }
        const result = this.present(a, a.spec, a.view);
        if (!result.ok) {
            this.finish(a, 'lost', result.code === 'NOT_FOUND' ? undefined : result.code);
            return;
        }
        Object.assign(a, result.value);
        a.pending?.check?.();
    };
    private present(current: Active | undefined, spec: Spec, view: StageView, reanchor = false) {
        try {
            if (this.host.busy?.()) return fail('BUSY');
            const {anchor, side = 'auto', gap = 12} = spec;
            if (!Number.isFinite(gap) || gap < 0 || (side !== 'auto' && !sides.includes(side)) ||
                typeof spec.text !== 'string' || spec.text.length > 4096) return fail('INVALID_SPEC');
            const speaker = this.host.target(spec.speakerId);
            if (!speaker || speaker.isStage || (current && speaker !== current.speaker)) return fail('NOT_FOUND');
            const area = this.host.visible();
            if (!area || !validRect(area)) return fail('UNAVAILABLE');
            let subject: Target | undefined, rect: Rect | null | undefined;
            if (anchor.kind === 'point') rect = {left: anchor.x, right: anchor.x, bottom: anchor.y, top: anchor.y};
            else {
                if (anchor.kind !== 'sprite' && anchor.kind !== 'clone') return fail('INVALID_SPEC');
                if (anchor.kind === 'clone' && !this.host.clone) return fail('UNAVAILABLE');
                subject = anchor.kind === 'sprite' ? this.host.target(anchor.targetId) : this.host.clone?.(anchor.ref);
                if (!subject || subject.isStage || (subject.isOriginal === false) !== (anchor.kind === 'clone') ||
                    (!reanchor && current && current.subject !== subject)) return fail('NOT_FOUND');
                if (speaker === subject || speaker.id === subject.id) return fail('SAME_TARGET');
                rect = current && !reanchor && spec.follow === false && current.spec.follow === false
                    ? current.anchor : subject.getBounds?.();
            }
            if (!rect || !validRect(rect)) return fail('UNAVAILABLE');
            const previous = current && !reanchor && current.spec.side === spec.side ? current.side : undefined;
            const occupied = this.host.occupied?.();
            for (const wrap of [false, true]) {
                const measured = view.measure(spec, speaker, area, wrap);
                const layout = positionGuide(area, rect, measured.sprite, measured.speech, gap, side, occupied, previous);
                if (!layout) continue;
                view.draw(layout);
                return ok({speaker, subject, anchor: {...rect}, side: layout.side});
            }
            return fail('NO_SPACE');
        } catch {return fail('UNAVAILABLE');}
    }
    async show(spec: Spec): Promise<Result<string>> {return this.open(spec);}
    /** Commands which also wait must install their listener before the next script runs. */
    open(spec: Spec): Result<string> {
        if (this.disposed) return fail('UNAVAILABLE');
        const saved = {...spec, anchor: {...spec.anchor}};
        if (saved.style === undefined && this.host.speech) {
            try {
                const speaker = this.host.target(spec.speakerId);
                if (speaker) saved.style = this.styles.get(speaker);
            } catch {return fail('UNAVAILABLE');}
        }
        const prepared = this.view(saved);
        if (!prepared.ok) return prepared;
        const view = prepared.value;
        const result = this.present(undefined, saved, view);
        if (!result.ok) {safe(() => view.dispose()); return result;}
        const id = 'stage-guide-' + ++this.serial;
        const old = this.active;
        this.active = {id, spec: saved, view, ...result.value};
        if (old) this.finish(old, 'replaced');
        return ok(id);
    }
    update(id: string, patch: Partial<Omit<Spec, 'speakerId'>>): Result<void> {
        const a = this.active;
        if (!a || a.id !== id) return fail('NOT_FOUND');
        const spec = {...a.spec, ...patch, speakerId: a.spec.speakerId, anchor: {...(patch.anchor ?? a.spec.anchor)}};
        const prepared = this.view(spec);
        if (!prepared.ok) return prepared;
        const view = prepared.value;
        const result = this.present(a, spec, view, !!patch.anchor);
        if (!result.ok) {safe(() => view.dispose()); return result;}
        safe(() => a.view.dispose());
        Object.assign(a, result.value, {spec, view});
        return ok(undefined);
    }
    current(id: string): Result<State> {
        const a = this.active;
        return a && a.id === id ? ok({side: a.side, visible: true}) : fail('NOT_FOUND');
    }
    hide(id: string) {if (this.active?.id === id) this.finish(this.active, 'hidden');}
    unbindEnd(target?: Target) {
        const binding = this.bindings.get(target);
        this.bindings.delete(target);
        safe(binding?.release);
    }
    bindEnd(event: string | {symbolId: string}, target?: Target): Result<() => void> {
        const events = target && this.host.eventsFor ? this.host.eventsFor(target) : this.host.events;
        if (this.disposed || !events) return fail('UNAVAILABLE');
        const source = {};
        const result = events.bind(source, event);
        if (!result.ok) return result;
        const binding = {release: result.value, source, events};
        this.unbindEnd(target);
        this.bindings.set(target, binding);
        return ok(() => {
            if (this.bindings.get(target) === binding) this.unbindEnd(target);
        });
    }
    private finish(a: Active, reason: End, error?: string) {
        if (this.active === a) this.active = undefined;
        const pending = a.pending;
        a.pending = undefined;
        safe(pending?.release);
        safe(() => a.view.dispose());
        pending?.resolve(error ? fail(error) : ok(reason));
        if (reason !== 'cancelled' && this.bindings.size) {
            const binding = this.bindings.get(a.speaker) ?? this.bindings.get(undefined);
            if (!binding) return;
            try {this.lastDelivery = binding.events.tryEmit(binding.source, {handle: a.id, reason});}
            catch {this.lastDelivery = {accepted: 0, full: 0, unavailable: 1};}
        }
    }
    wait(id: string, until: Until, signal: AbortSignal, thread?: object) {
        return this.pending(id, signal, {until}, thread);
    }
    waitUntil(id: string, predicate: string, signal: AbortSignal, thread?: object) {
        return this.pending(id, signal, {predicate}, thread);
    }
    private async pending(id: string, signal: AbortSignal, mode: {until: Until} | {predicate: string}, thread?: object): Promise<Result<End>> {
        const a = this.active;
        if (!a || a.id !== id) return fail('NOT_FOUND');
        if (a.pending) return fail('BUSY');
        if (signal.aborted) {this.finish(a, 'cancelled'); return ok('cancelled');}
        if ('until' in mode && mode.until === 'select' && !a.subject) return fail('INVALID_WAIT');
        if ('until' in mode ? !this.host.listen : !this.host.evaluate) return fail('UNAVAILABLE');
        return new Promise(resolve => {
            const controller = new AbortController();
            const abort = () => {if (this.active === a) this.finish(a, 'cancelled');};
            signal.addEventListener('abort', abort, {once: true});
            let off: (() => void) | undefined;
            a.pending = {resolve, thread, release: () => {
                signal.removeEventListener('abort', abort);
                controller.abort();
                off?.();
            }};
            if ('until' in mode) {
                try {
                    off = this.host.listen!(mode.until, picked => {
                        if (this.active !== a) return;
                        if (mode.until === 'continue') this.finish(a, 'confirmed');
                        else if (picked === a.subject) this.finish(a, 'selected');
                    });
                    if (!a.pending) safe(off);
                } catch {this.finish(a, 'lost', 'UNAVAILABLE');}
            } else {
                let running = false;
                a.pending.check = async () => {
                    if (running) return;
                    running = true;
                    try {
                        const value = await this.host.evaluate!(mode.predicate, {side: a.side, visible: true}, controller.signal, a.speaker);
                        if (this.active !== a) return;
                        if (typeof value !== 'boolean') this.finish(a, 'lost', 'INVALID_RESULT');
                        else if (value) this.finish(a, 'condition');
                    } catch {if (this.active === a) this.finish(a, 'lost', 'EVALUATION_FAILED');}
                    finally {running = false;}
                };
            }
        });
    }
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.stop();
        this.host.runtime.off('AFTER_EXECUTE', this.step);
        this.host.dispose?.();
        for (const name of stopEvents) this.host.runtime.off(name, this.stop);
    }
}

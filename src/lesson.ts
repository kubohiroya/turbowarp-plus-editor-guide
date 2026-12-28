// SPDX-License-Identifier: MPL-2.0
import type {GuideSprites, SpriteLease, SpritePlaceOptions, SpriteRuntimePort, SpriteTargetPort} from './sprites.js';
import type {GuidePoint} from './point.js';

export interface LessonSprite {
    /** Supply one sprite3 archive, not a project that replaces the learner's work. */
    load(): Promise<Uint8Array | ArrayBuffer | string>;
}
export interface LessonActor extends LessonSprite {name: string; icon: string}
export interface LessonStep {
    id: string;
    actor: string;
    text: string;
    point?: GuidePoint;
    costumes?: Record<string, string>;
    stamp?: {src: string; alt: string};
    links?: readonly {label: string; url: string}[];
    placement: Record<string, {target: string; side?: SpritePlaceOptions['side']; offsetX?: number; offsetY?: number}>;
}
export interface LessonSection {id: string; title: string; steps: readonly LessonStep[]}
export interface LessonDiagram {
    category: string;
    title: string;
    description: string;
    src: string;
    captions: readonly string[];
}
export interface GuideLesson {
    id: string;
    title: string;
    summary: string;
    simulator?: string;
    diagrams?: readonly LessonDiagram[];
    actors: Readonly<Record<string, LessonActor>>;
    sprite: LessonSprite;
    sections: readonly LessonSection[];
}
interface LessonTarget extends SpriteTargetPort {
    setVisible?(visible: boolean): void;
    getCostumeIndexByName?(name: string): number;
    setCostume?(index: number): void;
}
interface LessonEvents {
    on?(event: string, listener: () => void): unknown;
    off?(event: string, listener: () => void): unknown;
    removeListener?(event: string, listener: () => void): unknown;
}
export interface LessonVm {
    runtime: Omit<SpriteRuntimePort, 'targets'> & LessonEvents & {targets?: readonly LessonTarget[]};
    addSprite(data: Uint8Array | ArrayBuffer | string): Promise<unknown>;
    deleteSprite?(id: string): unknown;
    setEditingTarget(id: string): unknown;
    editingTarget?: {id: string} | null;
    getEditingTarget?(): {id: string} | null | undefined;
    on?(event: string, listener: () => void): unknown;
    off?(event: string, listener: () => void): unknown;
    removeListener?(event: string, listener: () => void): unknown;
}
export interface LessonSnapshot {
    section: number;
    action: number;
    history: readonly string[];
    reveal: number;
    enabled: boolean;
    speechOutside: boolean;
    status: 'off' | 'preparing' | 'on' | 'error';
    error: 'sprite-import' | 'sprite-selection' | 'guide-target' | 'guide-sprite' | 'project-changed' | null;
}
type Presenter = Pick<GuideSprites, 'place' | 'move' | 'release'>;

/** One lesson owns only the targets and presentation leases it created. */
export class LessonController {
    readonly lesson: GuideLesson;
    private readonly vm: LessonVm;
    private readonly sprites: Presenter;
    private state: LessonSnapshot = {section: 0, action: 0, history: [], reveal: 0, enabled: false, speechOutside: false, status: 'off', error: null};
    private listeners = new Set<() => void>();
    private ids = new Map<string, string>();
    private leases = new Map<string, SpriteLease>();
    private prepare: Promise<void> | null = null;
    private importing: Set<string> | null = null;
    private presentation: AbortController | null = null;
    private epoch = 0;
    private project = 0;
    private disposed = false;
    private cleanups: Array<() => void> = [];
    private readonly origin?: () => DOMRect | undefined;
    private readonly onPoint?: (rect?: DOMRect) => void;
    constructor(lesson: GuideLesson, vm: LessonVm, sprites: Presenter, origin?: () => DOMRect | undefined,
        onPoint?: (rect?: DOMRect) => void) {
        this.origin = origin;
        this.onPoint = onPoint;
        if (!lesson.id || !lesson.title || !lesson.summary || Object.keys(lesson.actors).length !== 2 ||
            !lesson.actors.pura || !lesson.actors.moko || lesson.sections.length !== 4 ||
            lesson.sections.some(section => !section.steps.length)) throw new Error('Invalid lesson');
        const steps = lesson.sections.flatMap(section => section.steps);
        if (new Set(steps.map(step => step.id)).size !== steps.length || steps.some(step => !step.id ||
            !Object.prototype.hasOwnProperty.call(lesson.actors, step.actor) || !step.text ||
            Object.keys(lesson.actors).some(actor => !step.placement[actor]))) throw new Error('Invalid lesson steps');
        this.lesson = lesson; this.vm = vm; this.sprites = sprites;
        this.remember();
        for (const port of new Set<LessonEvents>([vm, vm.runtime])) {
            if (!port.on || !(port.off || port.removeListener)) continue;
            for (const event of ['PROJECT_STOP_ALL', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']) {
                const cancel = () => {
                    this.disable();
                    if (event !== 'PROJECT_STOP_ALL') {
                        this.project++; this.ids.clear();
                        if (this.importing) this.importing = new Set(this.vm.runtime.targets?.map(target => target.id));
                    }
                    this.emit();
                };
                port.on(event, cancel);
                this.cleanups.push(() => (port.off || port.removeListener)!.call(port, event, cancel));
            }
        }
        if (vm.on && (vm.off || vm.removeListener)) {
            const checkTargets = () => {
                if (this.state.status === 'on' && [...this.ids.values()].some(id => !this.target(id))) this.fail('guide-sprite');
            };
            vm.on('targetsUpdate', checkTargets);
            this.cleanups.push(() => (vm.off || vm.removeListener)!.call(vm, 'targetsUpdate', checkTargets));
        }
    }
    snapshot = (): LessonSnapshot => this.state;
    subscribe = (listener: () => void) => {this.listeners.add(listener); return () => {this.listeners.delete(listener);};};
    current() {return this.lesson.sections[this.state.section]!.steps[this.state.action]!;}
    targetIds() {return new Map(this.ids);}
    private emit() {this.state = {...this.state}; for (const listener of this.listeners) listener();}
    private remember() {
        const id = this.current().id;
        if (!this.state.history.includes(id)) this.state.history = [...this.state.history, id];
    }
    private target(id: string | undefined) {return this.vm.runtime.targets?.find(target => target.id === id && !target.isStage);}
    private selected() {return this.vm.getEditingTarget?.() || this.vm.editingTarget;}
    private hideActors() {
        for (const key of Object.keys(this.lesson.actors)) this.target(this.ids.get(key))?.setVisible?.(false);
    }
    private release() {
        this.state.speechOutside = false;
        this.presentation?.abort(); this.presentation = null;
        for (const lease of this.leases.values()) this.sprites.release(lease, 'lesson-hidden');
        this.leases.clear(); this.hideActors();
    }
    private disable() {
        this.epoch++;
        this.state.enabled = false; this.state.status = 'off'; this.state.error = null;
        this.release();
    }
    private fail(error: NonNullable<LessonSnapshot['error']>) {
        this.disable(); this.state.status = 'error'; this.state.error = error; this.emit();
    }
    private async prepareSprites() {
        const project = this.project;
        const previous = this.selected()?.id;
        const sources: Array<[string, LessonSprite]> = [['lesson', this.lesson.sprite], ...Object.entries(this.lesson.actors)];
        for (const [key, source] of sources) {
            if (this.target(this.ids.get(key))) continue;
            const data = await source.load();
            if (this.disposed || !this.state.enabled || project !== this.project) return;
            const before = new Set(this.vm.runtime.targets?.map(target => target.id));
            this.importing = before;
            try {await this.vm.addSprite(data);} catch (error) {this.importing = null; throw error;}
            const baseline = this.importing || before; this.importing = null;
            const added = this.vm.runtime.targets?.filter(target => !target.isStage && !baseline.has(target.id)) || [];
            if (project !== this.project) {
                // Request cleanup only for the late sprite; respect the host's deletion decision.
                if (added.length === 1) {
                    added[0]!.setVisible?.(false);
                    try {await this.vm.deleteSprite?.(added[0]!.id);} catch { /* The host may decline cleanup. */ }
                    if (this.target(added[0]!.id) && !this.disposed) this.fail('project-changed');
                }
                return;
            }
            // Never select or remove an unrelated sprite when another import raced this one.
            if (added.length !== 1) throw new Error('Ambiguous sprite import');
            this.ids.set(key, added[0]!.id);
            if (key !== 'lesson') added[0]!.setVisible?.(false);
            if (this.disposed || !this.state.enabled) {
                if (previous && this.target(previous) && this.idsHas(this.selected()?.id)) this.vm.setEditingTarget(previous);
                return;
            }
        }
    }
    private idsHas(id: string | undefined) {return !!id && [...this.ids.values()].includes(id);}
    async setEnabled(enabled: boolean) {
        if (this.disposed) return;
        if (!enabled) {this.disable(); this.emit(); return;}
        if (this.state.enabled && this.state.status === 'on') return;
        this.state.enabled = true; this.state.status = 'preparing'; this.state.error = null;
        const epoch = ++this.epoch;
        this.emit();
        try {
            if (!this.prepare) {
                const pending = this.prepareSprites(); this.prepare = pending;
                void pending.finally(() => {if (this.prepare === pending) this.prepare = null;}).catch(() => {});
            }
            await this.prepare;
        } catch {if (epoch === this.epoch && !this.disposed) this.fail('sprite-import'); return;}
        if (epoch !== this.epoch || !this.state.enabled || this.disposed) return;
        const target = this.target(this.ids.get('lesson'));
        if (!target) {this.fail('sprite-import'); return;}
        try {
            await this.vm.setEditingTarget(target.id);
            if (epoch !== this.epoch || this.disposed) return;
            if (this.selected()?.id !== target.id) throw new Error('Lesson sprite was not selected');
        } catch {if (epoch === this.epoch) this.fail('sprite-selection'); return;}
        this.state.status = 'on'; this.emit();
        try {await this.present(epoch);} catch {if (epoch === this.epoch && !this.disposed) this.fail('guide-target');}
    }
    private pairAnchor() {
        // Older lessons used unrelated per-speaker choreography. Only a shared target moves the pair.
        let anchor = 'code.workspace';
        for (let section = 0; section <= this.state.section; section++) {
            const steps = this.lesson.sections[section]!.steps;
            const end = section === this.state.section ? this.state.action + 1 : steps.length;
            for (const step of steps.slice(0, end)) {
                if (step.placement.pura!.target === step.placement.moko!.target) anchor = step.placement.pura!.target;
            }
        }
        return anchor;
    }
    private async present(epoch: number) {
        const step = this.current();
        const anchor = this.pairAnchor();
        if (!this.presentation) this.presentation = new AbortController();
        const signal = this.presentation.signal;
        const onSpeechVisible = (visible: boolean) => {
            if (signal.aborted || this.disposed || epoch !== this.epoch || this.state.speechOutside === visible) return;
            this.state.speechOutside = visible;
            this.emit();
        };
        for (const [index, actor] of ['pura', 'moko'].entries()) {
            if (epoch !== this.epoch || this.disposed || !this.state.enabled) return;
            const target = this.target(this.ids.get(actor));
            if (!target) {this.fail('guide-sprite'); return;}
            const costume = step.costumes?.[actor];
            if (costume && target.getCostumeIndexByName && target.setCostume) {
                const index = target.getCostumeIndexByName(costume);
                if (index >= 0 && target.currentCostume !== index) target.setCostume(index);
            }
            const practiceId = this.ids.get('lesson')!;
            const options: SpritePlaceOptions = {side: 'bottom', pair: {id: 'lesson:' + practiceId, origin: this.origin, onPoint: this.onPoint, index: index as 0 | 1,
                ...(actor === step.actor ? {onSpeechVisible} : {}),
                ...(step.point ? {cue: {point: step.point, practiceId}} : {})},
                message: actor === step.actor ? step.text : '', signal, showWhenHidden: true,
                onLost: reason => {if (!signal.aborted && this.state.enabled && !this.disposed) this.fail(reason.startsWith('sprite-') ? 'guide-sprite' : 'guide-target');}};
            const existing = this.leases.get(actor);
            if (existing) {
                const result = this.sprites.move(existing, anchor, options);
                if (result.status !== 'completed') {this.fail('guide-target'); return;}
            } else {
                const result = await this.sprites.place(target.id, anchor, options);
                if (epoch !== this.epoch || this.disposed || !this.state.enabled) {
                    if ('lease' in result) this.sprites.release(result.lease, 'lesson-superseded');
                    return;
                }
                if (!('lease' in result)) {this.fail('guide-target'); return;}
                this.leases.set(actor, result.lease);
            }
        }
    }
    section(index: number) {
        if (this.disposed || !Number.isInteger(index)) return;
        this.state.section = Math.max(0, Math.min(3, index)); this.state.action = 0; this.state.reveal++;
        this.changed();
    }
    action(delta: -1 | 1) {
        if (this.disposed) return;
        const next = this.state.action + delta;
        if (next < 0 && this.state.section > 0) {
            this.state.section--; this.state.action = this.lesson.sections[this.state.section]!.steps.length - 1;
        } else if (next >= this.lesson.sections[this.state.section]!.steps.length && this.state.section < 3) {
            this.state.section++; this.state.action = 0;
        } else this.state.action = Math.max(0, Math.min(this.lesson.sections[this.state.section]!.steps.length - 1, next));
        if (this.state.history.includes(this.current().id)) this.state.reveal++;
        this.changed();
    }
    private changed() {
        this.state.speechOutside = false;
        this.remember(); this.emit();
        if (this.state.status === 'on') {
            // A pending initial presentation must not leave a stale actor after navigation.
            const epoch = ++this.epoch;
            if (this.leases.size !== Object.keys(this.lesson.actors).length) this.release();
            void this.present(epoch).catch(() => {if (epoch === this.epoch) this.fail('guide-target');});
        }
    }
    dispose() {
        if (this.disposed) return;
        this.disposed = true; this.disable();
        for (const cleanup of this.cleanups.splice(0)) cleanup();
        this.listeners.clear();
    }
}

// SPDX-License-Identifier: MPL-2.0
import {tourLabels} from './tour-labels.ts';
import type {Guide} from './core.ts';
import {changedBlock, pointBounds, type PointWorkspace} from './point.ts';
import {editsProject, parseTour, TourScriptError, type TourMode, type TourPoint, type TourProblem, type TourSource, type TourStep} from './tour-script.ts';
import {createTourView} from './tour-view.ts';

interface TourTarget {id: string; isStage?: boolean; getName?(): string; blocks?: {getScripts?(): readonly unknown[]}}
export interface TourPorts {
    guide: Guide;
    locale?: string;
    workspace(): PointWorkspace | undefined;
    targets(): readonly TourTarget[];
    editing(): string | undefined;
    select(id: string): unknown;
}
export interface TourOptions {mode?: TourMode; from?: string;
    /** Name these hosts and wait for the reader to start, because the link did not come from this site. */
    outside?: TourSource;
    /** Offered when a movie ends, for example to try the same steps by hand. */
    onTry?: () => void}
/** Listeners such as a recorder follow `tw-plus-tour` events on the document. */
export type TourEvent = {type: 'start' | 'end' | 'stop' | 'error'} | {type: 'step'; index: number} | {type: 'mark'; name: string};
/** Before the start, `tw-plus-tour-ready` lets a listener hold the tour until its own preparation is done. */
export interface TourReady {wait(until: Promise<unknown>): void}
export type TourResult = 'ended' | 'stopped' | 'failed';
export interface TourHandle {finished: Promise<TourResult>; close(): void}

const lookFor = 8000;
class Missing extends Error {}
class Stopped extends Error {}

const problems: Record<TourProblem, [string, string]> = {
    command: ['知らない命令です', 'Unknown command'],
    target: ['場所の名前が正しくありません', 'The name of the place is not valid'],
    operation: ['この場所は、案内から操作できません', 'A tour cannot operate this control'],
    text: ['文字が足りません', 'Some text is missing'],
    seconds: ['秒数は、0より大きく60以下にしてください', 'Use more than 0 and at most 60 seconds'],
    mark: ['印の名前がないか、重なっています', 'The mark is missing or used twice'],
    edit: ['作品を変える命令は、公式の案内でだけ使えます', 'Only an official tour can change the project'],
    'too-long': ['台本が長すぎます', 'The script is too long'],
    empty: ['台本が空です', 'The script is empty']
};
export function tourErrorText(error: unknown, locale = 'en') {
    const ja = locale.startsWith('ja');
    if (error instanceof TourScriptError) {
        const detail = problems[error.problem][ja ? 0 : 1];
        if (ja) return `案内の台本を読めませんでした（${error.line ? error.line + '行目: ' : ''}${detail}）。`;
        return `The tour script could not be read (${error.line ? `line ${error.line}: ` : ''}${detail}).`;
    }
    return ja ? '案内を開けませんでした。リンクと通信状態を確認してください。' :
        'The tour could not be opened. Check the link and your connection.';
}

/** React keeps its own copy of an input's value, so set it the way a browser does. */
function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
    const view = input.ownerDocument.defaultView!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
    input.dispatchEvent(new view.Event('input', {bubbles: true}));
}
/** The only items of a block's menu a tour may use. The others cut, copy or change blocks. */
const jumps = ['メッセージの受信先へジャンプ', 'Jump to message receiver', 'メッセージの送信元へジャンプ', 'Jump to message sender',
    '関数の定義へジャンプ', 'Jump to function definition', '関数の呼び出し元へジャンプ', 'Jump to function caller'];
/** With several destinations the item opens a list instead, so there is no single place to go to. */
const jumpItem = (document: Document) => [...document.querySelectorAll<HTMLElement>('.blocklyContextMenu [role="menuitem"]:not([aria-haspopup])')]
    .find(item => jumps.includes(item.textContent?.trim() || '') && item.getClientRects().length);
/** Near the left edge, where a block has no field of its own. */
const grip = (rect: DOMRect) => new DOMRect(rect.left, rect.top, Math.min(16, rect.width), rect.height);
function rightClick(element: Element) {
    const view = element.ownerDocument.defaultView!;
    const rect = grip(element.getBoundingClientRect());
    const at = {bubbles: true, cancelable: true, composed: true, button: 2, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2};
    const Pointer = view.PointerEvent || view.MouseEvent;
    element.dispatchEvent(new Pointer('pointerdown', {...at, buttons: 2}));
    element.dispatchEvent(new view.MouseEvent('mousedown', {...at, buttons: 2}));
    element.dispatchEvent(new Pointer('pointerup', at));
    element.dispatchEvent(new view.MouseEvent('mouseup', at));
    element.dispatchEvent(new view.MouseEvent('contextmenu', at));
}
function press(element: HTMLElement) {
    const view = element.ownerDocument.defaultView!;
    const rect = element.getBoundingClientRect();
    const at = {bubbles: true, cancelable: true, composed: true, button: 0,
        clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2};
    const Pointer = view.PointerEvent || view.MouseEvent;
    element.dispatchEvent(new Pointer('pointerdown', at));
    element.dispatchEvent(new view.MouseEvent('mousedown', at));
    element.dispatchEvent(new Pointer('pointerup', at));
    element.dispatchEvent(new view.MouseEvent('mouseup', at));
    element.click();
}
/** An icon in a block captures the pointer, which a drawn press does not have. It also opens with Enter. */
function enter(element: HTMLElement) {
    // The focus also tells the editor beside which panel to open the document.
    element.focus({preventScroll: true});
    element.dispatchEvent(new (element.ownerDocument.defaultView!.KeyboardEvent)('keydown', {key: 'Enter', bubbles: true, cancelable: true}));
}
/** Where characters of a text area are on the screen. It has no such measure, so lay the text out again in a copy. */
function textRect(area: HTMLTextAreaElement, from: number, to: number) {
    const copy = area.ownerDocument.createElement('div'), mark = area.ownerDocument.createElement('span');
    const style = area.ownerDocument.defaultView!.getComputedStyle(area), box = area.getBoundingClientRect();
    for (const name of ['font', 'letterSpacing', 'padding', 'tabSize', 'wordBreak', 'direction'] as const) copy.style[name] = style[name];
    Object.assign(copy.style, {position: 'fixed', top: '0', left: '0', visibility: 'hidden', boxSizing: 'border-box',
        width: `${area.clientWidth}px`, whiteSpace: 'pre-wrap', overflowWrap: 'break-word'});
    mark.textContent = area.value.slice(from, to) || ' ';
    copy.append(area.value.slice(0, from), mark, area.value.slice(to));
    area.ownerDocument.body.append(copy);
    const at = mark.getBoundingClientRect(), top = at.top - copy.getBoundingClientRect().top;
    copy.remove();
    return {top, rect: new DOMRect(box.left + area.clientLeft + at.left, box.top + area.clientTop + top - area.scrollTop, at.width, at.height)};
}

/** Bring an element into view inside its own list. A layout that does not scroll would stay shifted, so put it back. */
function reveal(element: Element, block: ScrollLogicalPosition) {
    const view = element.ownerDocument.defaultView!, fixed: [Element, number, number][] = [];
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        const {overflowY} = view.getComputedStyle(parent);
        if (overflowY === 'hidden' || overflowY === 'clip') fixed.push([parent, parent.scrollTop, parent.scrollLeft]);
    }
    element.scrollIntoView?.({block, inline: 'nearest'});
    for (const [parent, top, left] of fixed) {parent.scrollTop = top; parent.scrollLeft = left;}
}
const shown = (element?: Element | null) => element?.getClientRects().length ? element as HTMLElement : undefined;
/** The last visible match. An open menu follows the one that opened it. */
const named = (document: Document, selector: string, ...names: string[]) => shown([...document.querySelectorAll(selector)]
    .filter(element => names.includes(element.textContent?.replace(/^✓/, '').trim() || '') && shown(element)).pop());
/** Drag with the primary button along `path`, which goes from 0 to 1. */
function dragger(element: Element, kind: 'mouse' | 'pointer') {
    const view = element.ownerDocument.defaultView!;
    const Kind = kind === 'pointer' ? view.PointerEvent : view.MouseEvent;
    return (type: 'down' | 'move' | 'up', x: number, y: number) => element.dispatchEvent(new Kind(kind + type, {bubbles: true, cancelable: true,
        composed: true, button: 0, buttons: type === 'up' ? 0 : 1, clientX: x, clientY: y, screenX: view.screenX + x, screenY: view.screenY + y,
        // The mouse always is pointer 1, so the minimap can capture it.
        ...(kind === 'pointer' && {pointerId: 1, isPrimary: true, pointerType: 'mouse'})}));
}

/** `movie` plays every line. `together` waits for the reader and lets them do the operations. */
export function playTour(script: string | readonly TourStep[], ports: TourPorts, options: TourOptions = {}): TourHandle {
    const steps = typeof script === 'string' ? parseTour(script) : script;
    const {mode = 'movie', from, outside} = options;
    if (from && !steps.some(step => step.op === 'mark' && step.name === from)) throw new TourScriptError('mark');
    if (outside && editsProject(steps)) throw new TourScriptError('edit');
    const {guide, locale = 'en'} = ports;
    const document = guide.document;
    const ja = locale.startsWith('ja');
    const abort = new AbortController();
    const {signal} = abort;
    const ui = createTourView(document, locale, () => abort.abort());
    const emit = (event: TourEvent) => document.dispatchEvent(new (document.defaultView!.CustomEvent)('tw-plus-tour', {detail: event}));
    const until = <T>(start: (done: (value: T) => void) => () => void) => new Promise<T>((resolve, reject) => {
        if (signal.aborted) {reject(new Stopped()); return;}
        let cleanup = () => {};
        const stop = () => {cleanup(); reject(new Stopped());};
        signal.addEventListener('abort', stop, {once: true});
        cleanup = start(value => {cleanup(); signal.removeEventListener('abort', stop); resolve(value);});
    });
    const sleep = (ms: number) => until<void>(done => {const timer = setTimeout(done, ms); return () => clearTimeout(timer);});
    const sprite = (name: string) => {
        const found = ports.targets().filter(target => target.isStage ? ['ステージ', 'Stage', '_stage_'].includes(name) : target.getName?.() === name);
        return found.length === 1 ? found[0] : undefined;
    };
    /** An SVG, so the registry of controls cannot hold it. */
    const overview = () => shown(ports.workspace()?.getInjectionDiv?.().querySelector('svg.tw-workspace-overview')) as unknown as SVGSVGElement | undefined;
    // The minimap appears while the pointer is over the code. In a tour that pointer may be the drawn one.
    let kept: SVGSVGElement | undefined;
    const keepMinimap = (keep: boolean) => {
        const next = keep ? overview() : undefined;
        if (kept && kept !== next) kept.style.visibility = '';
        kept = next;
        if (kept) kept.style.visibility = 'visible';
    };
    let copied: () => DOMRect | undefined = () => undefined;
    const rect = (point: TourPoint) => {
        if (point === 'tour.copied') return copied();
        if (point === 'code.minimap') return overview()?.getBoundingClientRect();
        if (typeof point === 'string') return pointBounds(guide, {point, practiceId: ''}, ports.workspace());
        const target = sprite(point.sprite);
        return target && (pointBounds(guide, {point: {block: point.block}, practiceId: target.id}, ports.workspace(), ports.editing()) ||
            node(target.id, point.block)?.getBoundingClientRect());
    };
    const stage = () => rect('editor.stage');
    /** In the Git panel the pair has room beside the version it is talking about. */
    const versions = (point: string) => (changedBlock(document, point) || control(point))
        ?.closest('.twgit-element-view .twgit-block-diff-side')?.getBoundingClientRect();
    /** The same script or function in the graph of calls, which hides the code. */
    const node = (target: string, block: string) => {
        const keys = [block, `script:${JSON.stringify([target, block])}`];
        const graph = [...document.querySelectorAll<HTMLElement>('.tw-sprite-functions__node')].filter(element =>
            keys.includes(element.dataset.scriptKey || element.dataset.functionKey || ''));
        return shown(graph[0]);
    };
    const control = (id: string) => {
        const found = guide.resolveTarget(id);
        return 'element' in found ? found.element : undefined;
    };
    /** Panels and results appear a moment after the step that opens them. */
    const find = async (point: TourPoint) => {
        let centred = false;
        for (const end = Date.now() + lookFor; ;) {
            // A comparison scrolls inside its dialog, where a hidden block still has a place on the screen.
            // Bring its side to the top, clear of the pair. Blockly pans the blocks in it by itself.
            if (typeof point === 'string' && point.startsWith('diff.')) {
                const side = (changedBlock(document, point) || control(point))?.closest('.twgit-block-diff-side');
                if (side) reveal(side, 'start');
            }
            const found = rect(point);
            if (found) {
                ui.look(found);
                return rect(point) || found;
            }
            if (Date.now() >= end) throw new Missing();
            // Blockly pans its own surface; scrolling the page to a block would shift it.
            const block = typeof point === 'object' && sprite(point.sprite)?.id === ports.editing() && ports.workspace()?.getBlockById?.(point.block);
            if (block && !centred) {
                centred = true;
                ports.workspace()?.centerOnBlock?.(point.block);
            } else if (block) {
                // The editor is wider than a narrow window, so the middle of its code can be beyond the edge of the page.
                const svg = block.getSvgRoot?.();
                if (svg) ui.look((svg.querySelector(':scope > path.blocklyPath') || svg).getBoundingClientRect());
            } else if (typeof point === 'string' && point !== 'code.workspace') control(point)?.scrollIntoView?.({block: 'nearest', inline: 'nearest'});
            await sleep(60);
        }
    };
    const click = (label: string) => until<void>(done => {
        ui.buttons([{label, primary: true, run: () => done()}]);
        return () => ui.buttons();
    });

    let skipping = Boolean(from);
    let ended = false;
    const say = async (step: Extract<TourStep, {op: 'say'}>, next?: TourStep) => {
        if (step.point) await find(step.point);
        const {point} = step;
        ui.point(point ? () => rect(point) : undefined, point === 'editor.greenFlag' ? stage :
            typeof point === 'string' && point.startsWith('diff.') ? () => versions(point) : undefined);
        ui.speaker(step.actor, step.text);
        const characters = Array.from(step.text);
        for (let count = ui.still() ? characters.length : 1; count <= characters.length; count++) {
            ui.reveal(step.text, characters.slice(0, count).join('').length);
            await sleep(42);
        }
        // An operation keeps the last line on screen, so there is nothing to confirm before it.
        if (mode === 'movie') await sleep(900 + characters.length * 35);
        else if (next && !['click', 'type', 'jump', 'node', 'map', 'show', 'split', 'copy', 'check', 'document', 'edit', 'history', 'changes'].includes(next.op)) await click(ja ? '次へ' : 'Next');
    };
    const operate = async (step: Extract<TourStep, {op: 'type' | 'click'}>) => {
        let place = await find(step.target);
        ui.point(() => rect(step.target), step.target === 'editor.greenFlag' ? stage : undefined);
        // Running a project is always the reader's decision, whoever wrote the script.
        if ((mode === 'together' && !skipping) || step.target === 'editor.greenFlag') {
            ui.task(step.op === 'type' ? (ja ? `「${step.text}」と入力してみよう` : `Type “${step.text}”`) : (ja ? 'ここをクリックしてみよう' : 'Click here'));
            await until<void>(done => {
                const type = step.op === 'type' ? 'input' : 'click';
                const check = (event: Event) => {
                    // A redrawn list replaces its elements, so look the control up again each time.
                    const element = control(step.target);
                    if (!event.isTrusted || !element || !event.composedPath().includes(element)) return;
                    if (step.op === 'type' && (element as HTMLInputElement).value.trim() !== step.text) return;
                    done();
                };
                document.addEventListener(type, check, true);
                return () => document.removeEventListener(type, check, true);
            });
            ui.task();
            // Leave the performance in view.
            if (step.target === 'editor.greenFlag') {ui.point(undefined, stage); ui.hush();}
            // The unpinned drawer stays open while it has the focus, which the press gave to its pin.
            if (step.target === 'sprite.pin') (document.activeElement as HTMLElement | null)?.blur?.();
            return;
        }
        if (!skipping) {
            ui.cursor('up', place);
            await sleep(ui.still() ? 200 : 650);
            place = await find(step.target);
            ui.cursor('down', place);
            await sleep(130);
            ui.cursor('up', place);
        }
        const element = control(step.target);
        if (!element) throw new Missing();
        if (step.op === 'click') press(element);
        else {
            if (!(element instanceof document.defaultView!.HTMLInputElement)) throw new Missing();
            element.focus({preventScroll: true});
            const characters = Array.from(step.text);
            for (let count = skipping ? characters.length : 1; count <= characters.length; count++) {
                setValue(element, characters.slice(0, count).join(''));
                if (!skipping) await sleep(160);
            }
        }
        ui.cursor('hidden');
    };
    /** In a movie, show the cursor pressing the sprite in the list that is on the screen. */
    const choose = async (target: TourTarget) => {
        const item = () => {
            const found = shown([...document.querySelectorAll('[class*="sprite-selector_items-wrapper"] [class*="sprite-selector-item_sprite-name"]')]
                .find(element => !target.isStage && element.textContent === target.getName?.()));
            return (found?.closest('[class*="sprite-selector-item_sprite-selector-item"]') || found)?.getBoundingClientRect();
        };
        const place = item();
        if (!place || skipping || mode === 'together' || target.id === ports.editing()) return;
        ui.point(item);
        ui.cursor('up', place);
        await sleep(ui.still() ? 200 : 700);
        ui.cursor('down', item() || place);
        await sleep(130);
        ui.cursor('hidden');
        ui.point();
    };
    const wait = async <T>(look: () => T | undefined) => {
        for (const end = Date.now() + lookFor; ;) {
            const found = look();
            if (found) return found;
            if (Date.now() >= end) throw new Missing();
            await sleep(60);
        }
    };
    /** Press each in turn, such as a menu and its item. */
    const presses = async (stages: readonly (() => HTMLElement | undefined)[], opened?: () => unknown) => {
        const see = (element: HTMLElement) => {
            reveal(element, 'nearest');
            ui.look(element.getBoundingClientRect());
        };
        see(await wait(stages[0]!));
        const last = stages.length - 1;
        if (mode === 'together' && !skipping) {
            // Closing a menu halfway brings the hint back to what opens it.
            ui.point(() => [...stages].reverse().reduce<HTMLElement | undefined>((found, stage) => found || stage(), undefined)?.getBoundingClientRect());
            ui.task(ja ? 'ここをクリックしてみよう' : 'Click here');
            await until<void>(done => {
                // An icon in a block opens its document before the click, which then lands elsewhere.
                if (opened) {
                    const timer = setInterval(() => {if (opened()) done();}, 60);
                    return () => clearInterval(timer);
                }
                const check = (event: Event) => {
                    const element = stages[last]!();
                    if (event.isTrusted && element && event.composedPath().includes(element)) done();
                };
                document.addEventListener('click', check, true);
                return () => document.removeEventListener('click', check, true);
            });
            ui.point(); ui.task();
            return;
        }
        for (const [index, stage] of stages.entries()) {
            let element = await wait(stage);
            if (index) see(element);
            if (!skipping) {
                ui.point(() => stage()?.getBoundingClientRect());
                ui.cursor('up', element.getBoundingClientRect());
                await sleep(ui.still() ? 200 : 700);
                element = await wait(stage);
                ui.cursor('down', element.getBoundingClientRect());
                await sleep(130);
                ui.cursor('up', element.getBoundingClientRect());
            }
            if (index === last) {ui.point(); ui.hush();}
            (element.matches('[data-twpe-yaml-hat-icon]') ? enter : press)(element);
        }
        ui.cursor('hidden');
    };
    const travel = async (from: [number, number], to: [number, number], ms: number, move: (x: number, y: number) => void) => {
        const start = Date.now();
        for (let at = 0; at < 1;) {
            await until<void>(done => {
                const view = document.defaultView!, frame = view.requestAnimationFrame(() => done());
                // A hidden page draws no frames.
                const timer = setTimeout(done, 100);
                return () => {view.cancelAnimationFrame(frame); clearTimeout(timer);};
            });
            at = Math.min(1, (Date.now() - start) / ms);
            const eased = at < .5 ? 2 * at * at : 1 - (2 - 2 * at) ** 2 / 2;
            const x = from[0] + (to[0] - from[0]) * eased, y = from[1] + (to[1] - from[1]) * eased;
            ui.cursor('drag', new DOMRect(x, y));
            move(x, y);
        }
    };
    const centre = (box: DOMRect): [number, number] => [box.left + box.width / 2, box.top + box.height / 2];
    /** Drag the frame of the minimap until the block is in view. */
    const map = async (step: Extract<TourStep, {op: 'map'}>) => {
        /** Where the block is in the minimap. */
        const spot = () => {
            const svg = overview(), block = ports.workspace()?.getBlockById?.(step.block), matrix = svg?.getScreenCTM?.();
            const at = block?.getRelativeToSurfaceXY?.(), size = block?.getHeightWidth?.();
            if (!matrix || !at) return;
            const {x, y} = new DOMPoint(at.x + (size?.width || 0) / 2, at.y + (size?.height || 0) / 2).matrixTransform(matrix);
            return new DOMRect(x - 8, y - 8, 16, 16);
        };
        if (sprite(step.sprite)?.id !== ports.editing()) throw new Missing();
        const place = await wait(spot);
        ui.look(place);
        if (mode === 'together' && !skipping) {
            ui.point(spot);
            ui.task(ja ? 'ミニマップのここをクリックしてみよう' : 'Click here in the minimap');
            await until<void>(done => {
                const svg = overview();
                let used = false;
                const use = (event: Event) => {if (event.isTrusted && svg && event.composedPath().includes(svg)) used = true;};
                document.addEventListener('pointerup', use, true);
                const timer = setInterval(() => {if (used && rect(step)) done();}, 60);
                return () => {clearInterval(timer); document.removeEventListener('pointerup', use, true);};
            });
            ui.point(); ui.task();
            return;
        }
        const frame = await wait(() => shown(overview()?.querySelector('.tw-workspace-overview-viewport')));
        const from = centre(frame.getBoundingClientRect()), to = centre(place);
        if (!skipping) {
            ui.point(() => overview()?.getBoundingClientRect());
            ui.cursor('up', new DOMRect(...from));
            await sleep(ui.still() ? 200 : 700);
        }
        const send = dragger(frame, 'pointer');
        ui.hush();
        send('down', ...from);
        try {await travel(from, to, skipping || ui.still() ? 1 : 1200, (x, y) => send('move', x, y));} finally {send('up', ...to);}
        ui.point(); ui.cursor('hidden');
    };
    /** Drag a script to the code of another sprite on the other side of a split. */
    const copy = async (step: Extract<TourStep, {op: 'copy'}>) => {
        const target = await wait(() => sprite(step.to));
        const count = () => target.blocks?.getScripts?.().length ?? 0;
        const before = count(), place = await find(step);
        const pane = await wait(() => {
            const own = ports.workspace()?.getInjectionDiv?.();
            const others = [...document.querySelectorAll<HTMLElement>('.injectionDiv')].filter(element => element !== own && shown(element));
            return others.length === 1 ? others[0] : undefined;
        });
        const scripts = () => [...pane.querySelectorAll<SVGElement>('.blocklyBlockCanvas > g[data-id]')];
        const old = new Set(scripts().map(script => script.dataset.id));
        const arrive = async () => {
            const added = await wait(() => scripts().find(script => !old.has(script.dataset.id)));
            const {id} = added.dataset;
            // Blockly draws the script again when its pane is used.
            copied = () => scripts().find(script => script.dataset.id === id)?.getBoundingClientRect();
        };
        /** Below what is already there, if there is room. */
        const drop = () => {
            const area = pane.getBoundingClientRect();
            const bottom = Math.max(area.top, ...[...pane.querySelectorAll('.blocklyBlockCanvas path.blocklyPath')].map(path => path.getBoundingClientRect())
                .filter(box => box.width && box.right > area.left && box.top < area.bottom).map(box => box.bottom));
            return new DOMRect(area.left + area.width * .12, Math.min(bottom + 36, area.top + area.height * .5), 0, 0);
        };
        if (mode === 'together' && !skipping) {
            ui.point(() => rect(step));
            ui.task(ja ? 'これを、となりの画面へドラッグしてみよう' : 'Drag this to the code next to it');
            await until<void>(done => {
                const timer = setInterval(() => {if (count() > before) done();}, 60);
                return () => clearInterval(timer);
            });
            ui.point(); ui.task();
            await arrive();
            return;
        }
        if (!skipping) {
            ui.point(() => rect(step));
            ui.cursor('up', grip(place));
            await sleep(ui.still() ? 200 : 700);
        }
        const svg = ports.workspace()?.getBlockById?.(step.block)?.getSvgRoot?.();
        const path = svg?.querySelector(':scope > path.blocklyPath') || svg;
        if (!path) throw new Missing();
        const from = centre(grip(path.getBoundingClientRect())), to = centre(drop());
        const send = dragger(path, 'mouse');
        ui.point(); ui.hush();
        send('down', ...from);
        try {await travel(from, to, skipping || ui.still() ? 1 : 1400, (x, y) => send('move', x, y));} finally {send('up', ...to);}
        ui.cursor('hidden');
        await wait(() => count() > before || undefined);
        await arrive();
    };
    const checkbox = (step: Extract<TourStep, {op: 'check'}>) => {
        const labels = tourLabels.columns[step.column].map(label => label.replace('%1', () => step.name));
        return shown([...document.querySelectorAll('.tw-sprite-variables__monitor input:enabled')]
            .find(input => labels.includes(input.getAttribute('aria-label') || '') && shown(input)));
    };
    /** The icon at the head of a block that holds a document. */
    const icon = (block: string) => shown(ports.workspace()?.getBlockById?.(block)?.getSvgRoot?.()?.querySelector('[data-twpe-yaml-hat-icon]'));
    /** A version in the history. Its subject follows a mark and the names of its branches. */
    const version = (subject: string) => {
        const found = [...document.querySelectorAll<HTMLElement>('.twgit-history-view .twgit-graph-commit')]
            .filter(row => row.querySelector('.twgit-graph-subject')?.lastChild?.textContent?.trim() === subject);
        return found.length === 1 ? shown(found[0]) : undefined;
    };
    /** The changed code of a sprite, in the changes of the chosen version. */
    const changes = (name: string) => shown([...document.querySelectorAll('.twgit-element-list section')]
        .find(section => {
            const owner = section.querySelector('.twgit-element-target > span:last-of-type')?.textContent;
            return owner === name || ['ステージ', 'Stage'].includes(name) && ['ステージ', 'Stage'].includes(owner || '');
        })?.querySelector('button[data-git-element="code"]:enabled'));
    /** Replace a text in the open document and save it. Saving checks the document, then closes its tab. */
    const edit = async (step: Extract<TourStep, {op: 'edit'}>) => {
        const area = () => control('document.text') as HTMLTextAreaElement | undefined;
        const save = () => shown(area()?.closest('[data-twpe-document-pane]')?.querySelector('button.twpe-yaml-save:enabled'));
        // It is read only until its text has been read.
        const text = await wait(() => {const found = area(); return found && !found.readOnly && found.value ? found : undefined;});
        const original = text.value, start = original.indexOf(step.before);
        if (start < 0 || original.includes(step.before, start + 1)) throw new Missing();
        let end = start + step.before.length;
        const place = () => {const now = area(); return now && textRect(now, start, Math.min(end, now.value.length)).rect;};
        text.scrollTop = Math.max(0, textRect(text, start, end).top - text.clientHeight / 2);
        ui.look(text.getBoundingClientRect());
        // The pair stays off the text and the button that saves it.
        const pane = () => area()?.closest('[data-twpe-document-pane]')?.getBoundingClientRect();
        ui.point(place, pane);
        if (mode === 'together' && !skipping) {
            const changed = () => {const now = area(); return !!now && now.value !== original;};
            await until<void>(done => {
                let pressed = false, hint = '';
                const show = () => {
                    // A document that does not pass the check stays open, so only its closing means it was saved.
                    if (pressed && !area()) {done(); return;}
                    const next = changed() ? 'save' : 'edit';
                    if (next === hint) return;
                    hint = next;
                    ui.point(next === 'save' ? () => save()?.getBoundingClientRect() : place, pane);
                    ui.task(next === 'save' ? (ja ? '書き換えたら、ここをクリックしてみよう' : 'Click here when it is ready') :
                        ja ? `「${step.before}」を「${step.after}」に書き換えてみよう` : `Change “${step.before}” to “${step.after}”`);
                };
                const check = (event: Event) => {
                    const button = save();
                    if (event.isTrusted && button && event.composedPath().includes(button)) pressed = changed();
                };
                show();
                const timer = setInterval(show, 60);
                document.addEventListener('click', check, true);
                return () => {clearInterval(timer); document.removeEventListener('click', check, true);};
            });
            ui.point(); ui.task();
            return;
        }
        if (!skipping) {
            ui.cursor('up', place()!);
            await sleep(ui.still() ? 200 : 700);
            ui.cursor('down', place()!);
            text.focus({preventScroll: true});
            text.setSelectionRange(start, end);
            await sleep(ui.still() ? 130 : 600);
            ui.cursor('hidden');
        }
        const characters = Array.from(step.after);
        for (let count = skipping ? characters.length : 1; count <= characters.length; count++) {
            const written = characters.slice(0, count).join(''), {scrollTop} = text;
            setValue(text, original.slice(0, start) + written + original.slice(start + step.before.length));
            end = start + written.length;
            text.setSelectionRange(end, end);
            text.scrollTop = scrollTop;
            if (!skipping) await sleep(160);
        }
        if (!skipping) await sleep(600);
        await presses([save]);
        await wait(() => !area() || undefined);
    };
    /** Right-click a block and follow its message or function. */
    const jump = async (step: Extract<TourStep, {op: 'jump'}>) => {
        const place = await find(step);
        if (mode === 'together' && !skipping) {
            const touch = document.defaultView!.matchMedia?.('(pointer: coarse)').matches;
            const open = ja ? (touch ? 'ここを長押ししてみよう' : 'ここを右クリックしてみよう') : touch ? 'Press and hold here' : 'Right-click here';
            // The menu closes for any choice, so only a press on the item counts. Otherwise point to the block again.
            await until<void>(done => {
                let shown: boolean | undefined;
                const show = () => {
                    const item = !!jumpItem(document);
                    if (item === shown) return;
                    shown = item;
                    ui.point(item ? () => jumpItem(document)?.getBoundingClientRect() : () => rect(step));
                    ui.task(!item ? open : ja ? 'ここをクリックしてみよう' : 'Click here');
                };
                const check = (event: Event) => {
                    const item = jumpItem(document);
                    if (!event.isTrusted || !item) return;
                    if (event.type === 'keydown' ? (event as KeyboardEvent).key === 'Enter' && item.matches('.goog-menuitem-highlight') :
                        !(event as MouseEvent).button && event.composedPath().includes(item)) done();
                };
                show();
                const timer = setInterval(show, 60), types = ['mouseup', 'pointerup', 'keydown'];
                for (const type of types) document.addEventListener(type, check, true);
                return () => {
                    clearInterval(timer);
                    for (const type of types) document.removeEventListener(type, check, true);
                };
            });
            ui.point(); ui.task(); ui.hush();
            return;
        }
        if (!skipping) {
            ui.point(() => rect(step));
            ui.cursor('up', grip(place));
            await sleep(ui.still() ? 200 : 650);
            ui.cursor('down', grip(await find(step)));
            await sleep(130);
        }
        const svg = ports.workspace()?.getBlockById?.(step.block)?.getSvgRoot?.();
        if (!svg) throw new Missing();
        rightClick(svg.querySelector(':scope > path.blocklyPath') || svg);
        const item = await wait(() => jumpItem(document));
        if (!skipping) {
            ui.point(() => jumpItem(document)?.getBoundingClientRect());
            ui.cursor('up', item.getBoundingClientRect());
            await sleep(ui.still() ? 300 : 1100);
            ui.cursor('down', item.getBoundingClientRect());
            await sleep(130);
        }
        ui.point(); ui.cursor('hidden'); ui.hush();
        press(item);
    };
    const ready = async () => {
        const waits: Promise<unknown>[] = [];
        const detail: TourReady = {wait: promise => {waits.push(promise);}};
        document.dispatchEvent(new (document.defaultView!.CustomEvent)('tw-plus-tour-ready', {detail}));
        // A failed preparation must not keep the reader from the tour.
        if (waits.length) await until<void>(done => {void Promise.allSettled(waits).then(() => done()); return () => {};});
    };
    const run = async (): Promise<TourResult> => {
        await ready();
        if (outside) {
            const script = outside.script || (ja ? 'リンクに直接書かれたもの' : 'written in the link'), project = outside.project || (ja ? '指定なし' : 'not named');
            ui.warn(ja ? '公式ではない案内です' : 'This is not an official tour', ja ? [
                `台本: ${script}`, `作品: ${project}`,
                'プラとモコのセリフも、リンクを作った人が書いたものです。機能拡張の許可やファイルの保存をすすめられても、作った人を信頼できないときは従わないでください。'
            ] : [`Script: ${script}`, `Project: ${project}`,
                'Whoever made the link also wrote what Pura and Moko say. Do not allow an extension or save a file because they ask you to, unless you trust that person.']);
            await click(ja ? '案内を始める' : 'Start the tour');
            ui.warn(ja ? '公式ではない案内' : 'Not an official tour');
        }
        emit({type: 'start'});
        for (const [index, step] of steps.entries()) {
            if (step.op === 'mark') {
                if (step.name === from) skipping = false;
                emit({type: 'mark', name: step.name});
                continue;
            }
            // Before the starting mark only the operations matter: they rebuild the state of the editor.
            if (skipping && (step.op === 'say' || step.op === 'wait')) continue;
            emit({type: 'step', index});
            keepMinimap(step.op === 'map' || (step.op === 'say' && step.point === 'code.minimap'));
            if (step.op === 'say') await say(step, steps.slice(index + 1).find(item => item.op !== 'mark'));
            else if (step.op === 'wait') await sleep(step.seconds * 1000);
            else if (step.op === 'open') {
                const target = sprite(step.sprite);
                if (!target) throw new Missing();
                await choose(target);
                await ports.select(target.id);
                await sleep(skipping ? 100 : 400);
            } else if (step.op === 'jump') {
                await jump(step);
                // The view flies along the arrow to the destination.
                await sleep(skipping ? 100 : 1100);
            } else if (step.op === 'map' || step.op === 'copy') {
                await (step.op === 'map' ? map(step) : copy(step));
                await sleep(skipping ? 100 : 700);
            } else if (step.op === 'node' || step.op === 'show' || step.op === 'split' || step.op === 'check' || step.op === 'document') {
                await presses(step.op === 'node' ? [() => {const target = sprite(step.sprite); return target && node(target.id, step.block);}] :
                    step.op === 'check' ? [() => checkbox(step)] :
                    step.op === 'document' ? [() => sprite(step.sprite)?.id === ports.editing() ? icon(step.block) : undefined] :
                    step.op === 'split' ? [() => control('panel.layout'), () => named(document, '[role=menuitem]', ...tourLabels.sides[step.side])] :
                    [() => control('editor.panelMenu'), () => named(document, '.tw-project-file-menu__submenu-trigger', ...tourLabels.views[step.view]),
                        () => named(document, '.tw-project-file-menu__submenu-items:not([hidden]) [role=menuitemradio]', ...tourLabels.places[step.place])],
                    step.op === 'document' ? () => control('document.text') : undefined);
                // A panel opens, or a pane divides, a moment later.
                await sleep(skipping ? 300 : 1000);
            } else if (step.op === 'history') {
                const {version: subject} = step;
                const stages = [...(shown(control('git.history')) ? [] : [() => control('drawer.gitHistory')]), ...(subject ? [() => version(subject)] : [])];
                if (stages.length) await presses(stages);
                if (!subject) await find('git.history');
                await sleep(skipping ? 300 : 1000);
            } else if (step.op === 'changes') {
                await presses([() => changes(step.sprite)]);
                await sleep(skipping ? 300 : 1000);
            } else if (step.op === 'edit') {
                await edit(step);
                await sleep(skipping ? 300 : 1000);
            } else {
                await operate(step);
                await sleep(skipping ? 100 : 450);
            }
        }
        ended = true;
        emit({type: 'end'});
        if (mode === 'movie' && options.onTry) await click(ja ? '自分でやってみる' : 'Try it yourself').then(options.onTry);
        else await until<void>(() => () => {});
        return 'ended';
    };
    const finished = run().catch(async (error): Promise<TourResult> => {
        if (error instanceof Stopped) {
            if (!ended) emit({type: 'stop'});
            return ended ? 'ended' : 'stopped';
        }
        emit({type: 'error'});
        ui.point(); ui.task(); ui.cursor('hidden');
        const text = ja ? '案内する場所が見つからないので、ここで終わるね。' : 'I cannot find the next place, so the tour ends here.';
        ui.speaker('pura', text); ui.reveal(text, text.length);
        if (!(error instanceof Missing)) console.error(error);
        await until<void>(() => () => {}).catch(() => {});
        return 'failed';
    }).finally(() => {keepMinimap(false); ui.dispose();});
    return {finished, close: () => abort.abort()};
}

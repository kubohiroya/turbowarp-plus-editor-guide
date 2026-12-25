// SPDX-License-Identifier: MPL-2.0
import type {Guide} from './core.ts';
import {changedBlock, pointBounds, type PointWorkspace} from './point.ts';
import {parseTour, TourScriptError, type TourMode, type TourPoint, type TourProblem, type TourSource, type TourStep} from './tour-script.ts';
import {createTourView} from './tour-view.ts';

interface TourTarget {id: string; isStage?: boolean; getName?(): string}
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
function setValue(input: HTMLInputElement, value: string) {
    const view = input.ownerDocument.defaultView!;
    Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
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

/** `movie` plays every line. `together` waits for the reader and lets them do the operations. */
export function playTour(script: string | readonly TourStep[], ports: TourPorts, options: TourOptions = {}): TourHandle {
    const steps = typeof script === 'string' ? parseTour(script) : script;
    const {mode = 'movie', from, outside} = options;
    if (from && !steps.some(step => step.op === 'mark' && step.name === from)) throw new TourScriptError('mark');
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
    const rect = (point: TourPoint) => {
        if (typeof point === 'string') return pointBounds(guide, {point, practiceId: ''}, ports.workspace());
        const target = sprite(point.sprite);
        return target && pointBounds(guide, {point: {block: point.block}, practiceId: target.id}, ports.workspace(), ports.editing());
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
                side?.scrollIntoView?.({block: 'start', inline: 'nearest'});
            }
            const found = rect(point);
            if (found) {
                ui.look(found);
                return rect(point) || found;
            }
            if (Date.now() >= end) throw new Missing();
            // Blockly pans its own surface; scrolling the page to a block would shift it.
            if (typeof point === 'object' && !centred && sprite(point.sprite)?.id === ports.editing() && ports.workspace()?.getBlockById?.(point.block)) {
                centred = true;
                ports.workspace()?.centerOnBlock?.(point.block);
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
        ui.point(point ? () => rect(point) : undefined);
        ui.speaker(step.actor, step.text);
        const characters = Array.from(step.text);
        for (let count = ui.still() ? characters.length : 1; count <= characters.length; count++) {
            ui.reveal(step.text, characters.slice(0, count).join('').length);
            await sleep(42);
        }
        // An operation keeps the last line on screen, so there is nothing to confirm before it.
        if (mode === 'movie') await sleep(900 + characters.length * 35);
        else if (next && !['click', 'type', 'jump'].includes(next.op)) await click(ja ? '次へ' : 'Next');
    };
    const operate = async (step: Extract<TourStep, {op: 'type' | 'click'}>) => {
        let place = await find(step.target);
        ui.point(() => rect(step.target));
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
    /** Right-click a block and follow its message or function. */
    const jump = async (step: Extract<TourStep, {op: 'jump'}>) => {
        const wait = async <T>(look: () => T | undefined) => {
            for (const end = Date.now() + lookFor; ;) {
                const found = look();
                if (found) return found;
                if (Date.now() >= end) throw new Missing();
                await sleep(60);
            }
        };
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
            if (step.op === 'say') await say(step, steps.slice(index + 1).find(item => item.op !== 'mark'));
            else if (step.op === 'wait') await sleep(step.seconds * 1000);
            else if (step.op === 'open') {
                const target = sprite(step.sprite);
                if (!target) throw new Missing();
                await ports.select(target.id);
                await sleep(skipping ? 100 : 400);
            } else if (step.op === 'jump') {
                await jump(step);
                // The view flies along the arrow to the destination.
                await sleep(skipping ? 100 : 1100);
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
    }).finally(() => ui.dispose());
    return {finished, close: () => abort.abort()};
}

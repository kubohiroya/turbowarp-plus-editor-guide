// SPDX-License-Identifier: MPL-2.0
import type {GuideTarget} from './core.js';
import type {PointWorkspace} from './point.js';

type Point = {x: number; y: number};
// The lesson supplies block IDs, never selectors, code or arbitrary DOM event names.
const arities = new Map<string, number>([
    ['escape', -1], ['copy', -3], ['jumpAcross', 2], ['unpinAll', -2],
    ['detach', -4], ['rejoin', -4], ['moveFrom', 3], ['deleteUnlocked', 2], ['restoreUnlocked', 2],
    ['cut', 1], ['restoreCut', 1], ['copyLocked', 1],
    ['lock', 1], ['unlock', 1], ['deleteBlocked', -2],
    ['arrowsOn', 1], ['arrowsOff', 1], ['copyBelow', -2], ['copyWhole', -3], ['delete', -2],
    ['clear', 0], ['cancel', 0], ['hover', 1], ['pin', 1], ['unpin', 1],
    ['jump', 2], ['back', 2], ['toggle', -1], ['marquee', -1], ['exclude', -1],
    ['move', -2], ['add', -2], ['addAll', -2], ['neighbors', -2], ['start', -2],
    ['pause', -2], ['resume', -2], ['apply', -2], ['restore', -2]
]);

export function layoutRequest(event: string) {
    const [action, ...ids] = event.split('.');
    const count = arities.get(action);
    if (count === undefined || (count < 0 ? ids.length < -count : ids.length !== count) ||
        ids.some((id, i) => action === 'copy' && i === 0 ?
            !/^[\p{L}\p{N}-]+$/u.test(id) : !/^[a-zA-Z0-9-]+$/.test(id))) return;
    if ((action === 'arrowsOn' || action === 'arrowsOff') && !['function', 'message', 'reference'].includes(ids[0])) return;
    // Whole copies name the clicked block first. The remaining IDs are the ordered main stack.
    if (action === 'copyBelow' || action === 'copyWhole') {
        const stack = action === 'copyWhole' ? ids.slice(1) : ids;
        if (!stack.includes(ids[0]) || new Set(stack).size !== stack.length) return;
        return {action, ids, matches(detail: {action: string; ids: string[]}) {
            return detail?.action === action && Array.isArray(detail.ids) && ids.length === detail.ids.length &&
                ids.every((id, i) => id === detail.ids[i]);
        }};
    }
    const ordered = action === 'jump' || action === 'jumpAcross' || action === 'back' ? 2 :
        action === 'copy' || action === 'add' || action === 'addAll' || action === 'move' ? 1 : 0;
    const members = ids.slice(ordered);
    if (new Set(members).size !== members.length) return;
    return {action, ids, matches(detail: {action: string; ids: string[]}) {
        return detail?.action === action && Array.isArray(detail.ids) && ids.length === detail.ids.length &&
            ids.slice(0, ordered).every((id, i) => id === detail.ids[i]) &&
            members.every(id => detail.ids.slice(ordered).includes(id));
    }};
}

function positions(workspace: PointWorkspace, ids: string[]) {
    return ids.map(id => {
        const block = workspace.getBlockById?.(id);
        const p = block?.getRelativeToSurfaceXY?.();
        return !block?.getParent?.() && p ? {x: p.x, y: p.y} : null;
    });
}

function restored(workspace: PointWorkspace, ids: string[], before: (Point | null)[]) {
    const now = positions(workspace, ids);
    return before.every((p, i) => p && now[i] && Math.hypot(p.x - now[i].x, p.y - now[i].y) < 1);
}

// Keep IDs because undo creates new block objects. Check both sides of each connection.
type Chain = {id: string; above?: string; below: string};
function chain(workspace: PointWorkspace, id: string): Chain | undefined {
    const block = workspace.getBlockById?.(id);
    const above = block?.getParent?.();
    const below = block?.getNextBlock?.();
    if (!block || !below?.id || below.getParent?.() !== block ||
        (above && (!above.id || above.getNextBlock?.() !== block))) return;
    return {id, above: above?.id, below: below.id};
}

function connected(workspace: PointWorkspace, saved: Chain, cut: boolean) {
    if (!cut) {
        const now = chain(workspace, saved.id);
        return now?.below === saved.below && now.above === saved.above;
    }
    if (workspace.getBlockById?.(saved.id)) return false;
    const below = workspace.getBlockById?.(saved.below);
    if (!below) return false;
    if (!saved.above) return below.getParent?.() === null;
    const above = workspace.getBlockById?.(saved.above);
    return above?.getNextBlock?.() === below && below.getParent?.() === above;
}

// A detached suffix is still one chain, headed by the block that the learner dragged.
function intact(workspace: PointWorkspace, ids: string[]) {
    const blocks = ids.map(id => workspace.getBlockById?.(id));
    return blocks.every((block, i) => block && block.getParent?.() === (blocks[i - 1] ?? null) &&
        block.getNextBlock?.() === (blocks[i + 1] ?? null));
}

function pressed(event: MouseEvent, id: string) {
    return (event.target as Element | null)?.closest?.('[data-id]')?.getAttribute('data-id') === id;
}

function mixedLock(workspace: PointWorkspace, ids: string[], deleted: boolean) {
    const other = workspace.getBlockById?.(ids[1]);
    return workspace.getBlockById?.(ids[0])?.isDeletable?.() === false &&
        (deleted ? !other : other?.isDeletable?.() === true);
}

// A re-created guide can bind to the same pane while a previous operation is still in flight.
let generation = 0;

/** Bind the wait to its original pane, including when a jump switches active tabs. */
export function layoutTarget(current: () => PointWorkspace | undefined, editing: () => string | undefined): GuideTarget {
    let jumpPane: HTMLElement | undefined;
    let lastCut: {workspace: PointWorkspace; target?: string; chain: Chain} | undefined;
    let split: {workspace: PointWorkspace; target?: string; ids: string[]; before: (Point | null)[]} | undefined;
    let last: {mixed?: boolean; workspace: PointWorkspace; target?: string; ids: string[]; before: (Point | null)[]} | undefined;
    return {
        id: 'code.layout', label: '自由配置 / Free layout',
        resolve: () => jumpPane || current()?.getInjectionDiv?.() || null,
        accepts: event => Boolean(layoutRequest(event)),
        observe(element, event, complete, retry) {
            const instruction = layoutRequest(event)!;
            const {action, ids: args} = instruction;
            // Code Views reports moved roots and deleted roots, not the handle or protected script.
            const moving = action === 'move' || action === 'moveFrom';
            const ids = action === 'moveFrom' ? args.slice(1) : args;
            const request = action === 'moveFrom' ? layoutRequest('move.' + ids.join('.'))! : instruction;
            const workspace = current()!;
            const target = editing();
            const active = () => current() === workspace && editing() === target;
            const view = element.ownerDocument.defaultView!;
            if (action === 'detach' || action === 'rejoin') {
                const stack = ids.slice(0, -1);
                // Expected main chain in order, followed by the companion that must stay put.
                const roots = [ids[0], ids[ids.length - 1]];
                if (action === 'rejoin') {
                    const saved = split;
                    if (!saved || saved.workspace !== workspace || saved.target !== target ||
                        saved.ids.length !== ids.length || !ids.every((id, i) => saved.ids[i] === id)) return;
                    const timer = view.setInterval(() => {
                        if (!active() || !intact(workspace, stack) || !restored(workspace, roots, saved.before)) return;
                        split = undefined;
                        complete();
                    }, 120);
                    return () => view.clearInterval(timer);
                }
                split = undefined;
                let start: {x: number; y: number; valid: boolean; before: (Point | null)[]} | undefined;
                let timer: number | undefined;
                const down = (e: MouseEvent) => {
                    if (!active() || e.button !== 0) return;
                    const valid = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && pressed(e, ids[1]) &&
                        intact(workspace, stack);
                    start = {x: e.clientX, y: e.clientY, valid, before: positions(workspace, roots)};
                };
                const up = (e: MouseEvent) => {
                    const drag = start;
                    start = undefined;
                    if (!drag || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
                    // Check after Blockly has ended the gesture and made its final connections.
                    view.clearTimeout(timer);
                    timer = view.setTimeout(() => {
                        if (!active()) return;
                        if (!drag.valid || !intact(workspace, [ids[0]]) || !intact(workspace, stack.slice(1)) ||
                            !restored(workspace, roots, drag.before)) return retry();
                        split = {workspace, target, ids, before: drag.before};
                        complete();
                    }, 60);
                };
                element.addEventListener('mousedown', down, true);
                view.addEventListener('mouseup', up, true);
                return () => {
                    element.removeEventListener('mousedown', down, true);
                    view.removeEventListener('mouseup', up, true);
                    view.clearTimeout(timer);
                };
            }
            if (action === 'restoreCut') {
                const saved = lastCut;
                if (!saved || saved.workspace !== workspace || saved.target !== target || saved.chain.id !== ids[0]) return;
                const timer = view.setInterval(() => {
                    if (active() && connected(workspace, saved.chain, false)) {
                        lastCut = undefined;
                        complete();
                    }
                }, 120);
                return () => view.clearInterval(timer);
            }
            if (action === 'restore' || action === 'restoreUnlocked') {
                const saved = last;
                if (!saved || saved.workspace !== workspace || saved.target !== target ||
                    Boolean(saved.mixed) !== (action === 'restoreUnlocked') || ids.length !== saved.ids.length ||
                    ids.some((id, i) => saved.mixed ? saved.ids[i] !== id : !saved.ids.includes(id))) return;

                const check = () => {
                    if (!active()) return;
                    if (restored(workspace, saved.ids, saved.before) && (!saved.mixed || mixedLock(workspace, ids, false))) {
                        if (saved.mixed) last = undefined;
                        complete();
                    }
                };
                const timer = view.setInterval(check, 120);
                return () => view.clearInterval(timer);
            }
            const original = action === 'cut' || action === 'copyLocked' ? chain(workspace, ids[0]) : undefined;
            if (action === 'cut') lastCut = undefined;
            const measure = moving || action === 'apply';
            const mixed = action === 'deleteUnlocked';
            let handle: Chain | undefined;
            const lockedBefore = mixed && mixedLock(workspace, ids, false);
            const selectedPair = () => ids.every(id =>
                workspace.getBlockById?.(id)?.getSvgRoot?.()?.classList.contains('tw-plus-script-selected'));
            let pairSelected = mixed && selectedPair();
            const deleting = action === 'delete' || action === 'deleteBlocked';
            let before = measure || deleting || mixed ? positions(workspace, ids) : [];
            // A retry may start from a different position after an unrelated drag.
            const capture = (e: MouseEvent) => {
                if (!active()) return;
                before = positions(workspace, ids);
                if (action === 'moveFrom') {
                    handle = e.button === 0 && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && pressed(e, args[0]) ?
                        chain(workspace, args[0]) : undefined;
                }
            };
            const requestId = String(++generation);
            const receive = (e: Event) => {
                if (e.target !== element) return;
                const detail = (e as CustomEvent).detail;
                // Old senders omit requestId. A newer sender must report the request that started the operation.
                if (element.getAttribute('data-tw-layout-request') !== requestId ||
                    (detail?.requestId !== undefined && detail.requestId !== requestId)) return;
                if (action === 'jumpAcross' && detail?.action === action) {
                    if (target && editing() && editing() !== target && request.matches(detail)) complete();
                    else retry();
                    return;
                }
                if (!active()) return;
                if (mixed) {
                    if (detail?.action === 'hover') return;
                    if (detail?.action !== 'delete') {
                        pairSelected = selectedPair();
                        return retry();
                    }
                    if (!pairSelected || !lockedBefore || !Array.isArray(detail.ids) || detail.ids.length !== 1 || detail.ids[0] !== ids[1] ||
                        !before[1] || !mixedLock(workspace, ids, true) || !restored(workspace, [ids[0]], [before[0]])) return retry();
                    last = {workspace, target, ids, before, mixed: true};
                    return complete();
                }
                if (!request.matches(detail)) {
                    // Landing is an intermediate step when the instruction asks for Escape.
                    if (action === 'back' && detail?.action === 'jump' && request.matches({...detail, action})) return;
                    if (action === 'hover' || detail?.action !== 'hover') retry();
                    return;
                }
                if (action === 'cut') {
                    if (!original || !connected(workspace, original, true)) return retry();
                    lastCut = {workspace, target, chain: original};
                }
                if (action === 'copyLocked' && (!original || !connected(workspace, original, false) ||
                    workspace.getBlockById?.(ids[0])?.isDeletable?.() !== false)) return retry();
                if (action === 'deleteBlocked' && !restored(workspace, ids, before)) return retry();
                if (action === 'delete') {
                    if (before.some(p => !p) || ids.some(id => workspace.getBlockById?.(id))) return retry();
                    last = {workspace, target, ids, before};
                }
                if (action === 'moveFrom' && (!handle || handle.above !== ids[0] ||
                    !connected(workspace, handle, false))) return retry();
                if (measure) {
                    const now = positions(workspace, ids);
                    const offsets = before.map((p, i) => p && now[i] && {x: now[i].x - p.x, y: now[i].y - p.y});
                    const first = offsets[0];
                    if (!first || offsets.some(p => !p) || !offsets.some(p => p && Math.hypot(p.x, p.y) >= 1) ||
                        (moving && offsets.some(p => p && Math.hypot(p.x - first.x, p.y - first.y) >= 1))) {
                        retry();
                        return;
                    }
                    last = {workspace, target, ids, before};
                }
                complete();
            };
            if (moving) element.addEventListener('mousedown', capture, true);
            if (action === 'jumpAcross') jumpPane = element;
            const source = mixed ? 'delete' : request.action;
            element.setAttribute('data-tw-layout-request', requestId);
            element.setAttribute('data-tw-layout-action', source);
            // Keep the original token format until older action providers have been retired.
            const token = source.startsWith('copy') || deleting || mixed || source === 'cut' ?
                source + '-' + requestId : source;
            element.setAttribute('data-tw-layout-practice', token);
            element.addEventListener('tw-plus-layout-action', receive);
            return () => {
                element.removeEventListener('tw-plus-layout-action', receive);
                if (moving) element.removeEventListener('mousedown', capture, true);
                if (element.getAttribute('data-tw-layout-request') !== requestId) return;
                jumpPane = undefined;
                element.removeAttribute('data-tw-layout-request');
                element.removeAttribute('data-tw-layout-action');
                element.removeAttribute('data-tw-layout-practice');
            };
        }
    };
}

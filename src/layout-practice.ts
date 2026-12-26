// SPDX-License-Identifier: MPL-2.0
import type {GuideTarget} from './core.js';
import type {PointWorkspace} from './point.js';

type Point = {x: number; y: number};
// The lesson supplies block IDs, never selectors, code or arbitrary DOM event names.
const arities = new Map<string, number>([
    ['escape', -1], ['copy', -3], ['jumpAcross', 2], ['unpinAll', -2],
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

/** Bind the wait to its original pane, including when a jump switches active tabs. */
export function layoutTarget(current: () => PointWorkspace | undefined, editing: () => string | undefined): GuideTarget {
    let jumpPane: HTMLElement | undefined;
    let generation = 0;
    let lastCut: {workspace: PointWorkspace; target?: string; chain: Chain} | undefined;
    let last: {workspace: PointWorkspace; target?: string; ids: string[]; before: (Point | null)[]} | undefined;
    return {
        id: 'code.layout', label: '自由配置 / Free layout',
        resolve: () => jumpPane || current()?.getInjectionDiv?.() || null,
        accepts: event => Boolean(layoutRequest(event)),
        observe(element, event, complete, retry) {
            const request = layoutRequest(event)!;
            const {action, ids} = request;
            const workspace = current()!;
            const target = editing();
            const active = () => current() === workspace && editing() === target;
            const view = element.ownerDocument.defaultView!;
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
            if (action === 'restore') {
                const saved = last;
                if (!saved || saved.workspace !== workspace || saved.target !== target ||
                    ids.length !== saved.ids.length || ids.some(id => !saved.ids.includes(id))) return;

                const check = () => {
                    if (!active()) return;
                    if (restored(workspace, saved.ids, saved.before)) complete();
                };
                const timer = view.setInterval(check, 120);
                return () => view.clearInterval(timer);
            }
            const original = action === 'cut' || action === 'copyLocked' ? chain(workspace, ids[0]) : undefined;
            if (action === 'cut') lastCut = undefined;
            const measure = action === 'move' || action === 'apply';
            const deleting = action === 'delete' || action === 'deleteBlocked';
            let before = measure || deleting ? positions(workspace, ids) : [];
            // A retry may start from a different position after an unrelated drag.
            const capture = () => {if (active()) before = positions(workspace, ids);};
            const receive = (e: Event) => {
                if (e.target !== element) return;
                const detail = (e as CustomEvent).detail;
                if (action === 'jumpAcross' && detail?.action === action) {
                    if (target && editing() && editing() !== target && request.matches(detail)) complete();
                    else retry();
                    return;
                }
                if (!active()) return;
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
                if (measure) {
                    const now = positions(workspace, ids);
                    const offsets = before.map((p, i) => p && now[i] && {x: now[i].x - p.x, y: now[i].y - p.y});
                    const first = offsets[0];
                    if (!first || offsets.some(p => !p) || !offsets.some(p => p && Math.hypot(p.x, p.y) >= 1) ||
                        (action === 'move' && offsets.some(p => p && Math.hypot(p.x - first.x, p.y - first.y) >= 1))) {
                        retry();
                        return;
                    }
                    last = {workspace, target, ids, before};
                }
                complete();
            };
            if (action === 'move') element.addEventListener('mousedown', capture, true);
            if (action === 'jumpAcross') jumpPane = element;
            const token = action.startsWith('copy') || deleting || action === 'cut' ? action + '-' + ++generation : action;
            element.setAttribute('data-tw-layout-practice', token);
            element.addEventListener('tw-plus-layout-action', receive);
            return () => {
                element.removeEventListener('tw-plus-layout-action', receive);
                if (action === 'move') element.removeEventListener('mousedown', capture, true);
                jumpPane = undefined;
                element.removeAttribute('data-tw-layout-practice');
            };
        }
    };
}

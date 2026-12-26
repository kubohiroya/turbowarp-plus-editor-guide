// SPDX-License-Identifier: MPL-2.0
import type {Guide} from './core.js';
import {comparison} from './targets.ts';

/** Control names go through Guide. Block IDs belong only to the lesson's practice sprite. */
export type GuidePoint = string | {block: string; input?: string};
export interface PointBinding {point: GuidePoint; practiceId: string; prefix?: string}
interface BlockPort {
    getRelativeToSurfaceXY?(): {x: number; y: number};
    getHeightWidth?(): {height: number; width: number};
    id?: string;
    getParent?(): BlockPort | null;
    getNextBlock?(): BlockPort | null;
    isDeletable?(): boolean;
    getSvgRoot?(): SVGElement | null;
    getInputTargetBlock?(name: string): BlockPort | null;
}
export interface PointWorkspace {
    getBlockById?(id: string): BlockPort | null;
    getInjectionDiv?(): HTMLElement;
    centerOnBlock?(id: string): void;
}

export function isGuidePoint(point: unknown): point is GuidePoint {
    if (typeof point === 'string') return /^[a-z][a-zA-Z0-9.-]{0,127}$/.test(point);
    if (!point || typeof point !== 'object' || Array.isArray(point)) return false;
    const key = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 128;
    return 'block' in point && key(point.block) && (!('input' in point) || key(point.input)) &&
        Object.keys(point).every(k => k === 'block' || k === 'input');
}

/** The first block a comparison marks with this kind of change. */
export const changedBlock = (document: Document, point: string) => {
    const [, kind] = /^diff\.(added|removed|updated)$/.exec(point) || [];
    return kind && document.querySelector(`${comparison} .twgit-block-diff-${kind} > path.blocklyPath`) || undefined;
};

export function pointBounds(guide: Guide, binding: PointBinding, workspace?: PointWorkspace, editing?: string) {
    const {point, practiceId, prefix = ''} = binding;
    const doc = guide.document;
    const view = doc.defaultView;
    if (!view || !isGuidePoint(point)) return;
    let target: Element | null | undefined;
    let clip: DOMRect | undefined;
    if (point === 'code.zoom') {
        // Blockly draws these controls in SVG, outside the HTML menu registry.
        const pane = workspace?.getInjectionDiv?.();
        const controls = pane?.querySelectorAll('g.blocklyZoom');
        if (!pane || controls?.length !== 1) return;
        // The lesson first asks the learner to hover over the workspace to reveal zoom.
        target = view.getComputedStyle(controls[0]!).visibility === 'visible' ? controls[0] : pane;
        clip = pane.getBoundingClientRect();
    } else if (typeof point === 'string' && changedBlock(doc, point)) {
        target = changedBlock(doc, point);
        clip = target?.closest('.injectionDiv')?.getBoundingClientRect();
    } else if (typeof point === 'string') {
        const resolved = guide.resolveTarget(point);
        if ('element' in resolved) target = resolved.element;
        else if (point === 'code.find' && resolved.reason === 'hidden-target') target = workspace?.getInjectionDiv?.();
    } else {
        if (!practiceId || practiceId !== editing) return;
        // Blockly recreates SVG nodes during edits, zooming and tab changes.
        const pane = workspace?.getInjectionDiv?.();
        if (!pane?.isConnected) return;
        const block = workspace?.getBlockById?.(prefix + point.block);
        const part = point.input ? block?.getInputTargetBlock?.(point.input) : block;
        const svg = part?.getSvgRoot?.();
        if (!svg || !pane.contains(svg)) return;
        // A group's bounds include its following stack. Point to the block's own outline.
        target = svg.querySelector(':scope > path.blocklyPath') || svg;
        clip = pane.getBoundingClientRect();
    }
    if (!target?.isConnected || target.ownerDocument !== doc ||
        target.closest('[hidden], [aria-hidden="true"], [inert]') || view.getComputedStyle(target).visibility !== 'visible') return;
    const rect = target.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    if (!rect.width || !rect.height || x < 0 || y < 0 || x >= view.innerWidth || y >= view.innerHeight ||
        (clip && (x < clip.left || x >= clip.right || y < clip.top || y >= clip.bottom))) return;
    return rect;
}

type PointerSide = 'left' | 'right' | 'inside';

/** Leave the target visible, including when it fills the height of an editor pane. */
export function pointLayout(view: Window & typeof globalThis, rect: DOMRect, width: number, height: number,
    workspace: boolean, chat?: DOMRect) {
    const vertical = Math.max(view.innerHeight - rect.bottom, rect.top);
    let below = view.innerHeight - rect.bottom >= rect.top;
    let side: PointerSide | undefined;
    let x = rect.left + rect.width / 2;
    let y = below ? rect.bottom + 58 : rect.top - height - 58;
    // Allow for the bubble (up to 300px), the arrow and the dotted border.
    const margin = Math.max(150, width / 2) + 14;
    if (vertical < height + 130) {
        if (workspace && rect.width >= 450) {
            side = 'inside';
            below = false;
            y = rect.bottom - height - 58;
        } else if (Math.max(rect.left, view.innerWidth - rect.right) >= width + 70) {
            side = rect.left > view.innerWidth - rect.right ? 'left' : 'right';
            const offset = Math.max(58 + width / 2, margin);
            x = side === 'left' ? rect.left - offset : rect.right + offset;
            y = rect.top + (rect.height - height) / 2;
            below = y < (view.innerHeight - height) / 2;
        }
    }
    // Keep the pair outside the conversation even for its own toolbar buttons.
    if (chat?.width && chat.height) {
        if (chat.left >= 2 * margin && x > chat.left - margin && x <= chat.right) x = chat.left - margin;
        else if (view.innerWidth - chat.right >= 2 * margin && x < chat.right + margin && x >= chat.left) x = chat.right + margin;
    }
    const anchor = new view.DOMRect(x - width / 2, y - 12, width, 0);
    return {anchor, side, below, fits: !!side || vertical >= height + 70};
}

/** The guide already owns the frame loop. CSS animates only the non-interactive markers. */
export function createPointer(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    const frame = doc.createElement('div');
    frame.dataset.twGuidePoint = '';
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;box-sizing:border-box;pointer-events:none;border:3px dashed #d61b35;' +
        'border-radius:9px;box-shadow:0 0 0 2px white,inset 0 0 0 1px white;z-index:1;';
    const arrow = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrow.setAttribute('viewBox', '0 0 34 42');
    arrow.style.cssText = 'position:absolute;left:calc(50% - 17px);width:34px;height:42px;overflow:visible;pointer-events:none;';
    const path = doc.createElementNS(arrow.namespaceURI!, 'path');
    path.setAttribute('d', 'M17 2 L32 20 H23 V39 H11 V20 H2 Z');
    path.setAttribute('fill', '#d61b35');
    path.setAttribute('stroke', 'white');
    path.setAttribute('stroke-width', '2.5');
    path.setAttribute('stroke-linejoin', 'round');
    arrow.append(path);
    const style = doc.createElement('style');
    style.textContent = '@media (prefers-reduced-motion:no-preference){' +
        '[data-tw-guide-point]{animation:tw-guide-pulse 1.35s ease-in-out infinite}' +
        '[data-tw-guide-point] > svg > path{animation:tw-guide-nudge 1.35s ease-in-out infinite}}' +
        '@keyframes tw-guide-pulse{0%,100%{opacity:1}50%{opacity:.72;box-shadow:0 0 0 2px white,0 0 0 7px #d61b3538}}' +
        '@keyframes tw-guide-nudge{0%,100%{transform:translateY(0)}50%{transform:translateY(6px)}}';
    frame.append(style, arrow);
    parent.append(frame);
    let previous = '';
    return {
        draw(rect: DOMRect, below: boolean, side?: PointerSide) {
            const key = [rect.left, rect.top, rect.width, rect.height, below, side].join(',');
            if (key === previous) return;
            previous = key;
            frame.style.left = rect.left - 5 + 'px';
            frame.style.top = rect.top - 5 + 'px';
            frame.style.width = rect.width + 10 + 'px';
            frame.style.height = rect.height + 10 + 'px';
            arrow.style.left = side === 'left' ? '-43px' : side === 'right' ? 'calc(100% + 9px)' : 'calc(50% - 17px)';
            arrow.style.top = side === 'inside' ? 'calc(100% - 49px)' : side ? 'calc(50% - 21px)' :
                below ? 'calc(100% + 5px)' : '-47px';
            arrow.style.transform = side === 'left' ? 'rotate(90deg)' : side === 'right' ? 'rotate(-90deg)' :
                below ? 'none' : 'rotate(180deg)';
        },
        remove() {frame.remove();}
    };
}

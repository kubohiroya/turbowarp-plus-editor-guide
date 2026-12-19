// SPDX-License-Identifier: MPL-2.0
import type {Guide} from './core.js';

/** Control names go through Guide. Block IDs belong only to the lesson's practice sprite. */
export type GuidePoint = string | {block: string; input?: string};
export interface PointBinding {point: GuidePoint; practiceId: string; prefix?: string}
interface BlockPort {
    getSvgRoot?(): SVGElement | null;
    getInputTargetBlock?(name: string): BlockPort | null;
}
export interface PointWorkspace {
    getBlockById?(id: string): BlockPort | null;
    getInjectionDiv?(): HTMLElement;
}

export function isGuidePoint(point: unknown): point is GuidePoint {
    if (typeof point === 'string') return /^[a-z][a-zA-Z0-9.-]{0,127}$/.test(point);
    if (!point || typeof point !== 'object' || Array.isArray(point)) return false;
    const key = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 128;
    return 'block' in point && key(point.block) && (!('input' in point) || key(point.input)) &&
        Object.keys(point).every(k => k === 'block' || k === 'input');
}

export function pointBounds(guide: Guide, binding: PointBinding, workspace?: PointWorkspace, editing?: string) {
    const {point, practiceId, prefix = ''} = binding;
    const doc = guide.document;
    const view = doc.defaultView;
    if (!view || !isGuidePoint(point)) return;
    let target: Element | null | undefined;
    let clip: DOMRect | undefined;
    if (typeof point === 'string') {
        const resolved = guide.resolveTarget(point);
        if ('element' in resolved) target = resolved.element;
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
        draw(rect: DOMRect, below: boolean) {
            const key = [rect.left, rect.top, rect.width, rect.height, below].join(',');
            if (key === previous) return;
            previous = key;
            frame.style.left = rect.left - 5 + 'px';
            frame.style.top = rect.top - 5 + 'px';
            frame.style.width = rect.width + 10 + 'px';
            frame.style.height = rect.height + 10 + 'px';
            arrow.style.top = below ? 'calc(100% + 5px)' : '-47px';
            arrow.style.transform = below ? 'none' : 'rotate(180deg)';
        },
        remove() {frame.remove();}
    };
}

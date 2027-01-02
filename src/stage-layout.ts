// SPDX-License-Identifier: MPL-2.0
/** All coordinates are Scratch units, with the positive y axis pointing up. */
export type Rect = Readonly<{left: number; right: number; top: number; bottom: number}>;
export type Size = Readonly<{width: number; height: number}>;
export type Side = 'left' | 'right' | 'top' | 'bottom';
export type Placement = Readonly<{side: Side; sprite: Rect; speech: Rect}>;
const opposite = {right: 'left', left: 'right', top: 'bottom', bottom: 'top'} as const;
export const sides: Side[] = ['right', 'left', 'top', 'bottom'];
const overlap = (a: Rect, b: Rect) => a.left < b.right && a.right > b.left && a.bottom < b.top && a.top > b.bottom;
const box = (left: number, bottom: number, width: number, height: number): Rect =>
    ({left, bottom, right: left + width, top: bottom + height});
const fit = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));
const validSize = (s: Size) => Number.isFinite(s.width + s.height) && s.width > 0 && s.height > 0;
export const validRect = (r: Rect) => [r.left, r.right, r.bottom, r.top].every(Number.isFinite) &&
    r.left <= r.right && r.bottom <= r.top;

export function positionGuide(view: Rect, anchor: Rect, actor: Size, speech: Size, gap: number,
    preferred: Side | 'auto', occupied: readonly Rect[] = [], previous?: Side): Placement | undefined {
    if (!validRect(view) || !validRect(anchor) || !validSize(actor) || !validSize(speech)) return;
    const order = new Set<Side>();
    if (previous) order.add(previous);
    if (preferred !== 'auto') {order.add(preferred); order.add(opposite[preferred]);}
    for (const side of sides) order.add(side);
    const width = view.right - view.left, height = view.top - view.bottom;
    const x = (anchor.left + anchor.right) / 2, y = (anchor.bottom + anchor.top) / 2;
    // Keep the current side while it fits. Never shrink text or cover the target.
    for (const side of order) {
        const horizontal = side === 'left' || side === 'right';
        const room = {left: anchor.left - view.left, right: view.right - anchor.right,
            top: view.top - anchor.top, bottom: anchor.bottom - view.bottom}[side] - gap;
        const w = horizontal ? Math.min(width, room) : width;
        const h = horizontal ? height : Math.min(height, room);
        if (speech.width > w || speech.height > h) continue;
        const scale = Math.min(1, w / actor.width, (h - speech.height - 4) / actor.height);
        if (scale < .25) continue;
        const sw = actor.width * scale, sh = actor.height * scale;
        const totalW = Math.max(sw, speech.width), totalH = sh + 4 + speech.height;
        const left = fit(side === 'left' ? anchor.left - gap - totalW :
            side === 'right' ? anchor.right + gap : x - totalW / 2, view.left, view.right - totalW);
        const bottom = fit(side === 'bottom' ? anchor.bottom - gap - totalH :
            side === 'top' ? anchor.top + gap : y - totalH / 2, view.bottom, view.top - totalH);
        const group = box(left, bottom, totalW, totalH);
        if (overlap(group, anchor) || occupied.some(o => overlap(group, o))) continue;
        return {side, sprite: box(left + (totalW - sw) / 2, bottom, sw, sh),
            speech: box(left + (totalW - speech.width) / 2, bottom + sh + 4, speech.width, speech.height)};
    }
}

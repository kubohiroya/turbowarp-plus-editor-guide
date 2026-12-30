// SPDX-License-Identifier: MPL-2.0
import {createPointer} from './point.ts';

export type TourActor = 'pura' | 'moko';
export interface TourButton {label: string; primary?: boolean; run(): void}
const pictures: Record<TourActor, string> = {
    pura: 'https://kubohiroya.github.io/turbowarp-plus-guides-editor/talk-lessons/assets/pura-explain.svg',
    moko: 'https://kubohiroya.github.io/turbowarp-plus-guides-editor/talk-lessons/assets/moko-think.svg'
};
const style = `:host{all:initial;display:block;position:fixed;left:0;top:0;width:0;height:0;overflow:visible;z-index:2147482995}
.view{position:fixed;pointer-events:none;overflow:hidden;font-family:system-ui,"Noto Sans JP",sans-serif;color:#17324d}
[hidden]{display:none!important}
.talk{position:absolute;bottom:14px;right:20px;width:min(430px,calc(100% - 24px))}.talk[data-side=left]{right:auto;left:20px}
.actors{box-sizing:border-box;display:flex;justify-content:flex-end;gap:6px;height:112px}
.actor{min-width:0;width:118px;height:112px;object-fit:contain;object-position:bottom;opacity:.55;transform:scale(.86);transform-origin:bottom;
font-weight:700;display:flex;align-items:end;justify-content:center;transition:transform .2s,opacity .2s}
.actor.on{opacity:1;transform:none}
.bubble{position:relative;box-sizing:border-box;margin-bottom:14px;padding:14px 18px;border:3px solid;border-radius:16px;
font-size:22px;font-weight:700;line-height:1.5;overflow-wrap:anywhere;box-shadow:0 5px 18px #0003}
.bubble[data-actor=pura]{background:#e3f1ff;border-color:#5b9fe0}.bubble[data-actor=moko]{background:#e2f6e4;border-color:#58b368}
.bubble::after{content:"";position:absolute;bottom:-13px;right:var(--tail);width:18px;height:18px;background:inherit;border:solid;border-color:inherit;
border-width:0 3px 3px 0;transform:rotate(45deg)}
.warn{box-sizing:border-box;margin-bottom:14px;padding:12px 16px;border:3px solid #b3142b;border-radius:12px;background:#fff;font-size:15px;line-height:1.5;overflow-wrap:anywhere}
.warn b{color:#b3142b}.warn p{margin:4px 0 0}.warn[data-short]{width:fit-content;margin-bottom:8px;padding:2px 10px;font-size:13px}
.rest{visibility:hidden}.said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.task{position:absolute;box-sizing:border-box;max-width:calc(100% - 16px);padding:5px 12px;border-radius:9px;background:#b3142b;color:#fff;font-weight:700;font-size:17px}
.cursor{position:absolute;width:32px;height:32px;margin:-3px 0 0 -5px;transition:left .55s,top .55s,transform .12s;filter:drop-shadow(0 2px 3px #0006)}.cursor.down{transform:scale(.75)}.cursor.drag{transition:none}
.bar{position:absolute;left:0;bottom:4px;display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:calc(100% - 250px)}
button{pointer-events:auto;font:700 15px system-ui,sans-serif;min-height:38px;padding:6px 14px;border-radius:10px;border:2px solid #17324d;background:#fff;color:#17324d;cursor:pointer}
button.primary{background:#17324d;color:#fff}button:focus-visible{outline:3px solid #ffb300;outline-offset:2px}
@media (max-width:600px),(max-height:480px){.talk{right:12px;bottom:8px}.talk[data-side=left]{left:12px}.bubble{font-size:17px;padding:10px 14px}.actors{height:76px}.actor{width:80px;height:76px}
.bar{max-width:calc(100% - 172px)}button{font-size:13px;padding:4px 10px}}
@media (prefers-reduced-motion:reduce){.actor,.cursor{transition:none}}`;

/** Draws over the editor. Only its own buttons take clicks, and nothing is added to the project. */
export function createTourView(document: Document, locale: string, onClose: () => void) {
    const ja = locale.startsWith('ja');
    const view = document.defaultView!;
    const names: Record<TourActor, string> = ja ? {pura: 'プラ', moko: 'モコ'} : {pura: 'Pura', moko: 'Moko'};
    const host = document.createElement('div');
    host.dataset.twGuideTour = '';
    const root = host.attachShadow({mode: 'open'});
    const make = (parent: Node, className: string, tag = 'div') => {
        const element = document.createElement(tag);
        element.className = className;
        parent.appendChild(element);
        return element;
    };
    make(root, '', 'style').textContent = style;
    const frame = make(root, 'view');
    const task = make(frame, 'task'); task.hidden = true; task.setAttribute('role', 'status');
    const cursor = make(frame, 'cursor'); cursor.hidden = true; cursor.setAttribute('aria-hidden', 'true');
    cursor.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 2l15 11-7 1 4 7-3 1.5-4-7-5 5z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    const talk = make(frame, 'talk');
    const warning = make(talk, 'warn'); warning.hidden = true; warning.setAttribute('role', 'note');
    const bubble = make(talk, 'bubble'); bubble.hidden = true;
    const visible = make(bubble, '', 'span'); visible.setAttribute('aria-hidden', 'true');
    const said = make(bubble, 'said', 'span'); said.setAttribute('role', 'status');
    const stand = make(talk, 'actors');
    const actors = {} as Record<TourActor, HTMLElement>;
    for (const actor of ['pura', 'moko'] as const) {
        const image = make(stand, 'actor', 'img') as HTMLImageElement;
        image.alt = names[actor]; image.referrerPolicy = 'no-referrer';
        // The conversation still works offline: the name stands in for the picture.
        image.onerror = () => {
            const label = document.createElement('span');
            label.className = image.className; label.textContent = names[actor];
            image.replaceWith(label); actors[actor] = label;
        };
        actors[actor] = image; image.src = pictures[actor];
    }
    const bar = make(talk, 'bar');
    const close: TourButton = {label: ja ? '案内を終える' : 'End tour', run: onClose};
    const buttons = (items: readonly TourButton[] = []) => {
        bar.replaceChildren();
        for (const item of [...items, close]) {
            const button = make(bar, item.primary ? 'primary' : '', 'button') as HTMLButtonElement;
            button.type = 'button'; button.textContent = item.label; button.onclick = item.run;
        }
    };
    buttons();
    // point.ts draws in viewport coordinates, so its marker stays outside the panned frame.
    const pointer = createPointer(root as unknown as HTMLElement);
    const marker = root.querySelector<HTMLElement>('[data-tw-guide-point]')!;
    marker.hidden = true;
    document.body.appendChild(host);
    // A modal dialog makes the rest of the page inert, so the buttons work only inside it. Closing it may remove the host too.
    const settle = () => {
        const home = [...document.querySelectorAll('dialog[open]')].filter(dialog => dialog.matches(':modal')).pop() || document.body;
        if (host.parentNode === home) return;
        home.appendChild(host);
        raise();
    };
    // The search results open in the top layer. Join them there, and go back on top of each new one.
    const raise = (event?: Event) => {
        if (!host.showPopover || (event && (event.target === host || (event as ToggleEvent).newState !== 'open'))) return;
        if (host.matches(':popover-open')) host.hidePopover();
        host.showPopover();
    };
    host.popover = 'manual';
    raise();
    document.addEventListener('toggle', raise, true);

    let bounds: () => DOMRect | undefined = () => undefined;
    let clear: () => DOMRect | undefined = () => undefined;
    let area = {left: 0, top: 0, width: view.innerWidth, height: view.innerHeight};
    let request = 0;
    const draw = () => {
        settle();
        // On a phone the editor is wider than the screen. Keep the pair in the part being looked at.
        const visual = view.visualViewport;
        area = visual ? {left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height} : area;
        Object.assign(frame.style, {left: area.left + 'px', top: area.top + 'px', width: area.width + 'px', height: area.height + 'px'});
        const rect = bounds();
        marker.hidden = !rect;
        if (rect) {
            // Where the bubble covers the lower part of the place, as on a phone, the frame closes above it and not over the words.
            const words = (warning.hidden ? bubble : warning).getBoundingClientRect(), floor = words.top - 14;
            const cut = words.width > 0 && floor < rect.bottom && floor - rect.top >= 40 &&
                Math.min(rect.right, words.right) - Math.max(rect.left, words.left) > rect.width / 2;
            const shown = cut ? new view.DOMRect(rect.left, rect.top, rect.width, floor - rect.top) : rect;
            const below = !cut && area.top + area.height - rect.bottom >= rect.top - area.top;
            pointer.draw(shown, below);
            task.style.left = Math.max(8, Math.min(rect.left - area.left, area.width - task.offsetWidth - 8)) + 'px';
            task.style.top = (below ? rect.bottom - area.top + 52 : rect.top - area.top - task.offsetHeight - 52) + 'px';
        }
        // Step aside when the pair would cover what it is talking about, or else the button that leaves a comparison.
        const free = clear() || rect;
        const exit = host.parentElement?.querySelector('dialog.twgit-comparison button[data-twgit-action="open"]')?.getBoundingClientRect();
        if (free || exit) {
            const width = talk.offsetWidth, top = area.top + area.height - talk.offsetHeight - 14;
            const covers = (left: number, place?: DOMRect) => !!place && place.bottom > top && place.right > left && place.left < left + width;
            const cost = (left: number) => (covers(left, free) ? 2 : 0) + (covers(left, exit) ? 1 : 0);
            if (cost(area.left + 20) < cost(area.left + area.width - width - 20)) talk.dataset.side = 'left';
            else delete talk.dataset.side;
        }
        // On a phone the talk fills the width, so both sides cover the button. Then the pair stands between it and the tour's own.
        const right = area.left + talk.offsetLeft + talk.offsetWidth, floor = area.top + talk.offsetTop + stand.offsetTop;
        const aside = exit && exit.bottom > floor && exit.top < floor + stand.offsetHeight && exit.left < right &&
            exit.left + exit.right > 2 * right - talk.offsetWidth;
        stand.style.padding = aside ? `0 ${right - exit.left + 14}px 0 ${bar.offsetWidth + 6}px` : '';
        const speaker = actors[bubble.dataset.actor === 'pura' ? 'pura' : 'moko'];
        bubble.style.setProperty('--tail', talk.offsetWidth - speaker.offsetLeft - speaker.offsetWidth / 2 - 12 + 'px');
        request = view.requestAnimationFrame(draw);
    };
    draw();
    return {
        still: () => !!view.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
        /** Follow a control or block, which may move or be redrawn while someone talks about it. */
        /** The pair keeps out of `aside`, such as the stage beside the green flag, or else of the place itself. */
        point(next?: () => DOMRect | undefined, aside?: () => DOMRect | undefined) {bounds = next || (() => undefined); clear = aside || (() => undefined);},
        /** Bring a place into the part of a phone's screen that is being looked at. */
        look(rect: DOMRect) {
            const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
            const visual = view.visualViewport;
            if (!visual || (x >= visual.offsetLeft && x < visual.offsetLeft + visual.width &&
                y >= visual.offsetTop && y < visual.offsetTop + visual.height)) return;
            // scrollTo moves the page but not the screen over it. Bringing an element into view moves both.
            const spot = document.createElement('div');
            Object.assign(spot.style, {position: 'absolute', left: x + view.scrollX + 'px', top: y + view.scrollY + 'px', width: '1px', height: '1px'});
            document.documentElement.appendChild(spot);
            spot.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'instant'});
            spot.remove();
        },
        speaker(actor: TourActor, text: string) {
            bubble.hidden = false; bubble.dataset.actor = actor; said.textContent = text;
            for (const id of ['pura', 'moko'] as const) actors[id].classList.toggle('on', id === actor);
        },
        /** Clear the view while the editor moves. The next line brings the bubble back. */
        hush() {bubble.hidden = true;},
        reveal(text: string, length: number) {
            const rest = document.createElement('span');
            rest.className = 'rest'; rest.textContent = text.slice(length);
            visible.replaceChildren(text.slice(0, length), rest);
        },
        /** Kept apart from the bubble, so that no script can write or cover it. */
        warn(title: string, lines: readonly string[] = []) {
            make(warning, '', 'b').textContent = title;
            warning.replaceChildren(warning.lastChild!);
            for (const line of lines) make(warning, '', 'p').textContent = line;
            warning.toggleAttribute('data-short', !lines.length);
            warning.hidden = false;
        },
        task(text = '') {task.textContent = text; task.hidden = !text;},
        cursor(state: 'down' | 'drag' | 'up' | 'hidden', rect?: DOMRect) {
            if (cursor.hidden && state !== 'hidden') {
                cursor.style.left = area.width * .6 + 'px'; cursor.style.top = area.height * .6 + 'px';
                cursor.hidden = false; void cursor.offsetWidth;
            }
            cursor.hidden = state === 'hidden'; cursor.classList.toggle('down', state === 'down' || state === 'drag');
            cursor.classList.toggle('drag', state === 'drag');
            if (rect) {
                cursor.style.left = rect.left - area.left + Math.min(rect.width / 2, 90) + 'px';
                cursor.style.top = rect.top - area.top + rect.height / 2 + 'px';
            }
        },
        buttons,
        dispose() {
            document.removeEventListener('toggle', raise, true);
            view.cancelAnimationFrame(request); pointer.remove(); host.remove();
        }
    };
}

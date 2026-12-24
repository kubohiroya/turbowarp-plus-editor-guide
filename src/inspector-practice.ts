// SPDX-License-Identifier: MPL-2.0
import type {GuideTarget} from './core.js';

// The lesson supplies identifiers and a small numeric array, never DOM selectors.
const controls = {record: 'record', stop: 'record', previous: 'prev', latest: 'end',
    history: 'tab-events', metrics: 'tab-stats', data: 'tab-values'} as const;
type Action = keyof typeof controls;
export function inspectorRequest(event: string) {
    const match = /^(record|stop|previous|latest|history|metrics|data)\.([a-zA-Z][a-zA-Z0-9-]*)\.([a-zA-Z][a-zA-Z0-9-]*)(?:\.(\d+(?:-\d+){1,15}))?$/.exec(event);
    if (!match || (match[1] === 'record') !== !match[4]) return;
    return {action: match[1] as Action, sprite: match[2], name: match[3], values: match[4]?.split('-').map(Number)};
}

export interface InspectorState {
    sprite: string;
    name: string;
    recording: boolean;
    countsOnly: boolean;
    last: number;
    position: number;
    values: unknown;
    tab: string;
}

export function matchesInspector(event: string, state: InspectorState) {
    const request = inspectorRequest(event);
    if (!request || state.sprite !== request.sprite || state.name !== request.name || state.countsOnly) return false;
    if (request.action === 'record') return state.recording;
    if (state.recording || state.last < 2 || !Array.isArray(state.values) ||
        JSON.stringify(state.values) !== JSON.stringify(request.values)) return false;
    if (request.action === 'previous') return state.position === state.last - 1;
    if (request.action === 'stop' || request.action === 'latest') return state.position === state.last;
    return state.position === state.last && state.tab === controls[request.action];
}

// Use only the open inspector in the lesson document. Read its rendered result after
// the control's handler, so a click on a wrong target or an empty history cannot pass.
function readInspector(root: ShadowRoot): InspectorState | undefined {
    const slider = root.querySelector<HTMLInputElement>('#seek');
    const record = root.getElementById('record');
    if (!slider || !record) return;
    return {
        sprite: root.getElementById('target-caption')?.textContent || '',
        name: root.querySelector<HTMLInputElement>('#name')?.value.trim() || '',
        recording: record.hasAttribute('data-on'),
        countsOnly: root.querySelector<HTMLSelectElement>('#limit')?.value === '0',
        position: Number(slider.value), last: Number(slider.max),
        values: Array.from(root.querySelectorAll<HTMLElement>('#values .cell'), cell =>
            /^\d+$/.test(cell.title) ? Number(cell.title) : null),
        tab: root.querySelector('[role="tab"][aria-selected="true"]')?.id || ''
    };
}

export function inspectorTarget(document: Document): GuideTarget {
    return {
        id: 'data.inspector', label: 'データ構造の観察 / Data Structure Inspector',
        resolve: () => document.body,
        accepts: event => Boolean(inspectorRequest(event)),
        observe(_element, event, complete, retry) {
            const request = inspectorRequest(event);
            if (!request) return;
            const click = (input: MouseEvent) => {
                const host = document.getElementById('tw-operation-history');
                const root = host?.shadowRoot;
                if (!input.isTrusted || !root || !host?.getClientRects().length) return;
                const button = root.getElementById(controls[request.action]);
                if (!button || !input.composedPath().includes(button)) return;
                const state = readInspector(root);
                if (state && matchesInspector(event, state)) complete();
                else retry();
            };
            document.addEventListener('click', click);
            return () => document.removeEventListener('click', click);
        }
    };
}

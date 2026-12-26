// SPDX-License-Identifier: MPL-2.0
/**
 * A tour is a short script, one action per line, that Pura and Moko play over the open project.
 * Anyone can write a link, so a script is data only: it names registered controls, and may operate
 * only the few below, none of which signs in or sends anything. `copy`, `check` and `edit` change the open project,
 * so they play only when this site serves both the script and the project.
 */
export type TourPoint = string | {sprite: string; block: string};
export type TourStep =
    | {op: 'say'; actor: 'pura' | 'moko'; text: string; point?: TourPoint}
    | {op: 'type'; target: string; text: string}
    | {op: 'click'; target: string}
    | {op: 'jump'; sprite: string; block: string}
    /** Click a script or function in the graph of calls. */
    | {op: 'node'; sprite: string; block: string}
    /** Drag the frame of the minimap to a block. */
    | {op: 'map'; sprite: string; block: string}
    | {op: 'show'; view: 'stage' | 'variables'; place: 'tab' | 'drawer' | 'none'}
    | {op: 'split'; side: 'right' | 'below'}
    /** Drag a script to the other side of a split, which copies it. */
    | {op: 'copy'; sprite: string; block: string; to: string}
    /** Turn a checkbox in the list of variables. */
    | {op: 'check'; column: 'panel' | 'stage'; name: string}
    /** Press the icon of a block that holds a document, which opens it in a tab. */
    | {op: 'document'; sprite: string; block: string}
    /** Replace a text that occurs once in the open document, and save it. */
    | {op: 'edit'; before: string; after: string}
    /** Show the Git history, and choose the version with this subject. */
    | {op: 'history'; version?: string}
    /** Show the changed code of a sprite in the chosen version. */
    | {op: 'changes'; sprite: string}
    | {op: 'open'; sprite: string}
    | {op: 'wait'; seconds: number}
    | {op: 'mark'; name: string};
export type TourProblem = 'command' | 'target' | 'operation' | 'text' | 'seconds' | 'mark' | 'edit' | 'too-long' | 'empty';
export class TourScriptError extends Error {
    readonly problem: TourProblem;
    readonly line: number;
    constructor(problem: TourProblem, line = 0) {
        super(`Tour script${line ? ` line ${line}` : ''}: ${problem}`);
        this.name = 'TourScriptError'; this.problem = problem; this.line = line;
    }
}
export const TOUR_MAX_LENGTH = 8192;
const maxSteps = 100;
const commands: Record<string, 'pura' | 'moko' | 'type' | 'click' | 'jump' | 'map' | 'show' | 'split' | 'copy' | 'check' | 'document' | 'edit' | 'history' | 'changes' | 'open' | 'wait' | 'mark'> = {
    プラ: 'pura', pura: 'pura', モコ: 'moko', moko: 'moko', 入力: 'type', type: 'type', クリック: 'click', click: 'click',
    ジャンプ: 'jump', jump: 'jump', 地図: 'map', map: 'map', 表示: 'show', show: 'show', 分割: 'split', split: 'split',
    写す: 'copy', copy: 'copy', チェック: 'check', check: 'check', 文書: 'document', document: 'document', 書き換える: 'edit', edit: 'edit',
    履歴: 'history', history: 'history', 差分: 'changes', changes: 'changes',
    開く: 'open', open: 'open', 待つ: 'wait', wait: 'wait', 印: 'mark', mark: 'mark'
};
const views = {ステージ: 'stage', stage: 'stage', 変数: 'variables', variables: 'variables'} as const;
const places = {タブ: 'tab', tab: 'tab', 引出し: 'drawer', drawer: 'drawer', なし: 'none', none: 'none'} as const;
const sides = {横: 'right', right: 'right', 縦: 'below', below: 'below'} as const;
const columns = {パネル: 'panel', panel: 'panel', ステージ: 'stage', stage: 'stage'} as const;
const pick = <T>(names: Record<string, T>, name = '') => Object.prototype.hasOwnProperty.call(names, name) ? names[name] : undefined;
/** A block is `sprite name/block id`. */
function blockOf(name: string) {
    const slash = name.indexOf('/');
    return slash > 0 && slash < name.length - 1 ? {sprite: name.slice(0, slash), block: name.slice(slash + 1)} : undefined;
}
const aliases: Record<string, string> = {
    検索: 'project.search', search: 'project.search', 結果: 'project.searchResult', result: 'project.searchResult',
    実行画面: 'editor.runView', run: 'editor.runView', 開き方: 'editor.runMenu', places: 'editor.runMenu',
    ミニマップ: 'code.minimap', minimap: 'code.minimap', 関係図: 'panel.calls', calls: 'panel.calls', 変数一覧: 'panel.variables', variables: 'panel.variables',
    写した: 'tour.copied', copied: 'tour.copied', 変数パネル: 'variables.panel', watch: 'variables.panel', 旗: 'editor.greenFlag', flag: 'editor.greenFlag',
    ステージ: 'editor.stage', stage: 'editor.stage', スプライト: 'sprite.list', sprites: 'sprite.list', ピン: 'sprite.pin', pin: 'sprite.pin', 引出し: 'drawer.sprites', drawer: 'drawer.sprites', 履歴: 'git.history', history: 'git.history', 台本: 'document.text', text: 'document.text', コード: 'code.workspace', code: 'code.workspace',
    変更前: 'diff.before', before: 'diff.before', 変更後: 'diff.after', after: 'diff.after', 追加: 'diff.added', added: 'diff.added',
    削除: 'diff.removed', removed: 'diff.removed', 変更: 'diff.updated', updated: 'diff.updated', 作品を見る: 'diff.close', project: 'diff.close'
};
const typable = new Set(['project.search', 'code.find']);
const clickable = (id: string) => /^project\.searchResult\.\d+$/.test(id) || /^panel\.(code|functions|calls|costumes|sounds|variables|messages)$/.test(id) ||
    ['editor.runView', 'editor.greenFlag', 'project.search', 'code.find', 'diff.close', 'sprite.pin', 'drawer.sprites'].includes(id);

/** `結果:2` is the second search result. Without a number it is the first. */
function controlId(name: string): string | undefined {
    const [, base, number] = /^(.+?)(?::([1-9]))?$/.exec(name) || [];
    if (!base) return;
    const id = Object.prototype.hasOwnProperty.call(aliases, base) ? aliases[base]! : base;
    if (id === 'project.searchResult') return `${id}.${number || 1}`;
    return !number && /^[a-z][a-zA-Z0-9.-]{0,127}$/.test(id) ? id : undefined;
}

/** The whole script is read before anything plays, so a mistake never leaves a tour half done. */
export function parseTour(source: string): TourStep[] {
    if (source.length > TOUR_MAX_LENGTH) throw new TourScriptError('too-long');
    const steps: TourStep[] = [];
    const marks = new Set<string>();
    source.split(/\r?\n/).forEach((raw, index) => {
        const line = raw.trim();
        if (!line || line.startsWith('#')) return;
        const fail = (problem: TourProblem): never => {throw new TourScriptError(problem, index + 1);};
        const [, head, body = ''] = /^(\S+)(?:\s+(.*))?$/.exec(line)!;
        const command = Object.prototype.hasOwnProperty.call(commands, head!) ? commands[head!]! : fail('command');
        if (steps.length >= maxSteps) fail('too-long');
        if (command === 'pura' || command === 'moko') {
            let text = body;
            let point: TourPoint | undefined;
            if (body.startsWith('@')) {
                const [, quoted, plain, rest = ''] = /^@(?:"([^"]+)"|(\S+))(?:\s+(.*))?$/.exec(body) || [];
                const name = quoted || plain || fail('target');
                point = blockOf(name) || controlId(name) || fail('target');
                text = rest;
            }
            if (!text) fail('text');
            steps.push({op: 'say', actor: command, text, ...(point ? {point} : {})});
        } else if (command === 'type') {
            const [, name = '', text = ''] = /^(\S+)\s+(.+)$/.exec(body) || [];
            if (!text) fail('text');
            const target = controlId(name) || fail('target');
            if (!typable.has(target)) fail('operation');
            steps.push({op: 'type', target, text});
        } else if (command === 'click') {
            const node = blockOf(body);
            if (node) {steps.push({op: 'node', ...node}); return;}
            const target = controlId(body) || fail('target');
            if (!clickable(target)) fail('operation');
            steps.push({op: 'click', target});
        } else if (command === 'jump' || command === 'map' || command === 'document') {
            steps.push({op: command, ...(blockOf(body) || fail('target'))});
        } else if (command === 'show') {
            const [view, place, more] = body.split(/\s+/);
            steps.push({op: 'show', view: pick(views, view) || fail('target'), place: (!more && pick(places, place)) || fail('target')});
        } else if (command === 'split') {
            steps.push({op: 'split', side: pick(sides, body) || fail('target')});
        } else if (command === 'copy') {
            const [, from = '', to = ''] = /^(.+?\/\S+)\s+(.+)$/.exec(body) || [];
            steps.push({op: 'copy', ...(blockOf(from) || fail('target')), to});
        } else if (command === 'check') {
            const [, column, name = ''] = /^(\S+)\s+(.+)$/.exec(body) || [];
            if (!name) fail('text');
            steps.push({op: 'check', column: pick(columns, column) || fail('target'), name});
        } else if (command === 'edit') {
            const [, before = '', after = ''] = /^(.+?)\s+(?:→|=>)\s+(.+)$/.exec(body) || [];
            if (!before || before === after) fail('text');
            steps.push({op: 'edit', before, after});
        } else if (command === 'history') {
            steps.push({op: 'history', ...(body && {version: body})});
        } else if (command === 'open' || command === 'changes') {
            if (!body) fail('text');
            steps.push({op: command, sprite: body});
        } else if (command === 'wait') {
            const seconds = /^\d+(\.\d+)?$/.test(body) ? Number(body) : 0;
            if (!(seconds > 0 && seconds <= 60)) fail('seconds');
            steps.push({op: 'wait', seconds});
        } else {
            if (!body || marks.has(body)) fail('mark');
            marks.add(body);
            steps.push({op: 'mark', name: body});
        }
    });
    if (!steps.some(step => step.op !== 'mark')) throw new TourScriptError('empty');
    return steps;
}

/** Steps that change the project, which a stranger's link must not do. */
export const editsProject = (steps: readonly TourStep[]) => steps.some(step => step.op === 'copy' || step.op === 'check' || step.op === 'edit');

async function transform(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number) {
    const reader = new Blob([data as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, BufferSource>).getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        size += value.length;
        // A short link can expand without end. Stop reading rather than trust its size.
        if (size > limit) {void reader.cancel().catch(() => {}); throw new TourScriptError('too-long');}
        chunks.push(value);
    }
    const result = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {result.set(chunk, offset); offset += chunk.length;}
    return result;
}
/** Text to a value that needs no escaping in a query string. */
export async function packTour(source: string): Promise<string> {
    parseTour(source);
    const data = await transform(new TextEncoder().encode(source.trim()), new CompressionStream('deflate-raw'), Infinity);
    return btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function unpackTour(code: string): Promise<string> {
    const data = Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
    return new TextDecoder().decode(await transform(data, new DecompressionStream('deflate-raw'), TOUR_MAX_LENGTH * 4));
}

export type TourMode = 'movie' | 'together';
export interface TourLink {editor: string; project: string; script: string; lang?: string; mode?: TourMode; from?: string}
/** A link that opens a project and plays a script over it. */
export async function tourLink({editor, project, script, lang, mode, from}: TourLink): Promise<string> {
    if (from && !parseTour(script).some(step => step.op === 'mark' && step.name === from)) throw new TourScriptError('mark');
    const url = new URL(editor);
    if (lang) url.searchParams.set('lang', lang);
    url.searchParams.set('project_url', new URL(project, editor).href);
    url.searchParams.set('tour', await packTour(script));
    if (mode === 'together') url.searchParams.set('tour_mode', mode);
    if (from) url.searchParams.set('tour_from', from);
    return url.href;
}

/** Where a tour comes from, for a reader who is asked before it plays. */
export interface TourSource {
    /** Host of the script file. Absent when the link itself carries the script. */
    script?: string;
    /** Host of the project. Absent when the link does not name one. */
    project?: string;
}
export interface TourRequest {mode: TourMode; from?: string;
    /** Set unless this site serves both the script and the project. Anyone could have written such a link. */
    outside?: TourSource;
    read(request?: typeof fetch): Promise<string>}
/** Read the way the editor fetches it: an address without http(s): is taken as a host name. */
function projectAddress(page: URL) {
    const value = page.searchParams.get('project_url');
    if (!value) return;
    try {return new URL(/^(https?|data):/.test(value) ? value : 'https://' + value, page);} catch {return;}
}

/** `tour` carries the script itself and `tour_url` names a text file. */
export function readTourRequest(pageURL: string): TourRequest | undefined {
    const page = new URL(pageURL);
    const code = page.searchParams.get('tour');
    const source = page.searchParams.get('tour_url');
    if (!code && !source) return;
    let script: URL | undefined;
    try {if (!code) script = new URL(source!, page);} catch {/* read() reports it. */}
    const project = projectAddress(page);
    const own = (url?: URL) => !!url && /^https?:$/.test(url.protocol) && url.origin === page.origin;
    const ownScript = own(script);
    return {
        ...(ownScript && own(project) ? {} : {outside: {...(script?.host && {script: script.host}), ...(project?.host && {project: project.host})}}),
        mode: page.searchParams.get('tour_mode') === 'together' ? 'together' : 'movie',
        from: page.searchParams.get('tour_from') || undefined,
        async read(request = fetch) {
            if (code) return unpackTour(code);
            const url = new URL(source!, page);
            if (url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' &&
                (url.origin === page.origin || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))))) throw new Error('Invalid tour URL');
            const response = await request(url.href, {credentials: 'omit', referrerPolicy: 'no-referrer',
                // A redirect could hand over a script from a site that was not named.
                redirect: 'error'});
            if (!response.ok) throw new Error('Tour download failed');
            return response.text();
        }
    };
}

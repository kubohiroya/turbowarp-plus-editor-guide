// SPDX-License-Identifier: MPL-2.0
import type {StageGuide, Anchor, Spec, Result} from './stage-guide.js';
import type {Side} from './stage-layout.js';
export const GUIDE_EXTENSION_ID = 'kubohiroyaeditorguide';

export function stageInfo(ja: boolean) {
    const menu = (values: string[], labels: string[]) => ({items: values.map((value, i) => ({value, text: labels[i]}))});
    const side = {type: 'string', menu: 'stageSides', defaultValue: 'auto'};
    const subject = {type: 'string', menu: 'stageTargets'};
    const message = {type: 'string', defaultValue: ja ? 'ここを押してみよう' : 'Try clicking here'};
    const command = (opcode: string, text: string, args: object = {}) =>
        ({opcode, blockType: 'command', text, arguments: args, filter: ['sprite']});
    const reporter = (opcode: string, text: string, blockType = 'reporter') =>
        ({opcode, text, blockType, filter: ['sprite'], disableMonitor: true});
    return {blocks: [
        command('stageSprite', ja ? '[SUBJECT] の [SIDE] 側で [MESSAGE] と案内する' :
            'guide [SUBJECT] on [SIDE] saying [MESSAGE]', {SUBJECT: subject, SIDE: side, MESSAGE: message}),
        command('stagePoint', ja ? 'x [X] y [Y] の [SIDE] 側で [MESSAGE] と案内する' :
            'guide x [X] y [Y] on [SIDE] saying [MESSAGE]', {X: {type: 'number', defaultValue: 100},
            Y: {type: 'number', defaultValue: 20}, SIDE: side, MESSAGE: message}),
        command('stageClone', ja ? 'クローン参照 [REF] の [SIDE] 側で [MESSAGE] と案内する' :
            'guide clone reference [REF] on [SIDE] saying [MESSAGE]', {REF: {type: 'string'}, SIDE: side, MESSAGE: message}),
        command('stageGap', ja ? '案内の隙間を [GAP] にする' : 'set guide gap to [GAP]', {GAP: {type: 'number', defaultValue: 12}}),
        command('stageFollow', ja ? '案内の対象に [FOLLOW]' : 'guide tracking [FOLLOW]',
            {FOLLOW: {type: 'string', menu: 'stageTracking', defaultValue: 'on'}}),
        command('stageText', ja ? '案内の文を [MESSAGE] にする' : 'set guide text to [MESSAGE]', {MESSAGE: message}),
        command('stageStyle', ja ? '案内の吹き出しを Bubble スタイル [STYLE] にする（空欄で標準）' :
            'use Bubble style [STYLE] for guides (blank for default)', {STYLE: {type: 'string', defaultValue: 'say'}}),
        command('stageWait', ja ? '[SUBJECT] を [MESSAGE] と案内し [UNTIL] まで待つ' :
            'guide [SUBJECT] saying [MESSAGE] until [UNTIL]', {SUBJECT: subject, MESSAGE: message,
            UNTIL: {type: 'string', menu: 'stageActions', defaultValue: 'select'}}),
        command('stageCondition', ja ? '[SUBJECT] を [MESSAGE] と案内し条件 [FUNCTION] を満たすまで待つ' :
            'guide [SUBJECT] saying [MESSAGE] until function [FUNCTION]', {SUBJECT: subject, MESSAGE: message, FUNCTION: {type: 'string'}}),
        command('stageEndEvent', ja ? '案内が終わったらイベント [EVENT] を送る' : 'send event [EVENT] when guide ends',
            {EVENT: {type: 'string'}}),
        command('stageHide', ja ? '自分の案内を閉じる' : 'hide my stage guide'),
        reporter('stageVisible', ja ? '自分の案内を表示中' : 'showing my stage guide?', 'Boolean'),
        reporter('stageSide', ja ? '案内役がいる側' : 'stage guide side'),
        reporter('stageResult', ja ? '直前のステージ案内の結果' : 'last stage guide result')
    ], menus: {
        stageSides: menu(['auto', 'right', 'left', 'top', 'bottom'], ja ? ['自動', '右', '左', '上', '下'] : ['auto', 'right', 'left', 'top', 'bottom']),
        stageTargets: {items: 'stageTargets', acceptReporters: true},
        stageTracking: menu(['on', 'off'], ja ? ['追従する', '追従しない'] : ['on', 'off']),
        stageActions: menu(['select', 'continue'], ja ? ['対象を選ぶ', '次へ'] : ['target selected', 'continue'])
    }};
}

type Args = Record<string, unknown>;
type Tool = {target: {id: string}; thread: object};
export class StageCommands {
    readonly outcomes = new WeakMap<object, string>();
    readonly stage?: StageGuide;
    constructor(stage?: StageGuide) {this.stage = stage;}
    stageTargets() {
        const list = this.stage?.originals();
        return list?.length ? list : [{text: '—', value: ''}];
    }
    stageRemember(thread: object, result?: Result<unknown>, success = '') {
        this.outcomes.set(thread, result ? result.ok ? success : result.code : 'UNAVAILABLE');
    }
    async stageShow(args: Args, u: Tool, anchor: Anchor, wait?: 'select' | 'continue' | 'condition') {
        const {target, thread} = u;
        const stage = this.stage;
        if (!stage) return;
        if (anchor.kind === 'sprite') anchor = {...anchor, targetId: stage.spriteId(anchor.targetId)};
        const shown = stage.open({speakerId: target.id, anchor, side: (args.SIDE ?? 'auto') as Side | 'auto',
            text: String(args.MESSAGE ?? '')});
        if (!shown.ok || !wait) return this.stageRemember(thread, shown, 'shown');
        const signal = new AbortController().signal;
        const predicate = typeof args.FUNCTION === 'object' ? JSON.stringify(args.FUNCTION) : String(args.FUNCTION);
        const result = await (wait === 'condition' ? stage.waitUntil(shown.value, predicate, signal, thread) :
            stage.wait(shown.value, wait, signal, thread));
        if (!result.ok) stage.hide(shown.value);
        this.stageRemember(thread, result, result.ok ? result.value : '');
    }
    stageSprite(a: Args, u: Tool) {return this.stageShow(a, u, {kind: 'sprite', targetId: String(a.SUBJECT)});}
    stageClone(a: Args, u: Tool) {return this.stageShow(a, u, {kind: 'clone', ref: String(a.REF)});}
    stagePoint(a: Args, u: Tool) {return this.stageShow(a, u, {kind: 'point', x: Number(a.X), y: Number(a.Y)});}
    stageWait(a: Args, u: Tool) {
        return this.stageShow(a, u, {kind: 'sprite', targetId: String(a.SUBJECT)}, a.UNTIL === 'continue' ? 'continue' : 'select');
    }
    stageCondition(a: Args, u: Tool) {return this.stageShow(a, u, {kind: 'sprite', targetId: String(a.SUBJECT)}, 'condition');}
    stagePatch(u: Tool, patch: Partial<Omit<Spec, 'speakerId'>>) {
        this.stageRemember(u.thread, this.stage?.update(this.stage.owned(u.target.id) ?? '', patch), 'updated');
    }
    stageGap(a: Args, u: Tool) {this.stagePatch(u, {gap: Number(a.GAP)});}
    stageFollow(a: Args, u: Tool) {this.stagePatch(u, {follow: a.FOLLOW === 'on'});}
    stageText(a: Args, u: Tool) {this.stagePatch(u, {text: String(a.MESSAGE ?? '')});}
    stageStyle(a: Args, u: Tool) {
        this.stageRemember(u.thread, this.stage?.setStyle(u.target, String(a.STYLE ?? '').trim()), 'updated');
    }
    stageHide(_: Args, u: Tool) {this.stage?.hide(this.stage.owned(u.target.id) ?? '');}
    stageEndEvent(a: Args, u: Tool) {this.stageRemember(u.thread, this.stage?.bindEnd(String(a.EVENT), u.target), 'bound');}
    stageVisible(_: Args, u: Tool) {return !!this.stage?.owned(u.target.id);}
    stageSide(_: Args, u: Tool) {
        const current = this.stage?.current(this.stage.owned(u.target.id) ?? '');
        return current?.ok ? current.value.side : '';
    }
    stageResult(_: Args, u: Tool) {return this.outcomes.get(u.thread) ?? '';}
}

/** The player installs this class instead of the editor class, using the same saved block ID. */
export function createStageGuideExtension(stage: StageGuide, locale: () => string = () => 'en') {
    return class StageGuideExtension extends StageCommands {
        constructor() {super(stage);}
        getInfo() {
            const ja = locale().startsWith('ja');
            return {id: GUIDE_EXTENSION_ID, name: ja ? 'ステージ案内' : 'Stage guide',
                color1: '#6852b8', color2: '#5a479f', color3: '#4e3d8a', ...stageInfo(ja)};
        }
    };
}

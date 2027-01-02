// SPDX-License-Identifier: MPL-2.0
import type {Guide} from './core.js';
import type {GuideSprites, SpriteSide, SpriteTargetPort} from './sprites.js';
import type {NextLessonButton, NextLessonResult} from './next.js';
import {GUIDE_EXTENSION_ID, StageCommands, stageInfo} from './stage-blocks.ts';
import type {StageGuide} from './stage-guide.js';
export {GUIDE_EXTENSION_ID};
type Arguments = {TARGET?: unknown; MESSAGE?: unknown; ACTION?: unknown; SIDE?: unknown; PROJECT?: unknown; FEATURES?: unknown; LABEL?: unknown};
type Util = {thread?: unknown; target?: SpriteTargetPort};
export interface GuideThreadPort {
    on?(event: string, listener: () => void): unknown;
    off?(event: string, listener: () => void): unknown;
    removeListener?(event: string, listener: () => void): unknown;
    isActiveThread?(thread: unknown): boolean;
}
export function createGuideExtensionClass(getGuide: () => Guide | null, getLocale: () => string = () => 'en',
    getRuntime: () => GuideThreadPort | undefined = () => undefined, getSprites: () => GuideSprites | null = () => null,
    getNext: () => NextLessonButton | null = () => null, stage?: StageGuide) {
    let next: NextLessonResult = {status: 'unavailable', reason: 'not-requested'};
    return class GuideExtension extends StageCommands {
        constructor() {super(stage);}
        getInfo() {
            const ja = getLocale().startsWith('ja');
            const project = stage ? stageInfo(ja) : undefined;
            return {id: GUIDE_EXTENSION_ID, name: ja ? 'Plus Editor 案内' : 'Plus Editor Guide',
                // The Editor escapes all three colours into the toolbox XML; a missing one logs a VM error on every palette build.
                color1: '#6852b8', color2: '#5a479f', color3: '#4e3d8a',
                blocks: [
                    {opcode: 'show', blockType: 'command', text: ja ? '[TARGET] を案内する [MESSAGE]' : 'guide [TARGET] saying [MESSAGE]',
                        arguments: {TARGET: {type: 'string', menu: 'targets', defaultValue: 'editor.greenFlag'},
                            MESSAGE: {type: 'string', defaultValue: ja ? '緑の旗を押してみよう' : 'Try the green flag'}}},
                    {opcode: 'showAndWait', blockType: 'reporter',
                        text: ja ? '[TARGET] を [MESSAGE] と案内して [ACTION] を待つ' : 'guide [TARGET] saying [MESSAGE] and wait for [ACTION]',
                        arguments: {TARGET: {type: 'string', menu: 'targets', defaultValue: 'editor.greenFlag'},
                            MESSAGE: {type: 'string', defaultValue: ja ? 'ここを押してみよう' : 'Try this control'},
                            ACTION: {type: 'string', defaultValue: 'click'}}},
                    {opcode: 'spriteAndWait', blockType: 'reporter', filter: ['sprite'],
                        text: ja ? 'このスプライトを [TARGET] の [SIDE] に出し [MESSAGE] と話して [ACTION] を待つ' :
                            'guide with this sprite [SIDE] of [TARGET] saying [MESSAGE] and wait for [ACTION]',
                        arguments: {TARGET: {type: 'string', menu: 'targets', defaultValue: 'code.workspace'},
                            SIDE: {type: 'string', menu: 'sides', defaultValue: 'right'},
                            MESSAGE: {type: 'string', defaultValue: ja ? 'コードを変えてみよう' : 'Try editing the code'},
                            ACTION: {type: 'string', defaultValue: 'event:workspace.changed'}}},
                    {opcode: 'hide', blockType: 'command', text: ja ? 'Plus Editor 案内を閉じる' : 'hide Plus Editor guide'},
                    {opcode: 'result', blockType: 'reporter', text: ja ? '案内の結果' : 'guide result'},
                    {opcode: 'reason', blockType: 'reporter', text: ja ? '案内の結果の理由' : 'guide result reason'},
                    {opcode: 'offerNext', blockType: 'command',
                        text: ja ? '次の教材 [PROJECT] へのボタン [LABEL] を出す（追加機能 [FEATURES]）' :
                            'offer button [LABEL] to next lesson [PROJECT] (add features [FEATURES])',
                        arguments: {PROJECT: {type: 'string', defaultValue: 'https://example.org/next.sb3'},
                            LABEL: {type: 'string', defaultValue: ja ? '次の教材へ' : 'Next lesson'},
                            FEATURES: {type: 'string', defaultValue: ''}}},
                    {opcode: 'nextStatus', blockType: 'reporter', text: ja ? '次の教材ボタンの状態' : 'next lesson button status'},
                    {opcode: 'available', blockType: 'Boolean', text: ja ? '[TARGET] を案内できる' : 'can guide [TARGET]',
                        arguments: {TARGET: {type: 'string', menu: 'targets', defaultValue: 'editor.greenFlag'}}},
                    ...(project?.blocks ?? [])
                ], menus: {...project?.menus, targets: {acceptReporters: true, items: 'getTargets'}, sides: {acceptReporters: true,
                    items: ['left', 'right', 'top', 'bottom', 'center'].map((value, index) =>
                        ({value, text: ja ? ['左', '右', '上', '下', '中央'][index] : value}))}}};
        }
        getTargets() {
            const entries = getGuide()?.listTargets().map(target => ({text: target.label, value: target.id})) || [];
            return entries.length ? entries : [{text: 'Plus Editor', value: 'editor.greenFlag'}];
        }
        show(args: Arguments) {getGuide()?.show(String(args.TARGET ?? ''), String(args.MESSAGE ?? ''));}
        wait(args: Arguments, util?: Util, sprite = false): Promise<string> {
            const guide = getGuide();
            if (!guide) return Promise.resolve('unavailable');
            const action = String(args.ACTION ?? 'click');
            const pending = guide.showAndWait(String(args.TARGET ?? ''), String(args.MESSAGE ?? ''),
                action === 'click' ? {kind: 'click'} : {kind: 'event', event: action.startsWith('event:') ? action.slice(6) : ''},
                {presentation: !sprite});
            const generation = guide.snapshot()?.generation;
            const runtime = getRuntime();
            const thread = util?.thread;
            const stopped = () => {
                if (generation !== undefined && thread && runtime?.isActiveThread?.(thread) === false) {
                    guide.cancelPresentation(generation, 'thread-stopped');
                }
            };
            const observe = generation !== undefined && thread && runtime?.isActiveThread && runtime.on &&
                (runtime.off || runtime.removeListener);
            if (observe) runtime.on!('AFTER_EXECUTE', stopped);
            const abort = new AbortController();
            if (sprite && generation !== undefined) {
                const sprites = getSprites();
                if (!sprites || !util?.target || util.target.isStage) guide.failPresentation(generation, 'sprite-unavailable');
                else void sprites.place(util.target.id, String(args.TARGET ?? ''), {side: String(args.SIDE ?? 'right') as SpriteSide,
                    message: String(args.MESSAGE ?? ''), signal: abort.signal,
                    onLost: reason => guide.failPresentation(generation, reason)}).then(placed => {
                    if (!('lease' in placed)) guide.failPresentation(generation, placed.result.reason);
                }).catch(() => guide.failPresentation(generation, 'sprite-renderer-unavailable'));
            }
            return pending.then(result => result.status).finally(() => {
                abort.abort();
                if (observe) (runtime!.off || runtime!.removeListener)!.call(runtime, 'AFTER_EXECUTE', stopped);
            });
        }
        showAndWait(args: Arguments, util?: Util) {return this.wait(args, util);}
        spriteAndWait(args: Arguments, util?: Util) {return this.wait(args, util, true);}
        hide() {getGuide()?.hide(); getNext()?.hide();}
        offerNext(args: Arguments) {
            const button = getNext();
            next = button ? button.show({projectUrl: String(args.PROJECT ?? ''), features: String(args.FEATURES ?? ''),
                label: String(args.LABEL ?? ''), locale: getLocale()}) : {status: 'unavailable', reason: 'not-attached'};
        }
        nextStatus() {return next.status === 'shown' ? 'shown' : next.reason;}
        result() {return getGuide()?.lastResult()?.status || 'unavailable';}
        reason() {return getGuide()?.lastResult()?.reason || 'not-attached';}
        available(args: Arguments) {return getGuide()?.listTargets().some(target => target.id === String(args.TARGET) && target.available) || false;}
    };
}

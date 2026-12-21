// SPDX-License-Identifier: MPL-2.0
import React, {useLayoutEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import {Joyride, type EventData} from 'react-joyride';
import {Guide, type GuideTarget} from './core.js';
import {createGuideExtensionClass, GUIDE_EXTENSION_ID} from './extension.js';
import {GuideSprites, type SpriteRuntimePort} from './sprites.js';
import {NextLessonButton} from './next.js';
import {LessonController, type GuideLesson, type LessonVm} from './lesson.js';
import {LessonView} from './lesson-view.js';
import {registerTutorialHelp} from './tutorial-help.js';
import {registerTutorialPoint} from './tutorial-point.js';
import type {PointWorkspace} from './point.js';
import {loadLessonManifest} from './lesson-manifest.js';
export interface EventPort {on?(event: string, listener: (...args: unknown[]) => void): unknown;
    emit?(event: string): unknown;
    isActiveThread?(thread: unknown): boolean;
    off?(event: string, listener: (...args: unknown[]) => void): unknown;
    removeListener?(event: string, listener: (...args: unknown[]) => void): unknown}
export interface GuideVm extends EventPort {
    runtime?: EventPort & SpriteRuntimePort;
    addSprite?: LessonVm['addSprite'];
    deleteSprite?: LessonVm['deleteSprite'];
    setEditingTarget?: LessonVm['setEditingTarget'];
    getEditingTarget?: LessonVm['getEditingTarget'];
    editingTarget?: LessonVm['editingTarget'];
    extensionManager?: {
        addBuiltinExtension(id: string, extension: ReturnType<typeof createGuideExtensionClass>): void;
        isExtensionLoaded(id: string): boolean;
        loadExtensionURL(id: string): Promise<unknown>;
        refreshBlocks?(id: string): Promise<unknown>;
    };
}
interface WorkspacePort extends PointWorkspace {addChangeListener?(listener: (event: {type?: string; isUiEvent?: boolean}) => void): void;
    removeChangeListener?(listener: (event: {type?: string; isUiEvent?: boolean}) => void): void}
export interface EditorGuideOptions {
    vm: GuideVm;
    document: Document;
    locale?: string;
    targets?: readonly GuideTarget[];
    getBlockly?: () => Promise<{getMainWorkspace?(): WorkspacePort}>;
    onError?: (error: unknown) => void;
    /** Wait for the host layout before mounting a lesson or offering sprite imports. */
    requestTutorialLayout?: (isCurrent: () => boolean) => Promise<boolean>;
}
export interface LessonHandle {controller: LessonController; close(): void}
export interface LessonViewOptions {container?: HTMLElement; onClose?(): void; autoEnable?: boolean}
interface Bridge {guide: Guide | null; sprites: GuideSprites | null; next: NextLessonButton | null; locale: string;
    openLesson?: (lesson: GuideLesson, options?: LessonViewOptions) => LessonHandle}
const bridges = new WeakMap<object, Bridge>();
function bridgeFor(vm: GuideVm): Bridge | null {
    const manager = vm.extensionManager;
    if (!manager?.addBuiltinExtension) return null;
    let bridge = bridges.get(vm);
    if (!bridge) {
        bridge = {guide: null, sprites: null, next: null, locale: 'en'};
        const owned = bridge;
        manager.addBuiltinExtension(GUIDE_EXTENSION_ID, createGuideExtensionClass(() => owned.guide, () => owned.locale,
            () => vm.runtime, () => owned.sprites, () => owned.next));
        bridges.set(vm, bridge);
    }
    return bridge;
}
/** Register before project loading; rendering attaches later through the workspace port. */
export function installGuideExtension(vm: GuideVm): boolean {return Boolean(bridgeFor(vm));}
export function openGuideLesson(vm: GuideVm, lesson: GuideLesson, options?: LessonViewOptions): LessonHandle {
    const bridge = bridges.get(vm);
    if (!bridge?.openLesson) throw new Error('Editor guide is not attached');
    return bridge.openLesson(lesson, options);
}
export {LessonController, LessonView, loadLessonManifest};
export type {GuideLesson, LessonVm};
// Joyride normally shields everything outside the highlighted target. Keep only
// the lesson buttons reachable. A docked stage may move while a step is waiting.
function keepHelpAccessible(doc: Document) {
    const view = doc.defaultView!;
    const tools = doc.getElementsByClassName('tw-help-tools');
    const overlays = doc.getElementsByClassName('react-joyride__overlay');
    let frame: number;
    let previous = '';
    let previousOverlay: HTMLElement | undefined;
    const update = () => {
        const overlay = (tools.length || previous) && overlays[0] as HTMLElement | undefined;
        if (overlay) {
            const bounds = overlay.getBoundingClientRect();
            let holes = '';
            for (const tool of Array.from(tools)) {
                const rect = tool.getBoundingClientRect();
                if (!rect.width || !rect.height) continue;
                const x = rect.left - bounds.left, y = rect.top - bounds.top;
                const right = x + rect.width, bottom = y + rect.height;
                holes += `,${x}px ${y}px,${right}px ${y}px,${right}px ${bottom}px,${x}px ${bottom}px,${x}px ${y}px,0 0`;
            }
            if (previousOverlay !== overlay || previous !== holes) {
                overlay.style.clipPath = holes ? `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0${holes})` : '';
                previousOverlay = overlay;
                previous = holes;
            }
        }
        frame = view.requestAnimationFrame(update);
    };
    update();
    return () => {
        view.cancelAnimationFrame(frame);
        if (previousOverlay) previousOverlay.style.clipPath = '';
    };
}

export function GuideView({guide, locale = 'en'}: {guide: Guide; locale?: string}) {
    const [snapshot, setSnapshot] = useState(guide.snapshot);
    useLayoutEffect(() => guide.subscribe(() => setSnapshot(guide.snapshot())), [guide]);
    useLayoutEffect(() => {
        if (!snapshot) return;
        const element = snapshot.element;
        const previousOutline = element.style.outline;
        const previousOffset = element.style.outlineOffset;
        element.style.outline = '3px solid #6852b8';
        element.style.outlineOffset = '-3px';
        const applied = element.style.outline;
        return () => {
            if (element.style.outline === applied) element.style.outline = previousOutline;
            if (element.style.outlineOffset === '-3px') element.style.outlineOffset = previousOffset;
        };
    }, [snapshot?.generation]);
    useLayoutEffect(() => {
        if (snapshot?.presentation) return keepHelpAccessible(guide.document);
    }, [guide, snapshot?.presentation]);
    if (!snapshot || !snapshot.presentation) return null;
    const ja = locale.startsWith('ja');
    const bounds = snapshot.element.getBoundingClientRect();
    const view = guide.document.defaultView!;
    // A workspace can fill the viewport, leaving no room for an anchored tooltip on either side.
    const placement = bounds.width > view.innerWidth * 0.6 && bounds.height > view.innerHeight * 0.6 ? 'center' : 'auto';
    const onEvent = (event: EventData) => {
        if (event.type === 'error:target_not_found' || event.type === 'error') {
            guide.failPresentation(snapshot.generation, 'renderer-target-unavailable');
        } else if (event.action === 'close' || event.action === 'skip') {
            guide.cancelPresentation(snapshot.generation, 'closed');
        }
    };
    return <Joyride key={snapshot.generation} run steps={[{target: snapshot.element, content: snapshot.message,
        placement, skipScroll: placement === 'center', hideOverlay: placement === 'center'}]}
        portalElement={guide.document.body} onEvent={onEvent}
        options={{skipBeacon: true, blockTargetInteraction: false, disableFocusTrap: true, buttons: ['close'],
            overlayClickAction: false, dismissKeyAction: 'close', scrollDuration: 0, targetWaitTimeout: 0, zIndex: 2147483000}}
        locale={{close: ja ? '案内を閉じる' : 'Close guide'}} />;
}
/** Own GUI target matching here; callers only provide public DOM and Blockly ports. */
export function editorTargets(document: Document, getWorkspace: () => WorkspacePort | undefined): GuideTarget[] {
    return [
        {id: 'editor.fileMenu', label: 'ファイルメニュー / File menu',
            resolve: () => [...document.querySelectorAll('[class*="menu-bar_file-group"] [class*="menu-bar_collapsible-label"]')]
                .filter(element => ['ファイル', 'File'].includes(element.textContent?.trim() || ''))
                .map(element => element.parentElement!).filter(Boolean)},
        {id: 'editor.pair', label: 'ペアプログラミング / Pair programming',
            resolve: () => [...document.querySelectorAll('button.tw-pair-trigger')]},
        {id: 'editor.account', label: 'アカウント / Accounts',
            resolve: () => [...document.querySelectorAll('button.tw-pair-account-trigger')]},
        {id: 'editor.greenFlag', label: '緑の旗 / Green flag',
            resolve: () => [...document.querySelectorAll('[data-testid="green-flag"], img[class*="green-flag_green-flag"]')]},
        {id: 'sprite.list', label: 'スプライト一覧 / Sprites',
            resolve: () => [...document.querySelectorAll('[class*="sprite-selector_items-wrapper"]')]},
        {id: 'project.search', label: '作品全体からのキーワード検索 / Project-wide keyword search',
            resolve: () => [...document.querySelectorAll('input[aria-label="作品全体を検索"], input[aria-label="Search project"]')]},
        {id: 'code.find', label: 'コードの検索 / Find in code',
            resolve: () => [...document.querySelectorAll('input.sa-find-input')]},
        {id: 'code.workspace', label: 'コード / Code', events: ['workspace.changed'],
            resolve: () => getWorkspace()?.getInjectionDiv?.() || null}
    ];
}
export function attachEditorGuide({vm, document, locale = 'en', targets, getBlockly, onError, requestTutorialLayout}: EditorGuideOptions) {
    const manager = vm.extensionManager;
    if (!manager?.addBuiltinExtension || !document?.body) {
        return {guide: null, ready: Promise.resolve(false), dispose() {}};
    }
    const bridge = bridgeFor(vm)!;
    if (bridge.guide) throw new Error('Guide is already attached to this VM');
    const guide = new Guide(document);
    let workspace: WorkspacePort | undefined;
    let currentWorkspace = () => workspace;
    const sprites = new GuideSprites(guide, vm.runtime || {}, {
        workspace: () => currentWorkspace(),
        editing: () => (vm.getEditingTarget?.() || vm.editingTarget)?.id
    });
    const next = new NextLessonButton(document);
    bridge.guide = guide; bridge.sprites = sprites; bridge.next = next; bridge.locale = locale;
    const container = document.createElement('div');
    container.dataset.twEditorGuide = 'true';
    document.body.appendChild(container);
    let disposed = false;
    let activeLesson: LessonHandle | null = null;
    const disposals: Array<() => void> = [];
    bridge.openLesson = (lesson, options = {}) => {
        if (disposed || !vm.runtime || !vm.addSprite || !vm.setEditingTarget ||
            (!vm.getEditingTarget && !('editingTarget' in vm))) throw new Error('Lesson sprite APIs are unavailable');
        if (activeLesson?.controller.lesson.id === lesson.id) return activeLesson;
        activeLesson?.close();
        const surface = options.container || document.createElement('div');
        if (surface.ownerDocument !== document) throw new Error('Lesson must use the editor document');
        const controller = new LessonController(lesson, vm as LessonVm, sprites,
            () => surface.querySelector('.tw-lesson-log')?.getBoundingClientRect());
        if (!options.container) {
            surface.dataset.twGuideLessonWindow = 'true';
            surface.style.cssText = 'position:fixed;right:16px;top:60px;width:min(560px,calc(100vw - 32px));height:min(680px,calc(100vh - 80px));z-index:2147482990;resize:both;overflow:hidden;';
        }
        let mounted = false;
        let closed = false;
        const handle: LessonHandle = {controller, close() {
            if (closed) return; closed = true;
            controller.dispose();
            if (mounted) ReactDOM.unmountComponentAtNode(surface);
            if (!options.container) surface.remove();
            if (activeLesson === handle) activeLesson = null;
            options.onClose?.();
        }};
        activeLesson = handle;
        const isCurrent = () => !closed && !disposed && activeLesson === handle;
        const mount = (accepted: boolean) => {
            if (!isCurrent()) return;
            if (!accepted) {handle.close(); return;}
            if (!options.container) document.body.appendChild(surface);
            mounted = true;
            if (options.autoEnable) void controller.setEnabled(true);
            ReactDOM.render(<LessonView controller={controller} locale={locale} onClose={handle.close}/>, surface);
        };
        if (requestTutorialLayout) {
            void requestTutorialLayout(isCurrent).then(mount).catch(error => {
                if (isCurrent()) {handle.close(); onError?.(error);}
            });
        } else mount(true);
        return handle;
    };
    try {
        for (const target of targets || editorTargets(document, () => currentWorkspace())) disposals.push(guide.register(target));
        ReactDOM.render(<GuideView guide={guide} locale={locale} />, container);
    } catch (error) {
        bridge.openLesson = undefined;
        guide.dispose(); sprites.dispose(); next.hide();
        for (const cleanup of disposals.reverse()) cleanup();
        ReactDOM.unmountComponentAtNode(container);
        container.remove(); bridge.guide = null; bridge.sprites = null; bridge.next = null;
        throw error;
    }
    for (const port of new Set([vm, vm.runtime])) {
        if (!port?.on || !(port.off || port.removeListener)) continue;
        for (const event of ['PROJECT_STOP_ALL', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']) {
            const cancel = () => {
                const reason = event === 'PROJECT_STOP_ALL' ? 'stopped' : 'project-changed';
                guide.hide(reason); sprites.hideAll(reason); next.hide();
            };
            port.on(event, cancel);
            disposals.push(() => (port.off || port.removeListener)?.call(port, event, cancel));
        }
    }
    const runtime = vm.runtime;
    if (runtime?.on && (runtime.off || runtime.removeListener)) {
        disposals.push(registerTutorialPoint(runtime, sprites), registerTutorialHelp(runtime));
        runtime.on('AFTER_EXECUTE', sprites.afterExecute);
        disposals.push(() => (runtime.off || runtime.removeListener)!.call(runtime, 'AFTER_EXECUTE', sprites.afterExecute));
    }
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        activeLesson?.close(); bridge.openLesson = undefined;
        guide.dispose(); sprites.dispose(); next.hide();
        for (const cleanup of disposals.splice(0).reverse()) cleanup();
        ReactDOM.unmountComponentAtNode(container);
        container.remove();
        if (bridge!.guide === guide) {bridge!.guide = null; bridge!.sprites = null; bridge!.next = null;}
    };
    const ready = (async () => {
        try {
            if (!manager.isExtensionLoaded(GUIDE_EXTENSION_ID)) await manager.loadExtensionURL(GUIDE_EXTENSION_ID);
            else await manager.refreshBlocks?.(GUIDE_EXTENSION_ID);
            if (getBlockly) {
                const blocks = await getBlockly();
                if (!disposed) {
                    currentWorkspace = () => blocks.getMainWorkspace?.();
                    workspace = currentWorkspace();
                    const current = workspace;
                    const changed = (event: {type?: string; isUiEvent?: boolean}) => {
                        if (!event.isUiEvent && ['change', 'create', 'delete', 'move'].includes(event.type || '')) {
                            guide.notify('code.workspace', 'workspace.changed');
                        }
                    };
                    if (current?.addChangeListener && current.removeChangeListener) {
                        current.addChangeListener(changed);
                        disposals.push(() => current.removeChangeListener?.(changed));
                    }
                }
            }
            if (!disposed) {
                const pageURL = document.defaultView?.location.href;
                const source = pageURL && new URL(pageURL).searchParams.get('twPlusLesson');
                if (source) void loadLessonManifest(source, pageURL!).then(lesson => {
                    if (disposed) return;
                    // External manifests still require a deliberate choice before importing into a project.
                    const autoEnable = new URL(source, pageURL!).origin === new URL(pageURL!).origin;
                    const open = () => {
                        if (!disposed) bridge.openLesson?.(lesson, {autoEnable});
                    };
                    if (autoEnable && runtime?.on && (runtime.off || runtime.removeListener) &&
                        !runtime.targets?.some(target => target.isStage)) {
                        // A fast manifest can arrive before the initial project. Never import into a transient VM.
                        const loaded = () => {unsubscribe(); open();};
                        const unsubscribe = () => (runtime.off || runtime.removeListener)!.call(runtime, 'PROJECT_LOADED', loaded);
                        runtime.on('PROJECT_LOADED', loaded);
                        disposals.push(unsubscribe);
                    } else open();
                }).catch(error => {
                    if (disposed) return;
                    const notice = document.createElement('div');
                    notice.setAttribute('role', 'alert'); notice.dataset.twGuideLessonError = 'true';
                    notice.style.cssText = 'position:fixed;right:16px;top:60px;max-width:440px;padding:16px;background:white;color:#222;border:2px solid #7051b5;border-radius:12px;z-index:2147482990;';
                    notice.textContent = locale.startsWith('ja') ? '講座を開けませんでした。教材のURLと接続を確認して、ページを開き直してください。' :
                        'The lesson could not be opened. Check the lesson URL and connection, then reload this page.';
                    const close = document.createElement('button'); close.type = 'button';
                    close.textContent = locale.startsWith('ja') ? '閉じる' : 'Close';
                    close.onclick = () => notice.remove(); notice.appendChild(close); document.body.appendChild(notice);
                    disposals.push(() => notice.remove()); onError?.(error);
                });
            }
            return !disposed;
        } catch (error) {dispose(); onError?.(error); return false;}
    })();
    return {guide, sprites, ready, dispose};
}

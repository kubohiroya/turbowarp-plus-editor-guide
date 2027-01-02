// SPDX-License-Identifier: MPL-2.0
import React, {useLayoutEffect, useState} from 'react';
import ReactDOM from 'react-dom';
import {Joyride, type EventData} from 'react-joyride';
import {Guide, type GuideTarget} from './core.js';
import type {StageGuide} from './stage-guide.js';
import {createGuideExtensionClass, GUIDE_EXTENSION_ID} from './extension.js';
import {GuideSprites, type SpriteRuntimePort} from './sprites.js';
import {NextLessonButton} from './next.js';
import {LessonController, type GuideLesson, type LessonVm} from './lesson.js';
import {LessonView} from './lesson-view.js';
import {registerTutorialHelp} from './tutorial-help.js';
import {registerTutorialPoint} from './tutorial-point.js';
import type {PointWorkspace} from './point.js';
import {loadLessonManifest} from './lesson-manifest.js';
import {inspectorTarget} from './inspector-practice.js';
import {layoutTarget} from './layout-practice.js';
import {editorTargets} from './targets.js';
import {readTourRequest} from './tour-script.js';
import {playTour, tourErrorText, type TourHandle} from './tour.js';
export {editorTargets};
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
interface Bridge {optional: boolean; guide: Guide | null; sprites: GuideSprites | null; next: NextLessonButton | null; locale: string;
    openLesson?: (lesson: GuideLesson, options?: LessonViewOptions) => LessonHandle}
const bridges = new WeakMap<object, Bridge>();
type OfferExtension = (id: string, provider: ReturnType<typeof createGuideExtensionClass>) => void;
function bridgeFor(vm: GuideVm, offer?: OfferExtension, stage?: StageGuide): Bridge | null {
    const manager = vm.extensionManager;
    if (!manager?.addBuiltinExtension) return null;
    let bridge = bridges.get(vm);
    if (!bridge) {
        bridge = {optional: !!offer, guide: null, sprites: null, next: null, locale: 'en'};
        const owned = bridge;
        const extension = createGuideExtensionClass(() => owned.guide, () => owned.locale,
            () => vm.runtime, () => owned.sprites, () => owned.next, stage);
        if (offer) offer(GUIDE_EXTENSION_ID, extension);
        else manager.addBuiltinExtension(GUIDE_EXTENSION_ID, extension);
        bridges.set(vm, bridge);
    }
    return bridge;
}
/** Register before project loading; rendering attaches later through the workspace port. */
export function installGuideExtension(vm: GuideVm, offer?: OfferExtension, stage?: StageGuide): boolean {return Boolean(bridgeFor(vm, offer, stage));}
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
    const practice = React.useRef<HTMLElement>(null);
    // Keep the last illustration scrollable above the floating instruction. The
    // chat already follows its latest message when the log viewport resizes.
    useLayoutEffect(() => {
        const prompt = practice.current;
        if (!prompt || !snapshot?.waiting || snapshot.targetId !== 'code.layout') return;
        const log = guide.document.querySelector<HTMLElement>('.plus-tutorial-chat:not([hidden]) > [role="log"]');
        const footer = log?.parentElement?.querySelector('footer');
        const view = guide.document.defaultView;
        if (!log || !footer || !view?.ResizeObserver) return;
        const previous = log.style.marginBottom;
        const update = () => {
            const area = footer.getBoundingClientRect();
            const box = prompt.getBoundingClientRect();
            const overlap = area.right > box.left && area.left < box.right ? area.top - box.top : 0;
            log.style.marginBottom = overlap > 0 ? Math.ceil(overlap + 6) + 'px' : previous;
        };
        const observer = new view.ResizeObserver(update);
        observer.observe(prompt);
        observer.observe(log.parentElement!);
        observer.observe(footer);
        view.addEventListener('resize', update);
        update();
        return () => {
            observer.disconnect();
            view.removeEventListener('resize', update);
            log.style.marginBottom = previous;
        };
    }, [guide, snapshot?.generation, snapshot?.waiting, snapshot?.targetId]);
    useLayoutEffect(() => guide.subscribe(() => setSnapshot(guide.snapshot())), [guide]);
    useLayoutEffect(() => {
        if (!snapshot || snapshot.targetId === 'data.inspector') return;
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
    // Keep the full workspace clickable. Escape belongs to the jump's return gesture.
    const inspector = snapshot.targetId === 'data.inspector';
    if ((inspector || snapshot.targetId === 'code.layout') && snapshot.waiting) {
        return <aside ref={practice} data-layout-practice={inspector ? undefined : ''} data-inspector-practice={inspector ? '' : undefined} aria-live="polite" style={{position: 'fixed', zIndex: 2147483000,
            ...(inspector ? {left: 14} : {right: 14}), bottom: 56, width: 'min(410px, 90vw)', boxSizing: 'border-box', padding: '12px 16px',
            borderRadius: 12, background: '#172d50', color: '#fff', font: '15px/1.6 system-ui',
            boxShadow: '0 3px 14px #0003', pointerEvents: 'none'}}>
            <button type="button" aria-label={ja ? '練習を終了' : 'End practice'} style={{float: 'right',
                pointerEvents: 'auto', color: 'white', background: 'transparent', border: 0, fontSize: 20, cursor: 'pointer'}}
                onClick={() => guide.cancelPresentation(snapshot.generation)}>×</button>
            <strong style={{display: 'block', color: snapshot.retry ? '#ffdb86' : '#90ede0'}}>
                {snapshot.retry ? (ja ? 'もう一度試そう' : 'Try again') : (ja ? 'やってみよう' : 'Your turn')}
            </strong>
            {snapshot.message}
        </aside>;
    }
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
/**
 * The lesson window stands at the right, where a panel drawer opens too. While the place to look at is mostly under
 * the window, stand at the left instead, if the two fit side by side. A size the learner chose stays as it is.
 */
function makeRoom(surface: HTMLElement, rect?: DOMRect) {
    const view = surface.ownerDocument.defaultView!;
    const {width, top, bottom} = surface.getBoundingClientRect();
    if (!width) return;
    const home = view.innerWidth - 16 - width;
    const across = rect ? Math.min(rect.right, home + width) - Math.max(rect.left, home) : 0;
    const down = rect ? Math.min(rect.bottom, bottom) - Math.max(rect.top, top) : 0;
    const covered = !!rect && across > 0 && down > 0 && across * down > rect.width * rect.height / 2;
    const aside = covered && rect!.left >= width + 32;
    const left = aside ? '16px' : '', right = aside ? 'auto' : '16px';
    if (surface.style.left !== left) surface.style.left = left;
    if (surface.style.right !== right) surface.style.right = right;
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
            () => surface.querySelector('.tw-lesson-log')?.getBoundingClientRect(),
            options.container ? undefined : rect => makeRoom(surface, rect));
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
        if (!targets) disposals.push(guide.register(inspectorTarget(document)), guide.register(layoutTarget(() => currentWorkspace(),
            () => (vm.getEditingTarget?.() || vm.editingTarget)?.id)));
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
    const showNotice = (text: string) => {
        const notice = document.createElement('div');
        notice.setAttribute('role', 'alert'); notice.dataset.twGuideLessonError = 'true';
        notice.style.cssText = 'position:fixed;right:16px;top:60px;max-width:440px;padding:16px;background:white;color:#222;border:2px solid #7051b5;border-radius:12px;z-index:2147482990;';
        notice.textContent = text;
        const close = document.createElement('button'); close.type = 'button';
        close.textContent = locale.startsWith('ja') ? '閉じる' : 'Close';
        close.onclick = () => notice.remove(); notice.appendChild(close); document.body.appendChild(notice);
        disposals.push(() => notice.remove());
    };
    const whenProjectLoads = (open: () => void) => {
        if (runtime?.on && (runtime.off || runtime.removeListener) && !runtime.targets?.some(target => target.isStage)) {
            const loaded = () => {unsubscribe(); open();};
            const unsubscribe = () => (runtime.off || runtime.removeListener)!.call(runtime, 'PROJECT_LOADED', loaded);
            runtime.on('PROJECT_LOADED', loaded);
            disposals.push(unsubscribe);
        } else open();
    };
    let activeTour: TourHandle | undefined;
    disposals.push(() => activeTour?.close());
    const openTour = (request: NonNullable<ReturnType<typeof readTourRequest>>, pageURL: string) => {
        const script = request.read();
        // The failure is reported once the project is on screen, not over the loading view.
        script.catch(() => {});
        whenProjectLoads(() => void script.then(source => {
            if (disposed) return;
            const tour = activeTour = playTour(source, {
                guide, locale, workspace: () => currentWorkspace(),
                targets: () => (runtime?.targets || []) as readonly {id: string; isStage?: boolean; getName?(): string}[],
                editing: () => (vm.getEditingTarget?.() || vm.editingTarget)?.id,
                select: id => vm.setEditingTarget?.(id)
            }, {mode: request.mode, from: request.from, outside: request.outside, onTry: () => {
                // Reopen the project: a movie leaves the editor where its last step ended.
                const url = new URL(pageURL);
                url.searchParams.set('tour_mode', 'together'); url.searchParams.delete('tour_from');
                document.defaultView!.location.assign(url.href);
            }});
            // The green flag also announces PROJECT_STOP_ALL, so only another project ends a tour.
            if (runtime?.on && (runtime.off || runtime.removeListener)) {
                for (const event of ['PROJECT_LOADED', 'RUNTIME_DISPOSED']) {
                    runtime.on(event, tour.close);
                    void tour.finished.then(() => (runtime.off || runtime.removeListener)!.call(runtime, event, tour.close));
                }
            }
        }).catch(error => {
            if (disposed) return;
            showNotice(tourErrorText(error, locale)); onError?.(error);
        }));
    };
    const ready = (async () => {
        try {
            if (manager.isExtensionLoaded(GUIDE_EXTENSION_ID)) await manager.refreshBlocks?.(GUIDE_EXTENSION_ID);
            else if (!bridge.optional) await manager.loadExtensionURL(GUIDE_EXTENSION_ID);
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
                const tour = pageURL && readTourRequest(pageURL);
                if (tour) openTour(tour, pageURL);
                const source = pageURL && new URL(pageURL).searchParams.get('twPlusLesson');
                if (source) void loadLessonManifest(source, pageURL!).then(lesson => {
                    if (disposed) return;
                    // External manifests still require a deliberate choice before importing into a project.
                    const autoEnable = new URL(source, pageURL!).origin === new URL(pageURL!).origin;
                    const open = () => {
                        if (!disposed) bridge.openLesson?.(lesson, {autoEnable});
                    };
                    // A fast manifest can arrive before the initial project. Never import into a transient VM.
                    if (autoEnable) whenProjectLoads(open);
                    else open();
                }).catch(error => {
                    if (disposed) return;
                    showNotice(locale.startsWith('ja') ? '講座を開けませんでした。教材のURLと接続を確認して、ページを開き直してください。' :
                        'The lesson could not be opened. Check the lesson URL and connection, then reload this page.');
                    onError?.(error);
                });
            }
            return !disposed;
        } catch (error) {dispose(); onError?.(error); return false;}
    })();
    return {guide, sprites, ready, dispose};
}

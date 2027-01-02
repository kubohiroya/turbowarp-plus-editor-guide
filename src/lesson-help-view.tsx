// SPDX-License-Identifier: MPL-2.0
import React, {useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {diagramStyles, LessonDiagrams} from './lesson-diagrams.js';
import {lessonNotes, lessonReferences, type HelpContent} from './lesson-help.js';

// The rules name what the row holds by a class of the row. A `:has()` with an attribute, followed by a descendant, would
// make the browser check every block of the editor whenever anything is added.
const styles = `
.tw-help-tools{display:inline-flex;align-items:center;gap:6px;flex:none;pointer-events:auto}
.tw-help-tools button{display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap}
.tw-help-tools.tw-help-practice{gap:4px}
.tw-help-tools.tw-help-practice button{padding-inline:7px}
.tw-help-tools button[data-guide-help=simulator]{background:#07695e;color:white;border-color:#49c6b3}
.tw-help-tools button[data-guide-help=simulator]:hover{background:#064f49;color:white}
@container (max-width:420px){.tw-help-tools.tw-help-practice button svg{display:none}}
/* The English labels are longer. Keep them on one row with the editor's stage button and the green flag. */
@container (max-width:420px){.plus-tutorial-toolbar .tw-help-en{gap:4px}
 .plus-tutorial-toolbar .tw-help-en button{padding-inline:5px;font-size:11px}
 .plus-tutorial-toolbar .tw-help-en button svg{display:none}}
/* Leave room for the stage button with wider Japanese fallback fonts. */
@container (max-width:285px){.plus-tutorial-toolbar .tw-help-tools:not(.tw-help-en):not(.tw-help-practice) button{padding-inline:5px}}
/* With the practice button, the Japanese labels miss one row by a few pixels on a 1280px screen. */
@container (max-width:285px){.plus-tutorial-toolbar .tw-help-tools:not(.tw-help-en).tw-help-practice button{padding-inline:4px}}
/* On a 1280px screen only the icon of the references fits. Lessons mention "Explanation" by name, so its label stays. */
@container (max-width:285px){.plus-tutorial-toolbar .tw-help-en:not(.tw-help-long) [data-guide-help=references]{position:relative;min-height:28px}
 .plus-tutorial-toolbar .tw-help-en:not(.tw-help-long) [data-guide-help=references] svg{display:block}
 .plus-tutorial-toolbar .tw-help-en:not(.tw-help-long) [data-guide-help=references] span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}}
/* The Git course adds a practice button (tw-help-long). Its lessons mention "Practice" and "Explanation" by name,
   so the references, which they never mention, give up their label first. The rest only gets tighter.
   While practising the label is longer, so its arrow goes, too. */
@container (max-width:500px){.plus-tutorial-toolbar .tw-help-long [data-guide-help=references]{position:relative;min-height:28px}
 .plus-tutorial-toolbar .tw-help-long [data-guide-help=references] svg{display:block}
 .plus-tutorial-toolbar .tw-help-long [data-guide-help=references] span,
 .plus-tutorial-toolbar .tw-help-waiting [data-guide-help=simulator] span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .plus-tutorial-toolbar .tw-help-long [data-guide-help=simulator]{position:relative}}
@container (max-width:380px){.plus-tutorial-toolbar:has(.tw-help-long)>button{min-inline-size:6.1em;padding-inline:5px}
 .plus-tutorial-toolbar .tw-help-long button{padding-inline:4px}}
@container (max-width:360px){.plus-tutorial-toolbar:has(.tw-help-long) label span span{display:none}}
/* A container query cannot style the toolbar itself, so margins narrow its gaps. */
@container (max-width:285px){.plus-tutorial-toolbar .tw-help-long{gap:3px;margin-inline-end:-2px}
 .plus-tutorial-toolbar:has(.tw-help-long)>button{margin-inline-start:-2px}
 .plus-tutorial-toolbar .tw-help-long button{padding-inline:2px}
 .plus-tutorial-toolbar .tw-help-long [data-guide-help=simulator] span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 .plus-tutorial-toolbar:has(.tw-help-waiting)>button{min-inline-size:5.8em;padding-inline:3px;margin-inline-start:-3px}
 .plus-tutorial-toolbar .tw-help-waiting{gap:2px;margin-inline-end:-3px}}
.tw-help-tools button:disabled{opacity:.55;cursor:default}
.tw-help-tools button:focus-visible,.tw-help-panel :focus-visible{outline:3px solid #8964ef;outline-offset:2px}
.tw-help-panel{--ink:#202e49;--muted:#475a77;--tint:#f0edff;--accent:#5b3bb4;--line:#d9dfed;--paper:white;
 box-sizing:border-box;width:min(500px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 32px);padding:0;
 margin:auto;background:var(--paper);color:var(--ink);border:none;border-radius:16px;box-shadow:0 16px 56px #14213f45;
 font:14px/1.7 system-ui,sans-serif;text-align:start;overflow-wrap:anywhere;pointer-events:auto;overscroll-behavior:contain}
.tw-help-panel::backdrop{background:#12243c80}
.tw-help-panel[open]{display:flex;flex-direction:column}
.tw-help-heading{padding:16px 20px;display:flex;gap:12px;align-items:start;border-bottom:1px solid var(--line)}
.tw-help-heading span{font-size:13px;color:var(--accent);font-weight:700}
.tw-help-heading h2{font:700 18px/1.4 system-ui,sans-serif;margin:3px 0 0;color:inherit}
.tw-help-heading button,.tw-help-body button{margin-inline-start:auto;padding:7px 12px;border-radius:8px;cursor:pointer;
 font:600 13px/1.5 system-ui,sans-serif;white-space:nowrap;background:var(--tint);color:var(--accent);border:0}
.tw-help-body{padding:16px 20px 21px;overflow:auto;overscroll-behavior:contain;user-select:text;min-height:0}
.tw-help-body h3{margin:16px 0 5px;font:bold 14px/1.5 system-ui,sans-serif;color:var(--accent)}
.tw-help-body h3:first-child,.tw-help-body p:first-child{margin-top:0}
.tw-help-body p,.tw-help-body ol{margin:4px 0 8px;white-space:pre-line}
.tw-help-body ol{padding-inline-start:1.55em}
.tw-help-body li+li{margin-top:6px}
.tw-help-body li::marker{color:var(--accent);font-weight:bold}
.tw-help-body a{display:flex;gap:10px;align-items:center;justify-content:space-between;color:var(--accent);
 border:1px solid var(--line);border-radius:10px;padding:10px 12px;text-decoration:none;font-weight:600}
.tw-help-body a+a{margin-top:8px}
.tw-help-body a:hover,.tw-help-heading button:hover{background:var(--tint)}
.tw-help-body small{display:block;font:12px/1.5 system-ui,sans-serif;color:var(--muted)}
.tw-help-body svg,.tw-help-tools svg{flex:none}
@media(prefers-color-scheme:dark){.tw-help-panel{--ink:#f1f3fc;--muted:#bdcbe6;--paper:#21293b;--tint:#423362;--accent:#ccb7ff;--line:#48546b}}
`;
const icon = (book: boolean) => <svg width="15" height="15" aria-hidden="true" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d={book ? 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14' : 'M14 4h6v6m0-6-10 10M9 5H4v15h15v-5'}/>
</svg>;

function destination(href: string) {
    const {host, hash} = new URL(href);
    return host + hash;
}

type Panel = 'notes' | 'references' | 'practice';
interface Props {
    lesson: HelpContent;
    ja: boolean;
    loading?: boolean;
    retry?: () => void;
    continueLesson?: () => void;
}

export function LessonHelp({lesson, ja, loading, retry, continueLesson}: Props) {
    const session = useRef<BroadcastChannel>();
    const [reply, setReply] = useState('');
    const [waiting, setWaiting] = useState(false);
    useLayoutEffect(() => {
        setReply('');
        setWaiting(false);
        return () => {
            session.current?.close();
            session.current = undefined;
        };
    }, [lesson.simulator]);
    const [panel, setPanel] = useState<Panel | null>(null);
    const tools = useRef<HTMLSpanElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const trigger = useRef<HTMLButtonElement>();
    const links = React.useMemo(() => lessonReferences(lesson.sections.flatMap(s => s.steps), document.baseURI), [lesson]);
    const notes = React.useMemo(() => lessonNotes(lesson), [lesson]);
    const explain = ja ? '解説' : 'Explanation';
    const references = ja ? '参考' : 'References';
    const newTab = ja ? '新しいタブで開きます' : 'Opens in a new tab';
    const unavailable = ja ? 'この単元には参考資料がありません' : 'No references for this unit';
    const open = (which: Panel) => (event: React.MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        trigger.current = event.currentTarget;
        if (which === 'references' && links.length === 1) {
            event.currentTarget.ownerDocument.defaultView?.open(links[0]!.url, '_blank', 'noopener,noreferrer');
        } else setPanel(which);
    };
    useLayoutEffect(() => {
        const popup = dialog.current;
        if (!popup) return;
        // The story checks for an explicit dialog role before handling Escape.
        // Keep other editor shortcuts out of the dialog, including in a detached stage.
        const view = popup.ownerDocument.defaultView!;
        const handleKey = (event: KeyboardEvent) => {
            // Removing the retry button during a request can temporarily move focus to the body.
            if (!popup.open || (event.target !== popup.ownerDocument.body && !popup.contains(event.target as Node))) return;
            event.stopImmediatePropagation();
            if (event.type === 'keydown' && event.key === 'Escape' && !event.isComposing) {
                event.preventDefault();
                setPanel(null);
            }
        };
        popup.showModal();
        view.addEventListener('keydown', handleKey, true);
        view.addEventListener('keyup', handleKey, true);
        return () => {
            view.removeEventListener('keydown', handleKey, true);
            view.removeEventListener('keyup', handleKey, true);
            popup.close();
            if (trigger.current?.isConnected) trigger.current.focus({preventScroll: true});
        };
    }, [panel]);
    const close = () => setPanel(null);
    const paragraphs = (label: string, lines: string[]) => lines.length > 0 &&
        <><h3>{label}</h3>{lines.map(text => <p key={text}>{text}</p>)}</>;
    const title = panel === 'practice' ? (ja ? '模擬練習を達成！' : 'Practice complete') :
        panel === 'notes' ? explain : references;
    return <span ref={tools} className={'tw-help-tools' + (lesson.simulator ? ' tw-help-practice' : '') + (ja ? '' : ' tw-help-en' +
        (lesson.simulator ? ' tw-help-long' + (waiting ? ' tw-help-waiting' : '') : ''))} data-kamishibai-keymap-ignore="">
        <style>{styles}{lesson.diagrams?.length ? diagramStyles : ''}</style>
        {lesson.simulator && <button type="button" data-guide-help="simulator"
            title={(ja ? 'シミュレーターで練習する' : 'Practice in the simulator') + ' · ' + newTab}
            onClick={event => {
                event.stopPropagation();
                const view = event.currentTarget.ownerDocument.defaultView!;
                const target = new URL(lesson.simulator!, view.location.href);
                if (view.location.origin === target.origin && target.pathname.includes('/turbowarp-plus-guides-git/') &&
                    view.BroadcastChannel && view.crypto?.randomUUID) {
                    const attempt = view.crypto.randomUUID();
                    target.searchParams.set('practice', attempt);
                    session.current?.close();
                    const channel = new view.BroadcastChannel('git-practice-' + attempt);
                    session.current = channel;
                    trigger.current = event.currentTarget;
                    setWaiting(true);
                    setReply('');
                    channel.onmessage = ({data}) => {
                        if (session.current !== channel || data?.route !== target.pathname + target.hash ||
                            typeof data.prompt !== 'string' || !data.prompt || data.prompt.length > 250) return;
                        channel.close();
                        session.current = undefined;
                        setWaiting(false);
                        setReply(data.prompt);
                        setPanel('practice');
                    };
                }
                view.open(target.href, '_blank', 'noopener,noreferrer');
            }}>{ja ? (waiting ? '練習中 ↗' : '練習 ↗') : <>{waiting ? 'Practicing' : 'Practice'}<span> ↗</span></>}</button>}
        <button type="button" data-guide-help="notes" aria-haspopup="dialog" onClick={open('notes')}>{icon(true)}{explain}</button>
        <button type="button" data-guide-help="references" onClick={open('references')} aria-haspopup={links.length === 1 ? undefined : 'dialog'}
            disabled={!links.length && !retry && !loading}
            title={links.length === 1 ? references + ' · ' + newTab : !links.length && !retry && !loading ? unavailable : references}>
            {icon(false)}<span>{references}</span>
        </button>
        {panel && tools.current && createPortal(
            <dialog ref={dialog} role="dialog" className="tw-help-panel" aria-label={title + ' · ' + lesson.title}
                data-kamishibai-keymap-ignore="" onKeyDown={event => event.stopPropagation()}
                onCancel={event => {event.preventDefault(); close();}}
                onClick={event => {event.stopPropagation();}}>
                <div className="tw-help-heading">
                    <div><span>{title}</span><h2>{lesson.title}</h2></div>
                    <button type="button" onClick={close}>{ja ? '閉じる' : 'Close'}</button>
                </div>
                <div className="tw-help-body" tabIndex={0}>
                    {panel === 'practice' && reply && <div data-guide-result="practice">
                        <h3>{ja ? 'モコ' : 'Moko'}</h3>
                        <p>{ja ? 'できたよ！ 練習の結果を一緒に振り返ろう。' : 'We did it! Let’s check what changed.'}</p>
                        <h3>{ja ? 'プラ' : 'Pura'}</h3>
                        <p>{reply}</p>
                        <p>{ja ? 'ここでの操作は練習用だよ。実際の作品や共有先は変わらないよ。' :
                            'This practice leaves your actual project and remote unchanged.'}</p>
                        <button type="button" onClick={() => {close(); continueLesson?.();}}>
                            {ja ? '会話を続ける →' : 'Continue the conversation →'}
                        </button>
                    </div>}
                    {panel === 'notes' && <>
                        {!!lesson.diagrams?.length && <LessonDiagrams key={lesson.diagrams[0]!.src}
                            diagrams={lesson.diagrams} points={notes.points} view={tools.current.ownerDocument.defaultView!} ja={ja}/>}
                        {paragraphs(ja ? '要点' : 'Key points', notes.points)}
                        {notes.actions.length > 0 && <><h3>{ja ? '操作の流れ' : 'Steps'}</h3>
                            <ol>{notes.actions.map(text => <li key={text}>{text}</li>)}</ol></>}
                        {paragraphs(ja ? '確認すること' : 'What to check', notes.cautions)}
                    </>}
                    {loading ? <p role="status">{ja ? '教材を読み込んでいます…' : 'Loading lesson…'}</p> :
                        retry ? <><p role="alert">{ja ? '教材の資料を読み込めませんでした。' : 'Could not load lesson materials.'}</p>
                            <button type="button" onClick={() => {
                                dialog.current?.focus({preventScroll: true});
                                retry();
                            }}>{ja ? '再試行' : 'Retry'}</button></> :
                            panel === 'references' && (links.length ? <>
                                <p>{ja ? '読みたい資料を選ぶと、新しいタブで開きます。' : 'Select a resource to open it in a new tab.'}</p>
                                {links.map(link => <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">
                                    <span>{link.label}<small>{destination(link.url)}</small></span>{icon(false)}</a>)}
                            </> : <p>{unavailable}</p>)}
                </div>
            </dialog>, tools.current.ownerDocument.body)}
    </span>;
}

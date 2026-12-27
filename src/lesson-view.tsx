// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import {LessonHelp} from './lesson-help-view.js';
import {lessonReferences} from './lesson-help.js';
import {LessonController, type LessonSnapshot} from './lesson.js';

const styles = `
.tw-lesson-message[data-popout] :is(.tw-lesson-avatar,.tw-lesson-name>span:first-child,.tw-lesson-bubble>p:first-child){opacity:.72}
.tw-lesson{box-sizing:border-box;display:flex;flex-direction:column;width:100%;height:100%;min-width:280px;min-height:300px;color:#142d45;background:linear-gradient(#a8c5e5,#c1d8ef);font:15px/1.55 system-ui,sans-serif;border:1px solid #223d60;border-radius:12px;overflow:hidden;overflow-wrap:anywhere}
.tw-lesson *{box-sizing:border-box}.tw-lesson p,.tw-lesson h2,.tw-lesson h3,.tw-lesson figure{margin:0}.tw-lesson button,.tw-lesson input{font:inherit}.tw-lesson button{cursor:pointer}.tw-lesson button:disabled{cursor:default;opacity:.4}
.tw-lesson-bubble a{color:#1f5b9a;text-decoration:underline}.tw-lesson :focus-visible{outline:3px solid #5286c2;outline-offset:2px}
.tw-lesson-header{padding:9px 13px;background:#223d60;color:#fff}.tw-lesson-title{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap}.tw-lesson-title h2{font:700 15px/1.4 system-ui,sans-serif;text-wrap:balance}.tw-lesson-toggle{display:flex;align-items:center;gap:4px;min-height:28px;white-space:nowrap;font:600 12px/1.4 system-ui,sans-serif;cursor:pointer;margin-left:auto}.tw-lesson-toggle input{accent-color:#60dbcb;width:16px;height:16px;margin:0}.tw-lesson-toggle svg{width:18px;height:18px;color:#60dbcb}.tw-lesson-summary{font-size:12px;color:#d5e2f2;margin-top:4px!important}
.tw-lesson-sections{display:flex;align-items:center;gap:4px;justify-content:space-between;margin-top:8px}.tw-lesson-sections button{font:600 12px/1.6 system-ui,sans-serif;white-space:nowrap;padding:3px 10px;border:1px solid #ffffff80;border-radius:16px;background:#365377;color:#fff}.tw-lesson-sections button:hover{background:#486b95}.tw-lesson-sections button[aria-current=step]{background:#fff;color:#214b7d;border-color:#fff}.tw-lesson-sections span{font-size:11px;color:#aec3dc}
.tw-lesson-conversation{position:relative;flex:1;min-height:150px;color:#102134}.tw-lesson-log{position:absolute;inset:0;overflow:auto;overflow-anchor:none;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:#33567a70 transparent;padding:0 3% 14px}.tw-lesson-history{list-style:none;margin:0 auto;padding:0;max-width:700px;display:flex;flex-direction:column;gap:13px}.tw-lesson-divider{text-align:center;margin-top:14px}.tw-lesson-divider h3{display:inline-block;font:600 12px/1.5 system-ui,sans-serif;background:#48688e;color:#fff;border-radius:18px;padding:3px 16px}
.tw-lesson-message{display:flex;gap:10px;align-items:flex-start}.tw-lesson-message[data-side=right]{flex-direction:row-reverse}.tw-lesson-avatar{width:12%;max-width:50px;min-width:34px;aspect-ratio:1;height:auto;flex:none;object-fit:contain;border-radius:50%;background:#f7fbff;box-shadow:0 1px 3px #18305530}.tw-lesson-copy{max-width:77%;min-width:0}.tw-lesson-name{display:flex;gap:8px;font-size:12px;font-weight:700;color:#253e5e;margin:0 4px 3px}.tw-lesson-message[data-side=right] .tw-lesson-name{justify-content:flex-end}.tw-lesson-current{color:#1f5b9a;font-weight:600}.tw-lesson-bubble{position:relative;border-radius:16px;background:#e2efff;color:#102134;box-shadow:0 1px 2px #18305520;padding:9px 13px;white-space:pre-wrap;overflow-wrap:anywhere}.tw-lesson-bubble:before{content:'';position:absolute;top:7px;left:-6px;width:13px;height:12px;clip-path:polygon(0 0,100% 15%,100% 100%);background:inherit}.tw-lesson-message[data-side=right] .tw-lesson-bubble{background:#92ef88}.tw-lesson-message[data-side=right] .tw-lesson-bubble:before{left:auto;right:-6px;transform:scaleX(-1)}.tw-lesson-stamp{margin-top:8px!important}.tw-lesson-stamp img{display:block;width:120px;height:116px;object-fit:contain}.tw-lesson-message[data-side=right] .tw-lesson-stamp img{margin-left:auto}
.tw-lesson-latest{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#fff;color:#214b7d;border:1px solid #285990;border-radius:20px;padding:7px 12px;font-size:12px!important}.tw-lesson-notice{font-size:13px;padding:10px;background:#f7fbff;color:#102134;border-radius:8px}.tw-lesson-footer{display:flex;align-items:center;gap:6px;padding:9px 13px;background:#f7fbff;border-top:1px solid #aec3dc}.tw-lesson-footer button{flex:1;min-width:0;min-height:38px;font-weight:600;background:#fff;color:#214b7d;border:1px solid #285990;border-radius:20px;padding:6px 8px;white-space:nowrap}.tw-lesson-footer button:hover:enabled{background:#163f72;color:#fff}.tw-lesson-footer .tw-help-tools button{font-size:13px;padding:6px 10px}.tw-lesson-footer>button:last-child{background:#285990;color:#fff}.tw-lesson-live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.tw-lesson{container-type:inline-size}
@container (max-width:345px){.tw-lesson-footer .tw-help-tools svg{display:none}.tw-lesson-footer button{font-size:12px}}
@media(pointer:coarse){.tw-lesson-toggle,.tw-lesson-sections button,.tw-lesson-footer button{min-height:44px}}

`;
interface Props {controller: LessonController; locale?: string; onClose?(): void}
interface ViewState extends LessonSnapshot {away: boolean}
interface ScrollSnapshot {end: boolean; top: number; id?: string; offset?: number}

/** The lesson surface contains conversation only; editor targets belong to the host document. */
export class LessonView extends React.Component<Props, ViewState> {
    state: ViewState = {...this.props.controller.snapshot(), away: false};
    private log = React.createRef<HTMLDivElement>();
    private unsubscribe: (() => void) | undefined;
    private resize: ResizeObserver | undefined;
    private savedScroll: ScrollSnapshot | undefined;
    private logWidth = 0;
    private logHeight = 0;
    componentDidMount() {
        this.unsubscribe = this.props.controller.subscribe(() => this.setState(this.props.controller.snapshot()));
        this.savedScroll = this.captureScroll();
        const Observer = this.log.current!.ownerDocument.defaultView?.ResizeObserver;
        if (Observer) {
            this.logWidth = this.log.current!.clientWidth; this.logHeight = this.log.current!.clientHeight;
            this.resize = new Observer(() => {
                this.logWidth = this.log.current!.clientWidth; this.logHeight = this.log.current!.clientHeight;
                if (this.savedScroll?.end) this.log.current!.scrollTop = this.log.current!.scrollHeight;
                else if (this.savedScroll) this.restoreScroll(this.savedScroll);
                this.onScroll();
            });
            this.resize.observe(this.log.current!);
        }
    }
    componentWillUnmount() {this.unsubscribe?.(); this.resize?.disconnect();}
    private captureScroll(): ScrollSnapshot {
        const log = this.log.current!;
        const top = log.getBoundingClientRect().top;
        const first = [...log.querySelectorAll<HTMLElement>('[data-line-id]')].find(el => el.getBoundingClientRect().bottom > top);
        return {end: log.scrollHeight - log.scrollTop - log.clientHeight < 24, top: log.scrollTop,
            id: first?.dataset.lineId, offset: first ? first.getBoundingClientRect().top - top : 0};
    }
    private resized() {
        return this.resize && (this.log.current!.clientWidth !== this.logWidth || this.log.current!.clientHeight !== this.logHeight);
    }
    getSnapshotBeforeUpdate() {return this.resized() && this.savedScroll ? this.savedScroll : this.captureScroll();}
    private restoreScroll(scroll: ScrollSnapshot) {
        const log = this.log.current!;
        log.scrollTop = scroll.top;
        const anchor = [...log.querySelectorAll<HTMLElement>('[data-line-id]')].find(el => el.dataset.lineId === scroll.id);
        if (anchor) log.scrollTop += anchor.getBoundingClientRect().top - log.getBoundingClientRect().top - (scroll.offset || 0);
    }
    componentDidUpdate(_previous: Props, previous: ViewState, scroll: ScrollSnapshot) {
        const log = this.log.current!;
        if (previous.reveal !== this.state.reveal) {
            const current = log.querySelector<HTMLElement>('.tw-lesson-message[aria-current=true]');
            if (current) log.scrollTop += current.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
        } else if (scroll.end && previous.history.length < this.state.history.length) log.scrollTop = log.scrollHeight;
        else this.restoreScroll(scroll);
        this.onScroll();
    }
    private onScroll = () => {
        const log = this.log.current!;
        // Resize can emit a scroll event before the observer restores the previous reading anchor.
        if (this.resized()) return;
        this.savedScroll = this.captureScroll();
        const away = log.scrollHeight - log.scrollTop - log.clientHeight >= 24;
        if (away !== this.state.away) this.setState({away});
    };
    private onKey = (event: React.KeyboardEvent) => {
        const el = event.target as HTMLElement;
        if (el.closest('.tw-help-panel')) return;
        if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || event.altKey || event.ctrlKey ||
            event.metaKey || event.shiftKey || el.closest('input,textarea,select,[contenteditable=true],.tw-lesson-log')) return;
        const controller = this.props.controller;
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            const section = Math.max(0, Math.min(3, this.state.section + (event.key === 'ArrowUp' ? -1 : 1)));
            controller.section(section);
            event.currentTarget.querySelectorAll<HTMLButtonElement>('.tw-lesson-sections button')[section]?.focus();
        }
        if (event.key === 'ArrowLeft') {event.preventDefault(); controller.action(-1);}
        if (event.key === 'ArrowRight') {event.preventDefault(); controller.action(1);}
        if (event.key === 'Escape' && this.props.onClose) {event.preventDefault(); this.props.onClose();}
    };
    render() {
        const {controller} = this.props;
        const {lesson} = controller;
        const ja = (this.props.locale || 'ja').startsWith('ja');
        const names = ja ? ['1 動機', '2 機能', '3 使い方', '4 補足'] : ['1 Motivation', '2 Feature', '3 How to', '4 More'];
        const current = controller.current();
        const all = lesson.sections.flatMap((section, s) => section.steps.map(step => ({section: s, step})));
        const history = this.state.history.map(id => all.find(record => record.step.id === id)!);
        const firstActor = Object.keys(lesson.actors)[0];
        const message = this.state.status === 'preparing' ? (ja ? '実際のエディタに講座用スプライトを追加し、選択しています。' : 'Adding and selecting the lesson sprite in the editor.') :
            this.state.error === 'sprite-import' ? (ja ? '講座用スプライトを追加できませんでした。もう一度チェックを入れてください。' : 'The lesson sprite could not be added. Check the box to retry.') :
            this.state.error === 'sprite-selection' ? (ja ? '講座用スプライトを選択できませんでした。もう一度チェックを入れてください。' : 'The lesson sprite could not be selected. Check the box to retry.') :
            this.state.error === 'guide-sprite' ? (ja ? '講座で使うスプライトを表示できません。削除した場合は、もう一度チェックを入れると必要な講座用スプライトや案内役を追加し直せます。' : 'A lesson sprite is unavailable. Check the box again to restore the missing practice sprite or guide actor.') :
            this.state.error === 'project-changed' ? (ja ? '作品が切り替わったため案内を中止しました。途中で追加された講座用スプライトが残っているので、スプライト一覧で確認してください。' : 'The project changed during import. A lesson sprite remains after cleanup was declined; check the sprite list.') :
            this.state.error === 'guide-target' ? (ja ? '操作する場所を表示できませんでした。必要なパネルを開き、もう一度チェックを入れてください。会話は引き続き読めます。' : 'The guide target is unavailable. Open the relevant panel and check the box to retry. You can continue reading.') : '';
        return <section className="tw-lesson" aria-label={lesson.title} onKeyDown={this.onKey}>
            <style>{styles}</style>
            <header className="tw-lesson-header">
                <div className="tw-lesson-title"><h2>{lesson.title}</h2><label className="tw-lesson-toggle">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-4-5.65"/></svg>
                    <span>{ja ? 'とびだすガイド' : 'Pop-out guide'}</span><input type="checkbox" checked={this.state.enabled} onChange={event => {void controller.setEnabled(event.target.checked);}}/>
                </label></div>
                <p className="tw-lesson-summary">{lesson.summary}</p>
                <nav className="tw-lesson-sections" aria-label={ja ? '講座のセクション' : 'Lesson sections'}>{names.map((name, index) => <React.Fragment key={name}>
                    {index > 0 && <span aria-hidden="true">→</span>}<button type="button" aria-current={index === this.state.section ? 'step' : undefined} onClick={() => controller.section(index)}>{name}</button>
                </React.Fragment>)}</nav>
            </header>
            <div className="tw-lesson-conversation">
                <div className="tw-lesson-log" ref={this.log} onScroll={this.onScroll} role="region" tabIndex={0} aria-label={ja ? '会話の記録。スクロールして読み返せます。' : 'Conversation history. Scroll to read earlier messages.'}>
                    <ol className="tw-lesson-history">{history.map(({step, section}, index) => <React.Fragment key={step.id}>
                        {(index === 0 || history[index - 1]!.section !== section) && <li className="tw-lesson-divider"><h3>{names[section]}</h3></li>}
                        <li className="tw-lesson-message" data-line-id={step.id} data-side={step.actor === firstActor ? 'left' : 'right'}
                            data-popout={step.id === current.id && this.state.speechOutside ? 'true' : undefined}
                            aria-current={step.id === current.id ? 'true' : undefined}>
                            <img className="tw-lesson-avatar" src={lesson.actors[step.actor]!.icon} alt=""/>
                            <div className="tw-lesson-copy"><div className="tw-lesson-name"><span>{lesson.actors[step.actor]!.name}</span>{step.id === current.id && <span className="tw-lesson-current">{ja ? 'いま' : 'Current'}</span>}</div>
                                <div className="tw-lesson-bubble"><p>{step.text}</p>{lessonReferences([step], this.log.current?.ownerDocument.baseURI || document.baseURI).map(link => <p key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a></p>)}</div>{step.stamp && <figure className="tw-lesson-stamp"><img src={step.stamp.src} alt={step.stamp.alt}/></figure>}
                            </div>
                        </li>
                    </React.Fragment>)}{message && <li className="tw-lesson-notice" role="status">{message}</li>}</ol>
                </div>
                {this.state.away && <button type="button" className="tw-lesson-latest" onClick={() => {this.log.current!.scrollTop = this.log.current!.scrollHeight; this.onScroll();}}>{ja ? '会話の末尾へ ↓' : 'Latest messages ↓'}</button>}
            </div>
            <footer className="tw-lesson-footer"><button type="button" disabled={this.state.section === 0 && this.state.action === 0} onClick={() => controller.action(-1)}>{ja ? '← 前' : '← Previous'}</button>
                <LessonHelp lesson={lesson} ja={ja} continueLesson={() => controller.action(1)}/>
                <button type="button" disabled={this.state.section === 3 && this.state.action === lesson.sections[3]!.steps.length - 1} onClick={() => controller.action(1)}>{ja ? '次 →' : 'Next →'}</button></footer>
            <span className="tw-lesson-live" aria-live="polite" aria-atomic="true">{lesson.actors[current.actor]!.name}：{current.text}</span>
        </section>;
    }
}

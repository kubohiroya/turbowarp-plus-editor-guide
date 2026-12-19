// SPDX-License-Identifier: MPL-2.0
import React, {useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {LessonDiagram} from './lesson.js';

export const diagramStyles = `
.tw-help-diagrams{margin:0 0 16px;container-type:inline-size}
.tw-help-categories{display:flex;gap:3px;padding:3px;border-radius:10px;background:var(--tint)}
.tw-help-categories button{flex:1 0 auto;margin:0;background:transparent;padding:6px 5px;font-size:12px;color:var(--muted)}
.tw-help-categories button[aria-pressed=true]{background:var(--paper);box-shadow:0 1px 4px #182a541f;color:var(--accent)}
.tw-help-categories button:hover{color:var(--accent);text-decoration:underline}
.tw-help-figure-title{margin:12px 0 8px}
.tw-help-figure-title h3:first-child{margin:0;color:var(--ink);font-size:16px}
.tw-help-diagrams :is(img,canvas):not([hidden]){display:block;width:100%;height:auto;box-sizing:border-box;
 border:1px solid var(--line);border-radius:10px;background:white}
.tw-help-diagrams figcaption{margin-top:8px;color:var(--muted)}
.tw-help-diagrams ol{font-size:13px}
@container (max-width:385px){.tw-help-categories{display:grid;grid-template-columns:1fr 1fr}
 .tw-help-categories button{white-space:normal;line-height:1.4}}
`;

interface Props {
    diagrams: readonly LessonDiagram[];
    points: readonly string[];
    view: Window;
    ja: boolean;
}

export function LessonDiagrams({diagrams, points, view, ja}: Props) {
    const motion = useMemo(() => view.matchMedia('(prefers-reduced-motion: reduce)'), [view]);
    const [reduced, setReduced] = useState(motion.matches);
    const [index, setIndex] = useState(0);
    const [failed, setFailed] = useState(false);
    const [ready, setReady] = useState(false);
    const poster = useRef<HTMLCanvasElement>(null);
    const item = diagrams[index]!;
    const showCaptions = reduced || failed;
    const duplicate = points.includes(item.description.trim()) ||
        (showCaptions && item.description === item.captions.join(' → '));
    const description = duplicate ? '' : item.description;
    useLayoutEffect(() => {
        const update = () => setReduced(motion.matches);
        update();
        motion.addEventListener('change', update);
        return () => motion.removeEventListener('change', update);
    }, [motion]);

    // Drawing an animated image to canvas uses its first frame. Keep this still
    // and the text of all captions available without a second poster download.
    const capture = (event: React.SyntheticEvent<HTMLImageElement>) => {
        const image = event.currentTarget;
        const canvas = poster.current!;
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d')?.drawImage(image, 0, 0);
        setReady(true);
    };
    return <figure className="tw-help-diagrams">
        {diagrams.length > 1 && <div className="tw-help-categories" role="group" aria-label={ja ? '図解の分類' : 'Diagram categories'}>
            {diagrams.map(({category}, i) =>
                <button key={i} type="button" aria-pressed={i === index} onClick={() => {
                    if (index === i && !failed) return;
                    setReady(false);
                    setFailed(false);
                    setIndex(i);
                }}>{category}</button>)}
        </div>}
        <div className="tw-help-figure-title">
            <h3 aria-live="polite">{item.title}</h3>
        </div>
        {failed ? <p role="status">{ja ? '図解を読み込めませんでした。字幕を表示します。' :
            'Could not load the diagram. Showing its captions instead.'}</p> : <>
            <canvas ref={poster} key={item.src} hidden={!reduced || !ready} aria-hidden="true"/>
            {(!reduced || !ready) && <img key={'gif-' + item.src} src={item.src} hidden={reduced}
                alt={item.captions.join(' → ')} referrerPolicy="no-referrer" onLoad={capture} onError={() => setFailed(true)}/>}
        </>}
        {(description || showCaptions) && <figcaption>
            {showCaptions && <ol>{item.captions.map((line, i) => <li key={i}>{line}</li>)}</ol>}
            {description}
        </figcaption>}
    </figure>;
}

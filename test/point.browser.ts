// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('point tracks the selected Blockly input, keeps clicks usable and clears after a step', async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `
        import {Guide} from './src/core.ts';
        import {GuideSprites} from './src/sprites.ts';
        const guide = new Guide(document);
        const pane = document.querySelector('main'), group = document.querySelector('g:not(.blocklyZoom)');
        const input = {getSvgRoot:()=>group};
        const workspace = {getInjectionDiv:()=>pane, getBlockById:id=>id==='a:call' ? {
            getInputTargetBlock:name=>name==='count'?input:null, getSvgRoot:()=>document.querySelector('svg')
        } : null};
        guide.register({id:'code.workspace',label:'Code',resolve:()=>pane});
        guide.register({id:'project.search',label:'Search',resolve:()=>document.querySelector('input')});
        const targets = ['pura','moko'].map((id,drawableID)=>({id,drawableID,visible:false}));
        const sprites = new GuideSprites(guide,{targets,renderer:{canvas:document.createElement('canvas'),
            getBounds:()=>({left:0,right:60,top:70,bottom:0}),updateDrawableVisible(){},
            extractDrawableScreenSpace(){return {imageData:new ImageData(60,70)}}}},
            {workspace:()=>workspace,editing:()=>window.selected});
        window.selected='practice';
        const leases=[];
        window.speak=async (point,actor=0) => {
            for(const [index,target] of targets.entries()){
                const pair={id:'line',index,cue:point?{point,practiceId:'practice',prefix:'a:'}:undefined,
                    onSpeechVisible:index===actor ? shown=>document.body.toggleAttribute('data-speaking',shown) : undefined};
                const options={pair,showWhenHidden:true,message:index===actor?'Practice':''};
                if(leases[index]) sprites.move(leases[index],'code.workspace',options);
                else leases.push((await sprites.place(target.id,'code.workspace',options)).lease);
            }
        };
        window.dispose=()=>sprites.dispose();
    `}, bundle:true, write:false, platform:'browser'});
    const browser = await chromium.launch({headless:true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width:375,height:680}, reducedMotion:'no-preference'});
    await page.setContent('<input aria-label="Search"><main><svg width="350" height="540">' +
        '<g class="blocklyZoom"><rect x="230" y="430" width="110" height="36"/></g>' +
        '<g transform="translate(100,110)"><path class="blocklyPath" d="M0 0h30v22h-30Z"/>' +
        '<rect x="60" width="32" height="22"/></g></svg></main>');
    await page.addScriptTag({content:bundle.outputFiles[0]!.text});
    const mark = page.locator('[data-tw-guide-point]');
    const speak = (point: unknown, actor = 0) => page.evaluate(([p,i]) => (window as any).speak(p,i),[point,actor]);
    await speak('project.search');
    await mark.waitFor();
    const aligned = async (selector: string) => {
        await page.waitForFunction(s => {
            const rect = document.querySelector(s)!.getBoundingClientRect();
            const box = document.querySelector('[data-tw-guide-point]')?.getBoundingClientRect();
            return !!box && Math.abs(rect.x - box.x - 5) < 1 && Math.abs(rect.y - box.y - 5) < 1 &&
                Math.abs(rect.width - box.width + 10) < 1 && Math.abs(rect.height - box.height + 10) < 1;
        },selector);
    };
    await aligned('input');
    await speak('code.zoom');
    await aligned('.blocklyZoom');
    await page.locator('.blocklyZoom').evaluate(el => el.setAttribute('visibility', 'hidden'));
    await aligned('main');
    await page.locator('.blocklyZoom').evaluate(el => el.removeAttribute('visibility'));
    await aligned('.blocklyZoom');
    await speak('project.search');
    await aligned('input');
    assert.equal(await mark.evaluate(m=>m.getAnimations({subtree:true}).length),2);
    await page.locator('input').click();
    assert.equal(await page.evaluate(()=>document.activeElement?.tagName),'INPUT');
    const cue = {block:'call',input:'count'};
    await speak(cue);
    await aligned('path.blocklyPath');
    const speaking = page.locator('body[data-speaking]');
    assert.equal(await speaking.count(),1);
    await page.evaluate(()=>{const pane=document.querySelector('main')!;(window as any).pane=pane;pane.remove();});
    await mark.waitFor({state:'detached'});
    assert.equal(await speaking.count(),0);
    assert.equal(await page.locator('[data-tw-guide-sprite]:visible').count(),0);
    assert.equal(await page.locator('[data-tw-guide-shadow]:visible').count(),0);
    await page.evaluate(()=>document.body.append((window as any).pane));
    await aligned('path.blocklyPath');
    assert.equal(await speaking.count(),1);
    const positions = () => page.locator('[data-tw-guide-sprite]').evaluateAll(nodes =>
        nodes.map(n=>[n.getBoundingClientRect().x,n.getBoundingClientRect().bottom]));
    const before = await positions();
    assert.equal(before[0]![1],before[1]![1]);
    await speak(cue,1);
    assert.deepEqual(await positions(),before);
    await page.locator('g:not(.blocklyZoom)').first().evaluate(el=>el.setAttribute('transform','translate(210,380) scale(1.7)'));
    await aligned('path.blocklyPath');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await mark.evaluate(m=>m.getAnimations({subtree:true}).length),0);
    await page.evaluate(()=>{(window as any).selected='other';});
    await mark.waitFor({state:'detached'});
    await page.evaluate(()=>{(window as any).selected='practice';});
    await aligned('path.blocklyPath');
    await speak({block:'call', input:'missing'});
    assert.equal(await mark.count(),0);
    await speak('project.search');
    await page.setViewportSize({width: 1150, height: 680});
    for (const x of [0, 800]) {
        await page.locator('main').evaluate((pane, left) => {
            pane.style.cssText = 'position:fixed;top:0;height:100vh;width:350px;left:' + left + 'px';
        }, x);
        await speak('code.workspace');
        await aligned('main');
        const pair = await positions();
        assert.equal(pair.length, 2);
        assert.ok(pair.every(([left]) => x ? left + 60 < x : left > 350));
        assert.equal(await speaking.count(), 1);
        const bubble = await page.locator('[data-tw-guide-speech]:visible').boundingBox();
        assert.ok(bubble && (x ? bubble.x + bubble.width < x - 5 : bubble.x > 355));
    }
    await speak('project.search');
    await speak(null);
    assert.equal(await mark.count(),0);
    await speak(cue);
    await page.evaluate(()=>(window as any).dispose());
    assert.equal(await mark.count(),0);
    assert.equal(await page.locator('[data-tw-guide-sprite]').count(),0);
    assert.equal(await page.locator('[data-tw-guide-shadow]').count(),0);
});

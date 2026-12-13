// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('paired canvases stay still through speaker and bubble changes, move together and fit a narrow viewport', async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const bundle = await build({stdin: {resolveDir: process.cwd(), loader: 'ts', contents: `
        import {Guide} from './src/core.ts';
        import {GuideSprites} from './src/sprites.ts';
        const guide = new Guide(document);
        for (const id of ['workspace','search']) guide.register({id,label:id,resolve:()=>document.getElementById(id)});
        const targets = [0,1].map(i=>({id:i?'moko':'pura',drawableID:i,visible:false}));
        const sizes=[{width:70,height:90},{width:80,height:72}];
        const sprites = new GuideSprites(guide,{targets,renderer:{canvas:document.createElement('canvas'),
            getBounds:id=>({left:0,right:sizes[id].width,top:sizes[id].height,bottom:0}),updateDrawableVisible(){},
            extractDrawableScreenSpace(id){const size=sizes[id], imageData=new ImageData(size.width,size.height);imageData.data.fill(255);return {imageData};}}});
        const leases=[];
        window.pair = {async start(){for(const [index,target] of targets.entries()){const result=await sprites.place(target.id,'workspace',
            {pair:{id:'lesson',index},showWhenHidden:true,message:index?'First':''});leases.push(result.lease);}},
            update(anchor,speaker,text){leases.forEach((lease,index)=>sprites.move(lease,anchor,{pair:{id:'lesson',index},message:index===speaker?text:''}));}};
    `}, bundle: true, write: false, platform: 'browser', target: 'es2017'});
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    await page.setContent('<div id="workspace" style="position:absolute;left:80px;top:80px;width:700px;height:450px"></div><button id="search" style="position:absolute;right:10px;top:10px;width:120px;height:30px">Search</button>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    await page.evaluate(() => (window as any).pair.start());
    const actors = page.locator('[data-tw-guide-sprite]');
    const positions = () => actors.evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect(); return {x: rect.x, y: rect.y, width: rect.width, height: rect.height};
    }));
    const before = await positions();
    for (let turn = 0; turn < 6; turn++) {
        await page.evaluate(turn => (window as any).pair.update('workspace', turn % 2, 'Different speech. '.repeat(turn * 5 + 1)), turn);
        assert.deepEqual(await positions(), before);
        assert.equal(await page.locator('[data-tw-guide-speech]:visible').count(), 1);
    }
    await page.evaluate(() => (window as any).pair.update('search', 0, 'Use the actual search field.'));
    const moved = await positions();
    assert.notDeepEqual(moved, before);
    assert.equal(moved[0]!.x - before[0]!.x, moved[1]!.x - before[1]!.x);
    assert.equal(moved[0]!.y - before[0]!.y, moved[1]!.y - before[1]!.y);
    await page.setViewportSize({width: 240, height: 600});
    await page.waitForFunction(() => [...document.querySelectorAll('[data-tw-guide-sprite]')].every(element => element.getBoundingClientRect().right <= innerWidth));
    const narrow = await positions();
    assert.equal(narrow[1]!.x - narrow[0]!.x - narrow[0]!.width, 12);
    assert.equal(narrow[0]!.y + narrow[0]!.height, narrow[1]!.y + narrow[1]!.height);
});

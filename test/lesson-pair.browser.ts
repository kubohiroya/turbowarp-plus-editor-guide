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
            extractDrawableScreenSpace(id){const size=sizes[id], imageData=new ImageData(size.width,size.height);
                imageData.data.fill(255);
                imageData.data[4*(targets[id].currentCostume||0)+3]=0;
                return {imageData};}}});
        const leases=[];
        window.pair = {change(){targets[0].currentCostume=1;sizes[0].width=85;sprites.afterExecute();},
            end(){sprites.dispose();},async start(){for(const [index,target] of targets.entries()){const result=await sprites.place(target.id,'workspace',
            {pair:{id:'lesson',index},showWhenHidden:true,message:index?'First':''});leases.push(result.lease);}},
            update(anchor,speaker,text){leases.forEach((lease,index)=>sprites.move(lease,anchor,{pair:{id:'lesson',index},message:index===speaker?text:''}));}};
    `}, bundle: true, write: false, platform: 'browser', target: 'es2017'});
    const browser = await chromium.launch({headless: true}); t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 900, height: 700}});
    await page.setContent('<div id="workspace" style="position:absolute;left:80px;top:80px;width:700px;height:450px"></div><button id="search" style="position:absolute;right:10px;top:10px;width:120px;height:30px">Search</button>');
    await page.addScriptTag({content: bundle.outputFiles[0]!.text});
    await page.evaluate(() => (window as any).pair.start());
    const actors = page.locator('[data-tw-guide-sprite]');
    const shadows = page.locator('[data-tw-guide-shadow]');
    const aligned = async () => {
        assert.equal(await shadows.count(), 2);
        assert.ok(await actors.evaluateAll(nodes => nodes.every(node => {
            const actor = node as HTMLCanvasElement;
            const shadow = document.querySelector<HTMLCanvasElement>('[data-tw-guide-shadow="' + actor.dataset.twGuideSprite + '"]')!;
            const a = actor.getBoundingClientRect(), s = shadow.getBoundingClientRect();
            return (shadow.compareDocumentPosition(actor) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                shadow.getAttribute('aria-hidden') === 'true' && getComputedStyle(shadow).pointerEvents === 'none' &&
                s.left === a.left + 3 && s.top === a.top + 5 && s.width === a.width && s.height === a.height;
        })));
    };
    const mask = () => page.locator('[data-tw-guide-shadow="pura"]').evaluate(el => {
        const {data} = (el as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,2,1);
        return [data[3], data[7]];
    });
    await aligned();
    const alpha = await mask();
    assert.equal(alpha[0], 0);
    assert.ok(alpha[1]! > 0 && alpha[1]! < 255);
    const positions = () => actors.evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect(); return {x: rect.x, y: rect.y, width: rect.width, height: rect.height};
    }));
    const before = await positions();
    const chat = page.locator('section[data-tw-chat-ui]');
    await page.evaluate(() => {
        const overlay = document.createElement('section');
        overlay.dataset.twChatUi = '';
        overlay.style.cssText = 'position:fixed;inset:50% 0 0';
        document.body.appendChild(overlay);
    });
    const clear = () => page.waitForFunction(() => {
        const chat = document.querySelector('section[data-tw-chat-ui]')!.getBoundingClientRect();
        const drawn = [...document.querySelectorAll('[data-tw-guide-sprite],[data-tw-guide-speech]')]
            .map(el => el.getBoundingClientRect()).filter(rect => rect.height);
        return drawn.length === 3 && drawn.every(r => r.bottom <= chat.top || r.top >= chat.bottom);
    });
    await clear();
    await aligned();
    await chat.evaluate(el => { el.style.inset = '0 0 50%'; });
    await clear();
    await chat.evaluate(el => { el.style.inset = '0'; });
    await actors.first().waitFor({state: 'hidden'});
    await chat.evaluate(el => el.remove());
    await actors.first().waitFor({state: 'visible'});
    assert.deepEqual(await positions(), before);
    for (let turn = 0; turn < 6; turn++) {
        await page.evaluate(turn => (window as any).pair.update('workspace', turn % 2, 'Different speech. '.repeat(turn * 5 + 1)), turn);
        assert.deepEqual(await positions(), before);
        assert.equal(await page.locator('[data-tw-guide-speech]:visible').count(), 1);
        // The speaker is told apart by colour and by a tail that ends over that speaker.
        const speech = await page.evaluate(() => {
            const bubble = [...document.querySelectorAll<HTMLElement>('[data-tw-guide-speech]')].find(el => el.style.display === 'block')!;
            const tails = [...document.querySelectorAll<HTMLElement>('[data-tw-guide-speech-tail]')].filter(el => el.style.display === 'block');
            const speaker = document.querySelector<HTMLElement>('[data-tw-guide-sprite="' + bubble.dataset.twGuideSpeech + '"]')!.getBoundingClientRect();
            const tail = tails[0]!.getBoundingClientRect(), box = bubble.getBoundingClientRect();
            return {tails: tails.length, background: getComputedStyle(bubble).backgroundColor,
                tailBackground: getComputedStyle(tails[0]!).backgroundColor, direction: tails[0]!.dataset.twGuideSpeechTail,
                hidden: tails[0]!.getAttribute('aria-hidden'), overSpeaker: tail.left + tail.width / 2 >= speaker.left && tail.left + tail.width / 2 <= speaker.right,
                edge: tails[0]!.dataset.twGuideSpeechTail === 'down' ? tail.bottom > box.bottom : tail.top < box.top,
                // The tip stays clear of the sprite, or a green tail melts into Moko's green body.
                clear: (tails[0]!.dataset.twGuideSpeechTail === 'down' ? speaker.top - tail.bottom : tail.top - speaker.bottom) >= 8};
        });
        assert.deepEqual(speech, {tails: 1, background: turn % 2 ? 'rgb(146, 239, 136)' : 'rgb(226, 239, 255)',
            tailBackground: turn % 2 ? 'rgb(146, 239, 136)' : 'rgb(226, 239, 255)', direction: speech.direction,
            hidden: 'true', overSpeaker: true, edge: true, clear: true});
    }
    await page.evaluate(() => (window as any).pair.update('search', 0, 'Use the actual search field.'));
    const moved = await positions();
    await aligned();
    assert.notDeepEqual(moved, before);
    assert.equal(moved[0]!.x - before[0]!.x, moved[1]!.x - before[1]!.x);
    assert.equal(moved[0]!.y - before[0]!.y, moved[1]!.y - before[1]!.y);
    await page.setViewportSize({width: 240, height: 600});
    await page.waitForFunction(() => [...document.querySelectorAll('[data-tw-guide-sprite]')].every(element => element.getBoundingClientRect().right <= innerWidth));
    const narrow = await positions();
    assert.equal(narrow[1]!.x - narrow[0]!.x - narrow[0]!.width, 12);
    assert.equal(narrow[0]!.y + narrow[0]!.height, narrow[1]!.y + narrow[1]!.height);
    await page.evaluate(() => (window as any).pair.change());
    await aligned();
    assert.deepEqual(await mask(), [alpha[1], 0]);
    await page.setViewportSize({width: 920, height: 600});
    await page.locator('#search').evaluate(el => {el.style.right = '301.09375px';});
    await page.waitForFunction(() => document.querySelector('[data-tw-guide-sprite]')!.getBoundingClientRect().x > 400);
    await aligned();
    await page.evaluate(() => (window as any).pair.end());
    assert.equal(await shadows.count(), 0);
});

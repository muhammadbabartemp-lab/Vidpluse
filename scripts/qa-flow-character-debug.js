'use strict';
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USERDATA = process.env.APPDATA ? path.join(process.env.APPDATA, 'vidpulse-ai-studio') : path.join(require('os').homedir(), '.vidpulse-studio');
app.setPath('userData', USERDATA);
const PORTRAIT = 'C:/Users/shabb/Downloads/Gemini_Generated_Image_98pz0o98pz0o98pz.jpeg';

app.whenReady().then(async () => {
    const Engine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    let page;
    try {
        page = await Engine.FlowPage.open();
        await page.ensureSignedIn();
        const ctx = await page.getCanvasContextId();
        const toggle = await page.ev(`(() => { const t=document.getElementById('ccToggle'); if(!t)return {ok:false,reason:'missing'}; if(!t.checked)t.click(); if(!t.checked){t.checked=true;t.dispatchEvent(new Event('change',{bubbles:true}));} return {ok:!!t.checked,checked:!!t.checked}; })()`, ctx);
        console.log('STEP_TOGGLE ' + JSON.stringify(toggle));
        const detail = await page.ev(`(() => {
          const clean=(s)=>String(s||'').replace(/\\s+/g,' ').trim();
          const ctxText=(el)=>{let n=el,t='';for(let i=0;i<6&&n;i++,n=n.parentElement)t+=' '+clean(n.innerText||n.textContent||'');return t;};
          const inputs=[...document.querySelectorAll('input[type=file]')];
          return inputs.map((i,idx)=>({idx,id:i.id||'',accept:i.getAttribute('accept')||'',text:ctxText(i).slice(0,260),isCharacter:/character|reference portrait/i.test(ctxText(i))&&!/art direction|style reference/i.test(ctxText(i))}));
        })()`, ctx);
        console.log('STEP_INPUTS ' + JSON.stringify(detail));
        const tagged = await page.ev(`(() => {
          const clean=(s)=>String(s||'').replace(/\\s+/g,' ').trim();
          const ctxText=(el)=>{let n=el,t='';for(let i=0;i<6&&n;i++,n=n.parentElement)t+=' '+clean(n.innerText||n.textContent||'');return t;};
          const inputs=[...document.querySelectorAll('input[type=file]')];
          const isCharacter=(i)=>{const t=ctxText(i);return /character|reference portrait/i.test(t)&&!/art direction|style reference/i.test(t);};
          const input=inputs.find(isCharacter)||inputs.find(i=>!i.id&&/image/i.test(i.accept||''))||inputs.find(i=>/image/i.test(i.accept||''));
          if(!input)return {ok:false,reason:'no input'};
          input.setAttribute('data-vp-character-file','1');
          return {ok:true,accept:input.getAttribute('accept')||'',text:ctxText(input).slice(0,200)};
        })()`, ctx);
        console.log('STEP_TAG ' + JSON.stringify(tagged));
        await page.sendCommand('DOM.enable', {});
        const remote = await page.sendCommand('Runtime.evaluate', Object.assign({
            expression: `document.querySelector('input[data-vp-character-file="1"]')`,
            returnByValue: false
        }, ctx ? { contextId: ctx } : {}));
        console.log('STEP_REMOTE ' + JSON.stringify({ objectId: remote && remote.result && remote.result.objectId, description: remote && remote.result && remote.result.description }));
        const objectId = remote && remote.result && remote.result.objectId;
        if (objectId) {
            const nodeRes = await page.sendCommand('DOM.requestNode', { objectId });
            console.log('STEP_NODE ' + JSON.stringify(nodeRes));
            if (objectId) {
                await page.sendCommand('DOM.setFileInputFiles', { objectId, files: [PORTRAIT] });
                const state = await page.ev(`(() => { const i=document.querySelector('input[data-vp-character-file="1"]'); const t=document.getElementById('ccToggle'); return {toggle:!!(t&&t.checked),files:i&&i.files?i.files.length:0,name:i&&i.files&&i.files[0]?i.files[0].name:''}; })()`, ctx);
                console.log('STEP_STATE_OBJECT ' + JSON.stringify(state));
            } else {
                const doc = await page.sendCommand('DOM.getDocument', { depth: -1, pierce: true });
                const frames = await page.sendCommand('DOM.querySelectorAll', { nodeId: doc.root.nodeId, selector: 'iframe' });
                console.log('STEP_IFRAMES ' + JSON.stringify({ count: frames.nodeIds.length }));
                let foundId = 0;
                for (const frameNodeId of frames.nodeIds) {
                    try {
                        const d = await page.sendCommand('DOM.describeNode', { nodeId: frameNodeId });
                        const frameId = d && d.node && d.node.frameId;
                        if (!frameId) continue;
                        const frameDoc = await page.sendCommand('DOM.getDocument', { depth: -1, pierce: true, frameId });
                        const hit = await page.sendCommand('DOM.querySelector', { nodeId: frameDoc.root.nodeId, selector: 'input[data-vp-character-file="1"]' });
                        console.log('STEP_FRAME ' + JSON.stringify({ frameId, nodeId: hit && hit.nodeId }));
                        if (hit && hit.nodeId) { foundId = hit.nodeId; break; }
                    } catch (e) { console.log('STEP_FRAME_ERR ' + e.message); }
                }
                if (foundId) {
                    await page.sendCommand('DOM.setFileInputFiles', { nodeId: foundId, files: [PORTRAIT] });
                    const state = await page.ev(`(() => { const i=document.querySelector('input[data-vp-character-file="1"]'); const t=document.getElementById('ccToggle'); return {toggle:!!(t&&t.checked),files:i&&i.files?i.files.length:0,name:i&&i.files&&i.files[0]?i.files[0].name:''}; })()`, ctx);
                    console.log('STEP_STATE_FRAME ' + JSON.stringify(state));
                }
            }
        }
    } catch (e) {
        console.error('DEBUG_ERROR ' + (e && e.stack ? e.stack : String(e)));
    } finally {
        if (page) await page.close(true).catch(() => {});
        app.exit(0);
    }
}).catch((e) => { console.error(e); app.exit(1); });

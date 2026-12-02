'use strict';
/** Read-only inspection of the connected Google Flow page's Character lock controls. */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const USERDATA = process.env.APPDATA
    ? path.join(process.env.APPDATA, 'vidpulse-ai-studio')
    : path.join(require('os').homedir(), '.vidpulse-studio');
app.setPath('userData', USERDATA);
const OUT = path.join(ROOT, 'screenshots', 'after', 'round28-flow-styles', 'character-dom.json');
fs.mkdirSync(path.dirname(OUT), { recursive: true });

app.whenReady().then(async () => {
    const Engine = require(path.join(ROOT, 'src', 'engine', 'flowImageEngine.js'));
    let page;
    try {
        page = await Engine.FlowPage.open();
        await page.ensureSignedIn();
        const ctx = await page.getCanvasContextId();
        const info = await page.ev(`(() => {
          const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
          const hits = [];
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            if (!/^character lock$/i.test(clean(node.nodeValue))) continue;
            const chain = [];
            let el = node.parentElement;
            for (let i = 0; i < 7 && el; i++, el = el.parentElement) {
              chain.push({
                tag: el.tagName,
                id: el.id || '',
                cls: clean(el.className).slice(0, 120),
                text: clean(el.innerText).slice(0, 180),
                inputs: [...el.querySelectorAll('input,button[role=switch],[role=switch],[role=checkbox]')].slice(0, 12).map(x => ({
                  tag: x.tagName, id: x.id || '', type: x.getAttribute('type') || '',
                  role: x.getAttribute('role') || '', accept: x.getAttribute('accept') || '',
                  checked: x.checked === true || x.getAttribute('aria-checked') === 'true',
                  label: clean(x.getAttribute('aria-label') || '').slice(0, 80)
                }))
              });
            }
            hits.push(chain);
          }
          return {
            url: location.href,
            matches: hits.length,
            chains: hits.slice(0, 4),
            allSwitchIds: [...document.querySelectorAll('input[type=checkbox],button[role=switch],[role=switch]')].slice(0, 30).map(x => ({
              tag: x.tagName, id: x.id || '', role: x.getAttribute('role') || '',
              checked: x.checked === true || x.getAttribute('aria-checked') === 'true',
              label: clean(x.getAttribute('aria-label') || '').slice(0, 80)
            })),
            fileInputs: [...document.querySelectorAll('input[type=file]')].slice(0, 12).map(x => ({
              id: x.id || '', accept: x.getAttribute('accept') || '',
              near: clean((x.parentElement && x.parentElement.parentElement && x.parentElement.parentElement.innerText) || '').slice(0, 120)
            }))
          };
        })()`, ctx);
        fs.writeFileSync(OUT, JSON.stringify(info, null, 2));
        console.log('CHARACTER_DOM ' + JSON.stringify(info));
    } catch (err) {
        fs.writeFileSync(OUT, JSON.stringify({ error: err && err.message, stack: err && err.stack }, null, 2));
        console.error(err && err.stack ? err.stack : String(err));
    } finally {
        if (page) await page.close(true).catch(() => {});
        app.exit(0);
    }
}).catch((err) => { console.error(err); app.exit(1); });

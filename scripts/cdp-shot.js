'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

const name = process.argv[2] || 'cdp-shot';
const out = path.resolve(__dirname, '..', 'screenshots', 'after', 'round44-real-app', name + '.png');
fs.mkdirSync(path.dirname(out), { recursive: true });

http.get('http://127.0.0.1:9222/json/list', (res) => {
    let data = '';
    res.on('data', c => { data += c; });
    res.on('end', () => {
        const target = JSON.parse(data).find(t => t.type === 'page');
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        ws.addEventListener('open', () => {
            ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'png' } }));
        });
        ws.addEventListener('message', (event) => {
            const msg = JSON.parse(String(event.data));
            if (msg.id === 1) {
                fs.writeFileSync(out, Buffer.from(msg.result.data, 'base64'));
                console.log(out);
                ws.close();
            }
        });
        ws.addEventListener('error', (e) => { console.error(e); process.exitCode = 1; });
    });
}).on('error', e => { console.error(e); process.exitCode = 1; });

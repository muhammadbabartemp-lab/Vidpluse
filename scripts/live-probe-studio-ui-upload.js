'use strict';
/* Proof harness: drive the real Studio upload inside the saved network partition.
   Captures only safe request-shape metadata, never cookies/tokens/body secrets. */
const { app, BrowserWindow } = require('electron');
const path = require('path');

const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
app.setPath('userData', USER_DATA);

const CHANNEL_ID = 'UCbtBmFxtcWGXM5zYM1EecKQ';
const VIDEO_PATH = process.env.VIDEO_PATH ||
    'C:/Users/shabb/Downloads/Video/Not sure if you caught my reaction at the end but I think this still counts 😅10 years ago, I wa.mp4';
const STUDIO_URL = `https://studio.youtube.com/channel/${CHANNEL_ID}/videos`;
const TIMEOUT_MS = Number(process.env.PROBE_TIMEOUT_MS || 180000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function safeKeys(obj) { return obj && typeof obj === 'object' ? Object.keys(obj) : []; }
function summarizeBody(raw) {
    try {
        const body = JSON.parse(raw);
        const ctx = body.context || {};
        const req = ctx.request || {};
        return {
            bodyKeys: safeKeys(body),
            channelId: body.channelId || '',
            frontendUploadId: body.frontendUploadId || '',
            hasResourceId: !!body.resourceId,
            initialMetadataKeys: safeKeys(body.initialMetadata),
            privacy: body.initialMetadata && body.initialMetadata.privacy,
            contextKeys: safeKeys(ctx),
            clientName: ctx.client && ctx.client.clientName,
            requestKeys: safeKeys(req),
            hasAttestation: !!req.attestationResponseData,
            hasEats: !!req.eats,
            hasSessionToken: !!(req.sessionInfo && req.sessionInfo.token),
            hasReauthToken: !!((req.reauthRequestInfo || {}).encodedReauthProofToken),
            userKeys: safeKeys(ctx.user)
        };
    } catch (e) { return { parseError: String(e) }; }
}

app.whenReady().then(async () => {
    const win = new BrowserWindow({
        title: 'Studio UI upload probe',
        width: 1280,
        height: 900,
        show: true,
        webPreferences: {
            partition: 'persist:ytc-network-connect',
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
        }
    });
    const dbg = win.webContents.debugger;
    const createRequests = new Map();
    dbg.attach('1.3');
    dbg.on('message', (_event, method, params) => {
        if (method === 'Network.requestWillBeSent' && /youtubei\/v1\/upload\/createvideo/i.test(params.request && params.request.url || '')) {
            const id = params.requestId;
            createRequests.set(id, { url: params.request.url, method: params.request.method, body: '', status: 0, response: '' });
            dbg.sendCommand('Network.getRequestPostData', { requestId: id }).then((res) => {
                const entry = createRequests.get(id);
                if (entry) { entry.body = res.data || ''; console.log('CREATE_REQUEST ' + JSON.stringify(summarizeBody(entry.body))); }
            }).catch(() => {});
        }
        if (method === 'Network.responseReceived' && createRequests.has(params.requestId)) {
            createRequests.get(params.requestId).status = params.response ? params.response.status : 0;
        }
        if (method === 'Network.loadingFinished' && createRequests.has(params.requestId)) {
            const id = params.requestId;
            dbg.sendCommand('Network.getResponseBody', { requestId: id }).then((res) => {
                const entry = createRequests.get(id);
                if (!entry) return;
                let videoId = '';
                let error = '';
                let challenge = '';
                try {
                    const rawBody = res.base64Encoded ? Buffer.from(res.body || '', 'base64').toString('utf8') : (res.body || '{}');
                    const json = JSON.parse(rawBody);
                    videoId = json.videoId || '';
                    error = json.error && (json.error.message || json.error.code) || '';
                    challenge = json.challenge && (json.challenge.challengePromptType || json.challenge.type) || '';
                } catch (e) { error = 'body-parse-failed'; }
                console.log('CREATE_RESPONSE ' + JSON.stringify({ status: entry.status, videoId, error, challenge }));
            }).catch((e) => console.log('CREATE_RESPONSE_ERROR ' + e.message));
        }
    });
    const send = (method, params) => dbg.sendCommand(method, params || {});

    async function js(code) {
        const res = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
        if (res && res.exceptionDetails) throw new Error(res.exceptionDetails.text || 'evaluate-failed');
        return res && res.result ? res.result.value : null;
    }

    const DEEP_FIND = `(matcher) => {
        function walk(root) {
            const nodes = Array.from(root.querySelectorAll('*') || []);
            for (const el of nodes) {
                try { if (matcher(el)) return el; } catch (e) {}
            }
            for (const el of nodes) {
                if (el.shadowRoot) { const found = walk(el.shadowRoot); if (found) return found; }
            }
            return null;
        }
        return walk(document);
    }`;

    try {
        await win.loadURL(STUDIO_URL);
        await sleep(7000);
        await send('Network.enable');
        await send('Runtime.enable');
        await send('DOM.enable');
        console.log('PAGE ' + JSON.stringify({ url: win.webContents.getURL(), title: win.webContents.getTitle() }));

        let inputHandle = await js(`(() => {
            const input = (${DEEP_FIND})(el => el.tagName === 'INPUT' && el.type === 'file');
            return input ? 'found' : '';
        })()`);
        console.log('FILE_INPUT_BEFORE ' + JSON.stringify({ found: inputHandle === 'found' }));

        if (inputHandle !== 'found') {
            const clicked = await js(`(() => {
                const btn = (${DEEP_FIND})(el => el.tagName === 'BUTTON' && /Upload videos/i.test((el.textContent||'') + ' ' + (el.getAttribute('aria-label')||'')));
                if (!btn) return false;
                btn.click(); return true;
            })()`);
            console.log('UPLOAD_BUTTON_CLICKED ' + JSON.stringify({ clicked }));
            await sleep(2500);
        }

        const inputInfo = await js(`(() => {
            const input = (${DEEP_FIND})(el => el.tagName === 'INPUT' && el.type === 'file');
            return input ? { multiple: !!input.multiple, accept: input.accept || '' } : null;
        })()`);
        console.log('FILE_INPUT_AFTER ' + JSON.stringify(inputInfo || { found: false }));
        if (!inputInfo) throw new Error('No file input found on Studio page');

        const objRes = await send('Runtime.evaluate', {
            expression: `(${DEEP_FIND})(el => el.tagName === 'INPUT' && el.type === 'file')`,
            returnByValue: false
        });
        const objectId = objRes && objRes.result && objRes.result.objectId;
        if (!objectId) throw new Error('No remote object for file input');
        const described = await send('DOM.describeNode', { objectId, depth: 1 });
        const backendNodeId = described && described.node && described.node.backendNodeId;
        if (!backendNodeId) throw new Error('No backendNodeId for file input');
        await send('DOM.setFileInputFiles', { files: [VIDEO_PATH], backendNodeId });
        console.log('FILE_INPUT_SET ' + JSON.stringify({ pathProvided: true }));

        await sleep(12000);
        const dialog = await js(`(() => {
            const names = [];
            function walk(root) {
                const nodes = Array.from(root.querySelectorAll('*') || []);
                for (const el of nodes) {
                    const text = ((el.innerText || el.textContent || '') + ' ' + (el.getAttribute('aria-label')||'')).trim();
                    if (text && text.length < 120 && /private|public|unlisted|done|next|upload/i.test(text)) {
                        names.push({ tag: el.tagName, role: el.getAttribute('role') || '', text });
                    }
                }
                for (const el of nodes) if (el.shadowRoot) walk(el.shadowRoot);
            }
            walk(document);
            const seen = new Set();
            return names.filter(n => { const k = n.tag+n.role+n.text; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
        })()`);
        console.log('UPLOAD_UI ' + JSON.stringify(dialog));

        const deadline = Date.now() + TIMEOUT_MS;
        while (Date.now() < deadline && createRequests.size === 0) await sleep(2000);
        console.log('CREATE_SEEN ' + JSON.stringify({ count: createRequests.size }));
        if (createRequests.size) {
            const settle = Date.now() + 30000;
            while (Date.now() < settle) await sleep(1000);
        }
    } catch (e) {
        console.log('PROBE_ERROR ' + (e && e.stack || e));
    }
    await sleep(1000);
    app.exit(0);
}).catch((e) => { console.error('BOOT_ERROR ' + (e && e.stack || e)); app.exit(2); });

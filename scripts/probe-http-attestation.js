'use strict';
/* Read-only HTTPS probe: can Studio mint eats/sessionInfo without a browser? */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const USER_DATA = path.join(process.env.APPDATA || '', 'vidpulse-ai-studio');
process.env.VIDPULSE_YOUTUBE_DIR = USER_DATA;
process.env.VIDPULSE_SETTINGS_DIR = USER_DATA;
app.setPath('userData', USER_DATA);

const EMAIL = process.env.REA_EMAIL || 'moneymatrix2004@gmail.com';
const CHANNEL_ID = process.env.REA_CHANNEL_ID || 'UCbtBmFxtcWGXM5zYM1EecKQ';

app.whenReady().then(async () => {
    const keepAlive = new BrowserWindow({ width: 1, height: 1, show: false, webPreferences: { sandbox: true } });
    try {
        const engine = require(path.join(ROOT, 'src', 'engine', 'youtubeChannelManager.js'));
        const boot = await engine.bootstrapNetworkStudio(EMAIL, CHANNEL_ID);
        console.log('BOOT ' + JSON.stringify({
            ok: boot.ok,
            email: boot.email,
            origin: boot.origin,
            status: boot.status,
            code: boot.code,
            error: boot.error,
            hasContext: !!boot.context,
            contextKeys: boot.context ? Object.keys(boot.context) : [],
            requestKeys: boot.context && boot.context.request ? Object.keys(boot.context.request) : [],
            consistencyJarCount: boot.context && boot.context.request && Array.isArray(boot.context.request.consistencyTokenJars)
                ? boot.context.request.consistencyTokenJars.length : 0,
            bootSource: boot.bootSource || '',
            bootTarget: boot.bootTarget || '',
            bootAttempts: boot.bootAttempts || [],
            bootChannelId: boot.channelId || '',
            delegatedSessionIdLength: boot.delegatedSessionId ? boot.delegatedSessionId.length : 0,
            authuser: boot.authuser,
            globalHeaderKeys: Object.keys(boot.globalHeaders || {}),
            contextUserKeys: boot.context && boot.context.user ? Object.keys(boot.context.user) : []
        }));
        if (!boot.ok) throw new Error('bootstrap failed');
        const probeContext = engine.studioUploadContext(boot, null, CHANNEL_ID);
        const pageDelegation = boot.globalHeaders && boot.globalHeaders['x-youtube-delegation-context']
            ? String(boot.globalHeaders['x-youtube-delegation-context']) : '';
        const synthesizedDelegation = probeContext.user && probeContext.user.serializedDelegationContext
            ? String(probeContext.user.serializedDelegationContext) : '';
        const menu = await engine.innertube(boot, 'account/account_menu', { context: boot.context });
        const menuDelegationKeys = [];
        const walk = (value) => {
            if (!value || typeof value !== 'object' || menuDelegationKeys.length > 40) return;
            Object.keys(value).forEach((key) => {
                if (/delegat|sessionId|channelId/i.test(key)) menuDelegationKeys.push(key);
                walk(value[key]);
            });
        };
        walk(menu.json);
        const creator = await engine.innertube(boot, 'creator/get_creator_channels', {
            context: boot.context,
            channelIds: [CHANNEL_ID],
            mask: {
                channelId: true, title: true, channelHandle: true,
                delegationContext: true, serializedDelegationContext: true, delegatedSessionId: true
            }
        });
        const creatorKeys = [];
        const walkCreator = (value) => {
            if (!value || typeof value !== 'object' || creatorKeys.length > 80) return;
            Object.keys(value).forEach((key) => {
                if (/delegat|session|channel/i.test(key)) creatorKeys.push(key);
                walkCreator(value[key]);
            });
        };
        walkCreator(creator.json);
        console.log('CREATOR_CHANNELS ' + JSON.stringify({
            ok: creator.ok,
            status: creator.status,
            keys: Array.from(new Set(creatorKeys)).slice(0, 80)
        }));
        console.log('ACCOUNT_MENU ' + JSON.stringify({
            ok: menu.ok,
            status: menu.status,
            delegationKeys: Array.from(new Set(menuDelegationKeys)).slice(0, 40)
        }));
        console.log('DELEGATION ' + JSON.stringify({
            pageLength: pageDelegation.length,
            synthesizedLength: synthesizedDelegation.length,
            equal: pageDelegation === synthesizedDelegation,
            onBehalfOfUser: !!(probeContext.user && probeContext.user.onBehalfOfUser),
            externalChannelId: probeContext.user && probeContext.user.delegationContext
                ? probeContext.user.delegationContext.externalChannelId : ''
        }));
        const result = await engine.mintStudioAttestation(boot, CHANNEL_ID);
        console.log('ATTEST ' + JSON.stringify({
            ok: result.ok,
            stage: result.stage,
            status: result.status,
            code: result.code,
            error: result.error,
            keys: result.keys,
            eatsLength: result.eats ? result.eats.length : 0,
            sessionTokenLength: result.sessionToken ? result.sessionToken.length : 0,
            consistencyJarCount: result.consistencyTokenJars ? result.consistencyTokenJars.length : 0,
            challengeLength: result.challenge ? result.challenge.length : 0,
            programLength: result.botguardProgram ? result.botguardProgram.length : 0,
            attestationChallengeLength: result.attestationResponseData && result.attestationResponseData.challenge
                ? result.attestationResponseData.challenge.length : 0,
            attestationWebResponseLength: result.attestationResponseData && result.attestationResponseData.webResponse
                ? result.attestationResponseData.webResponse.length : 0,
            interpreterHost: result.interpreterUrl ? new URL(result.interpreterUrl, 'https://www.youtube.com').hostname : ''
        }));
        if (result.botguardProgram && result.challenge && result.interpreterUrl) {
            const out = path.join(ROOT, 'screenshots', 'after', 'refresh-cookie-attestation-probe');
            fs.mkdirSync(out, { recursive: true });
            fs.writeFileSync(path.join(out, 'botguard-challenge.json'), JSON.stringify({
                challenge: result.challenge,
                program: result.botguardProgram,
                interpreterUrl: result.interpreterUrl
            }, null, 2));
            console.log('CHALLENGE_SAVED');
        }
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(result.ok ? 0 : 2);
    } catch (e) {
        console.error('PROBE_ERROR ' + (e && e.stack || e));
        if (!keepAlive.isDestroyed()) keepAlive.destroy();
        app.exit(1);
    }
}).catch((e) => { console.error('APP_READY_ERROR ' + (e && e.stack || e)); app.exit(1); });

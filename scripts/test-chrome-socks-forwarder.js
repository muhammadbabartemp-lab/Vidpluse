'use strict';
/**
 * Plain-Node regression for the loopback SOCKS5 forwarder used by opened Chrome
 * profiles. It uses a synthetic upstream proxy and synthetic credentials; no
 * live proxy, browser or network access is involved.
 */
const net = require('net');
const path = require('path');
const chromeLauncher = require(path.join(__dirname, '..', 'src', 'engine', 'chromeLauncher.js'));

let pass = 0, fail = 0;
function check(name, ok, detail) {
    if (ok) { pass++; console.log('PASS ' + name + (detail ? ' — ' + detail : '')); }
    else { fail++; console.log('FAIL ' + name + (detail ? ': ' + detail : '')); }
}
function readN(socket, count, bufferRef) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('read timeout')), 5000);
        let settled = false;
        const cleanup = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            socket.off('data', onData);
            socket.off('error', onError);
            socket.off('close', onClose);
        };
        const onData = (chunk) => {
            if (settled) return;
            bufferRef.value = Buffer.concat([bufferRef.value, chunk]);
            if (bufferRef.value.length < count) return;
            const bytes = bufferRef.value.slice(0, count);
            bufferRef.value = bufferRef.value.slice(count);
            cleanup();
            resolve(bytes);
        };
        const onError = (err) => { cleanup(); reject(err); };
        const onClose = () => { cleanup(); reject(new Error('socket closed')); };
        socket.on('data', onData);
        socket.on('error', onError);
        socket.on('close', onClose);
        if (bufferRef.value.length >= count) onData(Buffer.alloc(0));
    });
}

async function main() {
    const seen = { authUser: '', authPass: '', target: '' };
    const upstream = net.createServer((socket) => {
        const buffer = { value: Buffer.alloc(0) };
        (async () => {
            const greeting = await readN(socket, 2, buffer);
            await readN(socket, greeting[1], buffer);
            socket.write(Buffer.from([5, 2]));
            const authHead = await readN(socket, 2, buffer);
            const user = await readN(socket, authHead[1], buffer);
            const passLen = (await readN(socket, 1, buffer))[0];
            const pass = await readN(socket, passLen, buffer);
            seen.authUser = user.toString('utf8');
            seen.authPass = pass.toString('utf8');
            socket.write(Buffer.from([1, 0]));
            const reqHead = await readN(socket, 4, buffer);
            let host = '';
            if (reqHead[3] === 3) {
                const len = (await readN(socket, 1, buffer))[0];
                host = (await readN(socket, len, buffer)).toString('utf8');
            }
            const port = await readN(socket, 2, buffer);
            seen.target = host + ':' + port.readUInt16BE(0);
            // Reply header and bound address in one write — the exact shape that
            // previously deadlocked the forwarder.
            socket.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 80]));
        })().catch(() => socket.destroy());
    });

    await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const upstreamPort = upstream.address().port;
    let forwarder = null;
    let client = null;
    try {
        forwarder = await chromeLauncher.createProxyForwarder({
            enabled: true, type: 'socks5', host: '127.0.0.1', port: upstreamPort
        }, { username: 'syntheticUser', password: 'syntheticPass' });
        check('forwarder-created', !!forwarder && Number(forwarder.port) > 0,
            forwarder ? 'port=' + forwarder.port : 'no forwarder');

        client = net.createConnection(forwarder.port, '127.0.0.1');
        const buffer = { value: Buffer.alloc(0) };
        const methodReply = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('method reply timeout')), 5000);
            client.once('data', (chunk) => { clearTimeout(timer); resolve(chunk); });
            client.once('error', reject);
            // Greeting and methods in one write — the exact shape that previously
            // left stale listeners consuming later handshake bytes.
            client.write(Buffer.from([5, 2, 0, 2]));
        });
        check('local-method-reply', methodReply.length >= 2 && methodReply[1] === 0,
            [...methodReply].slice(0, 2).join(','));

        const connectReply = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('connect reply timeout')), 5000);
            client.once('data', (chunk) => { clearTimeout(timer); resolve(chunk); });
            client.once('error', reject);
            const host = 'browserleaks.com';
            client.write(Buffer.concat([
                Buffer.from([5, 1, 0, 3, host.length]),
                Buffer.from(host),
                Buffer.from([1, 187])
            ]));
        });
        check('local-connect-reply', connectReply.length >= 10 && connectReply[1] === 0,
            [...connectReply].slice(0, 4).join(','));
        check('upstream-used-credentials', seen.authUser === 'syntheticUser' && seen.authPass === 'syntheticPass',
            'user=' + (seen.authUser ? 'ok' : 'missing') + ' pass=' + (seen.authPass ? 'ok' : 'missing'));
        check('upstream-target-preserved', seen.target === 'browserleaks.com:443', seen.target);
        void buffer;
    } catch (err) {
        fail++;
        console.log('FAIL harness-exception ' + (err && err.message ? err.message : String(err)));
    } finally {
        try { if (client) client.destroy(); } catch (err) {}
        try { if (forwarder) forwarder.close(); } catch (err) {}
        await new Promise((resolve) => upstream.close(resolve));
        console.log('---');
        console.log('PASS ' + pass + ' / FAIL ' + fail);
        process.exitCode = fail ? 1 : 0;
    }
}

main();

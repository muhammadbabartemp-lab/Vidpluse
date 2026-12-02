'use strict';
console.log('NET_START');
const https = require('https');
const { app } = require('electron');
const timer = setInterval(() => {}, 1000);
app.whenReady().then(() => {
  const req = https.get('https://www.youtube.com/', { timeout: 10000, headers: { 'user-agent': 'Mozilla/5.0' } }, (res) => {
    console.log('NET_STATUS ' + res.statusCode);
    res.resume();
    res.on('end', () => { clearInterval(timer); app.exit(0); });
  });
  req.on('timeout', () => { console.log('NET_TIMEOUT'); req.destroy(new Error('timeout')); });
  req.on('error', (e) => { console.log('NET_ERROR ' + (e && e.code || e.message)); clearInterval(timer); app.exit(1); });
}).catch((e) => { console.log('READY_ERROR ' + e.message); clearInterval(timer); app.exit(1); });

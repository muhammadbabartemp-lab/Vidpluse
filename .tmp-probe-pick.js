const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs'); const os=require('os'); const path=require('path');
const ROOT=__dirname; const TMP=fs.mkdtempSync(path.join(os.tmpdir(),'vp-pick-'));
process.env.VIDPULSE_SETTINGS_DIR=path.join(TMP,'settings'); app.setPath('userData',path.join(TMP,'userdata'));
require(path.join(ROOT,'ota','master-keys.js')).hook(app);
const engine=require(path.join(ROOT,'src','engine','autopilotEngine.js')); engine.setEmitter(()=>{});
engine.dispatch('variety-add',{source:'https://www.youtube.com/@ProbeChannel',testMode:true});
const stubs={'get-license':async()=>null,'get-auth':async()=>null,'save-auth':async()=>true,'clear-auth':async()=>true,'save-license':async()=>true,'clear-license':async()=>true,'get-device-id':async()=>'probe','local-license-activate':async()=>({}),'local-license-check':async()=>({}),'local-offline-session':async()=>({}),'ota-status':async()=>({}),'ota-check':async()=>({}),'ota-restart':async()=>({}),'get-install-info':async()=>({}),'get-app-version':async()=>'1','get-config':async()=>({}),'set-config':async()=>({}),'get-system-info':async()=>({}),'avatars-list':async()=>[],'video-settings-get':async()=>({ok:true,settings:{}}),'video-settings-save':async()=>({ok:true}),'autopilot-state':async()=>({ok:true,state:engine.getState()}),'autopilot-action':async(e,a,p)=>engine.dispatch(a,p||{})};
Object.entries(stubs).forEach(([c,f])=>ipcMain.handle(c,f));
const msrc=fs.readFileSync(path.join(ROOT,'main.js'),'utf8'); [...msrc.matchAll(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g)].map(m=>m[1]).forEach(ch=>{if(!ipcMain.listenerCount(ch))ipcMain.handle(ch,async()=>({ok:true}));});
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1200,height:900,show:true,webPreferences:{preload:path.join(ROOT,'preload.js'),nodeIntegration:false,contextIsolation:true,sandbox:true}});
 await win.loadFile(path.join(ROOT,'src','app','index.html'),{hash:'autopilot'});
 for(let i=0;i<100;i++){try{if(await win.webContents.executeJavaScript('!!window.AP2 && !!window.VPRetentionGallery'))break;}catch(e){}await new Promise(r=>setTimeout(r,100));}
 const r=await win.webContents.executeJavaScript(`(async function(){
   const s=await window.electronAPI.autopilotState(); const ch=s.state.channels[0];
   const before=JSON.stringify(ch.template||{});
   const res=await window.electronAPI.autopilotAction('channels-update',{id:ch.id,patch:{template:Object.assign({},ch.template,{retentionTemplatesEnabled:true,retentionPicks:{sfx_cues:'sfx-sub_bass_hit-0'}})}});
   const s2=await window.electronAPI.autopilotState(); const ch2=s2.state.channels[0];
   return {before, resOk:res&&res.ok, after:JSON.stringify(ch2.template||{})};
 })()`,true);
 console.log('PROBE '+JSON.stringify(r,null,2)); win.destroy(); app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});

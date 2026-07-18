const {app,BrowserWindow,dialog,shell}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const crypto=require('node:crypto');

let mainWindow=null;
let localServer=null;
let connectorFile=null;
let focusResetTimer=null;

function electronLog(event,details={},level='info'){
 try{
  const logDir=path.join(app.getPath('userData'),'data','logs');
  fs.mkdirSync(logDir,{recursive:true});
  const entry={at:new Date().toISOString(),level,area:'electron',event,details};
  fs.appendFileSync(path.join(logDir,'researchflow.log'),`${JSON.stringify(entry)}\n`,'utf8');
 }catch{}
}

process.on('uncaughtExceptionMonitor',(error)=>electronLog('uncaught-exception',{message:error.message,stack:error.stack||''},'error'));
process.on('unhandledRejection',(reason)=>electronLog('unhandled-rejection',{message:reason?.message||String(reason),stack:reason?.stack||''},'error'));

function focusMainWindow(){
 if(!mainWindow||mainWindow.isDestroyed())return false;
 if(mainWindow.isMinimized())mainWindow.restore();
 mainWindow.setAlwaysOnTop(true);
 mainWindow.show();
 mainWindow.moveTop();
 mainWindow.focus();
 if(focusResetTimer)clearTimeout(focusResetTimer);
 focusResetTimer=setTimeout(()=>{
  if(mainWindow&&!mainWindow.isDestroyed())mainWindow.setAlwaysOnTop(false);
 },1800);
 return true;
}

const gotLock=app.requestSingleInstanceLock();
if(!gotLock){app.quit();}

if(gotLock){
 app.on('second-instance',focusMainWindow);
 app.on('open-url',(event)=>{event.preventDefault();focusMainWindow();});
}

function ensureDataDirectory(){
 const dataDirectory=path.join(app.getPath('userData'),'data');
 fs.mkdirSync(dataDirectory,{recursive:true});
 process.env.RESEARCHFLOW_DATA_DIR=dataDirectory;
 process.env.NODE_ENV='production';
 return dataDirectory;
}

async function createWindow(){
 ensureDataDirectory();
 try{
  process.env.RESEARCHFLOW_APP_VERSION=app.getVersion();
  electronLog('starting',{version:app.getVersion()});
  const {startServer}=await import('../server/index.js');
  const connectorToken=crypto.randomBytes(32).toString('hex');
  const started=await startServer(8787,connectorToken,focusMainWindow);
  localServer=started.server;
  connectorFile=path.join(app.getPath('userData'),'connector.json');
  mainWindow=new BrowserWindow({
   width:1440,height:920,minWidth:980,minHeight:680,
   show:false,title:'ResearchFlow',backgroundColor:'#f7f7f5',
   icon:path.join(__dirname,'../build-resources/icon.png'),
   webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false}
  });
  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(({url})=>{
   if(/^https?:\/\//i.test(url))shell.openExternal(url);
   return {action:'deny'};
  });
  mainWindow.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith(started.url))event.preventDefault()});
  mainWindow.webContents.on('render-process-gone',(_event,details)=>{
   electronLog('render-process-gone',{reason:details.reason,exitCode:details.exitCode},'error');
   if(!['clean-exit','killed'].includes(details.reason))setTimeout(()=>{
    if(mainWindow&&!mainWindow.isDestroyed())mainWindow.reload();
   },500);
  });
  mainWindow.webContents.on('did-fail-load',(_event,errorCode,errorDescription,validatedURL)=>electronLog('page-load-failed',{errorCode,errorDescription,validatedURL},'error'));
  mainWindow.on('unresponsive',()=>electronLog('window-unresponsive',{},'warn'));
  mainWindow.on('responsive',()=>electronLog('window-responsive'));
  mainWindow.on('closed',()=>{electronLog('window-closed');mainWindow=null;});
  await mainWindow.loadURL(started.url);
  fs.writeFileSync(connectorFile,JSON.stringify({url:started.url,token:connectorToken,pid:String(process.pid),version:app.getVersion(),createdAt:new Date().toISOString()}),{encoding:'utf8',mode:0o600});
  fs.writeFileSync(path.join(app.getPath('userData'),'install-location.txt'),`\ufeff${app.getPath('exe')}`,{encoding:'utf16le',mode:0o600});
  focusMainWindow();
 }catch(error){
  electronLog('startup-failed',{message:error.message,stack:error.stack||''},'error');
  dialog.showErrorBox('ResearchFlow could not start',`${error.message}\n\nYour library has not been changed.`);
  app.quit();
 }
}

if(gotLock){
 app.whenReady().then(()=>{
  app.setAsDefaultProtocolClient('researchflow');
  return createWindow();
 });
 app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit()});
 app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)createWindow()});
 app.on('before-quit',()=>{electronLog('before-quit');if(focusResetTimer)clearTimeout(focusResetTimer);if(localServer)localServer.close();if(connectorFile){try{const current=JSON.parse(fs.readFileSync(connectorFile,'utf8'));if(Number(current.pid)===process.pid)fs.unlinkSync(connectorFile)}catch{}}});
}

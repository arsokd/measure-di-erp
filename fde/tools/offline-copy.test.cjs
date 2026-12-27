// Emulator check of the Firestore offline copy (B5, 2026-12-28). Run from a scratch folder holding
// this file, offline-copy.page.html (as page.html), a firebase.json (firestore emulator port 8182)
// and open rules:  npx firebase emulators:exec --only firestore --project demo-pers "node test.cjs"
// Never touches live data (projectId demo-pers, emulator only).
const { chromium } = require('playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const REPO='/home/user/measure-di-erp', DIR=__dirname;
const srv=http.createServer((q,s)=>{let u=q.url.split('?')[0];let f=u.startsWith('/repo/')?path.join(REPO,u.slice(6)):path.join(DIR,u);
 if(!fs.existsSync(f)||fs.statSync(f).isDirectory()){s.writeHead(404);return s.end();}let body=fs.readFileSync(f,'utf8');
 if(u.endsWith('firebase-init.js')) body=body.replace("var mainApp = null;","firebaseConfig.projectId='demo-pers';var mainApp = null;").replace("window.db = db;","if(db){db.useEmulator('127.0.0.1',8182);}window.db = db;");
 // persistence block is appended after window.db line, so useEmulator runs first
 s.writeHead(200,{'content-type':f.endsWith('.js')?'text/javascript':'text/html'});s.end(body);}).listen(8099);
(async()=>{const b=await chromium.launch();const ctx=await b.newContext();
await ctx.addInitScript(()=>{localStorage.setItem('userRole','admin');localStorage.setItem('employeeId','E-1');});
const p=await ctx.newPage();const logs=[];p.on('console',m=>{if(/Offline|persist|error/i.test(m.text()))logs.push(m.text().slice(0,150));});p.on('pageerror',e=>logs.push('ERR '+e.message));
await p.goto('http://localhost:8099/page.html');await p.waitForTimeout(1500);
// online: write 2 leads, listen
let r=await p.evaluate(async()=>{const S=window.RevOpsStore;await window.db.collection('leads').doc('L1').set({customerName:'Cust One',employeeId:'E-1'});
await window.db.collection('leads').doc('L2').set({customerName:'Cust Two',employeeId:'E-1'});
S.subscribeRealtimeSync('leads');await new Promise(r=>setTimeout(r,1500));return {copy:window.firestoreOfflineCopy,ids:S.getCollection('leads').map(l=>l.id).sort().join()};});
console.log('online',r);
// go offline, wipe localStorage copy, reload: data should come from offline copy
await ctx.route(/127\.0\.0\.1:8182/,r=>r.abort());await ctx.addInitScript(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>!!window.__on});});
await p.evaluate(()=>{localStorage.removeItem('leads');});
await p.reload().catch(e=>console.log('reload offline err',e.message));
await p.waitForTimeout(1500);
r=await p.evaluate(async()=>{const S=window.RevOpsStore;S._memCache&&delete S._memCache.leads;localStorage.removeItem('leads');
let ids=null,cache=null;await new Promise(res=>{window.db.collection('leads').onSnapshot(s=>{ids=s.docs.map(d=>d.id).sort().join();cache=s.metadata.fromCache;res();});setTimeout(res,4000);});
await S.saveRecord('leads',{id:'L3',customerName:'Offline Lead',employeeId:'E-1'}).catch(()=>{});
return {ids,cache,copy:window.firestoreOfflineCopy};});
console.log('offline after reload',r);
await p.reload().catch(()=>{});await p.waitForTimeout(1500);
r=await p.evaluate(async()=>{let ids;await new Promise(res=>{window.db.collection('leads').onSnapshot(s=>{ids=s.docs.map(d=>d.id).sort().join()+' pending='+s.metadata.hasPendingWrites;res();});setTimeout(res,4000);});return ids;});
console.log('offline, 2nd reload (L3 kept?)',r);
await ctx.unroute(/127\.0\.0\.1:8182/);const p3=await ctx.newPage();await p3.goto('about:blank');await p.evaluate(()=>{window.__on=true;window.dispatchEvent(new Event('online'));});await p.waitForTimeout(8000);
const p2=await (await b.newContext()).newPage();await p2.goto('http://localhost:8099/page.html');await p2.waitForTimeout(1000);
r=await p2.evaluate(async()=>{const s=await window.db.collection('leads').get({source:'server'});return s.docs.map(d=>d.id).sort().join();});
console.log('server after reconnect (other device)',r);
console.log(logs);await b.close();srv.close();process.exit(0);})();

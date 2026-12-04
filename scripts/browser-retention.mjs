import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const name=process.argv[2]??'svg-bubble';
const cases={
 'canvas-line':{backend:'canvas',kind:'line',cached:false,rows:50000,batch:100},
 'canvas-scatter':{backend:'canvas',kind:'scatter',cached:true,rows:20000,batch:100},
 'canvas-bubble':{backend:'canvas',kind:'bubble',cached:true,rows:20000,batch:100},
 'svg-bubble':{backend:'svg',kind:'bubble',cached:true,rows:10000,batch:50},
 'svg-full-bubble':{backend:'svg',kind:'bubble',cached:false,rows:10000,batch:50},
 'svg-bar':{backend:'svg',kind:'bar',cached:true,rows:2000,batch:20}
};
if(!Object.hasOwn(cases,name)||process.argv.length>3)throw Error('Usage: browser-retention.mjs '+Object.keys(cases).join('|'));
if(process.platform!=='linux')throw Error('Browser process PSS probe requires Linux');
const workload=cases[name],frames=480,interval=60,churn=32;
const {chromium}=await import('playwright');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(path!=='/benchmarks/browser-retention.html'&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if(rel!=='benchmarks/browser-retention.html'&&!rel.startsWith('dist/')){res.writeHead(404);res.end();return;}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
let browser;
function bytesMiB(n){return +(n/2**20).toFixed(3);}
async function processMemory(session){
 const {processInfo}=await session.send('SystemInfo.getProcessInfo');
 assert.ok(processInfo.some(p=>p.type==='browser'),'No browser process in CDP response');
 const pids=[...new Set(processInfo.map(p=>p.id))];
 let rss=0,pss=0,privateKb=0,sampled=0;
 for(const pid of pids){
  let raw;
  try{raw=await readFile('/proc/'+pid+'/smaps_rollup','utf8');}
  catch(error){if(error.code==='ENOENT'||error.code==='ESRCH')continue;throw error;}
  const field=key=>Number(raw.match(new RegExp('^'+key+':\\s+(\\d+)\\s+kB','m'))?.[1]);
  const r=field('Rss'),p=field('Pss'),c=field('Private_Clean'),d=field('Private_Dirty');
  assert.ok([r,p,c,d].every(Number.isFinite),'Incomplete process memory record');
  rss+=r;pss+=p;privateKb+=c+d;sampled++;
 }
 assert.ok(sampled>0,'No process memory samples');
 return {processes:sampled,reportedProcesses:pids.length,rssMiB:bytesMiB(rss*1024),pssMiB:bytesMiB(pss*1024),privateMiB:bytesMiB(privateKb*1024)};
}
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1024,height:768}});
 const errors=[];page.on('pageerror',error=>errors.push(String(error.stack??error)));
 const session=await page.context().newCDPSession(page),browserSession=await browser.newBrowserCDPSession();
 await page.goto('http://127.0.0.1:'+server.address().port+'/benchmarks/browser-retention.html',{waitUntil:'load'});
 await page.waitForFunction(()=>document.body.dataset.status==='ready');
 async function checkpoint(stage){
  // Separate turns and forced GC before inspecting WeakRefs. Inspecting
  // a WeakRef itself keeps its target alive until the end of that job.
  for(let i=0;i<3;i++){await session.send('HeapProfiler.collectGarbage');await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));}
  const heap=await session.send('Runtime.getHeapUsage'),dom=await session.send('Memory.getDOMCounters');
  const processes=await processMemory(browserSession);
  const stats=await page.evaluate(()=>window.probe.stats());
  const record={stage,heapUsedMiB:bytesMiB(heap.usedSize),heapTotalMiB:bytesMiB(heap.totalSize),
   ...(typeof heap.backingStorageSize==='number'?{backingStorageMiB:bytesMiB(heap.backingStorageSize)}:{}),
   ...(typeof heap.embedderHeapUsedSize==='number'?{embedderHeapMiB:bytesMiB(heap.embedderHeapUsedSize)}:{}),
   dom,processes,...stats};
  console.log('PLOTJS_MEMORY_CHECKPOINT '+JSON.stringify(record));return record;
 }
 const checkpoints=[];
 checkpoints.push(await checkpoint('empty'));
 await page.evaluate(w=>window.probe.setup(w),workload);
 for(let start=0;start<frames;start+=interval){
  await page.evaluate(n=>window.probe.advance(n),interval);
  await page.evaluate(()=>window.probe.verify());
  checkpoints.push(await checkpoint('frame-'+(start+interval)));
 }
 await page.evaluate(()=>window.probe.destroy());checkpoints.push(await checkpoint('destroyed'));
 for(let i=0;i<churn;i+=8){
  await page.evaluate(n=>window.probe.churn(n),8);
  checkpoints.push(await checkpoint('churn-'+(i+8)));
 }
 const last=checkpoints.at(-1),active=checkpoints.filter(c=>c.stage.startsWith('frame-'));
 assert.deepEqual(errors,[]);
 assert.equal(last.completed,frames);assert.equal(last.oracleChecks,1+frames/interval);
 assert.equal(last.ownershipChecks,churn+1);
 assert.ok(active.every(c=>c.oldSourcesAlive===0),'Previous immutable sources retained');
 assert.ok(active.every(c=>c.liveDomNodes===active[0].liveDomNodes),'Live DOM count changed');
 assert.equal(last.liveDomNodes,0);
 assert.equal(last.destroyedSourcesAlive,0);assert.equal(last.destroyedTargetsAlive,0);
 assert.equal(last.oldSourcesAlive,0);assert.equal(last.oldNodesAlive,0);
 console.log('PLOTJS_RETENTION_RESULT '+JSON.stringify({name,browser:browser.version(),workload,frames,churn,checkpoints,exact:true}));
}finally{try{await browser?.close();}finally{await new Promise(resolve=>server.close(resolve));}}

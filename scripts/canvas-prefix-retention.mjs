import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),entry='/benchmarks/canvas-prefix-retention.html';
const mode=process.argv[2]??'retention';
assert.ok(['retention','million-scatter','million-line'].includes(mode));
const {chromium}=await import('playwright');
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(path!==entry&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if('/'+rel!==entry&&!rel.startsWith('dist/')){res.writeHead(404);res.end();return;}
  const data=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(data);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1024,height:768}}),errors=[];
 page.on('pageerror',e=>errors.push(String(e.stack??e)));
 const session=await page.context().newCDPSession(page);
 const checkpoints=[],mib=n=>+(n/2**20).toFixed(3);
 await page.goto('http://127.0.0.1:'+server.address().port+entry,{waitUntil:'load'});
 await page.waitForFunction(()=>document.body.dataset.status==='ready');
 const action=(name,value)=>page.evaluate(([n,v])=>window.probe.action(n,v),[name,value]);
 const advance=n=>page.evaluate(n=>window.probe.advance(n),n);
 const verify=()=>page.evaluate(()=>window.probe.verify());
 async function checkpoint(stage,expected={}){
  for(let i=0;i<5;i++){await session.send('HeapProfiler.collectGarbage');await page.evaluate(()=>new Promise(r=>setTimeout(r,0)));}
  const h=await session.send('Runtime.getHeapUsage'),dom=await session.send('Memory.getDOMCounters');
  const stats=await page.evaluate(()=>window.probe.stats());
  const row={stage,...stats,heapMiB:mib(h.usedSize),...(typeof h.backingStorageSize==='number'?{backingStorageMiB:mib(h.backingStorageSize)}:{}),dom};
  for(const [key,value] of Object.entries(expected))assert.equal(row[key],value,stage+' '+key);
  assert.ok(row.retainedBytes<=4*2**20,stage+' bitmap budget');
  console.log('PLOTJS_NATIVE_PREFIX_MEMORY '+JSON.stringify(row));checkpoints.push(row);
 }
 const kind=mode==='million-line'?'line':'scatter',count=mode==='retention'?20000:1000000,cachePaths=true;
 await page.evaluate(({kind,count,cachePaths})=>window.probe.setup(kind,count,cachePaths),{kind,count,cachePaths});
 await advance(2);await verify();
 await checkpoint('warm',{liveImages:1,liveBuffers:1,liveSources:1,liveStableSources:1});
 if(mode==='retention'){
  for(let i=0;i<8;i++){
   await action('revision');await advance(30);await verify();
   await checkpoint('frame-'+(i+1)*30,{liveImages:1,liveBuffers:1,liveSources:1,liveStableSources:1});
  }
  await action('replaceDense',1);await advance(1);
  await checkpoint('changed-prefix',{liveImages:0,liveBuffers:0,liveStableSources:1});
  await advance(2);
  await action('fail');
  await checkpoint('failed-draw',{liveImages:0,liveBuffers:0});
  await advance(3);await verify();
  await checkpoint('retry',{liveImages:1,liveBuffers:1,liveSources:1});
  await action('disable');await advance(1);
  await checkpoint('disabled',{liveImages:0,liveBuffers:0});
  await action('enable');await advance(3);
  await action('resize',2400);await advance(2);
  await checkpoint('over-budget',{liveImages:0,liveBuffers:0});
  await action('resize',640);await advance(3);
  await action('transparent',true);await advance(3);await verify();
  await checkpoint('transparent',{liveImages:0,liveBuffers:0});
  await action('transparent',false);await advance(3);
  await checkpoint('recaptured',{liveImages:1,liveBuffers:1});
  await action('fontEvent');
  await checkpoint('font-invalidation',{liveImages:0,liveBuffers:0});
  await advance(3);await verify();
 }
 let performance;
 if(mode!=='retention'){
  performance=await page.evaluate(()=>window.probe.measure(4));
  console.log('PLOTJS_MILLION_PREFIX '+JSON.stringify(performance));
  await checkpoint('million-timed',{liveImages:1,liveBuffers:1,liveSources:1,liveStableSources:1});
 }
 await page.evaluate(()=>window.probe.destroy());
 await checkpoint('destroyed',{liveImages:0,liveArrays:0,liveBuffers:0,liveSources:0,liveStableSources:0,retainedBytes:0});
 assert.equal(await page.evaluate(()=>window.probe.destroyed()),true);
 assert.deepEqual(errors,[]);
 console.log('PLOTJS_NATIVE_PREFIX_RESULT '+JSON.stringify({mode,browser:browser.version(),count,kind,cachePaths,checkpoints:checkpoints.length,performance,exact:true}));
}finally{try{await browser?.close();}finally{await new Promise(ok=>server.close(ok));}}

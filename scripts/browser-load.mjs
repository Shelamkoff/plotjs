import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join,resolve,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {assertBrowserLoadEvidence} from './browser-load-evidence.mjs';
import {createHash} from 'node:crypto';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2),full=args.includes('--full'),renderer=args.includes('--renderer'),pathsMode=args.includes('--paths'),svgPathsMode=args.includes('--svg-paths'),diskPathsMode=args.includes('--disk-paths'),stableDisksMode=args.includes('--stable-disks'),mixedDisksMode=args.includes('--mixed-disks'),svgPhases=args.includes('--svg-phases'),growthDisks=args.includes('--growth-disks'),measureMemory=args.includes('--memory');
const shards=args.filter(a=>a.startsWith('--shard='));
if(args.some(a=>a!=='--full'&&a!=='--quick'&&a!=='--renderer'&&a!=='--paths'&&a!=='--svg-paths'&&a!=='--disk-paths'&&a!=='--stable-disks'&&a!=='--mixed-disks'&&a!=='--svg-phases'&&a!=='--growth-disks'&&a!=='--memory'&&!a.startsWith('--shard='))||shards.length>1||Number(full)+Number(renderer)+Number(pathsMode)+Number(svgPathsMode)+Number(diskPathsMode)+Number(stableDisksMode)+Number(mixedDisksMode)+Number(svgPhases)+Number(growthDisks)+Number(args.includes('--quick'))>1)throw Error('Usage: browser-load.mjs [--quick|--full|--renderer|--paths|--svg-paths|--disk-paths|--stable-disks|--mixed-disks|--svg-phases|--growth-disks] [--shard=i/n] [--memory]');
if(measureMemory&&process.platform!=='linux')throw Error('Browser process-tree RSS sampling requires Linux');
const match=(shards[0]??'--shard=1/1').match(/^--shard=(\d+)\/(\d+)$/);
const shard=Number(match?.[1]),shardCount=Number(match?.[2]);
if(!Number.isSafeInteger(shard)||!Number.isSafeInteger(shardCount)||shard<1||shard>shardCount)throw Error('Invalid shard; expected 1 <= i <= n');
await access(join(root,'dist/index.js'));
const candidates=process.env.CHROMIUM?[process.env.CHROMIUM]:['google-chrome','chromium','chromium-browser'];
/** Sample the sum of RSS across the browser root and its descendants.
 * This intentionally counts shared pages in each process; it is not PSS,
 * a JS heap metric or an exact peak. Run separately from speed comparisons. */
function sampleBrowserMemory(pid){
 const rows=execFileSync('ps',['-eo','pid=,ppid=,rss='],{encoding:'utf8',timeout:2000}).trim().split('\n');
 const children=new Map(),rss=new Map();
 for(const row of rows){
  const [id,parent,size]=row.trim().split(/\s+/).map(Number);
  if(!Number.isInteger(id)||!Number.isInteger(parent)||!Number.isFinite(size)||size<0)continue;
  rss.set(id,size);
  const list=children.get(parent)??[];list.push(id);children.set(parent,list);
 }
 if(!rss.has(pid))return undefined;
 let sum=0,count=0;
 const pending=[pid],seen=new Set();
 while(pending.length){
  const id=pending.pop();if(seen.has(id))continue;seen.add(id);
  sum+=rss.get(id)??0;count++;pending.push(...(children.get(id)??[]));
 }
 return {sum,count};
}
function processResult(executable,args,timeout,memory=false){
 return new Promise((resolve,reject)=>{
  const p=spawn(executable,args,{stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',size=0,done=false,samples=0,peakRssKiB=0,peakProcesses=0,memoryError;
  let memoryTimer;
  if(memory)memoryTimer=setInterval(()=>{
   try{
    if(!p.pid)return;
    const value=sampleBrowserMemory(p.pid);
    if(value){samples++;peakRssKiB=Math.max(peakRssKiB,value.sum);peakProcesses=Math.max(peakProcesses,value.count);}
   }catch(error){memoryError=error;clearInterval(memoryTimer);}
  },100);
  const finish=(error,result)=>{
   if(done)return;done=true;clearTimeout(timer);clearInterval(memoryTimer);
   if(error)reject(error);
   else if(memory&&(memoryError||samples===0))reject(memoryError??Error('No browser RSS samples'));
   else resolve({...result,...(memory?{memory:{samples,intervalMs:100,peakAggregateRssMiB:+(peakRssKiB/1024).toFixed(2),peakProcesses}}:{})});
  };
  const timer=setTimeout(()=>{p.kill('SIGKILL');finish(Error('Browser timeout: '+executable));},timeout);
  const append=(key,chunk)=>{size+=chunk.length;if(size>16*1024*1024){p.kill('SIGKILL');finish(Error('Browser output limit'));return;}if(key==='out')stdout+=chunk;else stderr+=chunk;};
  p.stdout.setEncoding('utf8');p.stderr.setEncoding('utf8');p.stdout.on('data',c=>append('out',c));p.stderr.on('data',c=>append('err',c));
  p.on('error',e=>finish(e));p.on('close',(code,signal)=>finish(undefined,{code,signal,stdout,stderr}));
 });
}
let browser;
for(const name of candidates){try{const r=await processResult(name,['--version'],10000);if(r.code===0){browser=name;console.log(r.stdout.trim());break;}}catch{}}
if(!browser)throw Error('No Chromium executable; set CHROMIUM to its path');
// Only serve this checkout's compiled modules and the load page, on localhost.
const server=createServer(async(req,res)=>{
 try{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(req.method!=='GET'||(path!=='/benchmarks/browser-load.html'&&!/^\/dist\/[a-zA-Z0-9._/-]+\.js$/.test(path))){res.writeHead(404);res.end();return;}
  const file=resolve(root,'.'+path),rel=relative(root,file).split(sep).join('/');
  if(rel.startsWith('..')||(!rel.startsWith('dist/')&&rel!=='benchmarks/browser-load.html')){res.writeHead(404);res.end();return;}
  const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const port=server.address().port,kinds=['line','step-line','area','scatter','bubble','bar','grouped','stacked'];
const cases=[];
if(growthDisks){
 // Append-only growth with a fixed projection and a real native draw.
 for(const kind of ['scatter','bubble'])for(const viewport of [0,1])cases.push({backend:'canvas',kind,count:100000,frames:12,cached:1,hits:0,viewport,probe:1,pathProbe:1,growth:1});
}else if(mixedDisksMode){
 // Changed and unchanged publications alternate after FIFO priming.
 for(const kind of ['scatter','bubble'])for(const viewport of [1,0])cases.push({backend:'canvas',kind,count:100000,frames:20,cached:1,hits:0,viewport,probe:1,pathProbe:1,mixed:1});
}else if(stableDisksMode){
 // Prime actual FIFO chunks, then repeatedly publish identical geometry.
 for(const kind of ['scatter','bubble'])for(const viewport of [1,0])cases.push({backend:'canvas',kind,count:100000,frames:20,cached:1,hits:0,viewport,probe:1,pathProbe:1,stable:1});
}else if(diskPathsMode){
 // Exact compound path comparison, cached and immediate, with and without
 // a narrow viewport. Cache setup occurs before the measured frames.
 for(const cached of [1,0])for(const viewport of [1,0])for(const kind of ['scatter','bubble'])cases.push({backend:'canvas',kind,count:100000,frames:12,cached,hits:0,viewport,probe:1,pathProbe:1});
}else if(svgPhases){
 for(const kind of ['line','area','scatter','bubble'])cases.push({backend:'svg',kind,count:20000,frames:25,cached:1,hits:0,gaps:0,svgProbe:1,phases:1});
}else if(svgPathsMode){
 for(const kind of ['line','step-line','area','scatter','bubble'])cases.push({backend:'svg',kind,count:20000,frames:10,cached:1,hits:0,gaps:0,svgProbe:1});
 cases.push({backend:'svg',kind:'bubble',count:20000,frames:10,cached:0,hits:0,gaps:0,svgProbe:1});
}else if(pathsMode){
 // Separate cached and immediate paths, with a full-domain dense control.
 for(const kind of ['line','step-line','area','scatter','bubble'])cases.push({backend:'canvas',kind,count:100000,frames:10,cached:0,hits:0,viewport:1,probe:1,pathProbe:1});
 for(const kind of ['scatter','bubble'])cases.push({backend:'canvas',kind,count:100000,frames:10,cached:1,hits:0,viewport:1,probe:1,pathProbe:1});
 cases.push({backend:'canvas',kind:'scatter',count:100000,frames:10,cached:0,hits:0,viewport:0,probe:1,pathProbe:1});
}else if(renderer){
 // Fixed-domain native FIFO workloads: isolate DOM churn and actual
 // Canvas clipping. Include a full-domain Canvas control.
 for(const kind of ['bar','grouped','stacked'])cases.push({backend:'svg',kind,count:10000,frames:12,cached:1,hits:0,probe:1});
 for(const kind of ['bar','grouped'])cases.push({backend:'canvas',kind,count:100000,frames:10,cached:0,hits:0,viewport:1,probe:1});
 cases.push({backend:'canvas',kind:'bar',count:100000,frames:10,cached:0,hits:0,viewport:0,probe:1});
}else for(const backend of ['canvas','svg']){
 for(const kind of kinds)cases.push({backend,kind,count:backend==='canvas'?(full?100000:20000):(full?10000:2000),frames:full?12:5,cached:1,hits:1});
}
if(full){
 for(const kind of ['line','step-line','area','stacked']){
  cases.push({backend:'canvas',kind,count:1000000,frames:5,cached:1,hits:1});
  cases.push({backend:'model',kind,count:1000000,frames:5,cached:1,hits:1});
 }
 for(const backend of ['canvas','svg'])for(const kind of ['line','stacked'])cases.push({backend,kind,count:backend==='canvas'?100000:10000,frames:12,cached:0,hits:1,orientation:'horizontal'});
}
const selected=cases.filter((_,index)=>index%shardCount===shard-1);
const results=[];
try{
 if(!selected.length)throw Error('Empty browser shard');
 for(const c of selected){
  const profile=await mkdtemp(join(tmpdir(),'plotjs-browser-profile-'));
  try{
   const url='http://127.0.0.1:'+port+'/benchmarks/browser-load.html?'+new URLSearchParams(Object.entries(c).map(([k,v])=>[k,String(v)]));
   const flags=['--headless=new','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--dump-dom',url];
   // In isolated root CI containers Chromium needs this opt-in.
   if(process.env.PLOTJS_CHROME_NO_SANDBOX==='1'||process.getuid?.()===0)flags.unshift('--no-sandbox');
   const r=await processResult(browser,flags,full?240000:90000,measureMemory);
   assert.equal(r.code,0,r.stderr.slice(-2000));
   const report=r.stdout.match(/<pre id="result">([\s\S]*?)<\/pre>/)?.[1];
   assert.ok(r.stdout.includes('data-status="pass"'),String(report??r.stdout.slice(-3000)));
   assert.ok(report,'Missing browser report');
   const result=JSON.parse(report.replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>'));
   assertBrowserLoadEvidence(c,result);
   if(c.pathProbe){
    assert.equal(typeof result.pixelBytes,'string','Missing RGBA bytes');
    const rgba=Buffer.from(result.pixelBytes,'base64');
    assert.equal(rgba.length,1000*500*4,'Invalid RGBA byte count');
    result.pixelSha256=createHash('sha256').update(rgba).digest('hex');
    delete result.pixelBytes;
   }
   if(c.svgProbe){
    assert.equal(typeof result.markupBytes,'string','Missing SVG markup bytes');
    const markup=Buffer.from(result.markupBytes,'base64');
    assert.ok(markup.length>0&&markup.toString('utf8').startsWith('<g '),'Invalid SVG markup');
    result.markupSha256=createHash('sha256').update(markup).digest('hex');
    result.markupByteLength=markup.length;delete result.markupBytes;
   }
   if(r.memory)result.browserMemory=r.memory;
   results.push(result);console.log(JSON.stringify(result));
  }finally{await rm(profile,{recursive:true,force:true});}
 }
 console.log(JSON.stringify({mode:growthDisks?'growth-disks':svgPhases?'svg-phases':mixedDisksMode?'mixed-disks':stableDisksMode?'stable-disks':diskPathsMode?'disk-paths':svgPathsMode?'svg-paths':pathsMode?'paths':renderer?'renderer':full?'full':'quick',memorySampling:measureMemory,shard,shardCount,cases:results.length,passed:results.length,results}));
}finally{await new Promise(resolve=>server.close(resolve));}

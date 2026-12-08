import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {columnarSummary} from '../dist/data.js';
const base=process.argv[2]??'b36daa33ac6b183d3e23506357a74c774993296a',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-fragmented-stream-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
 const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
 assert.ok(files.length>=40,'Pinned baseline unavailable');
 for(const path of [...files,'tsconfig.json']){
  const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
 }
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
function stats(values){const a=values.toSorted((x,y)=>x-y);return {p50:a[a.length>>1],p95:a[Math.ceil(a.length*.95)-1]};}
function time(fn){const start=performance.now(),value=fn();return {ms:performance.now()-start,value};}
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist/index.js')).href);
 const priorScene=await import(pathToFileURL(join(temp,'dist/scene.js')).href);
 for(const capacity of [10000,100000])for(const kind of ['line','step-line','area'])for(const hitTesting of process.argv.includes('--hits-only')?[true]:[false,true]){
  const row=i=>({x:i%100===0?0:i%100,y:i%13===2||i%13===4||i%13===9?null:i%31});
  // Use strictly ascending X for all Area runs while fixing projections.
  const make=i=>({...row(i),x:i});
  const cfg=data=>({width:800,height:450,xAxis:{domain:[0,capacity*2]},yAxis:{domain:[0,40]},hitTesting,series:[{id:'a',kind,data,...(kind==='step-line'?{step:'middle'}:{})}]});
  function setup(api,build){
   const ring=new api.RingBuffer(capacity,{snapshotStorage:'segmented'}),registry=api.createRegistry();
   ring.appendMany(Array.from({length:capacity},(_,i)=>make(i)));
   const old=build(cfg(ring.snapshot()),registry);
   ring.appendMany(Array.from({length:128},(_,i)=>make(capacity+i)));
   const data=ring.snapshot(),spec=cfg(data);
   return {old,data,advance:()=>build(spec,registry,old)};
  }
  const a=setup(prior,priorScene.buildCachedScene),b=setup(current,buildCachedScene);
  assert.equal(columnarSummary(b.data).runs,undefined);
  function verify(x,y){
   // Baseline and candidate load distinct class prototypes. Compare every
   // public scene field, representing scale instances by their public
   // domains, ranges, and sampled numeric behavior rather than prototypes.
   function scaleView(scale){
    const [a,b]=scale.domain,[c,d]=scale.range;
    return {kind:scale.constructor.name,domain:scale.domain,range:scale.range,
     mapped:[a,(a+b)/2,b].map(v=>scale.map(v)),
     inverted:[c,(c+d)/2,d].map(v=>scale.invert(v)),ticks:scale.ticks()};
   }
   function sceneView(scene){
    return {...scene,xScale:scaleView(scene.xScale),yScale:scaleView(scene.yScale),
     valueAxes:scene.valueAxes.map(axis=>({...axis,scale:scaleView(axis.scale)}))};
   }
   assert.deepEqual(sceneView(x.scene),sceneView(y.scene));
   const previous=new Set(b.old.scene.marks);
   assert.ok(y.scene.marks.filter(mark=>previous.has(mark)).length>previous.size*.9);
  }
  verify(a.advance(),b.advance());
  const p=[],q=[],ratios=[];
  for(let i=0;i<10;i++){
   let x,y;if(i%2){y=time(b.advance);x=time(a.advance);}else{x=time(a.advance);y=time(b.advance);}
   if(i===9)verify(x.value,y.value);
   if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
  }
  console.log('PLOTJS_FRAGMENTED_GEOMETRY '+JSON.stringify({node:process.version,baseline:base,capacity,kind,hitTesting,batch:128,samples:p.length,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,exact:true}));
 }
}finally{rmSync(temp,{recursive:true,force:true});}

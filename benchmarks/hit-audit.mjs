import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Paired audit against the exact repository state before the recent dense
// FIFO and grid query optimizations. Both versions use the same compiler.
const base='971155c5ea34e2d4462b832b694a7a1a66b2d776';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const temp=mkdtempSync(join(tmpdir(),'plotjs-hit-audit-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
 const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
 assert.ok(files.length>=40,'Pinned baseline source unavailable');
 for(const path of [...files,'tsconfig.json']){
  const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
 }
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
async function load(path){
 const read=name=>import(pathToFileURL(join(path,name+'.js')).href);
 return {...await read('index'),...await read('hit'),...await read('hit-storage'),...await read('scene')};
}
function random(seed){
 return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
}
const median=a=>a.toSorted((x,y)=>x-y)[Math.floor(a.length/2)];
const M=Number.MAX_VALUE;
let parity=0,sink=0;
function verify(actual,expected,label){
 assert.deepEqual(actual,expected,label);parity++;
}
function paired(before,after,repeat=1){
 const measure=fn=>{
  const begin=performance.now();
  for(let i=0;i<repeat;i++)sink+=fn();
  return (performance.now()-begin)/repeat;
 };
 const a=[],b=[],ratios=[];
 for(let i=0;i<7;i++){
  let x,y;
  if(i%2){y=measure(after);x=measure(before);}else{x=measure(before);y=measure(after);}
  if(i>=2){a.push(x);b.push(y);ratios.push(y/x);}
 }
 return {beforeMs:median(a),afterMs:median(b),pairedRatio:median(ratios),samples:a.length};
}
function target(i,g){
 return {source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}},geometry:g};
}
function makeItems(kind,count){
 const rand=random(0x5ca91),items=[];
 for(let i=0;i<count;i++){
  let g;
  if(kind==='mixed'){
   const x=rand()*384-64,y=rand()*384-64;
   switch(i%4){
    case 0:g={kind:'point',x,y};break;
    case 1:g={kind:'circle',x,y,radius:i%13===1?150:rand()*8};break;
    case 2:g={kind:'rect',x,y,width:rand()*12,height:rand()*12};break;
    default:g={kind:'sector',x,y,innerRadius:2,outerRadius:5,startAngle:0,sweep:Math.PI/2};break;
   }
  }else if(kind==='groups'&&i%128<48){
   const j=Math.floor(i/128);
   g={kind:'point',x:(j*13%256)+.5,y:(j*47%256)+.5};
  }else if(kind==='cluster'){
   g={kind:'point',x:200+(i%997)/100000,y:200+(i%991)/100000};
  }else{
   const side=Math.sqrt(count);
   g={kind:'point',x:(i%side+.5)*256/side,y:(Math.floor(i/side)+.5)*256/side};
  }
  items.push(target(i,g));
 }
 return items;
}
function directQueries(kind){
 const rand=random(0x5ca92);
 const fixed=[[.25,.25,0],[.25,.25,6],[.25,.25,M],[128.25,128.25,M],[128.25,128.25,6],[256,256,0],[-1,0,M],[0,256,M]];
 if(kind==='cluster')fixed.push([199.9,200.1,1],[190,190,M],[200,200,.000001]);
 return fixed.concat(Array.from({length:24},(_,i)=>[rand()*256,rand()*256,[0,.25,6,40,M][i%5]]));
}
function directIndex(api,mode,items,plot,observe){
 const raw=api.arrayHits(items),range=observe?{...raw,geometryAt(i){observe();return raw.geometryAt(i);}}:raw;
 if(mode==='ordinary')return api.indexTargets(range,plot);
 const source=new api.ColumnarData({x:Float64Array.from({length:items.length},(_,i)=>i),y:new Float64Array(items.length)});
 return api.indexStream('scatter',source,range,plot).index;
}
function gridAudit(prior,current){
 const results=[],plot={x:0,y:0,width:256,height:256};
 for(const [kind,count] of [['spread',64],['spread',65536],['groups',65536],['cluster',65536],['mixed',16384]]){
  const items=makeItems(kind,count),queries=directQueries(kind),scan=current.indexTargets(current.arrayHits(items),plot,0);
  const expected=queries.map(q=>scan.hitTest(...q));
  for(const mode of ['ordinary','stream']){
   let readsA=0,readsB=0;
   const a=directIndex(prior,mode,items,plot,()=>readsA++),b=directIndex(current,mode,items,plot,()=>readsB++);
   readsA=readsB=0;
   for(let i=0;i<queries.length;i++){
    verify(a.hitTest(...queries[i]),expected[i],kind+' '+mode+' baseline '+i);
    verify(b.hitTest(...queries[i]),expected[i],kind+' '+mode+' current '+i);
   }
   const geometryReads={before:readsA,after:readsB};
   // Separate instrumented counts from elapsed times.
   const ia=directIndex(prior,mode,items,plot),ib=directIndex(current,mode,items,plot);
   function run(index,batch){let sum=0;for(const q of batch)sum+=(index.hitTest(...q)?.source.pointIndex??-1)+1;return sum;}
   const timing={};
   for(const [name,batch] of [['narrow',queries.filter(q=>q[2]<=6)],['wide',queries.filter(q=>q[2]===M)]]){
    assert.ok(batch.length);
    timing[name]={queries:batch.length,...paired(()=>run(ia,batch),()=>run(ib,batch),count<=64?100:3)};
   }
   results.push({kind,count,mode,geometryReads,timing});
  }
 }
 return results;
}
function exponentAudit(prior,current){
 // Cross-index selection parity under binary64 subnormal, ordinary and
 // extreme finite scales. Scalar scan shares the kernel but not pruning.
 let checks=0;
 const rand=random(0x9e713);
 for(const exponent of [-1070,-1020,-400,0,400,900])for(const count of [64,4096]){
  const scale=2**exponent,plot={x:-64*scale,y:-64*scale,width:128*scale,height:128*scale};
  const items=Array.from({length:count},(_,i)=>{
   const x=(Math.floor(rand()*192)-96)*scale,y=(Math.floor(rand()*192)-96)*scale;
   const g=i%3===0?{kind:'point',x,y}:i%3===1?{kind:'circle',x,y,radius:(i%17+1)*scale}:{kind:'rect',x,y,width:(i%13)*scale,height:(i%19)*scale};
   return target(i,g);
  });
  const scan=current.indexTargets(current.arrayHits(items),plot,0);
  const indexes=[directIndex(prior,'ordinary',items,plot),directIndex(current,'ordinary',items,plot),directIndex(prior,'stream',items,plot),directIndex(current,'stream',items,plot)];
  for(let j=0;j<20;j++){
   const q=[(Math.floor(rand()*129)-64)*scale,(Math.floor(rand()*129)-64)*scale,[0,scale,6*scale,40*scale,M][j%5]];
   const expected=scan.hitTest(...q);
   for(const index of indexes){verify(index.hitTest(...q),expected,'binary64 exponent '+exponent+' query '+j);checks++;}
  }
 }
 return checks;
}
function streamState(api,kind,count){
 const ring=new api.RingBuffer(count),registry=api.createRegistry(),cache=new WeakMap();
 const row=i=>{
  const x=(i*17%1009)/1009,y=i%64===63?null:(i*31%1013)/1013;
  return {x,y,size:i%30+1};
 };
 ring.appendMany(new api.ColumnarData({
  x:Float64Array.from({length:count},(_,i)=>row(i).x),
  y:Float64Array.from({length:count},(_,i)=>row(i).y??NaN),
  size:Float64Array.from({length:count},(_,i)=>row(i).size)
 }));
 const spec=data=>({width:1000,height:500,xAxis:{domain:[0,1]},yAxis:{domain:[0,1]},hitTesting:true,series:[{id:'a',kind,data,style:{radius:3,barWidth:3},...(kind==='bubble'?{sizeDomainMax:30}:{})}]});
 let config=spec(ring.snapshot()),build=api.buildCachedScene(config,registry),index=api.createCachedHitIndex(build,cache),ordinal=count;
 function queries(){
  const p=build.scene.plot;
  return [[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width*.25,p.y+p.height*.33,M],[p.x,p.y,0],[p.x+p.width*.7,p.y+p.height*.18,1]];
 }
 index.hitTest(...queries()[0]);
 return {
  get build(){return build;},get config(){return config;},get index(){return index;},queries,
  advance(batch){
   ring.appendMany(Array.from({length:batch},(_,i)=>row(ordinal+i)));ordinal+=batch;
   const a=performance.now();config=spec(ring.snapshot());const b=performance.now();
   const next=api.buildCachedScene(config,registry,build);api.carryStreamGrids(build,next,cache);build=next;const c=performance.now();
   index=api.createCachedHitIndex(build,cache);const result=index.hitTest(...queries()[0]);const d=performance.now();
   return {snapshotMs:b-a,modelMs:c-b,firstQueryMs:d-c,result};
  }
 };
}
function streamAudit(prior,current){
 const results=[];
 for(const kind of ['line','scatter','bar','bubble']){
  const count=70000,a=streamState(prior,kind,count),b=streamState(current,kind,count);
  const samplesA=[],samplesB=[];
  for(let t=0;t<9;t++){
   const batch=[1,4,16,64,100][t%5];
   let x,y;
   if(t%2){y=b.advance(batch);x=a.advance(batch);}else{x=a.advance(batch);y=b.advance(batch);}
   verify(y.result,x.result,kind+' first FIFO query '+t);
   verify(b.build.scene.marks,a.build.scene.marks,kind+' FIFO geometry '+t);
   verify(b.build.hits.length,a.build.hits.length,kind+' FIFO length '+t);
   const scan=current.indexTargets(b.build.hits,b.build.scene.plot,0);
   for(const q of b.queries()){
    const expected=scan.hitTest(...q);
    verify(a.index.hitTest(...q),expected,kind+' baseline FIFO '+t);
    verify(b.index.hitTest(...q),expected,kind+' current FIFO '+t);
   }
   if(t>=3){samplesA.push(x);samplesB.push(y);}
  }
  // Full-build oracle for geometry and source data (outside timing).
  const fresh=current.buildScene(b.config);
  verify(b.build.scene.marks,fresh.marks,kind+' fresh geometry');
  verify(b.build.scene.hitTargets,fresh.hitTargets,kind+' fresh hit records');
  const metrics={};
  for(const key of ['snapshotMs','modelMs','firstQueryMs']){
   metrics[key]={beforeMs:median(samplesA.map(r=>r[key])),afterMs:median(samplesB.map(r=>r[key])),pairedRatio:median(samplesA.map((r,i)=>samplesB[i][key]/r[key]))};
  }
  const qs=b.queries();
  const run=index=>{let sum=0;for(const q of qs)sum+=(index.hitTest(...q)?.source.pointIndex??-1)+1;return sum;};
  metrics.warmQueries=paired(()=>run(a.index),()=>run(b.index),10);
  results.push({kind,count,samples:samplesA.length,metrics});
 }
 return results;
}
function radialAudit(current){
 const data=Array.from({length:256},(_,i)=>({id:String(i),value:1+i%17})),scene=current.buildRadialScene({width:600,height:600,kind:'donut',data,hitTesting:true,startAngle:0});
 const scan=current.indexTargets(current.arrayHits(scene.hitTargets),scene.plot,0),index=current.createHitIndex(scene),p=scene.plot;
 const rand=random(0x5cab1);let checks=0;
 for(let i=0;i<128;i++){
  const q=[p.x+rand()*p.width,p.y+rand()*p.height,[0,.5,6,40,M][i%5]];
  verify(index.hitTest(...q),scan.hitTest(...q),'radial query '+i);checks++;
 }
 return checks;
}
try{
 compileBaseline();
 const prior=await load(join(temp,'dist')),current=await load(join(root,'dist'));
 const exponents=exponentAudit(prior,current),radial=radialAudit(current);
 const grids=gridAudit(prior,current),streams=streamAudit(prior,current);
 console.log('PLOTJS_HIT_AUDIT '+JSON.stringify({node:process.version,baseline:base,parityChecks:parity,exponentChecks:exponents,radialChecks:radial,grids,streams,sink}));
}finally{rmSync(temp,{recursive:true,force:true});}

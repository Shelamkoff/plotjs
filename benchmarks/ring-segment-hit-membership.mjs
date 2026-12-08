import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/index.js';
import {columnarSummary} from '../dist/data.js';
import * as currentHits from '../dist/hit-storage.js';
import {collectRowSelection} from '../dist/row-mask.js';
const base='b47629ecce8fff90515fda25540a1edebdfea2e8',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-segment-membership-'));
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
 const priorData=await import(pathToFileURL(join(temp,'dist/data.js')).href);
 const priorHits=await import(pathToFileURL(join(temp,'dist/hit-storage.js')).href);
 const priorMask=await import(pathToFileURL(join(temp,'dist/row-mask.js')).href);
 for(const capacity of [100000,1000000])for(const storage of ['contiguous','segmented'])for(const pattern of ['dense','sparse']){
  const row=i=>({x:i,y:pattern==='dense'?(i%7<3?null:i%31):(i%107===0?i%31:null)});
  for(const batch of [100,8192,Math.floor(capacity/4)]){
   function make(api,summary,hit,collect){
    const ring=new api.RingBuffer(capacity,{snapshotStorage:storage});
    const initial={x:Float64Array.from({length:capacity},(_,i)=>i),y:Float64Array.from({length:capacity},(_,i)=>row(i).y??NaN)};
    ring.appendMany(new api.ColumnarData(initial));
    const source=ring.snapshot(),oldCount=summary(source).visibleCount;
    const mark={type:'dots',coordinates:new Float64Array(oldCount*2),color:'red',radius:2};
    const mask=collect(capacity,oldCount,add=>{for(let i=0;i<capacity;i++)if(!Number.isNaN(initial.y[i]))add(i);});
    const range=new hit.MaskedScatterHitRange(source,'a',mark,mask);
    ring.appendMany(Array.from({length:batch},(_,i)=>row(capacity+i)));
    const data=ring.snapshot(),nextMark={...mark,coordinates:new Float64Array(summary(data).visibleCount*2)};
    return ()=>hit.advanceScatterHits(source,data,'a',nextMark,range);
   }
   const before=make(prior,priorData.columnarSummary,priorHits,priorMask.collectRowSelection),after=make(current,columnarSummary,currentHits,collectRowSelection);
   const a=before(),b=after();
   assert.equal(a.length,b.length);assert.equal(a.mask.byteLength,b.mask.byteLength);
   for(let i=0;i<a.length;i++)assert.equal(a.rowAt(i),b.rowAt(i));
   const p=[],q=[],ratios=[];
   for(let i=0;i<12;i++){
    let x,y;if(i%2){y=time(after);x=time(before);}else{x=time(before);y=time(after);}
    assert.equal(x.value.length,y.value.length);assert.equal(x.value.mask.byteLength,y.value.mask.byteLength);
    if(i>=3){p.push(x.ms);q.push(y.ms);ratios.push(y.ms/x.ms);}
   }
   console.log('PLOTJS_SEGMENT_MEMBERSHIP '+JSON.stringify({node:process.version,baseline:base,storage,capacity,pattern,batch,samples:p.length,beforeMs:stats(p),afterMs:stats(q),pairedRatio:stats(ratios).p50,selected:b.length,exact:true}));
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}

import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/affine-fallback.js';
import {indexTargets as currentIndex} from '../dist/hit.js';
import {arrayHits as currentHits} from '../dist/hit-storage.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='2babfbca3e75eef77589de5b6264c63e91bed227';
const temp=mkdtempSync(join(tmpdir(),'plotjs-hit-reference-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function baselineSource(){
 // Compile the actual pinned preceding source, not a hand-copied
 // approximation. No checkout/worktree mutation and no network fetch.
 const paths=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
 assert.ok(paths.length>=40,'Baseline source unavailable');
 for(const path of [...paths,'tsconfig.json']){
  const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});
  writeFileSync(output,git('show',base+':'+path));
 }
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
const median=values=>{const a=[...values].sort((a,b)=>a-b);return(a[a.length/2-1]+a[a.length/2])/2;};
const warmup=4,samples=8,results=[];
function measure(name,args,before,after,compare,score){
 // Differential parity is checked for every input, outside timing.
 for(const input of args)compare(after(input),before(input));
 function run(fn){
  let sum=0;const start=performance.now();
  for(let i=0;i<args.length;i++)sum+=score(fn(args[i]));
  return {ms:performance.now()-start,sum};
 }
 const rows=[];
 for(let i=0;i<warmup+samples;i++){
  let a,b;if(i%2===0){a=run(before);b=run(after);}else{b=run(after);a=run(before);}
  assert.ok(Object.is(a.sum,b.sum));
  if(i>=warmup)rows.push({before:a.ms,after:b.ms,ratio:b.ms/a.ms});
 }
 results.push({name,operations:args.length,previousMs:median(rows.map(r=>r.before)),currentMs:median(rows.map(r=>r.after)),pairedRatio:median(rows.map(r=>r.ratio)),exactParity:true});
}
let seed=0x94beef;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const R=2**53,m=Number.MIN_VALUE,M=Number.MAX_VALUE;
const n=12000;
const scalar=(a,b)=>assert.ok(Object.is(a,b),JSON.stringify({a,b}));
const identity=x=>x;
const hitScore=h=>h===undefined?-1:h.source.pointIndex+h.distance;
const target=(g,i)=>Object.freeze({geometry:Object.freeze(g),source:Object.freeze({kind:'cartesian',seriesId:'p',pointIndex:i,point:Object.freeze({x:i,y:0})})});
try{
 baselineSource();
 const load=path=>import(pathToFileURL(join(temp,'dist',path)).href);
 const prior=await load('affine-fallback.js'),{indexTargets:priorIndex}=await load('hit.js'),{arrayHits:priorHits}=await load('hit-storage.js');
 const exactCases=[
  ['radial-axis','exactRadialGap',Array.from({length:n},(_,i)=>[i%17-8,0,R,0,R,false])],
  ['radial-tangent','exactRadialGap',Array.from({length:n},(_,i)=>[0,i%31+1,R,0,R,false])],
  ['sector-cardinal','exactSectorEdgeGap',Array.from({length:n},(_,i)=>[i%31+1,2**-40*(i%13+1),0,0,1,0,0,64])],
  ['sector-oblique','exactSectorEdgeGap',Array.from({length:n},(_,i)=>{
   const a=.2+(i%313)/1000,u=Math.cos(a),v=Math.sin(a),r=16+(i%31);
   return [r*u+2**-40,r*v,0,0,u,v,4,64];
  })],
  ['ray-side','exactRaySide',Array.from({length:n},(_,i)=>[R,R+i%31,0,0,1,1])],
  ['rect-edge','exactRectGap',Array.from({length:n},(_,i)=>[R+2*(i%31+1),R,1.5])]
 ];
 for(const [name,method,args] of exactCases)measure(name,args,a=>prior[method](...a),a=>current[method](...a),scalar,identity);
 // Exercise actual hit indexes, not just arithmetic microkernels.
 // Both implementations see identical frozen targets and queries.
 const plot={x:0,y:0,width:1024,height:512};
 const items=Array.from({length:20000},(_,i)=>{
  const x=random()*plot.width,y=random()*plot.height;
  return target(i%3===0?{kind:'point',x,y}:i%3===1?{kind:'circle',x,y,radius:2+random()*5}:{kind:'rect',x,y,width:4+random()*12,height:4+random()*12},i);
 });
 const queries=Array.from({length:4000},(_,i)=>[random()*plot.width,random()*plot.height,i%3===0?0:6]);
 function indexes(name,items,plot,qs,limit){
  const before=priorIndex(priorHits(items),plot,limit),after=currentIndex(currentHits(items),plot,limit);
  measure(name,qs,q=>before.hitTest(...q),q=>after.hitTest(...q),assert.deepEqual,hitScore);
 }
 indexes('packed-mixed-query',items,plot,queries);
 const dense=Array.from({length:5000},(_,i)=>target({kind:'circle',x:R,y:0,radius:R},i));
 indexes('packed-tangent-query',dense,plot,Array.from({length:6000},(_,i)=>[0,1+i%31,i%2===0?0:1]));
 const sectorItems=Array.from({length:64},(_,i)=>target({kind:'sector',x:256,y:256,innerRadius:128,outerRadius:240,startAngle:i*2*Math.PI/64,sweep:2*Math.PI/64},i));
 indexes('radial-query',sectorItems,{x:0,y:0,width:512,height:512},Array.from({length:3000},(_,i)=>[random()*512,random()*512,i%3===0?0:6]));
 // Explicit correctness on extreme inputs outside the timed workloads.
 for(const args of [[M,0,-M,0,M,false],[0,m,1,0,1,false],[m,m,0,0,2*m,true]])scalar(current.exactRadialGap(...args),prior.exactRadialGap(...args));
 console.log('PLOTJS_HIT_PRECISION_BENCH '+JSON.stringify({node:process.version,base,warmup,samples,results}));
}finally{rmSync(temp,{recursive:true,force:true});}

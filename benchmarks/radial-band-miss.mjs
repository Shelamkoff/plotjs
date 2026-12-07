import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildRadialScene,createHitIndex} from '../dist/index.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const base='575e3f70620b3f541e5ae543c5489b4e5f1adb33';
const temp=mkdtempSync(join(tmpdir(),'plotjs-radial-miss-reference-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
  const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
  assert.ok(files.length>=40,'Pinned alpha.99 source unavailable');
  for(const path of [...files,'tsconfig.json']){
    const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
  }
  writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
  execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
const median=values=>{const a=[...values].sort((a,b)=>a-b);return(a[a.length/2-1]+a[a.length/2])/2;};
function measure(queries,oldIndex,newIndex){
  for(const q of queries)assert.deepEqual(newIndex.hitTest(...q),oldIndex.hitTest(...q));
  const run=index=>{
    let score=0;const start=performance.now();
    for(const q of queries){const h=index.hitTest(...q);score+=h===undefined?-1:h.source.datumIndex+h.distance;}
    return {ms:performance.now()-start,score};
  };
  const rows=[];
  for(let i=0;i<6;i++){
    let before,after;
    if(i%2===0){before=run(oldIndex);after=run(newIndex);}
    else{after=run(newIndex);before=run(oldIndex);}
    assert.ok(Object.is(before.score,after.score));
    if(i>=2)rows.push({before:before.ms,after:after.ms,ratio:after.ms/before.ms});
  }
  return {queries:queries.length,previousMs:median(rows.map(r=>r.before)),currentMs:median(rows.map(r=>r.after)),pairedRatio:median(rows.map(r=>r.ratio)),exactParity:true};
}
const tau=2*Math.PI,results=[];
try{
  compileBaseline();
  const prior=await import(pathToFileURL(join(temp,'dist','hit.js')).href);
  for(const n of [512,8192,32768]){
    const scene=buildRadialScene({kind:'donut',width:1024,height:1024,startAngle:.37,hitTesting:true,data:Array.from({length:n},(_,i)=>({id:String(i),value:1+i%13}))});
    const before=prior.createHitIndex(scene),after=createHitIndex(scene);
    const {x:cx,y:cy,innerRadius:r,outerRadius:R}=scene.hitTargets[0].geometry;
    const hole=Array.from({length:48},(_,i)=>{const a=tau*(i*17%48)/48,rad=r*(.25+.5*(i%7)/7);return[cx+rad*Math.cos(a),cy+rad*Math.sin(a),6];});
    const exterior=Array.from({length:48},(_,i)=>{const a=Math.PI/4+(i%4)*Math.PI/2+.1*(i%3-1),rad=R*(1.07+.02*(i%5));return[cx+rad*Math.cos(a),cy+rad*Math.sin(a),6];});
    for(const q of [...hole,...exterior])assert.equal(before.hitTest(...q),undefined);
    const accepted=hole.slice(0,12).map(([x,y])=>[x,y,Number.MAX_VALUE]);
    const interior=Array.from({length:512},(_,i)=>{const a=tau*(i*73%513)/513,rad=(r+R)/2;return[cx+rad*Math.cos(a),cy+rad*Math.sin(a),6];});
    for(const q of [...hole,...exterior])assert.ok(q[0]>=scene.plot.x&&q[0]<=scene.plot.x+scene.plot.width&&q[1]>=scene.plot.y&&q[1]<=scene.plot.y+scene.plot.height);
    results.push({sectors:n,holeMiss:measure(hole,before,after),exteriorMiss:measure(exterior,before,after),acceptedNearest:measure(accepted,before,after),interior:measure(interior,before,after)});
  }
  console.log('PLOTJS_RADIAL_MISS_BENCH '+JSON.stringify({node:process.version,base,warmup:2,samples:4,results}));
}finally{rmSync(temp,{recursive:true,force:true});}

import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import * as current from '../dist/svg-path.js';
const base='0e31a979cb90f63a21bf611c82da874a86d6f259',root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-svg-command-'));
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
const median=a=>a.toSorted((a,b)=>a-b)[Math.floor(a.length/2)];
let sink=0;
try{
 compileBaseline();
 const prior=await import(pathToFileURL(join(temp,'dist/svg-path.js')).href);
 for(const kind of ['polyline','polygon','dots','circles'])for(const count of [4096,100000]){
  const stride=kind==='circles'?3:2,extra=kind==='polygon'?4:0;
  function make(start){
   const c=new Float64Array(count*stride+extra),offset=extra?2:0;
   for(let i=0;i<count;i++){const j=offset+i*stride,point=start+i;c[j]=point*.00317;c[j+1]=Math.sin(point*.13)*100+200;if(stride===3)c[j+2]=Math.sqrt(1+point%30)*.57;}
   if(extra){c[0]=c[2];c[c.length-2]=c[c.length-4];}
   return {type:kind,coordinates:c,color:'red',...(kind==='dots'?{radius:2.3}:kind==='polyline'?{lineWidth:1}:{})};
  }
  const first=make(0),next=make(17),p=prior.prepareSvgPath(first).cache,c=current.prepareSvgPath(first).cache,overlap={expired:17,retained:count-17};
  assert.deepEqual(current.prepareSvgPath(next,c,overlap),prior.prepareSvgPath(next,p,overlap));
  const modes=[['full',()=>prior.serializeSvgPath(next),()=>current.serializeSvgPath(next)],['cold-cache',()=>prior.prepareSvgPath(next).d,()=>current.prepareSvgPath(next).d],['fifo-cache',()=>prior.prepareSvgPath(next,p,overlap).d,()=>current.prepareSvgPath(next,c,overlap).d]];
  for(const [mode,before,after] of modes){
   const wanted=before();assert.equal(after(),wanted);
   const repeat=mode==='fifo-cache'?10:Math.max(2,Math.floor(60000/count)),a=[],b=[],ratios=[];
   function run(fn){const start=performance.now();for(let j=0;j<repeat;j++){const d=fn();sink+=d.length+d.charCodeAt(d.length-1);}return (performance.now()-start)/repeat;}
   for(let i=0;i<7;i++){let x,y;if(i%2){y=run(after);x=run(before);}else{x=run(before);y=run(after);}if(i>=2){a.push(x);b.push(y);ratios.push(y/x);}}
   console.log('PLOTJS_SVG_COMMANDS '+JSON.stringify({node:process.version,baseline:base,kind,count,mode,repeat,samples:a.length,characters:wanted.length,beforeMs:median(a),afterMs:median(b),pairedRatio:median(ratios),exact:true,sink}));
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}

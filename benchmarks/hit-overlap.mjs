import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const base=process.argv[2]??'75f7b40b78832cdeb3213827d2e7f8cc4f2e9db1';
assert.match(base,/^[0-9a-f]{40}$/,'Expected a full pinned baseline commit');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),temp=mkdtempSync(join(tmpdir(),'plotjs-overlap-'));
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
function compileBaseline(){
 const files=git('ls-tree','-r','--name-only',base,'src').trim().split('\n').filter(p=>p.endsWith('.ts'));
 assert.ok(files.length>=40);
 for(const path of [...files,'tsconfig.json']){
  const output=join(temp,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,git('show',base+':'+path));
 }
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 execFileSync(process.execPath,[join(root,'node_modules/typescript/bin/tsc'),'-p',join(temp,'tsconfig.json')],{cwd:temp,stdio:'inherit'});
}
async function load(path){
 const read=name=>import(pathToFileURL(join(path,name+'.js')).href);
 return {...await read('index'),...await read('hit'),...await read('hit-storage')};
}
const median=a=>a.toSorted((x,y)=>x-y)[Math.floor(a.length/2)],M=Number.MAX_VALUE,plot={x:0,y:0,width:256,height:256};
let sink=0;
function make(api,items,mode){
 const range=api.arrayHits(items);
 if(mode==='packed')return api.indexTargets(range,plot);
 const source=new api.ColumnarData({x:new Float64Array(items.length),y:new Float64Array(items.length)});
 return api.indexStream('scatter',source,range,plot).index;
}
try{
 compileBaseline();
 const prior=await load(join(temp,'dist')),current=await load(join(root,'dist'));
 for(const count of [16384,65536])for(const kind of ['large-circle','large-rect','small-circle']){
  const items=Array.from({length:count},(_,i)=>{
   const x=200+(i%997)/100000,y=200+(i%991)/100000;
   const geometry=kind==='large-rect'?{kind:'rect',x:x-5,y:y-5,width:10+i%7,height:10+i%13}:{kind:'circle',x,y,radius:(1+i%7)*(kind==='small-circle'?.00001:1)};
   return {geometry,source:{kind:'cartesian',seriesId:'a',pointIndex:i,point:{x:i,y:0}}};
  });
  const scan=current.indexTargets(current.arrayHits(items),plot,0);
  for(const mode of ['packed','stream']){
   const a=make(prior,items,mode),b=make(current,items,mode);
   const wide=[[190,190,M],[.25,.25,M]],narrow=[[200,200,0],[200.005,200.005,1],[190,190,.25],[201,201,1]];
   for(const q of [...wide,...narrow]){
    const expected=scan.hitTest(...q);
    assert.deepEqual(a.hitTest(...q),expected);assert.deepEqual(b.hitTest(...q),expected);
   }
   const profiles=[['wide',wide],['narrow',narrow]];
   if(process.argv.includes('--fast-path')&&kind!=='small-circle'){
    profiles.push(['exact-hit',[[200,200,0]]],['short-miss',[[190,190,.25]]]);
   }
   for(const [queryKind,queries] of profiles){
    const repeat=queryKind==='wide'?3:queryKind==='narrow'?1000:50000;
    const run=index=>{const t=performance.now();for(let i=0;i<repeat;i++)for(const q of queries)sink+=(index.hitTest(...q)?.source.pointIndex??-1)+1;return (performance.now()-t)/repeat;};
    const before=[],after=[],ratios=[];
    for(let j=0;j<7;j++){
     let x,y;if(j%2){y=run(b);x=run(a);}else{x=run(a);y=run(b);}
     if(j>=2){before.push(x);after.push(y);ratios.push(y/x);}
    }
    console.log('PLOTJS_OVERLAP_SCAN '+JSON.stringify({node:process.version,baseline:base,count,kind,mode,queryKind,queries:queries.length,beforeMs:median(before),afterMs:median(after),pairedRatio:median(ratios),parity:true,sink}));
   }
  }
 }
}finally{rmSync(temp,{recursive:true,force:true});}

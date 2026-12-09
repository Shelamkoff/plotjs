import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,buildScene} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {isPathMark,pathCoreCount,pathToken,pathTransition} from '../dist/path-transition.js';
import {prepareSvgPath,serializeSvgPath,SvgPathCache,SVG_PATH_MAX_COORDINATES,SVG_PATH_MAX_CHARACTERS,SVG_SERIALIZE_BLOCK} from '../dist/svg-path.js';

// Independent original canonical serializer, including all numeric text.
function original(mark){
 const c=mark.coordinates,parts=[];
 if(mark.type==='dots'||mark.type==='circles'){
  const stride=mark.type==='circles'?3:2;
  for(let i=0;i<c.length;i+=stride){
   const x=c[i],y=c[i+1],r=mark.type==='circles'?c[i+2]:mark.radius,a=x-r,b=x+r;
   if(!Number.isFinite(a)||!Number.isFinite(b))throw new RangeError('Unrepresentable SVG dot extent');
   parts.push(`M${a} ${y}A${r} ${r} 0 1 1 ${b} ${y}A${r} ${r} 0 1 1 ${a} ${y}Z`);
  }
 }else{
  for(let i=0;i<c.length;i+=2)parts.push(`${i===0?'M':'L'}${c[i]} ${c[i+1]}`);
  if(mark.type==='polygon')parts.push('Z');
 }
 return parts.join('');
}
const row=i=>({x:i/100,y:i%19===0?-0:(i*17%21)-10,size:i%13===0?0:1+i%30});
function spec(data,kind,orientation='vertical',step='middle',extra={}){
 return {width:800,height:450,xAxis:{domain:[0,200]},yAxis:{domain:[-20,20]},hitTesting:true,orientation,series:[{id:'a',kind,data,step,sizeDomainMax:30,style:{radius:5,stroke:'rgba(1,2,3,.4)',fill:'rgba(3,2,1,.4)'}}].map(s=>{if(kind!=='bubble')delete s.sizeDomainMax;if(kind!=='step-line')delete s.step;return s;}),...extra};
}
function verifyShape(cache){
 assert.ok(cache.phase>=0&&cache.phase<256);
 assert.equal(cache.chunks.reduce((n,c)=>n+c.count,0),cache.count);
 assert.equal(cache.chunks.reduce((n,c)=>n+c.text.length,0),cache.characters);
 assert.ok(cache.chunks.length<=Math.ceil(cache.count/256)+1);
 for(let i=1;i<cache.chunks.length-1;i++)assert.equal(cache.chunks[i].count,256);
}
test('canonical SVG command blocks equal the independent serializer for every path type and numeric edge',()=>{
 const marks=[
  {type:'polyline',coordinates:Float64Array.of(-0,0,1e-100,1e100,-1e-200,-1e100),color:'red',lineWidth:1},
  {type:'polygon',coordinates:Float64Array.of(0,0,-0,1e-100,1e100,2,1e100,0),color:'red'},
  {type:'dots',coordinates:Float64Array.of(-0,0,1e100,-1e-100),color:'red',radius:1e-100},
  {type:'circles',coordinates:Float64Array.of(1,2,3,1e100,-1e100,1e-100),color:'red'}
 ];
 for(const mark of marks){
  const prepared=prepareSvgPath(mark);
  assert.equal(serializeSvgPath(mark),original(mark));assert.equal(prepared.d,original(mark));verifyShape(prepared.cache);
 }
 const bad={type:'dots',coordinates:Float64Array.of(Number.MAX_VALUE,0),color:'red',radius:Number.MAX_VALUE};
 assert.throws(()=>serializeSvgPath(bad),/Unrepresentable SVG dot extent/);
 assert.throws(()=>prepareSvgPath(bad),/Unrepresentable SVG dot extent/);
});
test('native FIFO transitions reuse canonical blocks for line, step, area, scatter and bubble',()=>{
 for(const [kind,step] of [['line','middle'],['step-line','before'],['step-line','after'],['step-line','middle'],['area','middle'],['scatter','middle'],['bubble','middle']])for(const orientation of ['vertical','horizontal']){
  const n=2048,ring=new RingBuffer(n),registry=createRegistry();
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>spec(ring.snapshot(),kind,orientation,step);
  let built=buildCachedScene(make(),registry),caches=new Map(built.scene.marks.filter(isPathMark).map(m=>[m,prepareSvgPath(m).cache]));
  let end=n;
  for(let t=0;t<24;t++){
   const batch=1+t%17;
   ring.appendMany(Array.from({length:batch},(_,i)=>row(end+i)));end+=batch;
   const next=buildCachedScene(make(),registry,built),nextCaches=new Map();
   for(const mark of next.scene.marks.filter(isPathMark)){
    const proof=pathTransition(mark),prior=[...caches.keys()].find(m=>pathToken(m)===proof?.previous);
    assert.ok(proof);assert.ok(prior);
    const old=caches.get(prior),result=prepareSvgPath(mark,old,proof);
    assert.equal(result.d,original(mark));
    assert.equal(result.d,serializeSvgPath(mark));
    assert.equal(proof.expired+proof.retained,pathCoreCount(prior));
    verifyShape(result.cache);
    const shared=result.cache.chunks.filter(c=>old.chunks.includes(c));
    assert.ok(shared.length>=old.chunks.length-3,'too many rebuilt blocks '+kind);
    nextCaches.set(mark,result.cache);
   }
   if(t%8===0)assert.deepEqual(next.scene,buildScene(make()));
   built=next;caches=nextCaches;
  }
 }
});
test('path transitions remain exact across missing rows, singleton changes, growth and source replacement',()=>{
 const ring=new RingBuffer(1200),registry=createRegistry();
 const makeRow=i=>({...row(i),y:i%97===0?null:i%21-10});
 ring.appendMany(Array.from({length:500},(_,i)=>makeRow(i)));
 let end=500,built,cache=new Map();
 for(let t=0;t<36;t++){
  const cfg=spec(ring.snapshot(),'area');
  const next=buildCachedScene(cfg,registry,built),nextCache=new Map();
  for(const mark of next.scene.marks.filter(isPathMark)){
   const proof=pathTransition(mark),prior=proof&&[...cache.keys()].find(m=>pathToken(m)===proof.previous);
   const p=prepareSvgPath(mark,prior?cache.get(prior):undefined,proof);
   assert.equal(p.d,original(mark));verifyShape(p.cache);nextCache.set(mark,p.cache);
  }
  assert.deepEqual(next.scene,buildScene(cfg));built=next;cache=nextCache;
  const batch=1+t*3;ring.appendMany(Array.from({length:batch},(_,i)=>makeRow(end+i)));end+=batch;
 }
 const current=spec(ring.snapshot(),'area'),changed=buildCachedScene({...current,width:900},registry,built);
 for(const mark of changed.scene.marks.filter(isPathMark))assert.equal(pathTransition(mark),undefined);
 const foreign=new ColumnarData({x:Float64Array.of(0,1),y:Float64Array.of(1,2)});
 const other=buildCachedScene(spec(foreign,'area'),registry,built);
 for(const mark of other.scene.marks.filter(isPathMark))assert.equal(pathTransition(mark),undefined);
});
test('chunk phase stays bounded after thousands of one-command FIFO shifts without retaining historical fragments',()=>{
 const n=1025,make=i=>({type:'polyline',color:'red',lineWidth:1,coordinates:Float64Array.from({length:n*2},(_,j)=>j%2?i+(j>>1):i+(j>>1))});
 let p=prepareSvgPath(make(0));
 for(let i=1;i<=1800;i++){
  const mark=make(i),previous=p.cache;
  p=prepareSvgPath(mark,previous,{expired:1,retained:n-1});
  verifyShape(p.cache);assert.ok(p.cache.chunks.filter(c=>previous.chunks.includes(c)).length>=previous.chunks.length-2);
  if(i%11===0)assert.equal(p.d,original(mark));
 }
 assert.equal(p.d,original(make(1800)));
});

test('candidate-local SVG cache enforces both scalar and text budgets without retaining rejected marks',()=>{
 // Exercise budget arithmetic without allocating enormous command strings:
 // the serializer independently verifies real chunk/count/text consistency.
 const mark=n=>({type:'polyline',coordinates:new Float64Array(n),color:'red',lineWidth:1});
 const entry=(m,characters)=>({kind:m.type,count:pathCoreCount(m),phase:0,characters,chunks:[]});
 const small=mark(510),a=mark(600000),b=mark(400000),c=mark(512),cache=new SvgPathCache();
 assert.equal(cache.eligible(small),false);
 assert.equal(cache.retain(small,entry(small,1)),false);
 assert.equal(cache.retain(a,entry(a,10)),true);
 assert.equal(cache.retain(a,entry(a,10)),false);
 assert.equal(cache.retain(b,entry(b,10)),true);
 assert.equal(cache.retainedScalars,SVG_PATH_MAX_COORDINATES);
 assert.equal(cache.eligible(c),false);assert.equal(cache.retain(c,entry(c,10)),false);
 assert.deepEqual([...cache.paths.keys()],[a,b]);
 const text=new SvgPathCache(),large=mark(512);
 assert.equal(text.retain(large,entry(large,SVG_PATH_MAX_CHARACTERS+1)),false);
 assert.equal(text.retainedCharacters,0);assert.equal(text.retainedScalars,0);
 assert.equal(text.retain(large,entry(large,SVG_PATH_MAX_CHARACTERS-1)),true);
 assert.equal(text.retain(c,entry(c,2)),false);
 assert.equal(text.retainedCharacters,SVG_PATH_MAX_CHARACTERS-1);
 assert.equal(text.paths.size,1);
 const next=new SvgPathCache();
 assert.equal(next.retainedScalars,0);assert.equal(next.retainedCharacters,0);
 const real=mark(1024),prepared=prepareSvgPath(real);
 assert.equal(next.retain(real,prepared.cache),true);
 assert.equal(next.retainedCharacters,prepared.cache.chunks.reduce((sum,c)=>sum+c.text.length,0));
});


test('uncached SVG serialization bounds per-command staging and preserves exact large path text',()=>{
 const n=SVG_SERIALIZE_BLOCK*12+17;
 const marks=[
  {type:'polyline',coordinates:Float64Array.from({length:n*2},(_,i)=>i%17===0?-0:Math.sin(i)*1e100),color:'red',lineWidth:1},
  {type:'polygon',coordinates:Float64Array.from({length:n*2},(_,i)=>Math.cos(i)*1e-100),color:'red'},
  {type:'dots',coordinates:Float64Array.from({length:n*2},(_,i)=>i/17),color:'red',radius:2.5},
  {type:'circles',coordinates:Float64Array.from({length:n*3},(_,i)=>i%3===2?i%23+1:i/19),color:'red'}
 ];
 for(const mark of marks){
  const wanted=original(mark),join=Array.prototype.join,staged=[];
  Array.prototype.join=function(separator){
   if(separator===''&&typeof this[0]==='string')staged.push(this.length);
   return join.call(this,separator);
  };
  let actual;
  try{actual=serializeSvgPath(mark);}finally{Array.prototype.join=join;}
  assert.equal(actual,wanted);
  assert.ok(staged.length>1);
  assert.ok(staged.every(length=>length<=SVG_SERIALIZE_BLOCK+1),JSON.stringify(staged));
 }
});
test('bounded retained SVG preparation emits complete text even when the candidate cache cannot fit',()=>{
 const n=2049,mark=i=>({type:'polyline',color:'red',lineWidth:1,coordinates:Float64Array.from({length:n*2},(_,j)=>(i+(j>>1))*(j%2?-1:1))});
 const initial=prepareSvgPath(mark(0)),next=mark(1),proof={expired:1,retained:n-1};
 const unlimited=prepareSvgPath(next,initial.cache,proof);
 for(const limit of [0,1,100,unlimited.cache.characters-1,unlimited.cache.characters,unlimited.cache.characters+1]){
  const bounded=prepareSvgPath(next,initial.cache,proof,limit);
  assert.equal(bounded.d,original(next));
  assert.equal(bounded.d,unlimited.d);
  if(limit<unlimited.cache.characters)assert.equal(bounded.cache,undefined);
  else {assert.deepEqual(bounded.cache,unlimited.cache);verifyShape(bounded.cache);}
 }
 assert.equal(initial.d,original(mark(0)));
 const dots={type:'dots',color:'red',radius:Number.MAX_VALUE,coordinates:new Float64Array(2048)};
 dots.coordinates[dots.coordinates.length-2]=Number.MAX_VALUE;
 assert.throws(()=>prepareSvgPath(dots,undefined,undefined,0),/Unrepresentable SVG dot extent/);
 assert.throws(()=>prepareSvgPath(next,undefined,undefined,-1),/budget/);
});

test('shared disk serializer preserves exact command text across block boundaries and binary64 exponents',()=>{
 let seed=0x5ca7a9;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32);
 const number=i=>i%11===0?-0:(rand()-.5)*2**(Math.floor(rand()*2090)-1067);
 for(const type of ['dots','circles'])for(const count of [1,255,256,257,1023,1024,1025,2049]){
  const stride=type==='circles'?3:2,coordinates=Float64Array.from({length:count*stride},(_,i)=>stride===3&&i%3===2?Math.abs(number(i)):number(i));
  for(const radius of [0,Number.MIN_VALUE,2.3,1e100]){
   const mark={type,coordinates,color:'red',...(type==='dots'?{radius}:{})};
   const wanted=original(mark),full=serializeSvgPath(mark),prepared=prepareSvgPath(mark);
   assert.equal(full,wanted);assert.equal(prepared.d,wanted);verifyShape(prepared.cache);
   assert.equal(prepareSvgPath(mark,undefined,undefined,0).d,wanted);
   assert.deepEqual(prepareSvgPath(mark,undefined,undefined,prepared.cache.characters),prepared);
  }
  const bad={type,coordinates:new Float64Array(2049*stride),color:'red',...(type==='dots'?{radius:Number.MAX_VALUE}:{})};
  bad.coordinates[(2049-1)*stride]=Number.MAX_VALUE;
  if(stride===3)bad.coordinates[bad.coordinates.length-1]=Number.MAX_VALUE;
  assert.throws(()=>serializeSvgPath(bad),/Unrepresentable SVG dot extent/);
  assert.throws(()=>prepareSvgPath(bad,undefined,undefined,0),/Unrepresentable SVG dot extent/);
 }
});


test('retained SVG core blocks preserve exact FIFO membership and complete text at every character-budget boundary',()=>{
 // Explicit rows and absolute block membership are independent of
 // the implementation's phase, offset and cache character arithmetic.
 const windows=[[0,1024],[0,1025],[1,1025],[255,1026],[256,1025],[257,1027],[512,1026],[513,1025]];
 const point=id=>[id*2,17*(id%31)-3];
 function make(kind,start,n){
  const points=Array.from({length:n},(_,i)=>point(start+i));
  if(kind==='polyline')return {type:kind,color:'red',lineWidth:1,coordinates:Float64Array.from(points.flat())};
  if(kind==='polygon')return {type:kind,color:'red',coordinates:Float64Array.from([[points[0][0],-12],...points,[points.at(-1)[0],-12]].flat())};
  const coordinates=Float64Array.from(points.flatMap(([x,y],i)=>kind==='circles'?[x,y,1+(start+i)%7]:[x,y]));
  return {type:kind,color:'red',coordinates,...(kind==='dots'?{radius:3}:{})};
 }
 function command(kind,id){
  const [x,y]=point(id);
  if(kind==='polyline'||kind==='polygon')return 'L'+x+' '+y;
  const r=kind==='dots'?3:1+id%7;
  return 'M'+(x-r)+' '+y+'A'+r+' '+r+' 0 1 1 '+(x+r)+' '+y+'A'+r+' '+r+' 0 1 1 '+(x-r)+' '+y+'Z';
 }
 let cases=0,shared=0,budgetChecks=0;
 for(const kind of ['polyline','polygon','dots','circles']){
  let previous,priorStart=0,priorCount=0,oldRanges=new Map();
  for(const [start,count] of windows){
   const mark=make(kind,start,count),proof=previous?{expired:start-priorStart,retained:priorStart+priorCount-start}:undefined;
   const groups=[];
   for(let id=start;id<start+count;id++){
    const block=Math.floor(id/256),last=groups.at(-1);
    if(last?.block===block)last.ids.push(id);else groups.push({block,ids:[id]});
   }
   const expected=groups.map(({ids})=>ids.map(id=>command(kind,id)).join(''));
   const characters=expected.reduce((n,s)=>n+s.length,0);
   const full=original(mark),old=previous&&structuredClone(previous);
   const prepared=prepareSvgPath(mark,previous,proof);
   assert.equal(prepared.d,full);
   assert.equal(prepared.cache.characters,characters);
   assert.deepEqual(prepared.cache.chunks.map(c=>c.text),expected);
   const ranges=new Map();
   for(const [i,{ids}] of groups.entries()){
    const chunk=prepared.cache.chunks[i],key=ids[0]+':'+(ids.at(-1)+1);
    assert.equal(chunk.count,ids.length);
    if(oldRanges.has(key)){assert.equal(chunk,oldRanges.get(key),'complete retained block must survive');shared++;}
    else assert.ok(!previous?.chunks.includes(chunk),'partial or new block cannot reuse an old block');
    ranges.set(key,chunk);
   }
   const boundaries=[0,characters-1,characters,characters+1];let used=0;
   for(const s of expected.slice(0,-1)){used+=s.length;boundaries.push(used-1,used,used+1);}
   for(const limit of new Set(boundaries)){
    const candidate=prepareSvgPath(mark,previous,proof,limit);
    assert.equal(candidate.d,full,JSON.stringify({kind,start,count,limit}));
    if(limit<characters)assert.equal(candidate.cache,undefined);
    else assert.deepEqual(candidate.cache,prepared.cache);
    budgetChecks++;
   }
   assert.deepEqual(previous,old);
   previous=prepared.cache;priorStart=start;priorCount=count;oldRanges=ranges;cases++;
  }
 }
 assert.equal(cases,32);assert.ok(shared>0);assert.ok(budgetChecks>400);
});

test('over-budget SVG serialization validates an invalid final disk even after reusing complete prefix blocks',()=>{
 for(const type of ['dots','circles']){
  const n=1025,stride=type==='dots'?2:3,coordinates=new Float64Array(n*stride);
  if(type==='circles')for(let i=2;i<coordinates.length;i+=3)coordinates[i]=Number.MAX_VALUE;
  const mark={type,color:'red',coordinates,...(type==='dots'?{radius:Number.MAX_VALUE}:{})};
  const prior=prepareSvgPath(mark).cache,saved=structuredClone(prior);
  const next={...mark,coordinates:coordinates.slice()};
  next.coordinates[(n-1)*stride]=Number.MAX_VALUE;
  for(const limit of [0,prior.chunks[0].text.length,prior.characters]){
   assert.throws(()=>prepareSvgPath(next,prior,{expired:1,retained:n-1},limit),
    {name:'RangeError',message:'Unrepresentable SVG dot extent'});
   assert.deepEqual(prior,saved);
  }
  assert.equal(prepareSvgPath(mark,prior,{expired:1,retained:n-1},0).d,original(mark));
 }
});

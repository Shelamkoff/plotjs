import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,createRegistry,createChartEngine,buildScene,createHitIndex,LinearScale} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids} from '../dist/hit.js';
import {prepareBars} from '../dist/bar-layout.js';
import {StackTotals} from '../dist/stack-totals.js';
import {resolveTheme,resolveStyle} from '../dist/theme.js';

const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const rows=(n,shift=0)=>Array.from({length:n},(_,i)=>({x:i,y:i%97===96?null:(i+shift)%21-10,size:i}));
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4,fill:'red'},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,10000]},yAxis:{domain:[-100,100]},barLayout:'stacked',hitTesting:true,series,...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function calls(fn){let n=0;const original=StackTotals.prototype.append;StackTotals.prototype.append=function(...args){n++;return original.apply(this,args);};try{fn();return n;}finally{StackTotals.prototype.append=original;}}
function trace(fn){const original=globalThis.Float64Array,sizes=[];globalThis.Float64Array=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});try{return {value:fn(),sizes};}finally{globalThis.Float64Array=original;}}
function plan(input,previous){const registry=createRegistry(),theme=resolveTheme();return prepareBars(input.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),'stacked',theme.barGap,()=> 'linear',previous);}
function parity(input,p){const fresh=plan(input);assert.deepEqual(p.yValues,fresh.yValues);for(const s of input)assert.deepEqual(p.bars.get(s.id).endpoints,fresh.bars.get(s.id).endpoints);}
function fixture(cfg){const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg,registry);return {get built(){return built;},grid(id){return cache.get(built.geometry.get(id)?.key);},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};}
function equivalent(chart,cfg){const expected=buildScene(rowSpec(cfg));assert.deepEqual(chart.getScene(),expected);if(cfg.hitTesting){const p=expected.plot,index=createHitIndex(expected);for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE]])assert.deepEqual(chart.hitTest(...q),index.hitTest(...q));}}

test('removing a trailing stack member reuses the entire surviving prefix without accumulation or projection',()=>{
 const data=columns(rows(1500)),input=[series('a',data),series('b',data),series('c',data)];
 const f=fixture(spec(input)),prior=f.built,first=f.index(),grid=f.grid('a');
 const next=spec(input.slice(0,2));assert.equal(calls(()=>f.update(next)),0);
 assert.equal(f.built.stacks.get('a').members.length,2);
 for(let i=0;i<2;i++){
  assert.equal(f.built.stacks.get('a').members[i],prior.stacks.get('a').members[i]);
  assert.equal(f.built.scene.marks[i],prior.scene.marks[i]);
 }
 f.index();assert.equal(f.grid('a'),grid);
 assert.deepEqual(f.built.scene,buildScene(rowSpec(next)));
 assert.deepEqual(first.hitTest(300,200,100),createHitIndex(prior.scene).hitTest(300,200,100));
});
test('large changed suffix replays exact prefix state without allocating new prefix endpoints',()=>{
 const n=3000,data=columns(rows(n)),input=[series('a',data),series('b',data),series('c',data)],old=plan(input,new Map());
 const changed=[...input.slice(0,2),series('c',columns(rows(n,3)))];
 const count=Array.from(data).filter(p=>p.y!==null).length;
 let next;const allocation=trace(()=>assert.equal(calls(()=>{next=plan(changed,old.stacks);}),count*3));
 assert.equal(allocation.sizes.filter(n=>n===count*2).length,1);
 for(const id of ['a','b'])assert.equal(next.bars.get(id).endpoints,old.bars.get(id).endpoints);
 assert.notEqual(next.bars.get('c').endpoints,old.bars.get('c').endpoints);parity(changed,next);
 const r=recorder(),chart=createChartEngine(spec(input),r),saved=r.scene;
 chart.update(spec(changed));assert.equal(r.scene.marks[0],saved.marks[0]);assert.equal(r.scene.marks[1],saved.marks[1]);assert.notEqual(r.scene.marks[2],saved.marks[2]);equivalent(chart,spec(changed));chart.destroy();
});
test('small changed suffix restores only requested X categories with exact compensated positive and negative sums',()=>{
 const n=10000,m=2**53;
 const a=columns(Array.from({length:n},(_,x)=>({x,y:x%2?-m:m})));
 const b=columns(Array.from({length:n},(_,i)=>{const x=n-i-1;return {x,y:x%2?-1:1};}));
 const small=columns([{x:0,y:0},{x:1,y:null},{x:2,y:1},{x:3,y:-1}]);
 const input=[series('a',a),series('b',b),series('c',small)],old=plan(input,new Map());
 const changed=[...input.slice(0,2),series('c',columns([{x:-0,y:1},{x:1,y:-1},{x:2,y:0},{x:3,y:-1},{x:9999,y:-1},{x:10001,y:1}]))];
 let next;const nCalls=calls(()=>{next=plan(changed,old.stacks);});
 assert.equal(nCalls,16); // five existing categories * two prefix members + six suffix rows.
 assert.equal(next.bars.get('a').endpoints,old.bars.get('a').endpoints);
 assert.equal(next.bars.get('b').endpoints,old.bars.get('b').endpoints);
 assert.deepEqual([...next.bars.get('c').endpoints],[m,m+2,-m,-m-2,m,m,-m,-m-2,-m,-m-2,0,1]);
 parity(changed,next);
});
test('selective restoration happens once per X across multiple suffix members, including unseen and zero keys',()=>{
 const n=4096,a=columns(Array.from({length:n},(_,x)=>({x,y:x%4===0?null:x%2?-3:0})));
 const b=columns(Array.from({length:n},(_,x)=>({x,y:x%3===0?2:null})));
 const c=columns([{x:0,y:1},{x:1,y:2}]),d=columns([{x:1,y:-1},{x:2,y:0}]);
 const input=[series('a',a),series('b',b),series('c',c),series('d',d)],old=plan(input,new Map());
 const nextInput=[...input.slice(0,2),series('c',columns([{x:-0,y:0},{x:1,y:2},{x:5000,y:0}])),series('d',columns([{x:0,y:1},{x:1,y:-1},{x:5000,y:2}]))];
 let next;const count=calls(()=>{next=plan(nextInput,old.stacks);});
 assert.equal(count,8); // prefix b at X=0, prefix a at X=1, six suffix observations
 parity(nextInput,next);
});
test('unordered prefix uses full replay, but append and suffix replacement preserve prefix endpoints',()=>{
 const a=columns(rows(3000).reverse().map((p,i)=>({...p,x:i%2===0?i+1:i-1})));
 const b=columns([{x:0,y:3},{x:1,y:null}]),old=plan([series('a',a)],new Map());
 let next;const input=[series('a',a),series('b',b)];
 assert.equal(calls(()=>{next=plan(input,old.stacks);}),Array.from(a).filter(p=>p.y!==null).length+1);
 assert.equal(next.bars.get('a').endpoints,old.bars.get('a').endpoints);parity(input,next);
 const appended=plan([...input,series('c',columns([{x:0,y:-4}]))],next.stacks);
 assert.equal(appended.bars.get('a').endpoints,next.bars.get('a').endpoints);assert.equal(appended.bars.get('b').endpoints,next.bars.get('b').endpoints);
 parity([...input,series('c',columns([{x:0,y:-4}]))],appended);
});
test('suffix removal, insertion and reorder preserve only the valid prefix; errors never replace committed buffers',()=>{
 const a=series('a',columns(rows(500))),b=series('b',columns(rows(500,1))),c=series('c',columns(rows(500,2)));
 const input=[a,b,c],r=recorder(),chart=createChartEngine(spec(input),r),saved=r.scene;
 const next=spec([a,c,b]);chart.update(next);assert.equal(r.scene.marks[0],saved.marks[0]);assert.notEqual(r.scene.marks[1],saved.marks[2]);equivalent(chart,next);
 const prior=r.scene;
 const bad=series('bad',columns([{x:0,y:1},{x:-0,y:null}]));
 assert.throws(()=>chart.update(spec([a,bad,c])),/Duplicate X/);assert.equal(r.scene,prior);
 assert.throws(()=>chart.update(spec([a,{...b,style:{barWidth:8}},c])),/same width/);assert.equal(r.scene,prior);
 r.fail=true;assert.throws(()=>chart.update(spec([a,b,c])),/device/);assert.equal(r.scene,prior);
 r.fail=false;assert.equal(calls(()=>chart.update(next)),0);assert.equal(r.scene.marks[0],prior.marks[0]);
 chart.update(spec([a]));assert.equal(r.scene.marks[0],prior.marks[0]);equivalent(chart,spec([a]));chart.destroy();
});
test('selective reconstruction preserves overflow and the original per-series error order',()=>{
 const a=columns(Array.from({length:4096},(_,x)=>({x,y:x===1?Number.MAX_VALUE:1})));
 const old=plan([series('a',a)],new Map()),bad=series('bad',columns([{x:1,y:Number.MAX_VALUE}]));
 const duplicate=series('duplicate',columns([{x:2,y:1},{x:2,y:null}]),{stack:'other'});
 assert.throws(()=>plan([series('a',a),bad,duplicate],old.stacks),/overflow/);
 assert.throws(()=>plan([series('a',a),duplicate,bad],old.stacks),/Duplicate X in composed bar series duplicate/);
 assert.equal(plan([series('a',a)],old.stacks).bars.get('a').endpoints,old.bars.get('a').endpoints);
});
test('seeded ordered/unordered prefix changes match fresh exact endpoint buffers and extents',()=>{
 let state=0x5ca146;const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
 for(let trial=0;trial<50;trial++){
  const n=512,make=(n,order)=>columns(Array.from({length:n},(_,i)=>({x:order===-1?n-i-1:order===0?(i%2===0&&i+1<n?i+1:i%2?i-1:i):i,y:rand()<.22?null:rand()<.2?-0:(rand()<.5?-1:1)*2**(-1074+Math.floor(rand()*2070))})));
  const input=[series('a',make(n,trial%3-1)),series('b',make(n,1)),series('c',make(3,1)),series('d',make(5,-1))];
  const old=plan(input,new Map());
  for(const changed of [[...input.slice(0,2),series('c',make(3,1)),input[3]],input.slice(0,2),[input[0],series('b',make(n,1)),...input.slice(2)]]){
   const next=plan(changed,old.stacks);assert.equal(next.bars.get('a').endpoints,old.bars.get('a').endpoints);parity(changed,next);
  }
 }
});


test('stack prefix restoration preserves independently rounded signed endpoints across all replay strategies',()=>{
 // These selected integer sequences make the compensation observable:
 // 2^53 + 1 rounds to 2^53, but a further unit restores the lost bit.
 // Inserting zero must preserve the positive correction; negative
 // contributions use a separate lane. Scale each category by an exact
 // power of two, including a subnormal quantum and large finite sums.
 const n=2050,M=1n<<53n,scales=[Number.MIN_VALUE,2**-1000,2**-500,1,2**500,2**969];
 const unit=x=>scales[(x%scales.length+scales.length)%scales.length];
 function coefficient(member,x){
  if((member===0&&x%19===3)||(member===1&&x%23===5)||
     (member===2&&x%31===7)||(member===3&&x%37===9)||
     (member===6&&x%41===11))return null;
  const sign=x%2===0?1n:-1n;
  return [sign*M,sign,-sign*M,-sign,0n,1n,-1n,0n,1n,-1n][member];
 }
 function memberRows(member,keys){
  return keys.map(x=>{
   const amount=coefficient(member,x);
   return {amount,point:{x:x===0&&member%2===0?-0:x,
    y:amount===null?null:amount===0n&&member===4?-0:Number(amount)*unit(x)}};
  });
 }
 function input(rows){
  return rows.map((entries,i)=>series('s'+i,columns(entries.map(e=>e.point))));
 }
 function oracle(rows){
  const lanes=new Map(),endpoints=new Map();let min=Infinity,max=-Infinity;
  for(const [member,entries] of rows.entries()){
   const values=[];
   for(const {amount,point} of entries){
    if(amount===null)continue;
    const x=point.x;
    let sums=lanes.get(x);
    if(!sums){sums=[0n,0n];lanes.set(x,sums);}
    const lane=amount<0n?1:0;
    const before=Number(sums[lane])*unit(x);
    sums[lane]+=amount;
    const after=Number(sums[lane])*unit(x);
    values.push(before,after);
    min=Math.min(min,before,after);max=Math.max(max,before,after);
   }
   endpoints.set('s'+member,Float64Array.from(values));
  }
  return {endpoints,extent:[min,max]};
 }
 function verify(plan,wanted){
  for(const [id,endpoints] of wanted.endpoints){
   const bar=plan.bars.get(id);assert.equal(bar.kind,'stacked-columns');
   assert.deepEqual(bar.endpoints,endpoints,id);
  }
  assert.deepEqual(plan.yValues,new Map([['primary',wanted.extent]]));
 }
 const all=Array.from({length:n},(_,i)=>i);
 const selected=[-1,0,15,16,31,32,1023,1024,1025,2047,2048,2049,n+1];
 let scenarios=0,compensationWitnesses=0;
 for(const mode of ['aligned','selective','ordered-full','unordered-full']){
  const prefix=Array.from({length:5},(_,i)=>{
   const keys=all.slice();
   if(mode==='unordered-full'&&i===1){
    for(let j=0;j+1<keys.length;j+=2)[keys[j],keys[j+1]]=[keys[j+1],keys[j]];
   }else if(mode!=='aligned'&&i%2)keys.reverse();
   return memberRows(i,keys);
  });
  const sparse=mode==='selective'||mode==='unordered-full';
  const suffix=Array.from({length:5},(_,i)=>memberRows(5+i,sparse?(i%2?selected.slice().reverse():selected):all));
  const rows=prefix.concat(suffix),wanted=oracle(rows),prefixInput=input(prefix);
  const old=plan(prefixInput,new Map()),oldWanted=oracle(prefix);
  verify(old,oldWanted);
  const saved=prefixInput.map(s=>({id:s.id,buffer:old.bars.get(s.id).endpoints,copy:old.bars.get(s.id).endpoints.slice()}));
  const nextInput=input(rows);
  // Preserve exactly the immutable sources of the already committed
  // prefix. The new suffix changes the plan's admission conditions.
  nextInput.splice(0,prefixInput.length,...prefixInput);
  const suffixCount=suffix.reduce((sum,entries)=>sum+entries.filter(e=>e.amount!==null).length,0);
  const selectedKeys=new Set(suffix.flatMap(entries=>entries.filter(e=>e.amount!==null).map(e=>e.point.x)));
  const restoreCount=prefix.reduce((sum,entries)=>sum+entries.filter(e=>e.amount!==null&&
   (mode!=='selective'||selectedKeys.has(e.point.x))).length,0);
  let next;
  assert.equal(calls(()=>{next=plan(nextInput,old.stacks);}),restoreCount+suffixCount,mode);
  verify(next,wanted);
  for(const {id,buffer,copy} of saved){
   assert.equal(next.bars.get(id).endpoints,buffer);
   assert.deepEqual(buffer,copy,'committed prefix must not be modified');
   assert.equal(next.bars.get(id).lineage,old.bars.get(id).lineage);
  }
  // At X=0 both signs have a lost unit in the unchanged prefix.
  // The new positive and negative suffix restore their respective bits.
  for(const [member,expected] of [[5,[Number(M)*unit(0),Number(M+2n)*unit(0)]],
    [6,[-Number(M)*unit(0),-Number(M+2n)*unit(0)]]]){
   const entries=rows[member].filter(e=>e.amount!==null);
   const i=entries.findIndex(e=>e.point.x===0);assert.ok(i>=0);
   assert.deepEqual(Array.from(next.bars.get('s'+member).endpoints.subarray(2*i,2*i+2)),expected);
   compensationWitnesses++;
  }
  let repeated;
  assert.equal(calls(()=>{repeated=plan(nextInput,next.stacks);}),0,'unchanged composition needs no replay');
  verify(repeated,wanted);
  for(const s of nextInput)assert.equal(repeated.bars.get(s.id).endpoints,next.bars.get(s.id).endpoints);
  scenarios++;
 }
 assert.equal(scenarios,4);assert.equal(compensationWitnesses,8);
});

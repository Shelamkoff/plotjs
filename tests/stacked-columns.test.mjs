import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,buildScene,createChartEngine,createRegistry,createHitIndex} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {prepareBars} from '../dist/bar-layout.js';
import {StackTotals} from '../dist/stack-totals.js';
import {resolveStyle,resolveTheme} from '../dist/theme.js';

const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,10000]},yAxis:{domain:[-100,100]},barLayout:'stacked',hitTesting:true,series,...extra});
const recorder=()=>({scene:undefined,fail:false,render(scene){if(this.fail)throw Error('device');this.scene=scene;},destroy(){}});
function trace(name,fn){const original=globalThis[name],sizes=[];globalThis[name]=new Proxy(original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});try{return {value:fn(),sizes};}finally{globalThis[name]=original;}}
function reads(fn){const original=ColumnarData.prototype.xAt;let n=0;ColumnarData.prototype.xAt=function(i){n++;return original.call(this,i);};try{fn();return n;}finally{ColumnarData.prototype.xAt=original;}}
function plan(series){const registry=createRegistry(),theme=resolveTheme();return prepareBars(series.map((s,i)=>({series:s,definition:registry.get('bar'),style:resolveStyle(theme,i,s.style)})),'stacked',theme.barGap,()=> 'linear');}
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
// Independent reference to the pre-alpha.43 scalar Kahan algorithm.
// Never uses StackTotals or the new endpoint preparation.
function legacy(totals,x,value){
 let t=totals.get(x);
 if(!t){t={positive:0,negative:0,positiveError:0,negativeError:0};totals.set(x,t);}
 const negative=value<0,previous=negative?t.negative:t.positive;
 if(value===0)return [previous,previous];
 const adjusted=Math.abs(value)-(negative?t.negativeError:t.positiveError);
 const next=previous+adjusted;
 if(!Number.isFinite(next))throw new RangeError('overflow');
 const error=(next-previous)-adjusted;
 if(negative){t.negative=next;t.negativeError=error;return [previous===0?0:-previous,next===0?0:-next];}
 t.positive=next;t.positiveError=error;return [previous,next];
}
function verifyPlan(input,p){
 const axes=new Map(),extent=new Map();
 for(const s of input){
  const axis=s.yAxis??'primary';let stacks=axes.get(axis);if(!stacks)axes.set(axis,stacks=new Map());
  let totals=stacks.get(s.stack);if(!totals)stacks.set(s.stack,totals=new Map());
  const expected=[],triples=[];
  for(const row of s.data){
   if(row.y===null)continue;
   const [from,to]=legacy(totals,row.x,row.y);expected.push(from,to);triples.push(row.x,from,to);
   const b=extent.get(axis);
   if(b){b[0]=Math.min(b[0],from,to);b[1]=Math.max(b[1],from,to);}else extent.set(axis,[Math.min(from,to),Math.max(from,to)]);
  }
  const actual=p.bars.get(s.id);
  if(s.data instanceof ColumnarData){assert.equal(actual.kind,'stacked-columns');assert.deepEqual(actual.endpoints,Float64Array.from(expected));}
  else{assert.equal(actual.kind,'segments');assert.deepEqual(actual.segments,Float64Array.from(triples));}
 }
 assert.deepEqual(p.yValues,extent);
}
test('packed stack accumulator preserves exact scalar Kahan outputs across page growth and signed-zero keys',()=>{
 const totals=new StackTotals(),reference=new Map(),out=new Float64Array(4);
 let seed=0x9ca43;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let i=0;i<7000;i++){
  const x=i<3000?i:Math.floor(rand()*4000),value=i%11===0?-0:(i%2?-1:1)*2**(-1074+Math.floor(rand()*2070));
  const expected=legacy(reference,x,value);totals.append(x,value,out,1);
  assert.deepEqual([...out.subarray(1,3)],expected);
 }
 for(const [x,v] of [[-0,1],[0,2**53],[0,1],[-0,1],[0,-(2**53)],[-0,-1],[0,-1],[-0,-0],[999999,0]]){
  totals.append(x,v,out,1);assert.deepEqual([...out.subarray(1,3)],legacy(reference,x,v));
 }
 totals.clear();totals.append(0,Number.MIN_VALUE,out,1);assert.deepEqual([...out.subarray(1,3)],[0,Number.MIN_VALUE]);
 totals.append(7,Number.MAX_VALUE,out,1);assert.throws(()=>totals.append(7,Number.MAX_VALUE,out,1),/overflow/);
});
test('stack scratch allocates no pages for unseen zeros and bounded numeric pages for categories',()=>{
 const totals=new StackTotals(),out=new Float64Array(2);
 assert.deepEqual(trace('Float64Array',()=>{for(let i=0;i<10000;i++)totals.append(i,-0,out,0);}).sizes,[]);
 const {sizes}=trace('Float64Array',()=>{for(let i=0;i<2500;i++)totals.append(i,i%2?-1:1,out,0);});
 assert.ok(sizes.every(n=>n<=4096));assert.equal(sizes.filter(n=>n===4096).length,3);
 assert.deepEqual(trace('Float64Array',()=>{for(let i=0;i<2500;i++)totals.append(i,1,out,0);}).sizes,[]);
 totals.clear();assert.deepEqual(trace('Float64Array',()=>totals.append(1,1,out,0)).sizes,[64]);
});
test('immutable stacks retain only endpoint pairs and share uniqueness metadata with grouped bars',()=>{
 const rows=Array.from({length:3000},(_,i)=>({x:i,y:i%97===96?null:i%21-10,size:i})),data=columns(rows);
 const input=[series('a',data),series('b',data),series('c',data,{stack:'other'})];
 const {value:p,sizes}=trace('Float64Array',()=>plan(input)),count=rows.filter(p=>p.y!==null).length;
 assert.ok(!sizes.includes(count*3),JSON.stringify(sizes));
 assert.equal(sizes.filter(n=>n===count*2).length,3);verifyPlan(input,p);
 // Identical X identities now use ordinal accumulation without reading X.
 assert.equal(reads(()=>plan(input)),0);
 const chart=createChartEngine(spec(input),recorder()),expected=buildScene(rowSpec(spec(input)));assert.deepEqual(chart.getScene(),expected);chart.destroy();
});
test('stacked native run spans avoid pick mappings for immutable non-ring columns',()=>{
 const rows=Array.from({length:3000},(_,i)=>({x:i,y:i%97===96?null:i%21-10,size:i})),data=columns(rows),registry=createRegistry();
 for(const orientation of ['vertical','horizontal']){
  const cfg=spec([series('a',data),series('b',data)],{orientation});
  const {value:b,sizes}=trace('Uint32Array',()=>buildCachedScene(cfg,registry));
  assert.equal(sizes.length,0);assert.equal(b.geometry.size,2);assert.ok([...b.geometry.values()].every(e=>e.streamSource===undefined));
  assert.deepEqual(b.scene,buildScene(rowSpec(cfg)));
  const resized=trace('Uint32Array',()=>buildCachedScene({...cfg,width:900},registry,b));
  assert.equal(resized.sizes.length,0);assert.deepEqual(resized.value.scene,buildScene(rowSpec({...cfg,width:900})));
  assert.notEqual(resized.value.scene.marks[0],b.scene.marks[0]);
 }
 const fragmented=columns(Array.from({length:34000},(_,i)=>({x:i,y:i%2?null:1})));
 const cfg=spec([series('a',fragmented)],{xAxis:{domain:[0,34000]}});
 const b=trace('Uint32Array',()=>buildCachedScene(cfg,registry));assert.ok(!b.sizes.some(n=>n===17000));assert.ok(b.sizes.some(n=>n===Math.ceil(fragmented.length/32)));
 assert.deepEqual(b.value.scene,buildScene(rowSpec(cfg)));
});
test('stacked columns preserve validation precedence, empty slots, independent lanes and named axes',()=>{
 const duplicate=columns([{x:-0,y:null},{x:0,y:1}]);
 for(const id of ['a','b'])assert.throws(()=>plan([series(id,duplicate)]),new RegExp('Duplicate X in composed bar series '+id));
 const huge=columns([{x:1,y:Number.MAX_VALUE}]);
 assert.throws(()=>plan([series('a',huge),series('b',huge),series('later',duplicate)]),/overflow/);
 const empty=columns([{x:1,y:null}]);
 const input=[series('a',columns([{x:2,y:-0},{x:1,y:-3}])),series('empty',empty,{stack:'e',style:{barWidth:8}}),series('b',[{x:1,y:-4},{x:2,y:3}]),series('c',columns([{x:1,y:2},{x:2,y:0}]),{yAxis:'secondary'}),series('d',columns([{x:2,y:-5}]),{yAxis:'secondary'})];
 verifyPlan(input,plan(input));
 for(const orientation of ['vertical','horizontal']){
  const cfg=spec(input,{orientation,yAxes:[{id:'secondary',domain:[-20,20]}]});
  assert.deepEqual(buildScene(cfg),buildScene(rowSpec(cfg)));
  const chart=createChartEngine(cfg,recorder());assert.deepEqual(chart.getScene(),buildScene(rowSpec(cfg)));chart.destroy();
 }
});
test('seeded mixed sparse, reordered and extreme stack inputs match independent endpoint reference',()=>{
 let seed=0xa843;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 for(let trial=0;trial<120;trial++){
  const input=Array.from({length:6},(_,i)=>{
   const rows=Array.from({length:40},(_,j)=>({x:(j*17)%43,y:rand()<.25?null:rand()<.15?-0:(rand()<.5?-1:1)*2**(-1074+Math.floor(rand()*2070))}));
   if(i%2)rows.reverse();
   return series(String(i),i%3===0?rows:columns(rows),{stack:i%2?'named':undefined,...(i%4===0?{yAxis:'secondary'}:{})});
  });
  verifyPlan(input,plan(input));
 }
});
test('stack rebuilds remain transactional across FIFO sources, visibility, reordering and invalid candidates',()=>{
 const ring=new RingBuffer(300);ring.appendMany(Array.from({length:300},(_,i)=>({x:i,y:i%11-5})));
 const b=series('b',columns(Array.from({length:300},(_,i)=>({x:i,y:i%7-3})))),make=()=>spec([series('a',ring.snapshot()),b]);
 const r=recorder(),chart=createChartEngine(make(),r),saved=chart.getScene(),q=[300,200,100],hit=chart.hitTest(...q);
 ring.append({x:100,y:null});assert.throws(()=>chart.update(make()),/Duplicate X/);assert.deepEqual(chart.getScene(),saved);assert.deepEqual(chart.hitTest(...q),hit);
 ring.clear();ring.appendMany(Array.from({length:300},(_,i)=>({x:i+100,y:i%11-5})));
 const next=make();r.fail=true;assert.throws(()=>chart.update(next),/device/);assert.deepEqual(chart.getScene(),saved);
 r.fail=false;chart.update(next);
 for(const cfg of [next,{...next,series:[...next.series].reverse()},{...next,hiddenIds:['b']},{...next,orientation:'horizontal'}]){
  chart.update(cfg);const expected=buildScene(rowSpec(cfg));assert.deepEqual(chart.getScene(),expected);assert.deepEqual(chart.hitTest(...q),createHitIndex(expected).hitTest(...q));
 }
 chart.destroy();
});

test('compensated positive and negative lanes preserve exact binary64 witnesses across scratch pages and reset',()=>{
 const H=2**53,keys=[0,15,16,1023,1024,1025];
 for(const aligned of [false,true]){
  const totals=new StackTotals(aligned),out=Float64Array.of(17,19,23,29);
  function append(key,value,expected){
   totals.append(aligned?undefined:key,value,out,1,aligned?key:undefined);
   assert.deepEqual(out,Float64Array.of(17,...expected,29),JSON.stringify({aligned,key,value}));
  }
  // Fill generic keys in sequential order, so selected categories
  // exercise both initial growth and the 1024-row page boundary.
  for(let key=0;key<=1025;key++){
   const value=keys.includes(key)?H:1;
   append(key,value,[0,value]);
  }
  for(const key of keys){
   // H+1 is the round-to-even tie; the second 1 must recover it.
   // A negative lane and a signed zero cannot consume its correction.
   append(key,1,[H,H]);
   append(key,-H,[0,-H]);
   append(key,-1,[-H,-H]);
   append(key,-0,[H,H]);
   append(key,1,[H,H+2]);
   append(key,-1,[-H,-(H+2)]);
  }
  for(const key of keys)append(key,0,[H+2,H+2]);
  const overflowKey=1026;
  append(overflowKey,Number.MAX_VALUE,[0,Number.MAX_VALUE]);
  const saved=out.slice();
  assert.throws(()=>totals.append(aligned?undefined:overflowKey,Number.MAX_VALUE,out,1,aligned?overflowKey:undefined),
   {name:'RangeError',message:'Stack total must be finite (overflow)'});
  assert.deepEqual(out,saved,'overflow must not publish a partial endpoint pair');
  append(overflowKey,0,[Number.MAX_VALUE,Number.MAX_VALUE]);
  totals.clear();
  for(const key of keys){
   append(key,-Number.MIN_VALUE,[0,-Number.MIN_VALUE]);
   append(key,-0,[0,0]);
   append(key,Number.MIN_VALUE,[0,Number.MIN_VALUE]);
  }
 }
});

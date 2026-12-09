import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,appendSeriesData,replaceSeriesData} from '../dist/index.js';

// Observe input-array access without throwing from the probe. An
// unexpected read must not itself become the exception the test accepts.
function watched(rows){
 const reads=[];
 const source=new Proxy(rows,{get(target,key,receiver){
  if(typeof key==='string'&&/^\d+$/.test(key))reads.push(Number(key));
  return Reflect.get(target,key,receiver);
 }});
 return {source,reads};
}
const other=Object.freeze({id:'b',kind:'scatter',data:Object.freeze([Object.freeze({x:4,y:4})])});
function fixture(data){
 const series=Object.freeze({id:'a',kind:'line',data,style:Object.freeze({stroke:'red'})});
 const spec=Object.freeze({width:192,height:192,insets:Object.freeze({top:32,right:32,bottom:32,left:32}),
  xAxis:Object.freeze({domain:Object.freeze([0,8]),viewport:Object.freeze([0,8])}),
  yAxis:Object.freeze({domain:Object.freeze([0,8]),viewport:Object.freeze([0,8])}),hitTesting:true,series:Object.freeze([series,other])});
 return spec;
}
// Check the public result or thrown error outside instrumentation; do
// not confuse the allocation probe with an application-level failure.
function observe(action){
 const A=globalThis.Array,F=globalThis.Float64Array,allocations=[];
 for(const [name,native] of [['Array',A],['Float64Array',F]]){
  const proxy=new Proxy(native,{construct(target,args,newTarget){
   allocations.push(name);return Reflect.construct(target,args,newTarget===proxy?target:newTarget);
  }});
  globalThis[name]=proxy;
 }
 try{return {value:action(),allocations};}
 catch(error){return {error,allocations};}
 finally{globalThis.Array=A;globalThis.Float64Array=F;}
}
function reject(action,name,message,reads,checkAllocation=false){
 const result=checkAllocation?observe(action):(()=>{try{return {value:action()};}catch(error){return {error};}})();
 assert.ok(result.error instanceof Error,'expected a rejected operation');
 assert.equal(result.error.name,name);assert.equal(result.error.message,message);
 assert.deepEqual(reads.flat(),[],'invalid configuration must not consume source rows');
 if(checkAllocation)assert.deepEqual(result.allocations,[],'capacity overflow must reject before explicit array construction');
}
function immutable(rows,storage){
 if(storage==='columns')return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
 const ring=new RingBuffer(rows.length,{snapshotStorage:storage});ring.append({x:99,y:null});ring.appendMany(rows);
 const data=ring.snapshot();assert.deepEqual([...data],rows);return data;
}

test('invalid update targets, storage and bounds reject before consuming source rows',()=>{
 const old=watched(Object.freeze([{x:1,y:2},{x:2,y:null}].map(Object.freeze))),incoming=watched(Object.freeze([Object.freeze({x:3,y:4})]));
 const spec=fixture(old.source),savedSeries=spec.series;
 const duplicate={...spec,series:Object.freeze([...savedSeries,savedSeries[0]])},badStorage=fixture(null),badCollection={...spec,series:null};
 const reads=[old.reads,incoming.reads];let checked=0;
 for(const update of [replaceSeriesData,appendSeriesData]){
  for(const [target,id,data,name,message] of [
   [spec,'',incoming.source,'TypeError','Expected a nonempty string'],
   [spec,' ',incoming.source,'TypeError','Expected a nonempty string'],
   [spec,1,incoming.source,'TypeError','Expected a nonempty string'],
   [spec,'unknown',incoming.source,'RangeError','Unknown series: unknown'],
   [duplicate,'a',incoming.source,'TypeError','Duplicate series ID: a'],
   [badCollection,'a',incoming.source,'TypeError','Expected series array'],
   [badStorage,'a',incoming.source,'TypeError','Expected point array'],
   ...[null,{},'points',new Float64Array(2)].map(data=>[spec,'a',data,'TypeError','Expected point array'])
  ]){
   reject(()=>update(target,id,data),name,message,reads);checked++;
   assert.equal(spec.series,savedSeries);assert.equal(spec.series[0].data,old.source);assert.equal(spec.series[1],other);
  }
 }
 for(const maxPoints of [-1,1.5,NaN,Infinity,-Infinity,2**32,null,'3',true]){
  reject(()=>appendSeriesData(spec,'a',incoming.source,{maxPoints}),'RangeError','Invalid maxPoints',reads);checked++;
 }
 // A huge sparse input permits an exact capacity check without reserving
 // billions of row records or triggering an OOM as an expected failure.
 const huge=watched(new Array(0xffffffff)),largeSpec=fixture(huge.source);
 reject(()=>appendSeriesData(largeSpec,'a',incoming.source),'RangeError','Series length exceeds array capacity',[huge.reads,incoming.reads],true);checked++;
 const next=appendSeriesData(largeSpec,'a',incoming.source,{maxPoints:1});
 assert.deepEqual(next.series[0].data,[{x:3,y:4}]);assert.deepEqual(huge.reads,[]);assert.deepEqual(incoming.reads,[0]);
 assert.equal(checked,32);
});

test('row operations freeze only owned arrays and mixed operations propagate retained accessor failures without publishing a change',()=>{
 const rows=[{x:1,y:2,size:-0},{x:2,y:null},{x:3,y:4}],tail=[{x:4,y:5}],cfg=fixture(rows);
 for(const [next,wanted] of [[replaceSeriesData(cfg,'a',tail),tail],[appendSeriesData(cfg,'a',tail,{maxPoints:3}),rows.slice(1).concat(tail)]]){
  assert.ok(Object.isFrozen(next.series));assert.ok(Object.isFrozen(next.series[0].data));
  assert.notEqual(next.series,cfg.series);assert.notEqual(next.series[0],cfg.series[0]);
  assert.equal(next.series[1],other);assert.equal(next.xAxis,cfg.xAxis);assert.equal(next.series[0].style,cfg.series[0].style);
  assert.equal(next.series[0].data.length,wanted.length);
  for(const [i,p] of wanted.entries())assert.equal(next.series[0].data[i],p,'records remain caller-owned');
 }
 assert.ok(!Object.isFrozen(rows)&&!Object.isFrozen(tail));assert.ok(rows.every(p=>!Object.isFrozen(p)));assert.ok(!Object.isFrozen(tail[0]));
 assert.equal(appendSeriesData(cfg,'a',[],{maxPoints:0xffffffff}),cfg);
 let checked=0;
 for(const storage of ['columns','contiguous','segmented']){
  const owned=immutable(rows,storage);
  const replacement=replaceSeriesData(cfg,'a',owned);assert.equal(replacement.series[0].data,owned);assert.ok(Object.isFrozen(replacement.series));
  for(const columnFirst of [false,true])for(const field of ['x','y','size']){
   const error=new Error('retained '+field+' read failed'),calls=[],values={x:4,y:5,size:-0};let fail=true;
   const accessor=Object.defineProperties({},Object.fromEntries(['x','y','size'].map(key=>[key,{get(){calls.push(key);if(key===field&&fail)throw error;return values[key];}}])));
   const plain=[{x:0,y:1},accessor],spec=fixture(columnFirst?owned:plain),incoming=columnFirst?plain:owned;
   const previous=spec.series,prior=Array.from(owned),operation=()=>appendSeriesData(spec,'a',incoming);
   assert.throws(operation,e=>e===error);
   assert.deepEqual(calls,['x','y','size'].slice(0,['x','y','size'].indexOf(field)+1));
   assert.equal(spec.series,previous);assert.equal(spec.series[0].data,columnFirst?owned:plain);assert.equal(spec.series[1],other);
   assert.equal(plain[1],accessor);assert.deepEqual([...owned],prior);
   fail=false;calls.length=0;const next=operation(),expectedRows=columnFirst?rows.concat([{x:0,y:1},values]):[{x:0,y:1},values].concat(rows);
   assert.deepEqual([...next.series[0].data],expectedRows);assert.deepEqual(calls,['x','y','size']);
   assert.ok(Object.isFrozen(next.series));assert.equal(next.series[1],other);
   values.y=99;assert.deepEqual([...next.series[0].data],expectedRows.map(p=>p===values?{x:4,y:5,size:-0}:p));
   assert.deepEqual([...owned],prior);checked++;
  }
 }
 assert.equal(checked,18);
});

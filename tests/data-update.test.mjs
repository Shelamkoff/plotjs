import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendSeriesData,replaceSeriesData,createChartEngine,buildScene,ColumnarData} from '../dist/index.js';
const points=[{x:0,y:1},{x:1,y:null},{x:2,y:3}];
const base={width:400,height:300,hitTesting:true,series:[{id:'a',kind:'line',data:points},{id:'b',kind:'scatter',data:[{x:2,y:7}]}]};
const noop={render(){},destroy(){}};
test('replace only target data without changing caller arrays or unrelated series',()=>{
 const before=structuredClone(base),input=[{x:7,y:8}],expected=structuredClone(input);const next=replaceSeriesData(base,'a',input);
 assert.notEqual(next,base);assert.notEqual(next.series,base.series);assert.notEqual(next.series[0],base.series[0]);
 assert.equal(next.series[1],base.series[1]);assert.deepEqual(next.series[0].data,expected);assert.notEqual(next.series[0].data,input);
 assert.equal(next.series[0].data[0],input[0]);input.push({x:8,y:9});assert.equal(next.series[0].data.length,1);
 assert.deepEqual(base,before);assert.deepEqual(next.series[0].data,expected);assert.ok(Object.isFrozen(next.series[0].data));assert.equal(buildScene(next).hitTargets[0].source.point.x,7);
});
test('append preserves order, null gaps and existing point objects, without modifying inputs',()=>{
 const before=structuredClone(base),appended=[{x:3,y:null},{x:2,y:5},{x:4,y:9}],added=structuredClone(appended);
 const expected=[...before.series[0].data,...added],next=appendSeriesData(base,'a',appended);
 assert.deepEqual(next.series[0].data,expected);assert.equal(next.series[0].data[1],points[1]);assert.equal(next.series[1],base.series[1]);
 assert.deepEqual(base,before);assert.deepEqual(appended,added);
 appended.pop();assert.deepEqual(next.series[0].data,expected);assert.deepEqual(base,before);
 assert.equal(appendSeriesData(base,'a',[]),base);
});
test('rolling append keeps newest points by input order, including empty and zero limits',()=>{
 const added=[{x:3,y:7},{x:4,y:8}];
 assert.deepEqual(appendSeriesData(base,'a',added,{maxPoints:4}).series[0].data,[...points.slice(1),...added]);
 assert.deepEqual(appendSeriesData(base,'a',added,{maxPoints:1}).series[0].data,[added[1]]);
 assert.deepEqual(appendSeriesData(base,'a',[],{maxPoints:2}).series[0].data,points.slice(1));
 assert.deepEqual(appendSeriesData(base,'a',added,{maxPoints:0}).series[0].data,[]);
 assert.equal(appendSeriesData(base,'a',[],{maxPoints:3}),base);
});
test('bounded append reads only retained old and incoming suffixes',()=>{
 const reads=[];
 const guarded=(label,last)=>{
  const raw=new Array(1_000_000);raw[raw.length-1]=last;
  return new Proxy(raw,{get(target,key,receiver){
   if(typeof key==='string'&&/^[0-9]+$/.test(key)){
    reads.push([label,Number(key)]);
    assert.equal(Number(key),target.length-1,'discarded '+label+' prefix read');
   }
   return Reflect.get(target,key,receiver);
  }});
 };
 const old=guarded('old',{x:2,y:3});
 const config={...base,series:[{...base.series[0],data:old},base.series[1]]};
 const added=[{x:3,y:4}];assert.deepEqual(appendSeriesData(config,'a',added,{maxPoints:2}).series[0].data,[{x:2,y:3},{x:3,y:4}]);
 assert.deepEqual(reads,[['old',999999]]);
 reads.length=0;
 const large=guarded('incoming',added[0]);
 assert.deepEqual(appendSeriesData(config,'a',large,{maxPoints:1}).series[0].data,[{x:3,y:4}]);
 assert.deepEqual(reads,[['incoming',999999]]);
});
test('invalid update targets, arrays and rolling bounds fail before any change',()=>{
 const oldSeries=base.series,oldData=base.series[0].data;
 const pointError={name:'TypeError',message:'Expected point array'};
 for(const value of [null,{},'points',new Float64Array(2)]){
  assert.throws(()=>replaceSeriesData(base,'a',value),pointError);
  assert.throws(()=>appendSeriesData(base,'a',value),pointError);
 }
 for(const maxPoints of [-1,1.5,NaN,Infinity,2**32,null,'3'])
  assert.throws(()=>appendSeriesData(base,'a',[],{maxPoints}),{name:'RangeError',message:'Invalid maxPoints'});
 for(const [id,error] of [['',{name:'TypeError',message:'Expected a nonempty string'}],
  ['unknown',{name:'RangeError',message:'Unknown series: unknown'}],[1,{name:'TypeError',message:'Expected a nonempty string'}]]){
  assert.throws(()=>replaceSeriesData(base,id,[]),error);
  assert.throws(()=>appendSeriesData(base,id,[]),error);
 }
 assert.equal(base.series,oldSeries);assert.equal(base.series[0].data,oldData);
 const duplicate={...base,series:[...base.series,base.series[0]]};assert.throws(()=>replaceSeriesData(duplicate,'a',[]),/Duplicate/);
});
test('updated data follows normal validation and committed frame/index semantics',()=>{
 const c=createChartEngine(base,noop),frame=c.getFrame();const oldHit=c.getScene().hitTargets[0];
 assert.equal(c.hitTest(oldHit.geometry.x,oldHit.geometry.y,0).source.point.y,1);
 const bad=appendSeriesData(base,'a',[{x:3,y:Infinity}]);assert.throws(()=>c.update(bad),/Invalid point/);assert.equal(c.getFrame(),frame);
 const next=appendSeriesData(base,'a',[{x:3,y:4}],{maxPoints:2});c.update(next);assert.notEqual(c.getFrame(),frame);
 const targets=c.getScene().hitTargets.filter(h=>h.source.seriesId==='a');assert.deepEqual(targets.map(t=>[t.source.pointIndex,t.source.point.x,t.source.point.y]),[[0,2,3],[1,3,4]]);c.destroy();
});

test('seeded rolling append agrees with independent concatenation oracle',()=>{
 let state=0x932fab21;
 const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
 for(let trial=0;trial<1000;trial++){
  const old=Array.from({length:rand()%80},(_,i)=>({x:i,y:rand()%3?rand()%2000:null}));
  const incoming=Array.from({length:rand()%80},(_,i)=>({x:i+old.length,y:rand()%3?rand()%2000:null}));
  const limit=rand()%170,combined=old.concat(incoming),expected=combined.slice(Math.max(0,combined.length-limit));
  const input={...base,series:[{...base.series[0],data:old},base.series[1]]};
  assert.deepEqual(appendSeriesData(input,'a',incoming,{maxPoints:limit}).series[0].data,expected);
 }
});

test('malformed series collection and unbounded array overflow fail without allocation',()=>{
 assert.throws(()=>appendSeriesData({...base,series:null},'a',[]),/Expected series array/);
 assert.throws(()=>replaceSeriesData({...base,series:[{...base.series[0],data:null}]},'a',[]),/Expected point array/);
 const huge=new Array(0xffffffff),config={...base,series:[{...base.series[0],data:huge}]};
 assert.throws(()=>appendSeriesData(config,'a',[{x:1,y:2}]),/array capacity/);
 assert.deepEqual(appendSeriesData(config,'a',[{x:1,y:2}],{maxPoints:1}).series[0].data,[{x:1,y:2}]);
});

test('mixed column append reads each retained accessor property once and copies exactly that observation',()=>{
 const column=new ColumnarData({x:Float64Array.of(0),y:Float64Array.of(1)});
 for(const direction of ['row-first','column-first'])for(const [y,size] of [[2,3],[null,undefined],[-0,-0]]){
  const calls={x:0,y:0,size:0};
  const row=Object.defineProperties({},{
   x:{get(){if(++calls.x>1)throw Error('X read twice');return 5;}},
   y:{get(){if(++calls.y>1)throw Error('Y read twice');return y;}},
   size:{get(){if(++calls.size>1)throw Error('size read twice');return size;}}
  });
  const input={...base,series:[{...base.series[0],data:direction==='row-first'?[row]:column},base.series[1]]};
  const next=appendSeriesData(input,'a',direction==='row-first'?column:[row]);
  assert.ok(next.series[0].data instanceof ColumnarData);
  assert.deepEqual(next.series[0].data.at(direction==='row-first'?0:1),size===undefined?{x:5,y}:{x:5,y,size});
  assert.deepEqual(calls,{x:1,y:1,size:1});assert.equal(next.series[1],base.series[1]);
 }
});
test('mixed column append rejects malformed retained observations without reading discarded accessors',()=>{
 const column=new ColumnarData({x:Float64Array.of(0),y:Float64Array.of(1)}),input={...base,series:[{...base.series[0],data:column},base.series[1]]};
 for(const row of [undefined,null,1,Object.assign(()=>{},{x:1,y:2}),{x:1,y:undefined},{x:1,y:NaN},{x:1,y:2,size:Infinity}]){
  assert.throws(()=>appendSeriesData(input,'a',[row]),/Invalid retained row/);
  assert.equal(input.series[0].data,column);
 }
 const discarded={get x(){throw Error('discarded row read');}};
 const next=appendSeriesData(input,'a',[discarded,{x:5,y:null}],{maxPoints:1});
 assert.deepEqual(next.series[0].data.at(0),{x:5,y:null});
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendSeriesData,ColumnarData,RingBuffer} from '../dist/index.js';

const oldRows=[{x:-0,y:-0,size:-0},{x:1,y:null},{x:2,y:5,size:3},{x:2,y:-1},{x:4,y:0,size:0},{x:5,y:7}];
const incomingRows=[{x:6,y:8},{x:7,y:null,size:4},{x:7,y:-0},{x:9,y:2,size:-0},{x:10,y:3,size:5}];
const modes=['rows','columns','contiguous','segmented'];
function source(rows,mode,label,reads){
 if(mode==='rows')return rows.map((row,i)=>Object.defineProperties({},Object.fromEntries(['x','y','size'].map(key=>[key,{enumerable:true,get(){reads.push([label,i,key]);return row[key];}}]))));
 if(mode==='columns')return new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
 const ring=new RingBuffer(rows.length,{snapshotStorage:mode});
 ring.append({x:99,y:99,size:99});ring.appendMany(rows);return ring.snapshot();
}
const other={id:'other',kind:'line',data:[{x:0,y:1}]};
function config(data){return {width:400,height:300,series:[{id:'a',kind:'line',data},other]};}

test('bounded appends preserve the ownership and retained rows of every input storage pairing',()=>{
 let checked=0,shared=0;
 for(const a of modes)for(const b of modes){
  for(const maxPoints of [0,1,4,5,6,9,11,12,undefined]){
   const reads=[],before=structuredClone(oldRows),added=structuredClone(incomingRows);
   const old=source(before,a,'old',reads),incoming=source(added,b,'incoming',reads),cfg=config(old),originalSeries=cfg.series;
   const combined=oldRows.concat(incomingRows),length=Math.min(combined.length,maxPoints??combined.length),first=combined.length-length;
   const expected=combined.slice(first),expectedReads=[];
   for(let i=first;i<combined.length;i++){
    const fromOld=i<oldRows.length,mode=fromOld?a:b;
    if(mode==='rows')for(const key of ['x','y','size'])expectedReads.push([fromOld?'old':'incoming',fromOld?i:i-oldRows.length,key]);
   }
   const actual=appendSeriesData(cfg,'a',incoming,maxPoints===undefined?{}:{maxPoints}),result=actual.series[0].data;
   assert.equal(result.length,length);
   assert.equal(cfg.series,originalSeries);assert.equal(cfg.series[0].data,old);assert.equal(cfg.series[1],other);assert.equal(actual.series[1],other);
   assert.deepEqual(before,oldRows);assert.deepEqual(added,incomingRows);
   if(a==='rows'&&b==='rows'){
    // Ordinary row arrays have a different documented ownership
    // contract: no scalar reads during append, retained records shared,
    // a new frozen array independent of later array edits.
    assert.deepEqual(reads,[]);
    assert.ok(Array.isArray(result)&&Object.isFrozen(result));
    assert.notEqual(result,old);assert.notEqual(result,incoming);
    const retained=old.concat(incoming).slice(first);
    for(const [i,row] of retained.entries())assert.equal(result[i],row);
    const readRows=list=>list.map(({x,y,size})=>size===undefined?{x,y}:{x,y,size});
    assert.deepEqual(readRows(result),expected);
    old.length=0;incoming.length=0;
    assert.equal(result.length,length);
    before.forEach(row=>row.x=99);added.forEach(row=>row.y=99);
    assert.deepEqual(readRows(result),before.concat(added).slice(first));
    shared++;
   }else{
    assert.ok(result instanceof ColumnarData);
    assert.deepEqual(reads,expectedReads,'retained getter observations '+a+' '+b+' '+maxPoints);
    assert.deepEqual(Array.from(result),expected);
    if(a!=='rows')assert.deepEqual(Array.from(old),oldRows);
    if(b!=='rows')assert.deepEqual(Array.from(incoming),incomingRows);
    // The mixed path owns its copied values even when the caller's row getter changes later.
    before.forEach(row=>row.x=99);added.forEach(row=>row.y=99);
    assert.deepEqual(Array.from(result),expected);
    checked++;
   }
  }
 }
 assert.deepEqual([checked,shared,checked+shared],[135,9,144]);
});

test('malformed discarded old rows do not prevent mixed append, but a retained invalid row rejects without mutation',()=>{
 const incoming=new ColumnarData({x:Float64Array.of(3,4),y:Float64Array.of(5,6)});
 const malformed={x:1,y:Infinity},old=[{x:0,y:0},malformed,{x:2,y:null}],cfg=config(old),before=structuredClone(old);
 assert.throws(()=>appendSeriesData(cfg,'a',incoming,{maxPoints:4}),{name:'RangeError',message:/Invalid retained row/});
 assert.equal(cfg.series[0].data,old);assert.deepEqual(old,before);assert.equal(cfg.series[1],other);
 const next=appendSeriesData(cfg,'a',incoming,{maxPoints:3});
 assert.deepEqual(Array.from(next.series[0].data),[{x:2,y:null},{x:3,y:5},{x:4,y:6}]);
 assert.deepEqual(old,before);assert.deepEqual(Array.from(incoming),[{x:3,y:5},{x:4,y:6}]);
});

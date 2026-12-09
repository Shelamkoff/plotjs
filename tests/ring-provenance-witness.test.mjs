import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createChartEngine,createHitIndex} from '../dist/index.js';
import {snapshotPosition,positionOverlap,snapshotOverlap,isRingSnapshot} from '../dist/ring-buffer.js';

// Tickets identify logical writes independently of the values and the
// implementation's numerical interval. Identical values can represent
// entirely different writes, even in one ring, let alone another epoch.
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
function history(capacity,snapshotStorage,pattern){
 const ring=new RingBuffer(capacity,{snapshotStorage}),saved=[];
 let tickets=[],epoch={},writes=0,previous;
 function capture(changed){
  const data=ring.snapshot(),position=snapshotPosition(data);
  assert.ok(isRingSnapshot(data));assert.ok(Object.isFrozen(position));
  assert.deepEqual(Object.keys(position).sort(),['end','epoch','length']);
  assert.equal(position.end,writes);assert.equal(position.length,tickets.length);
  const prior=saved.find(item=>item.epoch===epoch);
  if(prior)assert.equal(position.epoch,prior.position.epoch);else for(const item of saved)assert.notEqual(position.epoch,item.position.epoch);
  const rows=tickets.map(ticket=>ticket.point);
  assert.deepEqual([...data],rows);
  if(previous){if(changed)assert.notEqual(data,previous.data);else assert.equal(data,previous.data);}
  assert.equal(ring.snapshot(),data);assert.equal(snapshotPosition(data),position);
  previous={data,position,tickets:tickets.slice(),epoch,writes};saved.push(previous);
 }
 function append(n,storage){
  const entries=Array.from({length:n},(_,i)=>({point:pattern(writes+i)}));
  const rows=entries.map(ticket=>ticket.point);
  if(storage==='single')ring.append(rows[0]);else ring.appendMany(storage==='columns'?columns(rows):rows);
  tickets=tickets.concat(entries).slice(-capacity);writes+=n;
 }
 function clear(){const changed=tickets.length!==0;ring.clear();if(changed){tickets=[];epoch={};writes=0;}capture(changed);}
 capture(true);clear();
 for(const [n,storage] of [[1,'single'],[0,'columns'],[Math.max(1,capacity-1),'rows'],[1,'single'],[0,'rows'],[capacity,'columns'],[capacity+3,'rows'],[1,'single'],[2,'columns']]){
  append(n,storage);capture(n>0);
 }
 const rejected=new Error('retained input getter failed');
 assert.throws(()=>ring.appendMany([{x:1,y:2},{get x(){throw rejected;},y:1}]),e=>e===rejected);capture(false);
 clear();clear();append(capacity,'columns');capture(true);append(1,'single');capture(true);
 // Retain every historical snapshot and its detached position through
 // subsequent overwrites/clear. All-pairs testing includes reverse order,
 // same publication, exact eviction, skipped updates and distinct epochs.
 clear();return saved;
}
function reference(a,b){
 if(a.epoch!==b.epoch||b.writes<=a.writes)return undefined;
 const membership=new Set(b.tickets),survivors=a.tickets.filter(ticket=>membership.has(ticket));
 if(!survivors.length)return undefined;
 const offset=a.tickets.indexOf(survivors[0]);
 assert.deepEqual(survivors,a.tickets.slice(offset));assert.deepEqual(survivors,b.tickets.slice(0,survivors.length));
 return {offset,count:survivors.length};
}
const patterns=[()=>({x:-0,y:null,size:-0}),i=>({x:i%7===0?-0:i%13,y:i%5===0?null:i%2===0?-0:i%19-9,...(i%3===0?{size:Number.MIN_VALUE}:i%3===1?{size:-0}:{})})];
test('detached and live overlap proofs agree with independent logical write identities across every saved publication',()=>{
 let pairs=0,overlaps=0,missing=0;
 for(const capacity of [1,2,7,17,1025,2051])for(const storage of ['contiguous','segmented'])for(const pattern of patterns){
  const saved=history(capacity,storage,pattern),foreign=history(capacity,storage,pattern);
  for(const a of saved){
   assert.deepEqual([...a.data],a.tickets.map(ticket=>ticket.point));
   assert.equal(snapshotPosition(a.data),a.position);assert.equal(a.position.end,a.writes);
   const copied=columns(a.tickets.map(ticket=>ticket.point));
   assert.equal(isRingSnapshot(copied),false);assert.equal(snapshotPosition(copied),undefined);
   for(const b of saved.concat(foreign)){
    const expected=reference(a,b);
    assert.deepEqual(snapshotOverlap(a.data,b.data),expected);
    assert.deepEqual(positionOverlap(a.position,b.data),expected);
    if(expected){overlaps++;assert.deepEqual([...a.data].slice(expected.offset),[...b.data].slice(0,expected.count));}else missing++;
    pairs++;
   }
   assert.equal(positionOverlap(a.position,copied),undefined);assert.equal(positionOverlap(undefined,a.data),undefined);
   assert.equal(snapshotOverlap(copied,a.data),undefined);assert.equal(snapshotOverlap(a.data,copied),undefined);
  }
 }
 assert.equal(pairs,24*17*34);assert.ok(overlaps>0&&missing>0);assert.equal(overlaps+missing,pairs);
});

// Literal fixed projection: no dependence on production scale, scene
// rebuild, overlap helper, or hit collector for expected results.
test('foreign, reverse, cleared and fully evicted snapshots cannot reuse obsolete geometry or original indices',()=>{
 const initial=[{x:1,y:2},{x:2,y:null},{x:3,y:4},{x:4,y:5}],tail=[{x:5,y:6},{x:6,y:1}],other=[{x:4,y:1},{x:3,y:6},{x:2,y:null},{x:1,y:4}];
 let checked=0;
 for(const storage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(4,{snapshotStorage:storage}),foreign=new RingBuffer(4,{snapshotStorage:storage});
  ring.appendMany(initial);const first=ring.snapshot();ring.appendMany(tail);const second=ring.snapshot(),secondRows=initial.concat(tail).slice(-4);
  foreign.appendMany(other);foreign.appendMany([{x:0,y:0}]);const foreignSnapshot=foreign.snapshot(),foreignRows=other.concat({x:0,y:0}).slice(-4);
  ring.clear();ring.appendMany(other);ring.appendMany([{x:7,y:2}]);const cleared=ring.snapshot(),clearedRows=other.concat({x:7,y:2}).slice(-4);
  ring.appendMany(initial);const evicted=ring.snapshot();
  const cfg=data=>({width:192,height:192,insets:{top:32,right:32,bottom:32,left:32},orientation,xAxis:{domain:[0,8],viewport:[0,8]},yAxis:{domain:[0,8],viewport:[0,8]},hitTesting:true,series:[{id:'a',kind:'scatter',data,style:{radius:2,fill:'red'}}]});
  let renders=0;const chart=createChartEngine(cfg(first),{render(){renders++;},destroy(){}}),saved=[];
  function center(p){return orientation==='horizontal'?[32+16*p.y,32+16*p.x]:[32+16*p.x,160-16*p.y];}
  const queries=[...initial,...tail,...other,{x:0,y:0},{x:7,y:2}].filter(p=>p.y!==null).map(center);
  function verify(scene,index,rows){
   const hits=rows.flatMap((point,pointIndex)=>{if(point.y===null)return [];const [x,y]=center(point);return [{source:{kind:'cartesian',seriesId:'a',pointIndex,point},geometry:{kind:'circle',x,y,radius:2}}];});
   assert.deepEqual(scene.plot,{x:32,y:32,width:128,height:128});
   assert.deepEqual(scene.marks.map(m=>[m.type,m.color,m.radius,m.coordinates]),[['dots','red',2,Float64Array.from(hits.flatMap(t=>[t.geometry.x,t.geometry.y]))]]);
   assert.deepEqual(scene.hitTargets,hits);
   for(const [x,y] of queries){const winner=hits.findLast(t=>t.geometry.x===x&&t.geometry.y===y);assert.deepEqual(index.hitTest(x,y,0),winner?{...winner,distance:0}:undefined);}
  }
  try{
   for(const [i,[data,rows]] of [[first,initial],[second,secondRows],[first,initial],[foreignSnapshot,foreignRows],[cleared,clearedRows],[evicted,initial],[second,secondRows],[columns(secondRows),secondRows]].entries()){
    if(i>0)chart.update(cfg(data));
    const scene=chart.getScene();verify(scene,chart,rows);saved.push([scene,createHitIndex(scene),rows]);
    assert.equal(renders,i+1);checked++;
   }
   for(const [scene,index,rows] of saved)verify(scene,index,rows);
  }finally{chart.destroy();}
 }
 assert.equal(checked,32);
});

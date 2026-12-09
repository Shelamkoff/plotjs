import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,ColumnarData,RingBuffer,createHitIndex,SeriesRegistry,sampleIndices} from '../dist/index.js';
const points=n=>Array.from({length:n},(_,x)=>({x,y:x%17-8}));
const spec=(data,kind='line',extra={},series={})=>({width:500,height:300,hitTesting:true,xAxis:{domain:[0,999],viewport:[400,410]},series:[{id:'a',kind,data,viewportCulling:true,...series}],...extra});
const picked=s=>s.hitTargets.map(t=>t.source.pointIndex);
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN)});
function storageVariants(rows){
 const values=[['rows',rows],['columns',columns(rows)]];
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(rows.length,{snapshotStorage});
  // Write an unrelated prefix first so the final logical rows straddle
  // a physical wrap; expected order comes from the original fixture.
  ring.appendMany(Array.from({length:7},(_,i)=>({x:-i,y:1})));
  ring.appendMany(rows);
  const snapshot=ring.snapshot();assert.deepEqual([...snapshot],rows);
  values.push([snapshotStorage,snapshot]);
 }
 return values;
}

test('culling retains a crossing window, guard vertices, source indices and full axes',()=>{
 const data=points(1000);
 for(const [storage,source] of storageVariants(data))for(const kind of ['line','area','step-line'])for(const orientation of ['vertical','horizontal']){
  const options=spec(source,kind,{orientation}),full=buildScene(spec(source,kind,{orientation},{viewportCulling:false})),culled=buildScene(options);
  assert.deepEqual(culled.navigation,full.navigation);assert.deepEqual(culled.xTicks,full.xTicks);assert.deepEqual(culled.yTicks,full.yTicks);
  assert.deepEqual(picked(culled),Array.from({length:13},(_,i)=>399+i));
  const retained=culled.marks.at(-1),original=full.marks.at(-1);
  assert.ok(retained.coordinates.length<original.coordinates.length/10);
  for(const t of culled.hitTargets)assert.deepEqual(t.source.point,data[t.source.pointIndex]);
  for(const i of [400,405,410]){const t=culled.hitTargets.find(t=>t.source.pointIndex===i);assert.equal(createHitIndex(culled).hitTest(t.geometry.x,t.geometry.y,0)?.source.pointIndex,i);}
  // Verify the complete ordered contour, including artificial Step
  // corners. A single scalar membership assertion accepted wrong Y
  // coordinates, duplicated vertices and incorrectly shifted runs.
  const stride=kind==='step-line'?4:2;
  assert.deepEqual(retained.coordinates,original.coordinates.slice(399*stride,411*stride+2),storage+' '+kind+' '+orientation);
  const expectedHits=full.hitTargets.slice(399,412);
  assert.deepEqual(culled.hitTargets,expectedHits);
  if(kind==='area'){
   assert.equal(culled.marks.length,2);
   const coords=[...retained.coordinates],domain=orientation==='horizontal'?1:0,value=1-domain;
   const first=[0,0],last=[0,0],base=full.marks[0].coordinates[value];
   first[domain]=coords[domain];first[value]=base;last[domain]=coords[coords.length-2+domain];last[value]=base;
   assert.deepEqual([...culled.marks[0].coordinates],[...first,...coords,...last]);
  }
 }
});
test('crossing with no visible sample is retained; disjoint gaps are not bridged',()=>{
 const data=[{x:0,y:2},{x:399,y:3},{x:500,y:4},{x:999,y:5}];
 const s=buildScene(spec(data));assert.deepEqual(picked(s),[1,2]);assert.equal(s.marks[0].type,'polyline');
 const g=buildScene(spec([{x:0,y:2},{x:399,y:3},{x:450,y:null},{x:500,y:4},{x:999,y:5}]));
 assert.equal(g.marks.length,0);assert.equal(g.hitTargets.length,0);
});
test('culling respects stroke and singleton dot extent, duplicates, and original run type',()=>{
 const data=[{x:0,y:0},{x:399.9,y:1},{x:400,y:2},{x:400,y:3},{x:410,y:4},{x:410.1,y:5},{x:999,y:6}];
 const s=buildScene(spec(data,'line',{}, {style:{lineWidth:20}}));assert.deepEqual(picked(s),[0,1,2,3,4,5,6]);
 const g=[{x:0,y:0},{x:399.9,y:null},{x:399.95,y:1},{x:400,y:null},{x:410.05,y:2},{x:411,y:null},{x:999,y:0}];
 const dots=buildScene(spec(g,'line',{}, {style:{radius:10}}));assert.equal(dots.marks.length,2);assert.ok(dots.marks.every(m=>m.type==='dots'));assert.deepEqual(picked(dots),[2,4]);
 const edge=buildScene(spec([{x:0,y:0},{x:399.95,y:1},{x:999,y:null}], 'line',{}, {style:{lineWidth:20}}));assert.equal(edge.marks[0].type,'polyline');assert.deepEqual(picked(edge),[0,1]);
});
test('unsorted line and step fall back per segment; area still validates original order',()=>{
 const d=[{x:0,y:1},{x:405,y:2},{x:0,y:3},{x:4,y:null},{x:0,y:0},{x:500,y:1},{x:999,y:2}];
 for(const kind of ['line','step-line']){const s=buildScene(spec(d,kind));assert.deepEqual(picked(s),[0,1,2,4,5]);}
 assert.throws(()=>buildScene(spec(d,'area')),/nondecreasing/);
});
test('sampling runs inside retained viewport segment instead of full history',()=>{
 const d=points(1000),xAxis={domain:[0,999],viewport:[400,600]};
 for(const algorithm of ['min-max','lttb'])for(const kind of ['line','area']){
  const sampling={algorithm,maxPointsPerSegment:8};
  const full=buildScene(spec(d,kind,{xAxis},{sampling,viewportCulling:false}));
  const culled=buildScene(spec(d,kind,{xAxis},{sampling}));
  const original=buildScene(spec(d,kind,{xAxis}));const retained=picked(original);
  assert.deepEqual(picked(culled),Array.from(sampleIndices(d.slice(retained[0],retained.at(-1)+1),sampling),i=>i+retained[0]));
  assert.notDeepEqual(picked(culled),picked(full));assert.deepEqual(culled.navigation,full.navigation);
 }
});
test('culling is opt-in and limited to native supported series',()=>{
 const data=points(1000);
 const full=buildScene(spec(data,'line',{}, {viewportCulling:false}));assert.equal(full.hitTargets.length,1000);
 const all=buildScene(spec(data,'line',{xAxis:{domain:[0,999]}}));assert.equal(all.hitTargets.length,1000);
 for(const kind of ['bar','scatter','bubble'])assert.throws(()=>buildScene(spec(data,kind)),/culling/i);
 const registry=new SeriesRegistry().register('line',{build:()=>[]});assert.throws(()=>buildScene(spec(data),registry),/culling/i);
 assert.throws(()=>buildScene(spec(data,'line',{}, {viewportCulling:'yes'})),/culling/i);
 assert.throws(()=>buildScene(spec(data,'line',{yAxis:{domain:[-1,1]}})),/outside fixed domain/);
});

test('far unrepresentable probes can be discarded but a crossing still requires finite vertices',()=>{
 const xAxis={domain:[0,Number.MAX_VALUE],viewport:[0,Number.MIN_VALUE]};
 const data=[{x:0,y:0},{x:Number.MIN_VALUE,y:1},{x:1,y:null},{x:1,y:2},{x:Number.MAX_VALUE,y:3}];
 const s=buildScene(spec(data,'line',{xAxis}));assert.deepEqual(picked(s),[0,1]);
 assert.throws(()=>buildScene(spec(data,'line',{xAxis},{viewportCulling:false})),/Unrepresentable viewport projection/);
 assert.throws(()=>buildScene(spec([{x:0,y:0},{x:Number.MAX_VALUE,y:1}],'line',{xAxis})),/Unrepresentable viewport projection/);
});

test('seeded windows match an independent edge-selection oracle over unculled geometry in every storage mode',()=>{
 let seed=0x5a26ab91;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 let checked=0;
 const variants=[['line',undefined],['area',undefined],['step-line','before'],['step-line','after'],['step-line','middle']];
 for(const scale of ['linear','log','time','category'])for(const orientation of ['vertical','horizontal'])for(const [kind,step] of variants)for(let trial=0;trial<6;trial++){
  const n=20+Math.floor(rnd()*60),rows=[];let x=0;
  const start=Math.floor(n*.2),end=Math.floor(n*.7);
  for(let i=0;i<n;i++){
   // Generate a valid nondegenerate viewport by construction. Retain
   // duplicate X and gaps everywhere else; no discarded random cases.
   const delta=Math.floor(rnd()*3);x+=i===end?Math.max(1,delta):delta;
   rows.push({x:scale==='log'?Math.exp(x/20):x,y:rnd()<.16?null:rnd()*20-10});
  }
  const last=rows.at(-1).x,first=rows[0].x;
  const categories=scale==='category'?Array.from({length:last+1},(_,i)=>String(i)):undefined;
  const a=rows[start].x,b=rows[end].x;assert.ok(first<last&&a<b);
  const axis=categories?{scale,categories,viewport:[a,b]}:{scale,domain:[first,last],viewport:[a,b]};
  const style={lineWidth:1+rnd()*24,radius:1+rnd()*12};
  const full=buildScene(spec(rows,kind,{orientation,xAxis:axis},{viewportCulling:false,style,step}));
  const coord=orientation==='vertical'?'x':'y',lo=full.plot[coord],hi=lo+(orientation==='vertical'?full.plot.width:full.plot.height);
  const byIndex=new Map(full.hitTargets.map(t=>[t.source.pointIndex,t.geometry[coord]])),expected=new Set();
  // Independent oracle: every original edge whose x-span intersects the
  // expanded clip must keep both of its endpoints; singleton dots use radius.
  for(let i=0;i<rows.length;){
   if(rows[i].y===null){i++;continue;}
   const start=i;while(i<rows.length&&rows[i].y!==null)i++;
   if(i-start===1){const p=byIndex.get(start);if(p>=lo-style.radius-1&&p<=hi+style.radius+1)expected.add(start);continue;}
   const margin=style.lineWidth/2+1;
   for(let j=start;j+1<i;j++){const l=byIndex.get(j),r=byIndex.get(j+1);if(l<=hi+margin&&r>=lo-margin){expected.add(j);expected.add(j+1);}}
  }
  // The conservative fast path may retain a complete run whose endpoints
  // are visible; for these ordered data the oracle is exactly equivalent.
  const fullHits=full.hitTargets.filter(t=>expected.has(t.source.pointIndex));
  for(const [storage,source] of storageVariants(rows)){
   const actual=buildScene(spec(source,kind,{orientation,xAxis:axis},{style,step}));
   const label=[trial,scale,orientation,kind,step,storage].join('/');
   assert.deepEqual(picked(actual),[...expected],label);
   assert.deepEqual(actual.navigation,full.navigation,label);
   assert.deepEqual(actual.hitTargets,fullHits,label);
   for(const t of actual.hitTargets)assert.deepEqual(t.source.point,rows[t.source.pointIndex],label);
   checked++;
  }
 }
 assert.equal(checked,960);
});


test('guard probes propagate unrelated projection errors and uncertain overflow',async()=>{
 const {trimSegment}=await import('../dist/culling.js');
 const error=new Error('custom failure'),ctx={x:{domain:[4,6],range:[0,100],map(){throw error;}},style:{lineWidth:1,radius:1}};
 assert.throws(()=>trimSegment([{x:0,y:0},{x:1,y:1}],0,2,ctx),e=>e===error);
 const xAxis={domain:[0,Number.MAX_VALUE],viewport:[0,Number.MIN_VALUE]};
 const data=[{x:0,y:0},{x:Number.MIN_VALUE,y:1},{x:1,y:null},{x:1,y:2},{x:Number.MAX_VALUE,y:3}];
 assert.throws(()=>buildScene(spec(data,'line',{xAxis,width:100,insets:{left:0,right:0},theme:{lineWidth:300}})),/Unrepresentable viewport projection/);
 const left=buildScene(spec([{x:-Number.MAX_VALUE,y:1},{x:-1,y:1},{x:-Number.MIN_VALUE,y:null},{x:-Number.MIN_VALUE,y:1},{x:0,y:0}],'line',{xAxis:{domain:[-Number.MAX_VALUE,0],viewport:[-Number.MIN_VALUE,0]}}));
 assert.deepEqual(picked(left),[3,4]);
});

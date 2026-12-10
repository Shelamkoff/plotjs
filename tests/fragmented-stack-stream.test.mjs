import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,LinearScale} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids,buildPackedGrid} from '../dist/hit.js';
import {sameProjectionKey} from '../dist/geometry-cache.js';
import {MaskedBarHitRange} from '../dist/hit-storage.js';
import {columnarSummary} from '../dist/data.js';
const columns=rows=>new ColumnarData({x:Float64Array.from(rows,p=>p.x),y:Float64Array.from(rows,p=>p.y??NaN),size:Float64Array.from(rows,p=>p.size??NaN)});
const row=(i,j)=>({x:i/1000,y:(i+j*13)%97===96?null:(i+j*11)%21-10,size:i});
const series=(id,data,extra={})=>({id,kind:'bar',data,style:{barWidth:4,fill:'red'},...extra});
const spec=(series,extra={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-100,100]},barLayout:'stacked',hitTesting:true,series,...extra});
const rowSpec=cfg=>({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function rings(n,make=row,fill=n){
 return [0,1,2].map(j=>{const r=new RingBuffer(n);r.appendMany(Array.from({length:fill},(_,i)=>make(i,j)));return r;});
}
function input(r){return r.map((v,j)=>series(String(j),v.snapshot()));}
function advance(r,start,count,make=row){for(let j=0;j<r.length;j++)r[j].appendMany(Array.from({length:count},(_,i)=>make(start+i,j)));}
function fixture(cfg){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg,registry);
 return {get built(){return built;},entry(id){return built.geometry.get(id);},grid(id){return cache.get(this.entry(id)?.key);},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function maps(fn){let n=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){n++;return original.call(this,value);};try{fn();return n;}finally{LinearScale.prototype.map=original;}}
function inspect(grid,plot){
 const expected=buildPackedGrid(grid.targets,plot,grid.n),cells=grid.n**2;
 assert.ok(expected);
 for(let i=0;i<=cells;i++){
  const bucket=i===cells?grid.spill:grid.bins[i];
  assert.deepEqual(bucket??new Uint32Array(),Uint32Array.from(expected.ids.subarray(expected.offsets[i],expected.offsets[i+1]),v=>v+grid.base),'bucket '+i);
 }
}
function compare(index,scene){
 const p=scene.plot,fresh=createHitIndex(scene);
 for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE],[p.x-1,p.y,100]])assert.deepEqual(index.hitTest(...q),fresh.hitTest(...q));
}
function oracle(built,cfg){
 const expected=buildScene(rowSpec(cfg));
 assert.deepEqual(built.scene,expected);
}

function trace(fn){
 const Original=globalThis.Uint32Array,sizes=[];
 globalThis.Uint32Array=new Proxy(Original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});
 try{return {value:fn(),sizes};}finally{globalThis.Uint32Array=Original;}
}
const fragmented=(i,j)=>({x:i/1000,y:(i+j)%2?null:(i+j*7)%21-10,size:i});
function hitRange(b,id){
 const e=b.geometry.get(id);return b.hits.slice(e.hitStart,e.hitEnd);
}
test('fragmented stacked marks build directly into compact masks without explicit row-index buffers',()=>{
 const n=40000,r=rings(n,fragmented),cfg=spec(input(r));
 const {value:b,sizes}=trace(()=>buildCachedScene(cfg,createRegistry()));
 for(const s of cfg.series){
  assert.equal(columnarSummary(s.data).runs,undefined);
  const hits=hitRange(b,s.id);assert.ok(hits instanceof MaskedBarHitRange);
  assert.equal(hits.length,n/2);assert.ok(hits.mask.byteLength<n/4);
  assert.equal(hits.rowAt(0),Number(s.id)%2);assert.equal(hits.rowAt(hits.length-1),n-2+Number(s.id)%2);
 }
 assert.ok(!sizes.includes(n/2));oracle(b,cfg);compare(createCachedHitIndex(b,new WeakMap()),b.scene);
});
test('fragmented synchronized stacks project only appended rows in both orientations and hit modes',()=>{
 const n=40000;
 for(const orientation of ['vertical','horizontal'])for(const hitTesting of [true,false]){
  const r=rings(n,fragmented),make=()=>spec(input(r),{orientation,hitTesting}),f=fixture(make());
  const old=f.built,first=hitTesting?f.index():undefined;
  for(let t=0;t<3;t++){
   const prior=f.built;
   advance(r,n+t*100,100,fragmented);
   const next=make(),calls=maps(()=>f.update(next));
   assert.ok(calls<600,'projection count '+calls);
   for(let i=0;i<3;i++){
    const id=String(i),before=prior.scene.marks[i],mark=f.built.scene.marks[i];
    assert.ok(sameProjectionKey(f.entry(id).key,prior.geometry.get(id).key));
    assert.deepEqual(mark.coordinates.subarray(0,mark.coordinates.length-200),before.coordinates.subarray(200));
    if(hitTesting){
     const hit=hitRange(f.built,id);assert.ok(hit instanceof MaskedBarHitRange);assert.equal(hit.rowAt(0),i%2);assert.equal(hit.mask.count,n/2);
    }
   }
   oracle(f.built,next);
   if(hitTesting&&t===2){const index=f.index();for(let i=0;i<3;i++)inspect(f.grid(String(i)).stream,f.built.scene.plot);compare(index,f.built.scene);}
  }
  if(first)compare(first,old.scene);
 }
});
test('fragmented gap-only updates reuse exact marks with freshly rebased hit masks',()=>{
 const n=40000,makeRow=(i,j)=>({x:i/1000,y:i===0||i>=n||i%2===0?null:j-1,size:i}),r=rings(n,makeRow);
 const make=()=>spec(input(r)),f=fixture(make()),old=f.built,first=f.index();
 advance(r,n,1,makeRow);const next=make();f.update(next);
 for(let i=0;i<3;i++){
  const id=String(i),range=hitRange(f.built,id);assert.ok(range instanceof MaskedBarHitRange);
  assert.equal(f.built.scene.marks[i],old.scene.marks[i]);assert.equal(range.rowAt(0),0);assert.equal(hitRange(old,id).rowAt(0),1);
  assert.notEqual(range.mask,hitRange(old,id).mask);
 }
 oracle(f.built,next);compare(f.index(),f.built.scene);compare(first,old.scene);
});

test('crossing from bounded runs to fragmented masks and back preserves exact counts and source indices',()=>{
 const n=8192,full=(i,j)=>({x:i/1000,y:j-1,size:i}),r=rings(n,full);
 const make=()=>spec(input(r)),f=fixture(make());f.index();const prior=f.built;
 advance(r,n,1024,fragmented);let next=make();f.update(next);
 for(const id of ['0','1','2'])assert.ok(sameProjectionKey(f.entry(id).key,prior.geometry.get(id).key));
 for(let i=0;i<3;i++){assert.equal(columnarSummary(next.series[i].data).runs,undefined);assert.ok(hitRange(f.built,String(i)) instanceof MaskedBarHitRange);}
 oracle(f.built,next);compare(f.index(),f.built.scene);
 let end=n+1024;
 for(let t=0;t<8;t++){
  advance(r,end,1024,full);end+=1024;next=make();f.update(next);oracle(f.built,next);compare(f.index(),f.built.scene);
 }
 for(let i=0;i<3;i++){assert.ok(columnarSummary(next.series[i].data).runs);assert.ok(!(hitRange(f.built,String(i)) instanceof MaskedBarHitRange));}
});
test('changed projection or composition uses fresh compact masks and renderer failure is transactional',()=>{
 const n=40000,r=rings(n,fragmented),make=()=>spec(input(r));
 let scene,fail=false;
 const chart=createChartEngine(make(),{render(value){if(fail)throw Error('device');scene=value;},destroy(){}});
 const old=scene,q=[300,200,100],hit=chart.hitTest(...q);
 advance(r,n,100,fragmented);fail=true;assert.throws(()=>chart.update(make()),/device/);assert.equal(scene,old);assert.deepEqual(chart.hitTest(...q),hit);
 fail=false;chart.update(make());assert.deepEqual(chart.getScene(),buildScene(rowSpec(make())));
 for(const next of [spec(input(r),{width:900}),spec([...input(r)].reverse()),spec(input(r),{hiddenIds:['0']})]){
  chart.update(next);assert.deepEqual(chart.getScene(),buildScene(rowSpec(next)));compare(chart,scene);
 }
 chart.destroy();
});

test('fragmented stacked FIFO rectangles match independent signed integer sums and current paint order',()=>{
 const count=2051,insets={left:64,right:64,top:64,bottom:64},width=1/16;
 const colors=['red','blue','green'];
 const make=(id,j)=>({x:id+16,y:(id+j)%2?null:id%11===0?-0:(id%4===0?-1:1)*(j+1),size:id});
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal';
  const all=colors.map((_,j)=>Array.from({length:count+1061},(_,id)=>make(id,j)));
  const rs=all.map(()=>new RingBuffer(count,{snapshotStorage}));
  rs.forEach((r,j)=>r.appendMany(all[j].slice(0,count)));
  let order=[0,1,2],hidden=[];
  const cfg=()=>({width:1152,height:1152,insets,orientation,barLayout:'stacked',hitTesting:true,hiddenIds:hidden,
   xAxis:{domain:[0,8192],viewport:[0,8192]},yAxis:{domain:[-32,32],viewport:[-32,32]},
   series:order.map(j=>({id:String(j),kind:'bar',data:rs[j].snapshot(),style:{barWidth:width,fill:colors[j]}}))});
  function expected(rows,order,hidden){
   const visible=order.filter(j=>!hidden.includes(String(j))),marks=[],hits=[],bySeries=new Map();
   const project=v=>horizontal?576+16*Number(v):576-16*Number(v);
   for(const [position,j] of visible.entries()){
    const records=[];
    for(const [pointIndex,point] of rows[j].entries()){
     if(point.y===null)continue;
     // All members in this fixture share the same category X per
     // logical row. Separate positive and negative lanes using exact
     // BigInt sums over prior visible members, not cached endpoints.
     let from=0n;
     for(const k of visible.slice(0,position)){
      const y=rows[k][pointIndex].y;
      if(y!==null&&(y<0)===(point.y<0))from+=BigInt(y);
     }
     const a=project(from),b=project(from+BigInt(point.y)),c=64+point.x/8-1/32;
     const lo=Math.min(a,b),extent=Math.abs(a-b);
     const geometry=horizontal?{kind:'rect',x:lo,y:c,width:extent,height:width}:{kind:'rect',x:c,y:lo,width,height:extent};
     records.push({source:{kind:'cartesian',seriesId:String(j),pointIndex,point},geometry});
    }
    bySeries.set(String(j),records);hits.push(...records);
    marks.push({type:'rects',color:colors[j],coordinates:Float64Array.from(records.flatMap(({geometry:g})=>[g.x,g.y,g.width,g.height]))});
   }
   return {marks,hits,bySeries};
  }
  function verify(b,index,rows,order,hidden){
   const wanted=expected(rows,order,hidden);
   assert.deepEqual(b.scene.plot,{x:64,y:64,width:1024,height:1024});
   assert.deepEqual(b.scene.marks,wanted.marks);assert.deepEqual(b.scene.hitTargets,wanted.hits);
   for(const [id,records] of wanted.bySeries){
    const range=hitRange(b,id);assert.ok(range instanceof MaskedBarHitRange);
    assert.equal(range.length,records.length);
    for(const [i,t] of records.entries()){assert.equal(range.rowAt(i),t.source.pointIndex);assert.deepEqual(range.at(i),t);}
    const nonzero=records.filter(t=>t.geometry.width*t.geometry.height>0);
    for(const t of [nonzero[0],nonzero[Math.floor(nonzero.length/2)],nonzero.at(-1)]){
     const g=t.geometry,x=g.x+g.width/2,y=g.y+g.height/2;
     assert.deepEqual(index.hitTest(x,y,0),{...t,distance:0});
    }
    const zero=records.find(t=>t.geometry.width*t.geometry.height===0),g=zero.geometry,x=g.x+g.width/2,y=g.y+g.height/2;
    const winner=wanted.hits.findLast(({geometry:r})=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height);
    assert.deepEqual(index.hitTest(x,y,0),{...winner,distance:0});
   }
   return wanted;
  }
  let rows=all.map(points=>points.slice(0,count)),f=fixture(cfg()),index=f.index();
  verify(f.built,index,rows,order,hidden);
  for(const [start,end] of [[count,count+31],[count+31,count+1061]]){
   const old=f.built,oldIndex=index,oldRows=rows;
   rs.forEach((r,j)=>r.appendMany(all[j].slice(start,end)));rows=all.map(points=>points.slice(end-count,end));
   f.update(cfg());index=f.index();
   verify(f.built,index,rows,order,hidden);
   const historical=verify(old,oldIndex,oldRows,order,hidden);
   const expired=historical.hits.find(t=>t.source.pointIndex<4&&t.geometry.width*t.geometry.height>0),g=expired.geometry,x=g.x+g.width/2,y=g.y+g.height/2;
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...expired,distance:0});
   assert.equal(index.hitTest(x,y,0),undefined);
  }
  const old=f.built,oldIndex=index;
  order=[2,1,0];f.update(cfg());verify(f.built,f.index(),rows,order,hidden);
  hidden=['2'];f.update(cfg());verify(f.built,f.index(),rows,order,hidden);
  verify(old,oldIndex,rows,[0,1,2],[]);
 }
});

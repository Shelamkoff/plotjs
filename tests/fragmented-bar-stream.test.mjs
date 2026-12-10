import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,LinearScale} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {columnarSummary} from '../dist/data.js';
import {MaskedBarHitRange} from '../dist/hit-storage.js';
import {carryStreamGrids,createCachedHitIndex,buildPackedGrid} from '../dist/hit.js';

const n=40000;
const row=(i,j=0)=>({x:i/1000,y:(i+j)%2?null:i%13===0?-0:(i*17%21)-10,size:i%11===0?-0:i});
const full=(i,j=0)=>({...row(i,j),y:i%21-10});
function rings(layout,make=row,length=n){
 return Array.from({length:layout==='grouped'?2:1},(_,j)=>{const r=new RingBuffer(length);r.appendMany(Array.from({length},(_,i)=>make(i,j)));return r;});
}
function append(rs,start,count,make=row){for(let j=0;j<rs.length;j++)rs[j].appendMany(Array.from({length:count},(_,i)=>make(start+i,j)));}
const spec=(rs,layout,extra={})=>({width:800,height:450,xAxis:{domain:[0,100]},yAxis:{domain:[-20,20]},barLayout:layout,hitTesting:true,series:rs.map((r,j)=>({id:String(j),kind:'bar',data:r.snapshot(),baseline:j===0?-0:2,style:{barWidth:j===0?4:8,fill:j===0?'red':'blue'}})),...extra});
const fresh=cfg=>buildScene({...cfg,series:cfg.series.map(s=>({...s,data:Array.from(s.data)}))});
function fixture(cfg){
 const registry=createRegistry(),cache=new WeakMap();let built=buildCachedScene(cfg,registry);
 return {get built(){return built;},grid(id){return cache.get(built.geometry.get(id)?.key)?.stream;},index(){return createCachedHitIndex(built,cache);},update(next){const candidate=buildCachedScene(next,registry,built);carryStreamGrids(built,candidate,cache);built=candidate;}};
}
function hits(b,id){const e=b.geometry.get(id);return b.hits.slice(e.hitStart,e.hitEnd);}
function scalar(scene,x,y,tolerance){
 const p=scene.plot;
 if(x<p.x||x>p.x+p.width||y<p.y||y>p.y+p.height)return undefined;
 let best,nearest=tolerance;
 for(const hit of scene.hitTargets){
  const g=hit.geometry;assert.equal(g.kind,'rect');
  if(g.x+g.width<p.x||g.x>p.x+p.width||g.y+g.height<p.y||g.y>p.y+p.height)continue;
  const d=Math.hypot(Math.max(0,g.x-x,x-(g.x+g.width)),Math.max(0,g.y-y,y-(g.y+g.height)));
  if(d<=nearest){nearest=d;best=hit;}
 }
 return best?{...best,distance:nearest}:undefined;
}
function compare(index,scene){
 const p=scene.plot,independent=createHitIndex(scene);
 for(const q of [[p.x,p.y,0],[p.x+p.width*.42,p.y+p.height*.64,6],[p.x+p.width/2,p.y+p.height/2,Number.MAX_VALUE],[p.x-1,p.y,100],...scene.hitTargets.slice(0,3).map(t=>[t.geometry.x,t.geometry.y,0])]){
  const expected=scalar(scene,...q);assert.deepEqual(index.hitTest(...q),expected);assert.deepEqual(independent.hitTest(...q),expected);
 }
}
function inspect(grid,plot){
 const expected=buildPackedGrid(grid.targets,plot,grid.n),cells=grid.n**2;
 assert.ok(expected);
 for(let i=0;i<=cells;i++)assert.deepEqual((i===cells?grid.spill:grid.bins[i])??new Uint32Array(),Uint32Array.from(expected.ids.subarray(expected.offsets[i],expected.offsets[i+1]),v=>v+grid.base));
}
function maps(fn){let count=0;const original=LinearScale.prototype.map;LinearScale.prototype.map=function(value){count++;return original.call(this,value);};try{fn();return count;}finally{LinearScale.prototype.map=original;}}
function trace(fn){
 const Original=globalThis.Uint32Array,sizes=[];
 globalThis.Uint32Array=new Proxy(Original,{construct(target,args){const a=Reflect.construct(target,args,target);sizes.push(a.length);return a;}});
 try{return {value:fn(),sizes};}finally{globalThis.Uint32Array=Original;}
}
test('fragmented native bars directly build adaptive row masks without per-rectangle index arrays',()=>{
 for(const layout of ['overlay','grouped']){
  const rs=rings(layout),cfg=spec(rs,layout),{value:b,sizes}=trace(()=>buildCachedScene(cfg,createRegistry()));
  for(const s of cfg.series){
   assert.equal(columnarSummary(s.data).runs,undefined);
   const range=hits(b,s.id);assert.ok(range instanceof MaskedBarHitRange);assert.equal(range.length,n/2);
   assert.ok(range.mask.byteLength<n/4);assert.equal(range.rowAt(0),Number(s.id)%2);assert.equal(range.rowAt(range.length-1),n-2+Number(s.id)%2);
  }
  assert.ok(!sizes.includes(n/2));assert.deepEqual(b.scene,fresh(cfg));compare(createCachedHitIndex(b,new WeakMap()),b.scene);
 }
});
test('fragmented bar FIFO projects only new rectangles in both layouts, orientations and hit modes',()=>{
 for(const layout of ['overlay','grouped'])for(const orientation of ['vertical','horizontal'])for(const hitTesting of [true,false]){
  const rs=rings(layout),make=()=>spec(rs,layout,{orientation,hitTesting}),f=fixture(make()),old=f.built;
  const first=hitTesting?f.index():undefined;
  for(let t=0;t<3;t++){
   const prior=f.built;append(rs,n+t*100,100);const next=make();
   const calls=maps(()=>f.update(next));assert.ok(calls<400,'projection count '+calls+' '+layout);
   for(let j=0;j<rs.length;j++){
    assert.deepEqual(f.built.scene.marks[j].coordinates.subarray(0,n*2-200),prior.scene.marks[j].coordinates.subarray(200));
    if(hitTesting){assert.ok(hits(f.built,String(j)) instanceof MaskedBarHitRange);assert.equal(hits(f.built,String(j)).rowAt(0),j%2);}
   }
   assert.deepEqual(f.built.scene,fresh(next));
   if(hitTesting&&t===2){const idx=f.index();for(let j=0;j<rs.length;j++)inspect(f.grid(String(j)),f.built.scene.plot);compare(idx,f.built.scene);}
  }
  if(first)compare(first,old.scene);
 }
});
test('gap-only FIFO updates reuse exact marks with new ordered bar masks',()=>{
 for(const layout of ['overlay','grouped']){
  const makeRow=(i,j)=>({...row(i,j),y:i===0||i>=n||i%2===0?null:j-1});
  const rs=rings(layout,makeRow),make=()=>spec(rs,layout),f=fixture(make()),old=f.built,first=f.index();
  append(rs,n,1,makeRow);const next=make();f.update(next);
  for(let j=0;j<rs.length;j++){
   const id=String(j);assert.equal(f.built.scene.marks[j],old.scene.marks[j]);assert.equal(hits(old,id).rowAt(0),1);assert.equal(hits(f.built,id).rowAt(0),0);
   assert.notEqual(hits(f.built,id).mask,hits(old,id).mask);
  }
  assert.deepEqual(f.built.scene,fresh(next));compare(first,old.scene);compare(f.index(),f.built.scene);
 }
});
test('bar masks cross bounded runs in both directions and recover an empty window',()=>{
 for(const layout of ['overlay','grouped']){
  const length=4096,rs=rings(layout,full,length),make=()=>spec(rs,layout),f=fixture(make());
  assert.ok(columnarSummary(make().series[0].data).runs);f.index();
  append(rs,length,1024);let next=make();f.update(next);
  for(const s of next.series){assert.equal(columnarSummary(s.data).runs,undefined);assert.ok(hits(f.built,s.id) instanceof MaskedBarHitRange);}
  assert.deepEqual(f.built.scene,fresh(next));compare(f.index(),f.built.scene);
  append(rs,length+1024,length-32,full);next=make();f.update(next);
  for(const s of next.series){assert.ok(columnarSummary(s.data).runs);assert.ok(!(hits(f.built,s.id) instanceof MaskedBarHitRange));}
  assert.deepEqual(f.built.scene,fresh(next));compare(f.index(),f.built.scene);
  append(rs,length+1024+length-32,length,(i,j)=>({...row(i,j),y:null}));next=make();f.update(next);assert.equal(f.built.scene.marks.length,0);assert.deepEqual(f.built.scene,fresh(next));
  append(rs,3*length+1024,64,full);next=make();f.update(next);assert.deepEqual(f.built.scene,fresh(next));compare(f.index(),f.built.scene);
 }
});
test('fragmented grouped bars reject invalid candidates and invalidate on slot or projection changes',()=>{
 const rs=rings('grouped'),make=()=>spec(rs,'grouped');let scene,fail=false;
 const chart=createChartEngine(make(),{render(value){if(fail)throw Error('device');scene=value;},destroy(){}});
 const old=scene,q=[300,200,100],hit=chart.hitTest(...q);
 append(rs,n,100);fail=true;assert.throws(()=>chart.update(make()),/device/);assert.equal(scene,old);assert.deepEqual(chart.hitTest(...q),hit);
 fail=false;chart.update(make());assert.deepEqual(chart.getScene(),fresh(make()));
 const cfg=make();
 for(const next of [{...cfg,width:900},{...cfg,orientation:'horizontal'},{...cfg,series:[...cfg.series].reverse()},{...cfg,hiddenIds:['0']},{...cfg,theme:{barGap:1}},{...cfg,barLayout:'overlay'},cfg]){
  chart.update(next);assert.deepEqual(chart.getScene(),fresh(next));compare(chart,scene);
 }
 const before=scene,last=chart.hitTest(...q);rs[0].append({x:20,y:null});
 assert.throws(()=>chart.update(make()),/Duplicate X/);assert.equal(scene,before);assert.deepEqual(chart.hitTest(...q),last);chart.destroy();
});
test('fragmented sparse native bar selections retain exact rows as the density changes',()=>{
 const length=4096,makeRow=(i,j)=>({...row(i,j),y:i%1024<990&&i%1024%30===0?i%21-10:null});
 for(const layout of ['overlay','grouped']){
  const rs=rings(layout,makeRow,length),make=()=>spec(rs,layout),f=fixture(make());
  for(const s of make().series){assert.equal(columnarSummary(s.data).runs,undefined);const range=hits(f.built,s.id);assert.ok(range instanceof MaskedBarHitRange);assert.equal(range.mask.byteLength,range.length*4);}
  append(rs,length,128,full);const next=make();f.update(next);assert.deepEqual(f.built.scene,fresh(next));compare(f.index(),f.built.scene);
  for(const s of next.series){const range=hits(f.built,s.id);assert.ok(range instanceof MaskedBarHitRange);assert.ok(range.mask.byteLength<range.length*4);}
 }
});

test('fragmented grouped and overlay bars retain independent slot geometry and exact source rows through FIFO eviction',()=>{
 const count=2051,insets={left:64,right:64,top:64,bottom:64},width=1/32,gap=1/32;
 const make=(id,j)=>({x:id+16,y:(id+j)%2?null:id%11===0?-0:(id+j)%13-6,size:id});
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal'])for(const layout of ['overlay','grouped']){
  const horizontal=orientation==='horizontal',members=layout==='grouped'?2:1;
  const all=Array.from({length:members},(_,j)=>Array.from({length:count+1061},(_,id)=>make(id,j)));
  const rs=all.map(()=>new RingBuffer(count,{snapshotStorage}));
  rs.forEach((r,j)=>r.appendMany(all[j].slice(0,count)));
  const cfg=()=>({width:1152,height:1152,insets,orientation,barLayout:layout,theme:{barGap:gap},hitTesting:true,
   xAxis:{domain:[0,8192],viewport:[0,8192]},yAxis:{domain:[-32,32],viewport:[-32,32]},
   series:rs.map((r,j)=>({id:String(j),kind:'bar',data:r.snapshot(),baseline:j===0?-0:2,style:{barWidth:width,fill:j===0?'red':'blue'}}))});
  function expected(rows){
   const marks=[],hitsBySeries=[];
   for(const [j,points] of rows.entries()){
    const records=[],offset=layout==='overlay'?-1/64:j===0?-3/64:1/64;
    const project=y=>horizontal?576+16*y:576-16*y,base=project(j===0?0:2);
    for(const [pointIndex,point] of points.entries()){
     if(point.y===null)continue;
     const c=64+point.x/8+offset,v=project(point.y),lo=Math.min(base,v),extent=Math.abs(base-v);
     const geometry=horizontal?{kind:'rect',x:lo,y:c,width:extent,height:width}:{kind:'rect',x:c,y:lo,width,height:extent};
     records.push({source:{kind:'cartesian',seriesId:String(j),pointIndex,point},geometry});
    }
    hitsBySeries.push(records);
    marks.push({type:'rects',color:j===0?'red':'blue',coordinates:Float64Array.from(records.flatMap(({geometry:g})=>[g.x,g.y,g.width,g.height]))});
   }
   return {marks,hitsBySeries,hits:hitsBySeries.flat()};
  }
  function verify(b,index,rows){
   const wanted=expected(rows);
   assert.deepEqual(b.scene.plot,{x:64,y:64,width:1024,height:1024});
   assert.deepEqual(b.scene.marks,wanted.marks);assert.deepEqual(b.scene.hitTargets,wanted.hits);
   for(const [j,records] of wanted.hitsBySeries.entries()){
    const range=hits(b,String(j));assert.ok(range instanceof MaskedBarHitRange);
    assert.equal(range.length,records.length);
    for(const [i,t] of records.entries()){assert.equal(range.rowAt(i),t.source.pointIndex);assert.deepEqual(range.at(i),t);}
    let rank=0;
    for(let i=0;i<=rows[j].length;i++){assert.equal(range.rowRank(i),rank);if(i<rows[j].length&&rows[j][i].y!==null)rank++;}
    for(const t of [records[0],records[Math.floor(records.length/2)],records.at(-1)]){
     const g=t.geometry,x=g.x+g.width/2,y=g.y+g.height/2;
     assert.deepEqual(index.hitTest(x,y,0),{...t,distance:0});
    }
   }
   return wanted;
  }
  let rows=all.map(points=>points.slice(0,count)),f=fixture(cfg()),index=f.index();
  verify(f.built,index,rows);
  for(const [start,end] of [[count,count+31],[count+31,count+1061]]){
   const old=f.built,oldIndex=index,oldRows=rows;
   rs.forEach((r,j)=>r.appendMany(all[j].slice(start,end)));
   rows=all.map(points=>points.slice(end-count,end));
   f.update(cfg());index=f.index();
   verify(f.built,index,rows);
   const historical=verify(old,oldIndex,oldRows),expired=historical.hits[0],g=expired.geometry;
   const x=g.x+g.width/2,y=g.y+g.height/2;
   assert.deepEqual(oldIndex.hitTest(x,y,0),{...expired,distance:0});
   assert.equal(index.hitTest(x,y,0),undefined);
  }
 }
});

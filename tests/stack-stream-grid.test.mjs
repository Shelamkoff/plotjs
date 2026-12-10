import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,RingBuffer,createRegistry,createChartEngine,buildScene,createHitIndex,LinearScale} from '../dist/index.js';
import {buildCachedScene} from '../dist/scene.js';
import {createCachedHitIndex,carryStreamGrids,buildPackedGrid} from '../dist/hit.js';
import {sameProjectionKey} from '../dist/geometry-cache.js';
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
test('synchronized stacked FIFO projects only new rectangles and preserves compact hit ranges and buckets',()=>{
 const n=5000;
 for(const orientation of ['vertical','horizontal']){
  const makeRow=(i,j)=>({...row(i,j),x:i/100});
  const r=rings(n,makeRow),make=()=>spec(input(r),{orientation}),f=fixture(make()),first=f.index(),old=f.built;
  const grids=input(r).map(s=>f.grid(s.id).stream),keys=input(r).map(s=>f.entry(s.id).key);
  advance(r,n,11,makeRow);const next=make(),calls=maps(()=>f.update(next));
  assert.ok(calls<maps(()=>buildScene(next))/10,'projected '+calls);
  for(let i=0;i<3;i++){const id=String(i);assert.ok(sameProjectionKey(f.entry(id).key,keys[i]));assert.equal(f.grid(id).stream,grids[i]);}
  const index=f.index();
  for(let i=0;i<3;i++){const g=f.grid(String(i)).stream;assert.ok(g.base>0);assert.ok(g.bins.some((bin,j)=>bin&&bin===grids[i].bins[j]));inspect(g,f.built.scene.plot);}
  oracle(f.built,next);compare(index,f.built.scene);compare(first,old.scene);
 }
});
test('large stacked FIFO seeds detach across skipped queries without old endpoint or geometry references',()=>{
 const n=70000,r=rings(n),make=()=>spec(input(r)),f=fixture(make()),oldIndex=f.index(),old=f.built,grids=input(r).map(s=>f.grid(s.id).stream);
 let seeds;
 for(let t=0;t<3;t++){
  advance(r,n+t*10,10);f.update(make());
  const current=input(r).map(s=>f.grid(s.id));
  for(let i=0;i<3;i++){
   assert.ok(current[i].seed);assert.equal(current[i].stream,undefined);assert.equal(current[i].index,undefined);
   assert.equal(current[i].seed.bins,grids[i].bins);
   assert.ok(!('endpoints' in current[i].seed));
   if(seeds)assert.equal(current[i],seeds[i]);
  }
  seeds=current;
 }
 const index=f.index();for(let i=0;i<3;i++)inspect(f.grid(String(i)).stream,f.built.scene.plot);
 oracle(f.built,make());compare(index,f.built.scene);compare(oldIndex,old.scene);
});
test('gap-only FIFO updates preserve stacked mark identity and rebase source hits',()=>{
 const n=300,makeRow=(i,j)=>({x:i/1000,y:i===0||i>=n?null:j-1,size:i}),r=rings(n,makeRow),make=()=>spec(input(r)),f=fixture(make()),old=f.built,oldIndex=f.index();
 advance(r,n,1,makeRow);const next=make();f.update(next);
 for(let i=0;i<3;i++){assert.equal(f.built.scene.marks[i],old.scene.marks[i]);assert.ok(sameProjectionKey(f.entry(String(i)).key,old.geometry.get(String(i)).key));}
 const index=f.index();
 assert.equal(old.scene.hitTargets[0].source.pointIndex,1);assert.equal(f.built.scene.hitTargets[0].source.pointIndex,0);
 oracle(f.built,next);compare(index,f.built.scene);compare(oldIndex,old.scene);
});
test('unsynchronized accumulation, changed prefixes, layout changes and reverse sources invalidate dependent stacked grids',()=>{
 const n=1500,r=rings(n),make=()=>spec(input(r)),f=fixture(make());f.index();
 const old=f.built;advance(r,n,2);r[0].append(row(n+2,0));const next=make();f.update(next);
 for(let i=0;i<3;i++){assert.ok(!sameProjectionKey(f.entry(String(i)).key,old.geometry.get(String(i)).key));assert.equal(f.grid(String(i)),undefined);}
 oracle(f.built,next);compare(f.index(),f.built.scene);
 // Replace a later member with changed values and the same X while keeping
 // the previous members unchanged: exactly the unaffected prefix survives.
 const before=f.built,prior=next.series,changed=[...prior.slice(0,2),{...prior[2],data:columns(Array.from(prior[2].data,p=>({...p,y:p.y===null?null:-p.y})))}];
 f.update(spec(changed));assert.equal(f.built.scene.marks[0],before.scene.marks[0]);assert.equal(f.built.scene.marks[1],before.scene.marks[1]);
 assert.ok(!sameProjectionKey(f.entry('2').key,before.geometry.get('2').key));assert.equal(f.grid('2'),undefined);oracle(f.built,spec(changed));f.index();
 for(const cfg of [spec(input(r),{barLayout:'grouped'}),make(),spec(input(r),{hiddenIds:['0']}),make(),spec([...input(r)].reverse()),make()]){
  f.update(cfg);oracle(f.built,cfg);compare(f.index(),f.built.scene);
 }
 const prev=f.built;f.update(spec(old.stacks.get('0').members.map(m=>series(m.id,m.data))));
 for(let i=0;i<3;i++)assert.ok(!sameProjectionKey(f.entry(String(i)).key,prev.geometry.get(String(i)).key));compare(f.index(),f.built.scene);
});
test('a later recomposed frame cannot reuse a stale detached seed through subsequent synchronized advances',()=>{
 const n=70000,r=rings(n),make=()=>spec(input(r)),f=fixture(make());f.index();
 const initial=f.built;
 advance(r,n,1);f.update(make());assert.ok(f.grid('1').seed);
 const next=make();
 f.update({...next,series:[next.series[1],next.series[0],next.series[2]]});
 assert.equal(f.grid('1'),undefined);assert.equal(f.grid('0'),undefined);assert.equal(f.grid('2'),undefined);
 advance(r,n+1,1);const cfg=spec([input(r)[1],input(r)[0],input(r)[2]]);f.update(cfg);
 assert.equal(f.grid('1'),undefined);assert.ok(!sameProjectionKey(f.entry('1').key,initial.geometry.get('1').key));
 const index=f.index();oracle(f.built,cfg);compare(index,f.built.scene);
});
test('fragmented stacked sources reuse retained rectangles and compatible streamed grids',()=>{
 const n=40000,makeRow=(i,j)=>({x:i/1000,y:(i+j)%2?null:j-1,size:i}),r=rings(n,makeRow),make=()=>spec(input(r)),f=fixture(make());
 const first=f.index(),old=f.built;advance(r,n,10,makeRow);f.update(make());
 for(let i=0;i<3;i++)assert.ok(sameProjectionKey(f.entry(String(i)).key,old.geometry.get(String(i)).key));
 const index=f.index();for(let i=0;i<3;i++){const g=f.grid(String(i)).stream;assert.ok(g.base>0);inspect(g,f.built.scene.plot);}
 oracle(f.built,make());compare(index,f.built.scene);compare(first,old.scene);
});
test('projection changes reproject all rectangles and reset grid seeds; failures preserve committed lineage',()=>{
 const n=2000,r=rings(n),make=()=>spec(input(r));let recorded,fail=false;
 const chart=createChartEngine(make(),{render(scene){if(fail)throw Error('device');recorded=scene;},destroy(){}});
 const q=[300,200,100],hit=chart.hitTest(...q),old=recorded;
 advance(r,n,1);fail=true;assert.throws(()=>chart.update(make()),/device/);assert.equal(recorded,old);assert.deepEqual(chart.hitTest(...q),hit);
 fail=false;chart.update(make());assert.deepEqual(chart.getScene(),buildScene(rowSpec(make())));
 const f=fixture(make());f.index();advance(r,n+1,2);
 for(const extra of [{width:900},{orientation:'horizontal'},{xAxis:{domain:[0,100],viewport:[0,5]}},{hitTesting:false}]){
  const cfg=spec(input(r),extra);f.update(cfg);oracle(f.built,cfg);
  if(cfg.hitTesting){for(const id of ['0','1','2'])assert.equal(f.grid(id),undefined);compare(f.index(),f.built.scene);}
 }
 chart.destroy();
});
test('seeded synchronous and asynchronous changes preserve exact scene, grid memberships and draw-order ties',()=>{
 let seed=0x5ca151;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
 const n=400,r=rings(n),f=fixture(spec(input(r)));f.index();let end=n;
 for(let t=0;t<60;t++){
  const batch=1+Math.floor(rand()*10);advance(r,end,batch,(i,j)=>({x:i/1000,y:rand()<.25?null:Math.floor(rand()*21)-10,size:i}));end+=batch;
  const cfg=spec(input(r),{orientation:t%20<10?'vertical':'horizontal',hiddenIds:t%13===0?['1']:[],barLayout:t%17===0?'grouped':'stacked'});
  f.update(cfg);oracle(f.built,cfg);
  if(t%3===0){const idx=f.index();compare(idx,f.built.scene);for(const s of cfg.series){const g=f.grid(s.id)?.stream;if(g)inspect(g,f.built.scene.plot);}}
 }
});

test('streamed stack buckets retain exactly the live absolute ordinals and independent signed rectangle geometry',()=>{
 // Integer data and power-of-two plot dimensions make all category
 // centers, signed stack endpoints and cell calculations exact.
 const n=256,colors=['red','green','blue'],values=[2,3,-2];
 const point=(i,j)=>({x:i+1,y:(i+j)%11===0?null:values[j],size:i*3+j});
 let checked=0;
 for(const snapshotStorage of ['contiguous','segmented'])for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal';
  const rings=colors.map((_,j)=>{const ring=new RingBuffer(n,{snapshotStorage});ring.appendMany(Array.from({length:n},(_,i)=>point(i,j)));return ring;});
  let rows=colors.map((_,j)=>Array.from({length:n},(_,i)=>point(i,j))),base=[0,0,0],cursor=n;
  const make=()=>spec(rings.map((ring,j)=>series(String(j),ring.snapshot(),{style:{barWidth:4,fill:colors[j]}})),{
   width:horizontal?192:4160,height:horizontal?4160:192,
   insets:{left:32,right:32,top:32,bottom:32},orientation,
   xAxis:{domain:[0,512],viewport:[0,512]},yAxis:{domain:[-8,8],viewport:[-8,8]}
  });
  const f=fixture(make()),history=[];
  const plot={x:32,y:32,width:horizontal?128:4096,height:horizontal?4096:128};
  function expected(input){
   const maps=input.map(list=>new Map(list.map(p=>[p.x,p.y])));
   return input.map((list,j)=>list.flatMap((point,pointIndex)=>{
    if(point.y===null)return [];
    const negative=point.y<0;
    let from=0;
    for(let k=0;k<j;k++){
     const y=maps[k].get(point.x);
     if(y!=null&&(y<0)===negative)from+=y;
    }
    const to=from+point.y,category=32+8*point.x-2,span=Math.abs(to-from)*8;
    const geometry=horizontal?
     {kind:'rect',x:96+8*Math.min(from,to),y:category,width:span,height:4}:
     {kind:'rect',x:category,y:96-8*Math.max(from,to),width:4,height:span};
    return [{source:{kind:'cartesian',seriesId:String(j),pointIndex,point},geometry}];
   }));
  }
  function verify(built,index,grids,input,bases){
   const wanted=expected(input),all=wanted.flat();
   assert.deepEqual(built.scene.plot,plot);
   assert.deepEqual(built.scene.hitTargets,all);
   assert.deepEqual(built.scene.marks,wanted.map((hits,j)=>({type:'rects',color:colors[j],
    coordinates:Float64Array.from(hits.flatMap(({geometry:g})=>[g.x,g.y,g.width,g.height]))})));
   for(const [j,g] of grids.entries()){
    assert.equal(g.base,bases[j]);
    assert.equal(g.targets.length,wanted[j].length);
    const bins=Array.from({length:g.n*g.n},()=>[]),spill=[];
    // Use the fixture's independent rectangles and integer-scaled
    // endpoints, not buildPackedGrid/coverage from production.
    const cell=(p,start,span)=>Math.min(g.n-1,Math.max(0,Math.floor((p-start)*g.n/span)));
    for(const [i,target] of wanted[j].entries()){
     assert.deepEqual(g.targets.at(i),target);
     const r=target.geometry,l=cell(r.x,plot.x,plot.width),right=cell(r.x+r.width,plot.x,plot.width),
      t=cell(r.y,plot.y,plot.height),bottom=cell(r.y+r.height,plot.y,plot.height);
     if((right-l+1)*(bottom-t+1)>64)spill.push(bases[j]+i);
     else for(let y=t;y<=bottom;y++)for(let x=l;x<=right;x++)bins[y*g.n+x].push(bases[j]+i);
    }
    assert.equal(g.bins.length,bins.length);
    for(const [i,ids] of bins.entries())assert.deepEqual(Array.from(g.bins[i]??[]),ids,'bucket '+i);
    assert.deepEqual(Array.from(g.spill),spill);
    assert.equal(g.memberships,bins.reduce((sum,ids)=>sum+ids.length,spill.length));
   }
   // Closed rectangle edges and equal-distance ties are resolved by
   // later paint order. Query each visible member and old/new categories.
   function pick(x,y,tolerance){
    if(x<plot.x||x>plot.x+plot.width||y<plot.y||y>plot.y+plot.height)return undefined;
    let best;
    for(const target of all){
     const g=target.geometry,dx=Math.max(g.x-x,0,x-(g.x+g.width)),dy=Math.max(g.y-y,0,y-(g.y+g.height));
     const distance=Math.hypot(dx,dy);
     if(distance<=tolerance&&(!best||distance<=best.distance))best={...target,distance};
    }
    return best;
   }
   const categories=[1,2,3,input[0][0].x,input[0][1].x,input[0].at(-1).x];
   for(const x of categories)for(const y of [-3,-2,0,2,3,5,6]){
    const category=32+8*x,value=horizontal?96+8*y:96-8*y;
    const [px,py]=horizontal?[value,category]:[category,value];
    for(const tolerance of [0,2,16])assert.deepEqual(index.hitTest(px,py,tolerance),pick(px,py,tolerance));
   }
   assert.equal(index.hitTest(plot.x-1,plot.y,100),undefined);
   checked++;
  }
  function save(){
   const index=f.index(),grids=colors.map((_,j)=>f.grid(String(j)).stream);
   assert.ok(grids.every(Boolean),'expected three reusable streaming grids');
   const frame=[f.built,index,grids,rows,base];
   verify(...frame);history.push(frame);
  }
  save();
  for(const count of [1,3,7]){
   base=base.map((b,j)=>b+rows[j].slice(0,count).filter(p=>p.y!==null).length);
   const added=rings.map((ring,j)=>{const batch=Array.from({length:count},(_,i)=>point(cursor+i,j));ring.appendMany(batch);return batch;});
   rows=rows.map((list,j)=>list.slice(count).concat(added[j]));cursor+=count;
   f.update(make());save();
  }
  for(const frame of history)verify(...frame);
 }
 assert.equal(checked,32);
});

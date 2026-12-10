import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, createRegistry, SeriesRegistry, createChartEngine } from '../dist/index.js';

const pt = (x,y) => ({x,y});
const bar = (id,data,extra={}) => ({id,kind:'bar',data,...extra});
const spec = (series,extra={}) => ({width:640,height:320,series,...extra});
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, `${a} != ${b}`);
const rect = (scene,mark,index=0) => [...scene.marks[mark].coordinates.slice(index*4,index*4+4)];
const category = {scale:'category',categories:['A','B','C']};

test('horizontal bars preserve logical data, physical scales, ticks, and negative/zero extents',()=>{
  const scene=buildScene(spec([bar('a',[pt(0,-4),pt(1,0),pt(2,8)],{style:{barWidth:20}})],{orientation:'horizontal',xAxis:category}));
  assert.equal(scene.orientation,'horizontal');
  assert.deepEqual(scene.xScale.domain,[-4,8]);
  assert.deepEqual(scene.yTicks.map(t=>t.label),['A','B','C']);
  assert.ok(scene.yScale.map(0)<scene.yScale.map(2));
  const base=scene.xScale.map(0), negative=rect(scene,0),zero=rect(scene,0,1),positive=rect(scene,0,2);
  assert.deepEqual(negative,[scene.xScale.map(-4),scene.yScale.map(0)-10,base-scene.xScale.map(-4),20]);
  assert.deepEqual(zero,[base,scene.yScale.map(1)-10,0,20]);
  assert.deepEqual(positive,[base,scene.yScale.map(2)-10,scene.xScale.map(8)-base,20]);
});
test('horizontal orientation transposes arbitrary logical marks without mutating extension buffers',()=>{
  const original=new Float64Array([2,4,8,16]);
  const registry=createRegistry().register('custom',{build(){return [{type:'rects',coordinates:original,color:'red'}];}});
  const scene=buildScene(spec([{id:'l',kind:'line',data:[pt(0,0),pt(1,1)]},{id:'r',kind:'custom',data:[]}],{orientation:'horizontal'}),registry);
  assert.deepEqual([...scene.marks[0].coordinates],[scene.xScale.map(0),scene.yScale.map(0),scene.xScale.map(1),scene.yScale.map(1)]);
  assert.deepEqual(rect(scene,1),[4,2,16,8]);assert.deepEqual([...original],[2,4,8,16]);
  assert.throws(()=>buildScene(spec([],{orientation:'sideways'})),/orientation/i);
});
test('grouped heterogeneous widths, exact gaps and stable slots for absent data',()=>{
  const scene=buildScene(spec([
    bar('a',[pt(0,3),pt(2,4)],{style:{barWidth:10}}),
    bar('missing',[],{style:{barWidth:8}}),
    bar('b',[pt(0,2),pt(1,5),pt(2,null)],{style:{barWidth:20}}),
  ],{barLayout:'grouped',xAxis:category,theme:{barGap:3}}));
  const center=scene.xScale.map(0),a=rect(scene,0),b=rect(scene,1);
  near(a[0],center-22);near(b[0],center+2);assert.equal(a[2],10);assert.equal(b[2],20);
  near(rect(scene,0,1)[0]-scene.xScale.map(2),-22);
  near(rect(scene,1,1)[0]-scene.xScale.map(1),2);
  assert.deepEqual(scene.yScale.domain,[0,5]);
});
test('grouped bars include individual baselines, preserve overlay default and pad edge slots',()=>{
  const series=[bar('a',[pt(0,3),pt(1,4)],{baseline:1,style:{barWidth:16}}),bar('b',[pt(0,2),pt(1,1)],{baseline:-2,style:{barWidth:12}})];
  const scene=buildScene(spec(series,{barLayout:'grouped',theme:{barGap:6}}));
  assert.deepEqual(scene.yScale.domain,[-2,4]);near(rect(scene,0)[0],scene.plot.x);
  const b=rect(scene,1,1);near(b[0]+b[2],scene.plot.x+scene.plot.width);
  const overlay=buildScene(spec(series));near(rect(overlay,0)[0]+8,overlay.xScale.map(0));near(rect(overlay,1)[0]+6,overlay.xScale.map(0));
  const log=buildScene(spec([bar('a',[pt(0,10)],{baseline:1}),bar('b',[pt(0,100)],{baseline:2})],{barLayout:'grouped',yAxis:{scale:'log'}}));
  assert.deepEqual(log.yScale.domain,[1,100]);
});
test('signed stacks accumulate positive and negative values independently at exact X',()=>{
  const data=[bar('a',[pt(0,3),pt(1,-2),pt(2,null)]),bar('b',[pt(1,-4),pt(0,-5),pt(2,6)]),bar('c',[pt(0,7),pt(1,1),pt(2,2)]),bar('d',[pt(0,0),pt(1,-1)])];
  const before=JSON.stringify(data),scene=buildScene(spec(data,{barLayout:'stacked'}));
  assert.deepEqual(scene.yScale.domain,[-7,10]);
  const endpoints=[[0,3],[0,-2],[ -2,-6],[0,-5],[0,6],[3,10],[0,1],[6,8],[10,10],[-6,-7]];
  const projected=scene.marks.flatMap(m=>Array.from({length:m.coordinates.length/4},(_,i)=>[m.coordinates[i*4+1],m.coordinates[i*4+3]]));
  assert.equal(projected.length,endpoints.length);
  endpoints.forEach(([a,b],i)=>{const u=scene.yScale.map(a),v=scene.yScale.map(b);near(projected[i][0],Math.min(u,v));near(projected[i][1],Math.abs(u-v));});
  assert.equal(JSON.stringify(data),before);
});
test('independent stacks occupy adjacent slots and coexist with other series',()=>{
  const series=[bar('a',[pt(0,2)],{stack:'north'}),{id:'line',kind:'line',data:[pt(0,1),pt(1,3)]},bar('b',[pt(0,4)],{stack:'south',style:{barWidth:20}}),bar('c',[pt(0,5)],{stack:'north'}),bar('d',[pt(0,6)])];
  const scene=buildScene(spec(series,{barLayout:'stacked',orientation:'horizontal',theme:{barGap:5}}));
  assert.deepEqual(scene.xScale.domain,[0,7]);
  assert.equal(scene.marks[1].type,'polyline');
  near(rect(scene,0)[1],rect(scene,3)[1]);near(rect(scene,2)[1]-(rect(scene,0)[1]+12),5);near(rect(scene,4)[1]-(rect(scene,2)[1]+20),5);
  near(rect(scene,3)[0],scene.xScale.map(2));near(rect(scene,3)[2],scene.xScale.map(7)-scene.xScale.map(2));
});
test('stacked sum is measured before projection, compensated, and finite',()=>{
  const m=2**53;
  const scene=buildScene(spec([bar('a',[pt(0,m)]),bar('b',[pt(0,1)]),bar('c',[pt(0,1)])],{barLayout:'stacked'}));
  assert.deepEqual(scene.yScale.domain,[0,m+2]);
  const neg=buildScene(spec([bar('a',[pt(0,-m)]),bar('b',[pt(0,-1)]),bar('c',[pt(0,-1)])],{barLayout:'stacked'}));assert.deepEqual(neg.yScale.domain,[-m-2,0]);
  assert.throws(()=>buildScene(spec([bar('a',[pt(0,Number.MAX_VALUE)]),bar('b',[pt(0,Number.MAX_VALUE)])],{barLayout:'stacked'})),/stack.*finite|overflow/i);
  assert.throws(()=>buildScene(spec([bar('a',[pt(0,4)]),bar('b',[pt(0,4)])],{barLayout:'stacked',yAxis:{domain:[0,5]}})),/domain/i);
});
test('invalid bar layout combinations fail; empty layouts have no padding or artificial extent',()=>{
  const a=bar('a',[pt(0,1)]),b=bar('b',[pt(0,2)]);
  for(const mode of ['stacked','grouped']){
    assert.throws(()=>buildScene(spec([bar('a',[pt(0,1),pt(-0,null)])],{barLayout:mode})),/duplicate/i);
    assert.throws(()=>buildScene(spec([a,b],{barLayout:mode,theme:{barWidth:1000}})),/padding|span/i);
    const empty=buildScene(spec([bar('a',[pt(0,null)],{style:{barWidth:1e300}})],{barLayout:mode}));assert.deepEqual(empty.yScale.domain,[0,1]);assert.equal(empty.marks.length,0);
  }
  for(const [extras,error] of [
   [{barLayout:'bad'},{name:'TypeError',message:'Unknown bar layout'}],
   [{theme:{barGap:-1}},{name:'RangeError',message:'Expected a finite nonnegative number'}],
   [{barLayout:'stacked',yAxis:{scale:'log'}},{name:'RangeError',message:'Stacked bars require a linear value scale and zero baseline'}],
   [{barLayout:'stacked',yAxis:{scale:'time'}},{name:'RangeError',message:'Stacked bars require a linear value scale and zero baseline'}]
  ])assert.throws(()=>buildScene(spec([a,b],extras)),error);
  assert.throws(()=>buildScene(spec([{...a,baseline:1}],{barLayout:'stacked'})),/baseline/i);
  assert.throws(()=>buildScene(spec([a,{...b,style:{barWidth:8}}],{barLayout:'stacked'})),/width/i);
  assert.throws(()=>buildScene(spec([{...a,stack:''}],{barLayout:'stacked'})),{name:'TypeError',message:'Expected a nonempty string'});
  assert.throws(()=>buildScene(spec([{...a,stack:'x'}])),/stack/i);
  assert.throws(()=>buildScene(spec([{...a,kind:'line',stack:'x'}],{barLayout:'stacked'})),/stack/i);
  const custom=new SeriesRegistry().register('bar',{build(){return [];}});
  assert.throws(()=>buildScene(spec([a],{barLayout:'grouped'}),custom),/built-in/i);
  assert.equal(buildScene(spec([a]),custom).marks.length,0);
});
test('failed composition update does not commit or render',()=>{
  let renders=0,updates=0;
  const good=spec([bar('a',[pt(0,2)])],{hitTesting:true});
  const chart=createChartEngine(good,{render(){renders++;},destroy(){}});
  try{
    chart.on('update',()=>updates++);
    const frame=chart.getFrame(),scene=chart.getScene();
    const [x,y,w,h]=rect(scene,0),px=x+w/2,py=y+h/2;
    const hit=chart.hitTest(px,py,0);
    assert.deepEqual(hit.source.point,pt(0,2));
    const invalid=spec([bar('a',[pt(0,1),pt(0,2)])],{width:800,orientation:'horizontal',barLayout:'stacked',hitTesting:true});
    assert.throws(()=>chart.update(invalid),{name:'RangeError',message:/Duplicate X/});
    assert.equal(renders,1);assert.equal(updates,0);
    assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);
    assert.deepEqual(chart.hitTest(px,py,0),hit);
    chart.update({...good,series:[bar('a',[pt(0,5)])]});
    assert.equal(renders,2);assert.equal(updates,1);
    assert.notEqual(chart.getFrame(),frame);
    assert.deepEqual(chart.hitTest(px,py,0).source.point,pt(0,5));
  }finally{chart.destroy();}
});

test('seeded signed stacking preserves exact small integer endpoints in both orientations',()=>{
  let state=0x5badcafe; const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
  for(let trial=0;trial<100;trial++){
    const series=Array.from({length:6},(_,i)=>bar(String(i),Array.from({length:4},(_,x)=>pt(x,rand()%5===0?null:(rand()%201)-100))));
    for(const orientation of ['vertical','horizontal']){
      const scene=buildScene(spec(series,{barLayout:'stacked',orientation}));
      const totals=Array.from({length:4},()=>[0,0]);let mark=0;
      const vScale=orientation==='horizontal'?scene.xScale:scene.yScale;
      for(const s of series){let j=0;if(!s.data.some(p=>p.y!==null))continue;
        for(const p of s.data){if(p.y===null)continue;const lane=p.y<0?1:0;const from=totals[p.x][lane];const to=from+p.y;totals[p.x][lane]=to;
          const a=vScale.map(from),b=vScale.map(to),r=rect(scene,mark,j++);
          near(r[orientation==='horizontal'?0:1],Math.min(a,b));near(r[orientation==='horizontal'?2:3],Math.abs(a-b));
        }mark++;
      }
      assert.equal(mark,scene.marks.length);
    }
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene } from '../dist/index.js';
import { renderCanvas, createChart, createRadialChart, createCanvasTextMeasurer } from '../dist/canvas.js';

const spec = (extra={}) => ({width:640,height:320,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:1,y:1},{x:2,y:null},{x:3,y:3}]}],...extra});
function fixture() {
  const calls=[];
  const context = new Proxy({}, {get(target,key){if(key in target)return target[key];return (...args)=>calls.push([key,...args]);},set(target,key,value){calls.push([key,value]);target[key]=value;return true;}});
  return {calls,canvas:{width:300,height:150,getContext(type){assert.equal(type,'2d');return context;}}};
}
test('canvas maps rounded backing dimensions without skew or translation and clips the exact plot',()=>{
  for(const [width,height,ratio,backingWidth,backingHeight,plotWidth,plotHeight] of [[640,320,2,1280,640,552,272],[401,241,1.25,501,301,313,193]]){
    const {canvas,calls}=fixture();renderCanvas(canvas,buildScene(spec({width,height})),ratio);
    assert.deepEqual([canvas.width,canvas.height],[backingWidth,backingHeight]);
    const transform=['setTransform',backingWidth/width,0,0,backingHeight/height,0,0];
    assert.deepEqual(calls.filter(c=>c[0]==='setTransform'),[transform]);
    const clip=calls.findIndex(c=>c[0]==='clip'),arc=calls.findIndex(c=>c[0]==='arc');
    assert.ok(clip>0&&arc>clip);
    assert.deepEqual(calls[clip-1],['rect',64,16,plotWidth,plotHeight]);
    let depth=0;
    for(const c of calls){if(c[0]==='save')depth++;if(c[0]==='restore')assert.ok(--depth>=0);}
    assert.equal(depth,0);
  }
});
test('backing allocation is checked before modifying canvas',()=>{
  const {canvas,calls}=fixture();const s=buildScene(spec());
  for(const dpr of [0,NaN,Infinity,100])assert.throws(()=>renderCanvas(canvas,s,dpr),RangeError);
  assert.throws(()=>renderCanvas(canvas,buildScene(spec({width:5000,height:5000})),1),RangeError);
  assert.equal(canvas.width,300);assert.equal(canvas.height,150);assert.equal(calls.length,0);
});
test('invalid update preserves scene and canvas; destroy is idempotent',()=>{
  const {canvas,calls}=fixture();const chart=createChart(canvas,spec());const old=chart.getScene();const n=calls.length;
  assert.throws(()=>chart.update(spec({width:1})),{name:'RangeError',message:'Expected a finite positive number'});assert.deepEqual(chart.getScene(),old);assert.equal(calls.length,n);assert.equal(canvas.width,640);
  chart.update(spec({width:800}));assert.equal(chart.getScene().width,800);assert.equal(canvas.width,800);
  chart.destroy();chart.destroy();assert.throws(()=>chart.update(spec()),{name:'Error',message:'Chart has been destroyed'});assert.throws(()=>chart.getScene(),{name:'Error',message:'Chart has been destroyed'});assert.equal(canvas.width,800);
});
test('missing Canvas context is reported',()=>{
  const canvas={width:10,height:10,getContext(){return null;}};
  assert.throws(()=>createChart(canvas,spec()),/context/i);assert.equal(canvas.width,10);
});
for(const method of ['stroke','fill'])test(`Canvas ${method} failure preserves the committed frame, restores state and permits retry`,()=>{
  const {canvas,calls}=fixture(),ctx=canvas.getContext('2d'),chart=createChart(canvas,spec());
  const old=chart.getScene(),frame=chart.getFrame(),next=spec({width:700}),failure=Error('device failure');
  let attempts=0,updates=0;chart.on('update',()=>updates++);
  const original=ctx[method];
  try{
    ctx[method]=()=>{attempts++;calls.push(['failed-draw']);throw failure;};
    const start=calls.length;
    assert.throws(()=>chart.update(next),e=>e===failure);
    const failed=calls.slice(start),at=failed.findIndex(c=>c[0]==='failed-draw');
    assert.equal(attempts,1);assert.ok(at>=0);
    assert.equal(failed.slice(0,at).some(c=>c[0]==='clip'),method==='fill');
    let depth=0;
    for(const c of failed){if(c[0]==='save')depth++;if(c[0]==='restore')assert.ok(--depth>=0);}
    assert.equal(depth,0,'all saved drawing scopes must be restored on failure');
    assert.ok(failed.slice(at+1).some(c=>c[0]==='beginPath'),'transient path must be cleared on failure');
    assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),old);assert.equal(updates,0);
    ctx[method]=original;chart.update(next);
    assert.equal(chart.getFrame().width,700);assert.equal(canvas.width,700);assert.equal(updates,1);
  }finally{ctx[method]=original;chart.destroy();}
});
test('canvas rejects nonfinite transforms before changing backing size',()=>{
  const {canvas,calls}=fixture();
  const s=buildScene(spec({width:Number.MIN_VALUE,height:Number.MIN_VALUE,insets:{left:0,right:0,top:0,bottom:0},series:[]}));
  assert.throws(()=>renderCanvas(canvas,s),RangeError);
  assert.equal(canvas.width,300);assert.equal(calls.length,0);
});
test('Canvas respects shared axis tokens and zero-width grid',()=>{
  const {canvas,calls}=fixture();const s=buildScene(spec({theme:{gridWidth:0,axisWidth:3,tickGap:12}}));renderCanvas(canvas,s);
  const clip=calls.findIndex(c=>c[0]==='clip');const axes=calls.slice(0,clip);
  assert.equal(axes.filter(c=>c[0]==='stroke').length,1);assert.ok(axes.some(c=>c[0]==='lineWidth'&&c[1]===3));
  assert.ok(axes.some(c=>c[0]==='fillText'&&c[3]===s.plot.y+s.plot.height+12));assert.ok(axes.some(c=>c[0]==='fillText'&&c[2]===s.plot.x-12));
});
test('Canvas radial path winding, full and partial pies/donuts, shared target ownership',()=>{
 const {canvas,calls}=fixture();const config={width:400,height:300,kind:'donut',data:[{id:'a',value:1}]};
 const c=createRadialChart(canvas,config);assert.throws(()=>createChart(canvas,spec()),/owned/);
 let arcs=calls.filter(x=>x[0]==='arc');assert.equal(arcs.length,2);assert.equal(arcs[0][4],0);assert.equal(arcs[0][5],2*Math.PI);assert.equal(arcs[1][6],true);assert.ok(!calls.some(x=>x[0]==='fillText'));
 calls.length=0;c.update({...config,data:[{id:'a',value:1},{id:'b',value:2}]});arcs=calls.filter(x=>x[0]==='arc');assert.equal(arcs.length,4);assert.equal(arcs[1][6],true);
 calls.length=0;c.update({width:400,height:300,kind:'pie',data:[{id:'a',value:1},{id:'b',value:1}]});assert.equal(calls.filter(x=>x[0]==='arc').length,2);assert.ok(calls.some(x=>x[0]==='lineTo'&&x[1]===200&&x[2]===150));
 c.destroy();assert.throws(()=>createRadialChart(canvas,{...config,data:[{id:'a',value:-1}]}),{name:'RangeError',message:'Radial value must be finite and nonnegative'});createChart(canvas,spec()).destroy();
});
test('Canvas Bubble uses per-point radii',()=>{
 const {canvas,calls}=fixture();const s=buildScene(spec({series:[{id:'a',kind:'bubble',data:[{x:0,y:0,size:1},{x:1,y:1,size:4}],style:{radius:10}}]}));
 renderCanvas(canvas,s);assert.deepEqual(calls.filter(x=>x[0]==='arc').map(x=>x[3]),[5,10]);
});
test('Canvas secondary value axes draw their own lines and labels without secondary grid',()=>{
  for(const orientation of ['vertical','horizontal']){
    const {canvas,calls}=fixture();const s=buildScene(spec({orientation,yAxes:[{id:'a',format:v=>`A${v}`},{id:'b',offset:64,format:v=>`B${v}`}],series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:1,y:3}]},{id:'b',kind:'line',yAxis:'a',data:[{x:0,y:100},{x:1,y:200}]}]}));renderCanvas(canvas,s);
    const horizontal=orientation==='horizontal';
    const labels=calls.filter(c=>c[0]==='fillText'&&(c[1].startsWith('A')||c[1].startsWith('B')));
    assert.equal(labels.length,10);
    for(const axis of s.valueAxes.slice(1)){
      const p=axis.position,g=s.theme.tickGap;
      for(const tick of axis.ticks)assert.ok(labels.some(c=>c[1]===tick.label&&c[2]===(horizontal?tick.position:p+g)&&c[3]===(horizontal?p-g:tick.position)));
      assert.ok(calls.some(c=>c[0]==='moveTo'&&c[1]===(horizontal?s.plot.x:p)&&c[2]===(horizontal?p:s.plot.y)));
    }
    const gridStart=calls.findIndex(c=>c[0]==='strokeStyle'&&c[1]===s.theme.grid);const gridEnd=calls.findIndex((c,i)=>i>gridStart&&c[0]==='stroke');assert.equal(calls.slice(gridStart,gridEnd).filter(c=>c[0]==='moveTo').length,s.xTicks.length+s.yTicks.length);
  }
});

test('zoomed Canvas skips only safely separated rectangles and keeps independent draw order',()=>{
 const s=buildScene(spec({series:[],xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const {x,y,width,height}=s.plot,right=x+width,bottom=y+height;
 // The visible/crossing/near-edge rows, including zero width/height and
 // repeated translucent rectangles, must still be sent to Canvas.
 const rows=[
  [x-100,y+10,5,10],[x-1,y+10,5,10],[x+10,y+10,5,10],
  [right+100,y+10,5,10],[right+1,y+10,5,10],
  [x+20,y-100,5,10],[x+20,y-2,5,5],
  [x+30,bottom+100,5,10],[x+30,bottom+1,5,10],
  [x+10,y+10,5,10],[x+20,y+20,0,5],[x+30,y+30,5,0],
  [-(2**22),y+10,5,10],[x+10,2**22,5,10],
  [x-100,y+10,width+200,10]
 ];
 const mark={type:'rects',coordinates:Float64Array.from(rows.flat()),color:'rgba(1,2,3,.4)'};
 const scene={...s,marks:[mark]};
 const f=fixture();renderCanvas(f.canvas,scene,1.25);
 const draw=f.calls.slice(f.calls.findIndex(c=>c[0]==='clip')+1).filter(c=>c[0]==='fillRect').map(c=>c.slice(1));
 assert.deepEqual(draw,rows.filter((_,i)=>![0,3,5,7].includes(i)));
 const unzoomed={...scene,navigation:{...s.navigation,x:{...s.navigation.x,fullDomain:s.navigation.x.domain}}};
 const plain=fixture();renderCanvas(plain.canvas,unzoomed,1.25);
 assert.deepEqual(plain.calls.slice(plain.calls.findIndex(c=>c[0]==='clip')+1).filter(c=>c[0]==='fillRect').map(c=>c.slice(1)),rows);
});
test('Canvas viewport culling responds to named value axes and horizontal orientation without changing scene hits',()=>{
 for(const orientation of ['vertical','horizontal']){
  const rows=Array.from({length:1000},(_,i)=>({x:i/10,y:i%100}));
  const cfg=spec({orientation,hitTesting:true,xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},
   yAxes:[{id:'secondary',domain:[0,100],viewport:[40,60]}],
   series:[{id:'a',kind:'bar',data:rows,yAxis:'secondary',baseline:50,style:{barWidth:2}}]});
  const f=fixture(),chart=createChart(f.canvas,cfg);
  // Bars begin at a visible baseline, so even offscreen endpoints can
  // cross the clip; they must not be discarded based on the endpoint alone.
  const scene=chart.getScene();assert.deepEqual(scene,buildScene(cfg));
  const rects=f.calls.slice(f.calls.findIndex(c=>c[0]==='clip')+1).filter(c=>c[0]==='fillRect');
  assert.equal(rects.length,rows.length);
  chart.destroy();
 }
});

test('Canvas rectangle clipping keeps the native path at extreme logical coordinates or backing scales',()=>{
 const s=buildScene(spec({series:[],width:1000,height:500,xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 // Device bounds are small enough at this ratio, but logical x is outside
 // the conservative range. It must still be forwarded to the native host.
 const rects=[[-(2**21),200,20,20],[-100,200,20,20],[100,200,20,20]];
 const mark={type:'rects',coordinates:Float64Array.from(rects.flat()),color:'red'};
 const scene={...s,marks:[mark]},f=fixture();
 renderCanvas(f.canvas,scene,.125);
 const draw=()=>f.calls.slice(f.calls.findIndex(c=>c[0]==='clip')+1).filter(c=>c[0]==='fillRect').map(c=>c.slice(1));
 assert.deepEqual(draw(),[rects[0],rects[2]]);
 // Backing size is representable despite a very small transform.
 const huge=buildScene(spec({series:[],width:1e12,height:1e12,xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const far=[[-1e12,2e11,1e9,1e9],[2e11,2e11,1e9,1e9]];
 const g=fixture();renderCanvas(g.canvas,{...huge,marks:[{...mark,coordinates:Float64Array.from(far.flat())}]},1e-9);
 assert.equal(g.canvas.width,1000);assert.equal(g.canvas.height,1000);
 assert.deepEqual(g.calls.slice(g.calls.findIndex(c=>c[0]==='clip')+1).filter(c=>c[0]==='fillRect').map(c=>c.slice(1)),far);
});

test('zoomed Canvas retains every subpath of partially visible compound disk fills',()=>{
 const s=buildScene(spec({series:[],xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const {x,y,width,height}=s.plot,right=x+width,bottom=y+height;
 const diskRows=[[x-100,y+10,5],[x-3,y+10,5],[x+10,y+20,5],[right+100,y+10,5],[right+2,y+10,5],[x+20,y-100,5],[x+20,y-2,5],[x+30,bottom+100,5],[x+30,bottom+2,5],[x+10,y+20,5],[x-100,y+20,120]];
 for(const kind of ['dots','circles']){
  const rows=kind==='dots'?diskRows.slice(0,-1).map(([a,b])=>[a,b,5]):diskRows;
  const mark={type:kind,color:'rgba(1,2,3,.4)',...(kind==='dots'?{radius:5}:{}),coordinates:Float64Array.from(rows.flatMap(r=>kind==='dots'?r.slice(0,2):r))};
  const scene={...s,marks:[mark]},f=fixture();renderCanvas(f.canvas,scene,1.25);
  const draw=f.calls.slice(f.calls.findIndex(c=>c[0]==='clip')+1);
  assert.deepEqual(draw.filter(c=>c[0]==='arc').map(c=>c.slice(1,4)),rows);
  assert.equal(draw.filter(c=>c[0]==='fill').length,1);
  const extreme={...mark,coordinates:Float64Array.from([...mark.coordinates,...(kind==='dots'?[-(2**21),y]:[-(2**21),y,5])])};
  const g=fixture();renderCanvas(g.canvas,{...s,marks:[extreme]},.125);
  assert.equal(g.calls.filter(c=>c[0]==='arc').length,rows.length+1);
 }
});
test('Canvas skips only complete separated contours and respects stroke extent, crossing and extreme fallback',()=>{
 const s=buildScene(spec({series:[],xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const {x,y,width,height}=s.plot,right=x+width,bottom=y+height;
 const line=(coords,lineWidth=2)=>({type:'polyline',coordinates:Float64Array.from(coords),lineWidth,color:'red'});
 const polygon=coords=>({type:'polygon',coordinates:Float64Array.from(coords),color:'blue'});
 const marks=[
  line([x-100,y+10,x-50,y+30]),
  polygon([x-100,y+10,x-50,y+20,x-60,y+30]),
  line([x-100,y+20,right+100,y+30]),
  line([x-10,y+10,x-10,y+30],24),
  polygon([x-100,y+10,right+100,y+20,x-100,y+30]),
  line([x+10,bottom+100,x+20,bottom+50]),
  line([-(2**22),y+10,x-50,y+30]),
  line([x-100,y+10,x-50,y+30],2**22),
  polygon([x-100,y+10,x-60,y+20,x-50,y+30]),
  line([x+10,y+10,x+20,y+20])
 ];
 const f=fixture();renderCanvas(f.canvas,{...s,marks},1.25);
 const draw=f.calls.slice(f.calls.findIndex(c=>c[0]==='clip')+1);
 const survivors=marks.filter((_,i)=>![0,1,5,8].includes(i));
 assert.deepEqual(draw.filter(c=>c[0]==='moveTo').map(c=>c.slice(1)),survivors.map(m=>Array.from(m.coordinates.slice(0,2))));
 assert.equal(draw.filter(c=>c[0]==='stroke').length,5);
 assert.equal(draw.filter(c=>c[0]==='fill').length,1);
});
test('Canvas fully invisible disk marks do not fill and full-domain rendering is unchanged',()=>{
 const s=buildScene(spec({series:[],xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const {x,y}=s.plot,marks=[{type:'dots',coordinates:Float64Array.of(x-100,y+10,x-200,y+20),color:'red',radius:2},{type:'circles',coordinates:Float64Array.of(x-100,y+10,2,x-200,y+20,4),color:'blue'}];
 for(const zoomed of [true,false]){
  const f=fixture(),nav=s.navigation;
  const navigation=zoomed?nav:{...nav,x:{...nav.x,fullDomain:nav.x.domain}};
  renderCanvas(f.canvas,{...s,marks,navigation});
  assert.equal(f.calls.filter(c=>c[0]==='arc').length,zoomed?0:4);
  assert.equal(f.calls.filter(c=>c[0]==='fill').length,zoomed?0:2);
 }
});

test('Canvas preserves the whole disk path when bounds span different separated half-planes',()=>{
 const s=buildScene(spec({series:[],xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const {x,y,width,height}=s.plot;
 const marks=[{type:'dots',coordinates:Float64Array.of(x-100,y+10,x+width+100,y+10),color:'red',radius:2},
  {type:'circles',coordinates:Float64Array.of(x-100,y+10,2,x-200,y+20,250),color:'blue'},
  {type:'dots',coordinates:Float64Array.of(x-100,y+10,-(2**22),y+10),color:'green',radius:2}];
 const f=fixture();renderCanvas(f.canvas,{...s,marks});
 assert.equal(f.calls.filter(c=>c[0]==='arc').length,6);
 assert.equal(f.calls.filter(c=>c[0]==='fill').length,3);
});

test('Canvas endpoint rejection never substitutes for checking interior contour vertices and disk extents',()=>{
 const s=buildScene(spec({series:[],xAxis:{domain:[0,100],viewport:[40,60]},yAxis:{domain:[0,100]}}));
 const {x,y}=s.plot;
 const coords=Float64Array.of(x-100,y+10,x+10,y+20,x-120,y+30);
 const marks=[
  {type:'polyline',coordinates:coords,color:'red',lineWidth:2},
  {type:'polygon',coordinates:coords,color:'blue'},
  {type:'dots',coordinates:coords,color:'green',radius:2},
  {type:'circles',coordinates:Float64Array.of(x-100,y+10,2,x-120,y+20,140,x-120,y+30,2),color:'purple'}
 ];
 const f=fixture();renderCanvas(f.canvas,{...s,marks});
 const draw=f.calls.slice(f.calls.findIndex(c=>c[0]==='clip')+1);
 assert.equal(draw.filter(c=>c[0]==='stroke').length,1);
 assert.equal(draw.filter(c=>c[0]==='fill').length,3);
 assert.equal(draw.filter(c=>c[0]==='arc').length,6);
});

test('Canvas clears its transient current path after successful and failed drawing',()=>{
 const f=fixture(),ctx=f.canvas.getContext('2d'),begin=ctx.beginPath;
 let current=false;
 ctx.beginPath=()=>{current=false;begin?.();};
 const arc=ctx.arc;ctx.arc=(...args)=>{current=true;arc?.(...args);};
 const chart=createChart(f.canvas,spec());assert.equal(current,false);
 const fill=ctx.fill;
 ctx.fill=()=>{throw Error('fill failure');};
 assert.throws(()=>chart.update(spec()),/fill failure/);assert.equal(current,false);
 ctx.fill=fill;chart.update(spec());assert.equal(current,false);chart.destroy();
});

test('Canvas skips hidden axis text without dropping grid lines',()=>{
 const config=spec({xAxis:{ticks:25,format:v=>'X'+v},yAxis:{ticks:25,format:v=>'Y'+v}});
 const before=fixture(),after=fixture(),plain=buildScene(config),scene=buildScene({...config,axisLabelLayout:{measure:()=>({width:80,height:20}),minGap:5}});
 renderCanvas(before.canvas,plain);renderCanvas(after.canvas,scene);
 const grid=calls=>calls.slice(calls.findIndex(c=>c[0]==='strokeStyle'&&c[1]===plain.theme.grid),calls.findIndex(c=>c[0]==='stroke'));
 assert.deepEqual(grid(after.calls),grid(before.calls));
 const labels=after.calls.filter(c=>c[0]==='fillText').map(c=>c[1]);
 assert.deepEqual(labels,[...scene.xTicks,...scene.yTicks].filter(t=>t.labelVisible!==false).map(t=>t.label));
 assert.ok(labels.length<before.calls.filter(c=>c[0]==='fillText').length);
});
test('Canvas text measurer returns conservative centered metrics and restores context state on success or failure',()=>{
 const state={font:'12px serif',textAlign:'left',textBaseline:'alphabetic'},stack=[];
 const ctx={...state,save(){stack.push({font:this.font,textAlign:this.textAlign,textBaseline:this.textBaseline});},restore(){Object.assign(this,stack.pop());},
  measureText(label){assert.equal(label,'wide');assert.equal(this.font,'16px monospace');assert.equal(this.textAlign,'center');assert.equal(this.textBaseline,'middle');return {width:40,actualBoundingBoxLeft:23,actualBoundingBoxRight:18,actualBoundingBoxAscent:7,actualBoundingBoxDescent:5,fontBoundingBoxAscent:10,fontBoundingBoxDescent:6};}};
 const m=createCanvasTextMeasurer(ctx);
 assert.deepEqual(m('wide','16px monospace'),{width:46,height:20});
 for(const key of Object.keys(state))assert.equal(ctx[key],state[key]);
 ctx.measureText=()=>{throw Error('host measurement failed');};
 assert.throws(()=>m('wide','16px monospace'),/host measurement failed/);
 for(const key of Object.keys(state))assert.equal(ctx[key],state[key]);assert.equal(stack.length,0);
 ctx.measureText=()=>({width:40});
 assert.throws(()=>m('wide','16px monospace'),/axis label metrics/);
 assert.equal(stack.length,0);
});

test('Canvas uses the committed rotated label centers and angles, restoring transform on drawing failure',()=>{
 const config=spec({xAxis:{labelRotation:45},yAxis:{labelRotation:-90},axisLabelLayout:{measure:()=>({width:64,height:20}),autoInsets:true}});
 const f=fixture(),scene=buildScene(config),ctx=f.canvas.getContext('2d');
 renderCanvas(f.canvas,scene);
 const expected=[...scene.xTicks,...scene.yTicks].filter(t=>t.labelVisible!==false);
 assert.deepEqual(f.calls.filter(c=>c[0]==='translate').map(c=>c.slice(1)),expected.map(t=>[t.labelPlacement.x,t.labelPlacement.y]));
 assert.deepEqual(f.calls.filter(c=>c[0]==='rotate').map(c=>c[1]),expected.map(t=>t.labelPlacement.rotation*Math.PI/180));
 assert.deepEqual(f.calls.filter(c=>c[0]==='fillText').map(c=>c.slice(1)),expected.map(t=>[t.label,0,0]));
 f.calls.length=0;ctx.fillText=()=>{throw Error('rotated text failure');};
 assert.throws(()=>renderCanvas(f.canvas,scene),/rotated text failure/);
 assert.equal(f.calls.filter(c=>c[0]==='save').length,f.calls.filter(c=>c[0]==='restore').length);
});

test('Canvas draws shortened text in legacy and rotated modes without modifying original labels',()=>{
 for(const labelRotation of [0,45]){
  const config=spec({xAxis:{ticks:3,format:v=>'abcdef'+v,labelMaxWidth:30,labelRotation},axisLabelLayout:{measure:label=>({width:10*label.length,height:16}),autoInsets:true}});
  const f=fixture(),scene=buildScene(config);renderCanvas(f.canvas,scene);
  const visible=[...scene.xTicks,...scene.yTicks].filter(t=>t.labelVisible!==false);
  assert.deepEqual(f.calls.filter(c=>c[0]==='fillText').map(c=>c[1]),visible.map(t=>t.displayLabel??t.label));
  assert.ok(scene.xTicks.every(t=>t.label.startsWith('abcdef')&&t.displayLabel==='ab…'));
 }
 const hidden=buildScene(spec({xAxis:{format:()=> 'long',labelMaxWidth:0},axisLabelLayout:{measure:label=>({width:10*label.length,height:16})}})),f=fixture();
 renderCanvas(f.canvas,hidden);assert.ok(!f.calls.some(c=>c[0]==='fillText'&&c[1]==='long'));
});

test('adaptive grid draws only retained primary ticks; hidden labels do not change grid lines',()=>{
 const config=spec({xAxis:{ticks:'auto',tickSpacing:55},yAxis:{ticks:'auto',tickSpacing:60},yAxes:[{id:'extra',ticks:'auto',tickSpacing:30}],axisLabelLayout:{measure:()=>({width:200,height:100}),minGap:6}});
 const s=buildScene(config),f=fixture();renderCanvas(f.canvas,s);
 const start=f.calls.findIndex(c=>c[0]==='strokeStyle'&&c[1]===s.theme.grid),end=f.calls.findIndex((c,i)=>i>start&&c[0]==='stroke');
 const grid=f.calls.slice(start,end);
 assert.equal(grid.filter(c=>c[0]==='moveTo').length,s.xTicks.length+s.yTicks.length);
 assert.equal(grid.filter(c=>c[0]==='lineTo').length,s.xTicks.length+s.yTicks.length);
 assert.deepEqual(grid.filter(c=>c[0]==='moveTo').map(c=>c.slice(1)),[...s.xTicks.map(t=>[t.position,s.plot.y]),...s.yTicks.map(t=>[s.plot.x,t.position])]);
 assert.ok([...s.xTicks,...s.yTicks].some(t=>t.labelVisible===false));
});

test('Canvas keeps a rounded-full partial sector on two connected arcs, not a full-ring shortcut',async()=>{
 const {buildRadialScene}=await import('../dist/index.js'),tau=2*Math.PI;
 for(const startAngle of [1,1.5,2,3]){
  for(const kind of ['pie','donut']){
   const {canvas,calls}=fixture();
   const config={width:400,height:300,startAngle,kind,hitTesting:true,data:[{id:'tiny',value:2**-54},{id:'rest',value:1}]};
   const scene=buildRadialScene(config);
   assert.equal(scene.marks.length,2);
   const [x,y,inner,outer,start,sweep]=scene.marks[1].coordinates,end=start+sweep,mid=start+sweep/2;
   assert.ok(sweep<tau);assert.equal(end-start,tau,'fixture must reach rounded full-turn subtraction');
   renderCanvas(canvas,scene);
   const arcs=calls.filter(c=>c[0]==='arc'),tinyCount=kind==='donut'?2:1,rest=arcs.slice(tinyCount);
   const forward=[['arc',x,y,outer,start,mid],['arc',x,y,outer,mid,end]];
   assert.deepEqual(rest,kind==='donut'?[...forward,['arc',x,y,inner,end,mid,true],['arc',x,y,inner,mid,start,true]]:forward);
   assert.ok(rest.every(c=>Math.abs(c[5]-c[4])<tau));
   const close=calls.map(c=>c[0]).lastIndexOf('closePath'),open=calls.map(c=>c[0]).lastIndexOf('moveTo');
   assert.ok(open<close);
   assert.deepEqual(calls[open],['moveTo',x+outer*Math.cos(start%tau),y+outer*Math.sin(start%tau)]);
   assert.ok(calls.slice(open,close).some(c=>c[0]==='lineTo'&&c[1]===(inner>0?x+inner*Math.cos(end%tau):x)&&c[2]===(inner>0?y+inner*Math.sin(end%tau):y)));
   // Actual full-ring sentinel remains the old independent-circle path.
   calls.length=0;renderCanvas(canvas,buildRadialScene({...config,data:[{id:'full',value:1}]}));
   assert.deepEqual(calls.filter(c=>c[0]==='arc'),kind==='donut'?[['arc',x,y,outer,0,tau],['arc',x,y,inner,tau,0,true]]:[['arc',x,y,outer,0,tau]]);
  }
 }
});

test('Canvas explicit radial connections use canonical cardinal and wrapped rays',async()=>{
 const {buildRadialScene}=await import('../dist/index.js');
 const {canvas,calls}=fixture();
 const scene=buildRadialScene({kind:'donut',width:400,height:400,startAngle:3*Math.PI/2,data:[{id:'a',value:1},{id:'b',value:1},{id:'c',value:1},{id:'d',value:1}]});
 renderCanvas(canvas,scene);
 const [cx,cy,r,R]=scene.marks[0].coordinates;
 // At 3PI/2 the uncorrected cos would displace a representable X.
 assert.notEqual(cx+R*Math.cos(3*Math.PI/2),cx);
 assert.deepEqual(calls.filter(c=>c[0]==='moveTo'),[
  ['moveTo',cx,cy-R],['moveTo',cx+R,cy],['moveTo',cx,cy+R],['moveTo',cx-R,cy]
 ]);
 assert.deepEqual(calls.filter(c=>c[0]==='lineTo'),[
  ['lineTo',cx+r,cy],['lineTo',cx,cy+r],['lineTo',cx-r,cy],['lineTo',cx,cy-r]
 ]);
 // Native angles and ordinary forward/reverse arc counts stay unchanged.
 assert.equal(calls.filter(c=>c[0]==='arc').length,8);
});

test('Canvas clears the backing bitmap through exactly one reset strategy, without a redundant transformed clear',()=>{
 const s=buildScene(spec({theme:{background:'rgba(30,60,90,.25)'}}));
 for(const mode of ['resize','reset','width-fallback']){
  const {canvas,calls}=fixture(),ctx=canvas.getContext('2d');
  let width=mode==='resize'?300:s.width,height=mode==='resize'?150:s.height;
  Object.defineProperties(canvas,{
   width:{get(){return width;},set(v){width=v;calls.push(['width-reset',v]);}},
   height:{get(){return height;},set(v){height=v;calls.push(['height-reset',v]);}}
  });
  if(mode==='width-fallback')Object.defineProperty(ctx,'reset',{value:undefined});
  renderCanvas(canvas,s);
  const resets=calls.filter(c=>['reset','width-reset','height-reset'].includes(c[0])).map(c=>c[0]);
  assert.deepEqual(resets,mode==='resize'?['width-reset','height-reset']:mode==='reset'?['reset']:['width-reset']);
  assert.ok(calls.findIndex(c=>c[0]==='setTransform')>calls.findIndex(c=>c[0]===resets.at(-1)));
  assert.equal(calls.filter(c=>c[0]==='clearRect').length,0);
  assert.ok(calls.some(c=>c[0]==='fillRect'&&c[1]===0&&c[2]===0&&c[3]===s.width&&c[4]===s.height));
 }
});

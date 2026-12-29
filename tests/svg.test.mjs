import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, createRegistry } from '../dist/index.js';
import { renderSvg, createChart, createRadialChart } from '../dist/svg.js';
const NS='http://www.w3.org/2000/svg';
function fixture(){
  const doc={createElementNS(namespace,tag){assert.equal(namespace,NS);return node(tag);}};
  function node(tag){
    const attrs=new Map(),children=[],style=new Proxy({color:'',font:''},{set(t,k,v){if(typeof v==='string'&&!v.startsWith('invalid')&&!v.includes('url('))t[k]=v;return true;}});
    return {tag,localName:tag,namespaceURI:NS,ownerDocument:doc,attrs,children,style,textContent:'',setAttribute(k,v){attrs.set(k,v);},append(...nodes){children.push(...nodes);},replaceChildren(...nodes){children.splice(0,children.length,...nodes);}};
  }
  return node('svg');
}
const all=(n,tag)=>[...(n.tag===tag?[n]:[]),...n.children.flatMap(c=>all(c,tag))];
const spec=(extra={})=>({width:640,height:320,series:[{id:'a',kind:'area',data:[{x:0,y:-1},{x:1,y:3}]},{id:'b',kind:'bar',data:[{x:0,y:2},{x:1,y:1}]},{id:'c',kind:'scatter',data:[{x:0.5,y:1}]}],...extra});
test('SVG consumes scene geometry, creates explicit clipping, and renders every mark type',()=>{
  const svg=fixture(),scene=buildScene(spec());renderSvg(svg,scene);
  assert.equal(svg.attrs.get('viewBox'),'0 0 640 320');
  const inner=all(svg,'svg')[1];assert.equal(inner.attrs.get('overflow'),'hidden');
  const {x,y,width,height}=scene.plot;assert.equal(inner.attrs.get('viewBox'),`${x} ${y} ${width} ${height}`);
  const paths=all(inner,'path'),rects=all(inner,'rect');assert.equal(paths.length,3);assert.equal(rects.length,2);
  assert.ok(paths[0].attrs.get('d').endsWith('Z'));assert.equal(paths[0].attrs.get('fill'),'currentColor');assert.equal(paths[1].attrs.get('fill'),'none');assert.equal(paths[1].attrs.get('stroke'),'currentColor');assert.ok(paths[2].attrs.get('d').includes('A'));
  const firstRect=scene.marks.find(m=>m.type==='rects').coordinates;
  assert.equal(rects[0].attrs.get('x'),String(firstRect[0]));assert.equal(rects[0].attrs.get('width'),String(firstRect[2]));
});
test('axis labels remain literal text and paint servers are not interpreted',()=>{
  const svg=fixture(),label='<script>alert(1)</script>';
  renderSvg(svg,buildScene(spec({xAxis:{format:()=>label}})));
  assert.ok(all(svg,'text').some(n=>n.textContent===label));assert.equal(all(svg,'script').length,0);
  const previous=svg.children[0];assert.throws(()=>renderSvg(svg,buildScene(spec({theme:{background:'url(https://example.com/a.svg)'}}))),TypeError);
  assert.equal(svg.children[0],previous);
});
test('SVG rejects duplicate ownership and releases on destroy or initial failure',()=>{
  const svg=fixture(),chart=createChart(svg,spec());
  assert.throws(()=>createChart(svg,spec()),/owned/);
  const old=svg.children[0];assert.throws(()=>chart.update(spec({theme:{font:'invalid-font'}})),TypeError);assert.equal(svg.children[0],old);assert.equal(chart.getScene().width,640);
  chart.update(spec({width:800}));assert.equal(svg.attrs.get('width'),'800');assert.equal(chart.getScene().width,800);
  chart.destroy();chart.destroy();assert.throws(()=>chart.update(spec()),{name:'Error',message:'Chart has been destroyed'});assert.equal(svg.attrs.get('width'),'800');
  assert.throws(()=>createChart(svg,spec({theme:{axis:'invalid-color'}})),TypeError);createChart(svg,spec()).destroy();
});
test('invalid SVG target and unrepresentable dot geometry reject without replacing target',()=>{
  const svg=fixture(),wrong=fixture();wrong.namespaceURI='http://www.w3.org/1999/xhtml';assert.throws(()=>createChart(wrong,spec()),TypeError);
  renderSvg(svg,buildScene(spec()));const previous=svg.children[0];
  const registry=createRegistry().register('extreme',{build(){return [{type:'dots',coordinates:new Float64Array([Number.MAX_VALUE,0]),color:'red',radius:Number.MAX_VALUE}];}});
  const scene=buildScene({...spec(),series:[{id:'x',kind:'extreme',data:[]}]},registry);
  assert.throws(()=>renderSvg(svg,scene),RangeError);assert.equal(svg.children[0],previous);
});
test('SVG respects shared axis tokens',()=>{
  const svg=fixture(),scene=buildScene(spec({theme:{gridWidth:0,axisWidth:3,tickGap:12}}));renderSvg(svg,scene);
  const grid=all(svg,'path').find(n=>n.attrs.get('data-plotjs-role')==='grid');
  const frame=all(svg,'path').find(n=>n.attrs.get('data-plotjs-role')==='frame');
  assert.equal(grid.attrs.get('stroke-width'),'0');assert.equal(frame.attrs.get('stroke-width'),'3');
  assert.ok(all(svg,'text').some(n=>n.attrs.get('y')===String(scene.plot.y+scene.plot.height+12)));
  assert.ok(all(svg,'text').some(n=>n.attrs.get('x')===String(scene.plot.x-12)));
});
test('SVG full donut uses eight quarter arcs with reversed inner winding, partial sectors split large arcs',()=>{
 const svg=fixture(),config={width:400,height:300,kind:'donut',data:[{id:'a',value:1}]};
 const chart=createRadialChart(svg,config);assert.throws(()=>createChart(svg,spec()),/owned/);
 let paths=all(svg,'path');assert.equal(paths.length,1);let d=paths[0].attrs.get('d');assert.equal((d.match(/A/g)||[]).length,8);assert.equal((d.match(/ 0 0 1 /g)||[]).length,4);assert.equal((d.match(/ 0 0 0 /g)||[]).length,4);assert.equal(all(svg,'text').length,0);
 chart.update({...config,data:[{id:'a',value:1},{id:'b',value:1e-15}]});paths=all(svg,'path');assert.equal((paths[0].attrs.get('d').match(/A/g)||[]).length,8);
 chart.update({width:400,height:300,kind:'pie',data:[{id:'a',value:1},{id:'b',value:3}]});paths=all(svg,'path');assert.equal(paths.length,2);assert.equal((paths[0].attrs.get('d').match(/A/g)||[]).length,1);assert.equal((paths[1].attrs.get('d').match(/A/g)||[]).length,2);assert.ok(paths[0].attrs.get('d').endsWith('L200 150Z'));
 chart.destroy();assert.throws(()=>createRadialChart(svg,{...config,data:[{id:'x',value:1,color:'invalid-color'}]}),{name:'TypeError',message:'Invalid SVG color: invalid-color'});createChart(svg,spec()).destroy();
});
test('SVG Bubble path radii correspond to Canvas geometry',()=>{
 const svg=fixture(),scene=buildScene(spec({series:[{id:'a',kind:'bubble',style:{radius:10},data:[{x:0,y:0,size:1},{x:1,y:1,size:4}]}]}));renderSvg(svg,scene);const d=all(svg,'path').find(x=>x.attrs.get('data-plotjs-role')==='circles').attrs.get('d');assert.ok(d.includes('A5 5 ')&&d.includes('A10 10 '));
});
test('SVG secondary axis labels and lines match scene, secondary ticks do not add grid lines',()=>{
  for(const orientation of ['vertical','horizontal']){
    const svg=fixture(),s=buildScene(spec({orientation,yAxes:[{id:'a',format:v=>`A${v}`},{id:'b',offset:64,format:v=>`B${v}`}]}));renderSvg(svg,s);
    const horizontal=orientation==='horizontal';
    const labels=all(svg,'text');
    for(const axis of s.valueAxes.slice(1)){
      const p=axis.position,g=s.theme.tickGap;
      for(const tick of axis.ticks){const text=labels.find(n=>n.textContent===tick.label);assert.ok(text);assert.equal(text.attrs.get('x'),String(horizontal?tick.position:p+g));assert.equal(text.attrs.get('y'),String(horizontal?p-g:tick.position));assert.equal(text.attrs.get('text-anchor'),horizontal?'middle':'start');}
    }
    const frame=all(svg,'path').find(n=>n.attrs.get('data-plotjs-role')==='frame');assert.equal((frame.attrs.get('d').match(/M/g)||[]).length,4);
    const grid=all(svg,'path').find(n=>n.attrs.get('data-plotjs-role')==='grid');assert.equal((grid.attrs.get('d').match(/M/g)||[]).length,s.xTicks.length+s.yTicks.length);
  }
});

test('SVG shares the near-full partial Canvas endpoints and midpoint without using full-ring flags',async()=>{
 const {buildRadialScene}=await import('../dist/index.js'),tau=2*Math.PI;
 for(const kind of ['pie','donut']){
  const svg=fixture(),scene=buildRadialScene({width:400,height:300,startAngle:1,kind,data:[{id:'tiny',value:2**-54},{id:'rest',value:1}]});
  const [x,y,inner,outer,start,sweep]=scene.marks[1].coordinates,end=start+sweep,mid=start+sweep/2;
  assert.ok(sweep<tau);assert.equal(end-start,tau);
  const point=(r,a)=>`${x+r*Math.cos(a%tau)} ${y+r*Math.sin(a%tau)}`;
  const arc=(r,a,clockwise)=>`A${r} ${r} 0 0 ${clockwise} ${point(r,a)}`;
  const quarter=start+sweep/4,threeQuarters=start+sweep*.75;
  const expected=`M${point(outer,start)}`+arc(outer,quarter,1)+arc(outer,mid,1)+arc(outer,threeQuarters,1)+arc(outer,end,1)+(inner>0?`L${point(inner,end)}`+arc(inner,threeQuarters,0)+arc(inner,mid,0)+arc(inner,quarter,0)+arc(inner,start,0)+'Z':`L${x} ${y}Z`);
  renderSvg(svg,scene);
  const paths=all(svg,'path').filter(p=>p.attrs.get('data-plotjs-role')==='sector');
  assert.equal(paths.length,2);assert.equal(paths[1].attrs.get('d'),expected);
 }
});

test('SVG paths use exact shared cardinal endpoints through the binary64 turn seam',async()=>{
 const {buildRadialScene}=await import('../dist/index.js'),svg=fixture();
 const scene=buildRadialScene({kind:'donut',width:400,height:400,startAngle:3*Math.PI/2,data:[{id:'a',value:1},{id:'b',value:1},{id:'c',value:1},{id:'d',value:1}]});
 renderSvg(svg,scene);
 const [cx,cy,r,R]=scene.marks[0].coordinates;
 const points=(radius)=>[[cx,cy-radius],[cx+radius,cy],[cx,cy+radius],[cx-radius,cy]];
 const outer=points(R),inner=points(r);
 const paths=all(svg,'path').filter(p=>p.attrs.get('data-plotjs-role')==='sector');
 assert.equal(paths.length,4);
 for(let i=0;i<4;i++){
  const j=(i+1)%4;
  assert.equal(paths[i].attrs.get('d'),`M${outer[i].join(' ')}A${R} ${R} 0 0 1 ${outer[j].join(' ')}L${inner[j].join(' ')}A${r} ${r} 0 0 0 ${inner[i].join(' ')}Z`);
 }
});

/** Independent SVG circular endpoint-to-center conversion in scaled
 * coordinates. The SVG radius correction is included if a chord
 * exceeds the nominal diameter. No production angle helpers. */
function circularArcs(path){
 const arcs=[];
 let previous,subpath;
 for(const token of path.match(/[MALZ][^MALZ]*/g)??[]){
  const command=token[0],args=token.slice(1).trim().split(/\s+/).filter(Boolean).map(Number);
  if(command==='M'){previous=args;subpath=args;}
  else if(command==='L'){previous=args;}
  else if(command==='Z'){previous=subpath;}
  else{
   const [r,ry,rotation,large,clockwise,x,y]=args;
   assert.equal(args.length,7);assert.equal(r,ry);assert.equal(rotation,0);
   const dx=(previous[0]-x)/2,dy=(previous[1]-y)/2;
   const lambda=(dx/r)**2+(dy/r)**2;
   assert.ok(lambda>0,'large-sweep arc must not collapse to a coincident chord');
   const coefficient=(large===clockwise?-1:1)*Math.sqrt(Math.max(0,(1-lambda)/lambda));
   const cx=(previous[0]+x)/2+coefficient*dy,cy=(previous[1]+y)/2-coefficient*dx;
   arcs.push({r,large,clockwise,lambda,cx,cy,correctedRadius:r*Math.max(1,Math.sqrt(lambda))});
   previous=[x,y];
  }
 }
 return arcs;
}
test('long radial SVG arcs avoid the near-antipodal center reconstruction instability',async()=>{
 const {buildRadialScene}=await import('../dist/index.js'),tau=2*Math.PI;
 let checked=0;
 const origins=[5.477052632268445,.2,1.3,3.8,Math.PI,0,3*Math.PI/2];
 for(let i=0;i<80;i++)origins.push((i+.37)*tau/80);
 for(const origin of origins)for(const kind of ['pie','donut']){
  for(const values of [[1],[1,1],[1,1+2**-50],[1,2**-50],[1,3],[7,1]]){
   const svg=fixture(),scene=buildRadialScene({width:400,height:400,startAngle:origin,kind,data:values.map((value,i)=>({id:String(i),value}))});
   renderSvg(svg,scene);
   const paths=all(svg,'path').filter(p=>p.attrs.get('data-plotjs-role')==='sector');
   for(const [i,mark] of scene.marks.entries()){
    const [x,y,inner,outer,start,sweep]=mark.coordinates;
    if(sweep<=3*Math.PI/4)continue;
    const arcs=circularArcs(paths[i].attrs.get('d'));
    const count=sweep>3*Math.PI/2?4:2;
    assert.equal(arcs.length,count*(inner>0?2:1));
    for(const [j,arc] of arcs.entries()){
     assert.equal(arc.r,j<count?outer:inner);
     assert.equal(arc.large,0);assert.equal(arc.clockwise,j<count?1:0);
     assert.ok(arc.lambda<=.86,'native chord is separated from the diameter');
     assert.equal(arc.correctedRadius,arc.r);
     assert.ok(Math.hypot(arc.cx-x,arc.cy-y)<=arc.r*1e-12,JSON.stringify({origin,kind,sweep,arc,x,y}));
     checked++;
    }
   }
  }
 }
 assert.ok(checked>=4000);
});

test('SVG preserves the positive inner contour when adding its radius to the global center loses all four endpoints',async()=>{
 const {buildRadialScene,createHitIndex}=await import('../dist/index.js'),svg=fixture();
 const cfg={kind:'donut',width:400,height:400,startAngle:0,innerRadiusRatio:2**-60,hitTesting:true,data:[{id:'one',value:1}]};
 const scene=buildRadialScene(cfg),[cx,cy,r,R]=scene.marks[0].coordinates;
 assert.ok(r>0&&r<R);
 for(const sign of [-1,1]){assert.equal(cx+sign*r,cx);assert.equal(cy+sign*r,cy);}
 renderSvg(svg,scene);
 const path=all(svg,'path')[0];
 assert.equal(path.attrs.get('transform'),`translate(${cx} ${cy})`);
 const ring=(radius,clockwise)=>`M${radius} 0A${radius} ${radius} 0 0 ${clockwise} 0 ${clockwise?radius:-radius}A${radius} ${radius} 0 0 ${clockwise} ${-radius} 0A${radius} ${radius} 0 0 ${clockwise} 0 ${clockwise?-radius:radius}A${radius} ${radius} 0 0 ${clockwise} ${radius} 0Z`;
 assert.equal(path.attrs.get('d'),ring(R,1)+ring(r,0));
 for(const arc of circularArcs(path.attrs.get('d'))){
  assert.ok(Math.hypot(arc.cx,arc.cy)<=arc.r*1e-12);
  assert.equal(arc.correctedRadius,arc.r);
 }
 assert.equal(createHitIndex(scene).hitTest(cx,cy,0),undefined);
 assert.equal(createHitIndex(scene).hitTest(cx+R/2,cy,0)?.source.datum.id,'one');
});
test('displaced partial sectors keep local radial boundaries, shared seams and the original center translation',async()=>{
 const {buildRadialScene}=await import('../dist/index.js');
 for(const [width,height] of [[2**53,4],[4,2**53],[2**40,4],[4,2**40]]){
  const cfg={kind:'donut',width,height,startAngle:3*Math.PI/2,innerRadiusRatio:.125,insets:{left:0,right:0,top:0,bottom:0},data:Array.from({length:4},(_,i)=>({id:String(i),value:1}))};
  const scene=buildRadialScene(cfg),svg=fixture();
  const [cx,cy,r,R]=scene.marks[0].coordinates;
  renderSvg(svg,scene);
  const outer=[[0,-R],[R,0],[0,R],[-R,0]],inner=[[0,-r],[r,0],[0,r],[-r,0]],paths=all(svg,'path');
  assert.equal(paths.length,4);
  for(let i=0;i<4;i++){
   const j=(i+1)%4,path=paths[i],expected=`M${outer[i].join(' ')}A${R} ${R} 0 0 1 ${outer[j].join(' ')}L${inner[j].join(' ')}A${r} ${r} 0 0 0 ${inner[i].join(' ')}Z`;
   assert.equal(path.attrs.get('transform'),`translate(${cx} ${cy})`);
   assert.equal(path.attrs.get('d'),expected);
   for(const arc of circularArcs(expected))assert.ok(Math.hypot(arc.cx,arc.cy)<=arc.r*1e-12);
  }
  assert.equal(svg.attrs.get('viewBox'),`0 0 ${width} ${height}`);
  const pie=buildRadialScene({...cfg,kind:'pie',innerRadiusRatio:undefined});
  renderSvg(svg,pie);
  for(const path of all(svg,'path')){
   assert.equal(path.attrs.get('transform'),`translate(${cx} ${cy})`);
   assert.ok(path.attrs.get('d').endsWith('L0 0Z'));
  }
 }
});
test('ordinary SVG sectors remain in chart coordinates and local fallback is isolated to affected frames',()=>{
 const svg=fixture(),cfg={kind:'donut',width:400,height:400,data:[{id:'a',value:1},{id:'b',value:2}]};
 const chart=createRadialChart(svg,cfg);
 try{
  for(const path of all(svg,'path'))assert.equal(path.attrs.has('transform'),false);
  chart.update({...cfg,innerRadiusRatio:2**-60});
  assert.equal(all(svg,'path').length,2);
  for(const path of all(svg,'path'))assert.equal(path.attrs.get('transform'),'translate(200 200)');
  chart.update(cfg);
  for(const path of all(svg,'path'))assert.equal(path.attrs.has('transform'),false);
 }finally{chart.destroy();}
});

test('SVG serializes independent literal geometry, rotated accessible labels and hidden tick grids without markup interpretation',()=>{
 const svg=fixture(),base=buildScene({width:192,height:192,series:[],insets:{left:32,right:32,top:32,bottom:32},
  xAxis:{domain:[0,16],ticks:3,format:v=>'X'+v},yAxis:{domain:[0,16],ticks:3,format:v=>'Y'+v}});
 const xTicks=[
  {...base.xTicks[0],label:'X0 <literal>',displayLabel:'X…',labelPlacement:{x:32,y:174,rotation:-90}},
  {...base.xTicks[1],labelVisible:false},
  base.xTicks[2]
 ];
 const marks=[
  {type:'polygon',color:'red',coordinates:Float64Array.of(40,144,40,120,56,112,56,144)},
  {type:'polyline',color:'blue',lineWidth:3,coordinates:Float64Array.of(40,120,56,112)},
  {type:'dots',color:'green',radius:2,coordinates:Float64Array.of(80,80)},
  {type:'circles',color:'purple',coordinates:Float64Array.of(96,96,3,120,88,4)},
  {type:'rects',color:'orange',coordinates:Float64Array.of(100,110,6,8)}
 ];
 renderSvg(svg,{...base,xTicks,marks});
 const byRole=role=>all(svg,'g').concat(all(svg,'path'),all(svg,'svg')).find(n=>n.attrs.get('data-plotjs-role')===role);
 const plot=byRole('plot');
 assert.deepEqual(Object.fromEntries(plot.attrs),{x:'32',y:'32',width:'128',height:'128',viewBox:'32 32 128 128',overflow:'hidden','data-plotjs-role':'plot'});
 assert.deepEqual(plot.children.map(n=>n.tag),['path','path','path','path','rect']);
 assert.deepEqual(plot.children.slice(0,4).map(n=>n.attrs.get('d')),[
  'M40 144L40 120L56 112L56 144Z',
  'M40 120L56 112',
  'M78 80A2 2 0 1 1 82 80A2 2 0 1 1 78 80Z',
  'M93 96A3 3 0 1 1 99 96A3 3 0 1 1 93 96ZM116 88A4 4 0 1 1 124 88A4 4 0 1 1 116 88Z'
 ]);
 assert.deepEqual(Object.fromEntries(plot.children[4].attrs),{x:'100',y:'110',width:'6',height:'8',fill:'currentColor'});
 assert.equal(plot.children[1].attrs.get('stroke-width'),'3');
 assert.equal(plot.children[1].attrs.get('stroke'),'currentColor');
 assert.equal(plot.children[1].attrs.get('fill'),'none');
 assert.deepEqual(plot.children.map(n=>n.style.color),['red','blue','green','purple','orange']);
 assert.equal(byRole('grid').attrs.get('d'),'M32 32L32 160M96 32L96 160M160 32L160 160M32 160L160 160M32 96L160 96M32 32L160 32');
 assert.equal(byRole('frame').attrs.get('d'),'M32 32L32 160M32 160L160 160');
 const labels=all(svg,'text');
 assert.deepEqual(labels.map(n=>n.textContent),['X…','X16','Y0','Y8','Y16']);
 assert.deepEqual(Object.fromEntries(labels[0].attrs),{x:'32',y:'174','text-anchor':'middle','dominant-baseline':'central',transform:'rotate(-90 32 174)','aria-label':'X0 <literal>'});
 assert.deepEqual(Object.fromEntries(labels[1].attrs),{x:'160',y:'166','text-anchor':'middle','dominant-baseline':'hanging'});
 assert.deepEqual(Object.fromEntries(labels[2].attrs),{x:'26',y:'160','text-anchor':'end','dominant-baseline':'central'});
 assert.equal(labels[1].attrs.has('aria-label'),false);
});

test('SVG maps direction-relative anchors onto physical axis sides in the target document',()=>{
 for(const orientation of ['vertical','horizontal']){
  const svg=fixture();let direction='rtl',reads=0;svg.isConnected=true;
  svg.ownerDocument.defaultView={getComputedStyle(target){assert.equal(target,svg);reads++;return {direction};}};
  const scene=buildScene(spec({orientation,xAxis:{format:v=>`X${v}`},yAxis:{format:v=>`Y${v}`},yAxes:[{id:'right',format:v=>`R${v}`}]}));
  const label=tick=>all(svg,'text').find(node=>node.textContent===tick.label);
  for(const observed of ['rtl','ltr']){
   direction=observed;renderSvg(svg,scene);
   for(const tick of scene.yTicks)assert.equal(label(tick).attrs.get('text-anchor'),observed==='rtl'?'start':'end');
   for(const tick of scene.xTicks)assert.equal(label(tick).attrs.get('text-anchor'),'middle');
   for(const axis of scene.valueAxes.slice(1))for(const tick of axis.ticks)
    assert.equal(label(tick).attrs.get('text-anchor'),axis.side==='right'?(observed==='rtl'?'end':'start'):'middle');
  }
  assert.equal(reads,2);
  // Detached explicit direction takes precedence over the future document default.
  svg.isConnected=false;svg.parentElement={style:{direction:'rtl'},parentElement:null};
  renderSvg(svg,scene);assert.equal(label(scene.yTicks[0]).attrs.get('text-anchor'),'start');
  svg.style.direction='ltr';renderSvg(svg,scene);assert.equal(label(scene.yTicks[0]).attrs.get('text-anchor'),'end');
  assert.equal(reads,2);
 }
});

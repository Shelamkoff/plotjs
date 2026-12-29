import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData, RingBuffer, buildScene, createRegistry, buildRadialScene} from '../dist/index.js';
import {createChart as createSvgChart, createRadialChart as createSvgRadialChart, renderSvg} from '../dist/svg.js';
import {createChart as createCanvasChart, createRadialChart as createCanvasRadialChart, renderCanvas} from '../dist/canvas.js';

// Model native node moves and replacements, not append-as-copy.
function svgFixture(){
  const counts={create:0,insert:0,remove:0,attribute:0};
  const doc={createElementNS(namespace,tag){counts.create++;return new Node(namespace,tag);}};
  class Node {
    constructor(namespace,tag){this.namespaceURI=namespace;this.localName=tag;this.ownerDocument=doc;this.children=[];this.parentNode=null;this.attrs=new Map();this.textContent='';this.style=new Proxy({color:'',font:''},{set(t,k,v){if(typeof v==='string'&&!v.startsWith('invalid')&&!v.includes('url('))t[k]=v;return true;}});}
    get firstChild(){return this.children[0]??null;}
    get nextSibling(){return this.parentNode?.children[this.parentNode.children.indexOf(this)+1]??null;}
    setAttribute(k,v){counts.attribute++;this.attrs.set(k,v);}
    insertBefore(node,ref){assert.ok(ref===null||ref.parentNode===this);if(node===ref)return node;if(node.parentNode)node.parentNode.removeChild(node);const i=ref===null?this.children.length:this.children.indexOf(ref);this.children.splice(i,0,node);node.parentNode=this;counts.insert++;return node;}
    append(...nodes){for(const node of nodes)this.insertBefore(node,null);}
    removeChild(node){const i=this.children.indexOf(node);assert.ok(i>=0);this.children.splice(i,1);node.parentNode=null;counts.remove++;return node;}
    replaceChild(node,old){this.insertBefore(node,old);return this.removeChild(old);}
    replaceChildren(...nodes){for(const child of [...this.children])this.removeChild(child);this.append(...nodes);}
  }
  return {svg:new Node('http://www.w3.org/2000/svg','svg'),counts};
}
const tree=node=>({tag:node.localName,attrs:[...node.attrs].sort(),style:{...node.style},text:node.textContent,children:node.children.map(tree)});
const role=(n,name)=>n.attrs.get('data-plotjs-role')===name?n:n.children.map(c=>role(c,name)).find(Boolean);
const stableData=new ColumnarData({x:Float64Array.from({length:100},(_,i)=>i),y:Float64Array.from({length:100},(_,i)=>i%10)});
const barData=new ColumnarData({x:Float64Array.of(10,20,30),y:Float64Array.of(2,3,4)});
const stable={id:'a',kind:'line',data:stableData,style:{stroke:'#008080',fill:'#008080'}};
const bars={id:'bars',kind:'bar',data:barData,style:{fill:'#ff000080',stroke:'#ff000080'}};
const config=(series=[stable,bars,{id:'b',kind:'scatter',data:[{x:50,y:4}],style:{fill:'#ff0000'}}],extra={})=>({width:640,height:320,xAxis:{domain:[0,100]},yAxis:{domain:[0,10]},series,...extra});
function fullTree(spec){const {svg}=svgFixture();renderSvg(svg,buildScene(spec));return tree(svg);}

test('incremental SVG preserves unchanged nodes, axes, background, plot and order',()=>{
  const {svg,counts}=svgFixture();const first=config(),chart=createSvgChart(svg,first,{incremental:true});
  const group=svg.firstChild,plot=role(svg,'plot'),axes=role(svg,'axes'),bg=role(svg,'background'),old=[...plot.children];
  const before={...counts};const next=config([stable,bars,{...first.series[2],data:[{x:50,y:8}]}]);
  chart.update(next);
  assert.equal(svg.firstChild,group);assert.equal(role(svg,'plot'),plot);assert.equal(role(svg,'axes'),axes);assert.equal(role(svg,'background'),bg);
  for(let i=0;i<4;i++)assert.equal(plot.children[i],old[i]);assert.notEqual(plot.children[4],old[4]);
  assert.equal(counts.create-before.create,1);assert.equal(counts.insert-before.insert,1);assert.equal(counts.remove-before.remove,1);
  assert.deepEqual(tree(svg),fullTree(next));chart.destroy();
});
test('incremental SVG reorders multi-node marks, removes hidden nodes and matches a fresh tree',()=>{
  const {svg}=svgFixture(),first=config(),chart=createSvgChart(svg,first,{incremental:true});const plot=role(svg,'plot'),old=[...plot.children];
  const next=config([bars,stable,first.series[2]]);chart.update(next);
  for(let i=0;i<3;i++)assert.equal(plot.children[i],old[i+1]);assert.equal(plot.children[3],old[0]);assert.deepEqual(tree(svg),fullTree(next));
  const hidden={...next,hiddenIds:['bars']};chart.update(hidden);assert.notEqual(plot.children[0],old[0]);assert.deepEqual(tree(svg),fullTree(hidden));
  chart.update({...next,width:800,xAxis:{domain:[0,100],viewport:[10,90]}});assert.deepEqual(tree(svg),fullTree({...next,width:800,xAxis:{domain:[0,100],viewport:[10,90]}}));chart.destroy();
});
test('incremental SVG validates new nodes before mutation and recovers after failure',()=>{
  const {svg,counts}=svgFixture(),first=config(),chart=createSvgChart(svg,first,{incremental:true});const old=tree(svg),group=svg.firstChild;
  const before={...counts};assert.throws(()=>chart.update(config([stable,{...bars,style:{fill:'invalid-color'}}],{theme:{background:'#eeeeee'}})),TypeError);
  assert.deepEqual(tree(svg),old);assert.equal(svg.firstChild,group);assert.equal(counts.remove,before.remove); // detached preparation may allocate nodes
  const next=config([stable,bars],{theme:{font:'14px sans-serif'}});chart.update(next);assert.equal(svg.firstChild,group);assert.deepEqual(tree(svg),fullTree(next));
  chart.destroy();const fresh=createSvgChart(svg,first,{incremental:true});assert.notEqual(svg.firstChild,group);fresh.destroy();
});
test('incremental SVG observes mutable data and formatters on every update',()=>{
  const {svg}=svgFixture(),rows=[{x:20,y:2}],series={id:'mutable',kind:'scatter',data:rows},first=config([series]);let prefix='a';const spec={...first,xAxis:{...first.xAxis,format:v=>prefix+v}};
  const chart=createSvgChart(svg,spec,{incremental:true}),old=role(svg,'plot').firstChild,oldAxes=role(svg,'axes');rows[0].y=8;prefix='b';chart.update(spec);
  assert.notEqual(role(svg,'plot').firstChild,old);assert.notEqual(role(svg,'axes'),oldAxes);assert.deepEqual(tree(svg),fullTree(spec));chart.destroy();
});

function canvasFixture({paths=true}={}){
  const calls=[],built=[];
  class TestPath{
    constructor(source){this.commands=source===undefined?[]:source.commands.slice();this.copied=source!==undefined;built.push(this);}
    moveTo(...args){this.commands.push(['moveTo',...args]);}
    lineTo(...args){this.commands.push(['lineTo',...args]);}
    arc(...args){this.commands.push(['arc',...args]);}
    closePath(){this.commands.push(['closePath']);}
  }
  let current=[];
  const ctx=new Proxy({beginPath(){current=[];},moveTo(...a){current.push(['moveTo',...a]);},lineTo(...a){current.push(['lineTo',...a]);},arc(...a){current.push(['arc',...a]);},closePath(){current.push(['closePath']);},stroke(path){calls.push(['stroke',structuredClone(path?.commands??current)]);},fill(path){calls.push(['fill',structuredClone(path?.commands??current)]);}}, {get(t,k){if(k in t)return t[k];return (...a)=>calls.push([k,...a]);},set(t,k,v){t[k]=v;calls.push([k,v]);return true;}});
  const canvas={width:300,height:150,ownerDocument:{defaultView:paths?{Path2D:TestPath}:{}},getContext(){return ctx;}};
  return {canvas,ctx,calls,built};
}
const paintCalls=calls=>calls.filter(c=>['stroke','fill','fillRect','clearRect','clip','setTransform'].includes(c[0]));
test('Canvas path cache reuses unchanged paths while drawing all marks in original order',()=>{
  const {canvas,calls,built}=canvasFixture(),first=config(),chart=createCanvasChart(canvas,first,{cachePaths:true});
  assert.equal(built.length,1);const next=config([stable,bars,{...first.series[2],data:[{x:50,y:8}]}]);calls.length=0;chart.update(next);assert.equal(built.length,1);
  const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(next));assert.deepEqual(paintCalls(calls),paintCalls(plain.calls));
  chart.update(config([{...stable,style:{stroke:'#00ffff'}},bars]));assert.equal(built.length,2);chart.destroy();
});
test('Canvas cache falls back without Path2D and never caches mutable rows',()=>{
  const no=canvasFixture({paths:false}),chart=createCanvasChart(no.canvas,config(),{cachePaths:true});assert.equal(no.built.length,0);chart.destroy();
  const f=canvasFixture(),rows=Array.from(stableData),spec=config([{...stable,data:rows}]),c=createCanvasChart(f.canvas,spec,{cachePaths:true});const count=f.built.length;rows[1].y=8;c.update(spec);assert.ok(f.built.length>count);c.destroy();
});
test('Canvas path cache keeps prior committed paths after render failure',()=>{
  const {canvas,ctx,built}=canvasFixture(),first=config([stable]),chart=createCanvasChart(canvas,first,{cachePaths:true}),stroke=ctx.stroke;
  ctx.stroke=()=>{throw new Error('device failure');};assert.throws(()=>chart.update(config([{...stable,style:{stroke:'#ff0000'}}])),/device failure/);
  ctx.stroke=stroke;const n=built.length;chart.update(first);assert.equal(built.length,n);chart.destroy();
});

test('incremental SVG recovers with a fresh tree after a host DOM mutation fails',()=>{
  const {svg}=svgFixture(),first=config(),chart=createSvgChart(svg,first,{incremental:true}),old=svg.firstChild,plot=role(svg,'plot');
  const insert=plot.insertBefore;plot.insertBefore=()=>{throw new Error('host insertion failure');};
  const next=config([stable,bars,{...first.series[2],data:[{x:50,y:8}]}]);
  const previous=chart.getScene();assert.throws(()=>chart.update(next),/host insertion failure/);assert.deepEqual(chart.getScene(),previous);
  plot.insertBefore=insert;chart.update(next);assert.notEqual(svg.firstChild,old);assert.deepEqual(tree(svg),fullTree(next));chart.destroy();
});
test('incremental SVG radial data changes retain the background and never create axes',()=>{
  const {svg}=svgFixture(),first={kind:'donut',width:320,height:240,data:[{id:'a',value:1},{id:'b',value:3}]};
  const chart=createSvgRadialChart(svg,first,{incremental:true}),bg=role(svg,'background'),plot=role(svg,'plot');
  const next={...first,kind:'pie',data:[{id:'a',value:4}]};chart.update(next);
  assert.equal(role(svg,'background'),bg);assert.equal(role(svg,'plot'),plot);assert.equal(role(svg,'axes'),undefined);
  const fresh=svgFixture();renderSvg(fresh.svg,buildRadialScene(next));assert.deepEqual(tree(svg),tree(fresh.svg));chart.destroy();
});
test('retained SVG matches fresh output through 200 seeded mixed updates',()=>{
  const {svg}=svgFixture();const chart=createSvgChart(svg,config(),{incremental:true});let seed=123456;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const r=n=>Math.floor(rand()*n);
  for(let i=0;i<200;i++){
    const mode=r(3),other={id:'b',kind:['scatter','area','step-line'][mode],data:[{x:20,y:r(10)},{x:30,y:null},{x:50,y:r(10)},{x:60,y:r(10)}],style:{fill:'#ff000080',stroke:'#ff000080'}};
    const series=r(2)?[stable,bars,other]:[bars,other,stable];
    const next=config(series,{width:640+r(2)*160,orientation:r(2)?'vertical':'horizontal',hiddenIds:r(3)===0?['bars']:[],theme:{background:r(2)?'#ffffff':'#eeeeee',gridWidth:r(3),tickGap:r(3)+4},xAxis:{domain:[0,100],...(r(3)===0?{viewport:[10,90]}:{})},yAxes:r(2)?[{id:'extra',domain:[0,10],format:v=>v+'%'}]:[]});
    chart.update(next);assert.deepEqual(tree(svg),fullTree(next));
  }
  chart.destroy();
});
test('both renderer options validate before acquiring ownership and default to full mode',()=>{
  const {svg}=svgFixture();assert.throws(()=>createSvgChart(svg,config(),{incremental:'yes'}),TypeError);
  const a=createSvgChart(svg,config()),group=svg.firstChild;a.update(config());assert.notEqual(svg.firstChild,group);a.destroy();
  const {canvas,built}=canvasFixture();assert.throws(()=>createCanvasChart(canvas,config(),{cachePaths:'yes'}),TypeError);
  const b=createCanvasChart(canvas,config());b.update(config());assert.equal(built.length,0);b.destroy();
});
test('a renderer option accessor cannot admit another owner of the same target',()=>{
  const pie=width=>({kind:'pie',width,height:320,data:[{id:'a',value:1}]});
  for(const kind of ['canvas','svg'])for(const family of ['cartesian','radial']){
    const canvas=kind==='canvas',target=canvas?canvasFixture().canvas:svgFixture().svg;
    const cart=canvas?createCanvasChart:createSvgChart,radial=canvas?createCanvasRadialChart:createSvgRadialChart;
    const factory=family==='cartesian'?cart:radial;
    const spec=family==='cartesian'?config(undefined,{width:640}):pie(640);
    const innerSpec=config(undefined,{width:480}),key=canvas?'cachePaths':'incremental';
    let inner,outer,replacement;
    try{
      assert.throws(()=>{outer=factory(target,spec,{get [key](){
        inner=cart(target,innerSpec);
        return true;
      }});},/already owned/);
      assert.equal(inner.getFrame().width,480);
      assert.equal(canvas?target.width:Number(target.attrs.get('width')),480,
        'the rejected owner must not draw over the admitted owner');
      assert.throws(()=>cart(target,config()),/already owned/);
      inner.update(config(undefined,{width:512}));
      assert.equal(canvas?target.width:Number(target.attrs.get('width')),512);
      inner.destroy();
      replacement=factory(target,spec);
      assert.equal(replacement.getFrame().width,640);
    }finally{replacement?.destroy();outer?.destroy();inner?.destroy();}
  }
});

test('Canvas raster setup reserves the target before invoking host resource registration',()=>{
  const {canvas}=canvasFixture(),listeners=new Map(),initial=config(undefined,{width:480});
  let nested,outer;
  canvas.addEventListener=(type,listener)=>{
    if(type==='contextlost')assert.throws(()=>{nested=createCanvasChart(canvas,config());},/already owned/);
    listeners.set(type,listener);
  };
  canvas.removeEventListener=(type,listener)=>{if(listeners.get(type)===listener)listeners.delete(type);};
  try{
    outer=createCanvasChart(canvas,initial,{rasterRevision:()=>undefined});
    assert.equal(outer.getFrame().width,480);
    assert.equal(canvas.width,480);
    assert.equal(listeners.size,2);
    assert.throws(()=>createCanvasChart(canvas,config()),/already owned/);
    outer.destroy();
    assert.equal(listeners.size,0);
    const replacement=createCanvasChart(canvas,config());
    replacement.destroy();
  }finally{outer?.destroy();nested?.destroy();}
});

test('Canvas raster registration failure rolls back every attempted listener and permits a retry',()=>{
  for(const failedEvent of ['contextlost','contextrestored'])for(const after of [false,true])for(const failCleanup of [false,true]){
    const {canvas}=canvasFixture(),listeners=new Map(),adds=[],removes=[];
    const setupError=new Error('listener registration failed'),cleanupError=new Error('listener removal failed');
    let installingFailure=true;
    canvas.addEventListener=(type,listener)=>{
      adds.push(type);
      if(installingFailure&&type===failedEvent&&!after)throw setupError;
      const active=listeners.get(type)??new Set();
      active.add(listener);listeners.set(type,active);
      if(installingFailure&&type===failedEvent&&after)throw setupError;
    };
    canvas.removeEventListener=(type,listener)=>{
      removes.push(type);
      listeners.get(type)?.delete(listener);
      if(installingFailure&&failCleanup&&type===failedEvent)throw cleanupError;
    };
    const total=()=>[...listeners.values()].reduce((sum,list)=>sum+list.size,0);
    const spec=config([], {width:480});
    assert.throws(()=>createCanvasChart(canvas,spec,{rasterRevision:()=>undefined}),error=>{
      if(!failCleanup)return error===setupError;
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors,[setupError,cleanupError]);return true;
    });
    assert.equal(canvas.width,300,'failed setup must not draw');
    assert.deepEqual(removes,[...adds].reverse(),'all attempted registrations are retired');
    assert.equal(total(),0,'no failed-owner listeners remain');
    installingFailure=false;
    const retry=createCanvasChart(canvas,spec,{rasterRevision:()=>undefined});
    try{
      assert.equal(total(),2);
      assert.equal(canvas.width,480);
      retry.update({...spec,width:512});
      assert.equal(canvas.width,512);
    }finally{retry.destroy();}
    assert.equal(total(),0);
  }
});

test('Canvas raster disposal attempts every context and font listener removal after host errors',()=>{
  const {canvas}=canvasFixture(),listeners=new Map(),trace=[];
  const fonts={};
  canvas.ownerDocument.fonts=fonts;
  const contextFailure=new Error('context removal failed'),fontFailure=new Error('font removal failed');
  let failing=true;
  function track(target,prefix){
    target.addEventListener=(type,listener)=>{
      const key=prefix+type,active=listeners.get(key)??new Set();
      active.add(listener);listeners.set(key,active);
    };
    target.removeEventListener=(type,listener)=>{
      const key=prefix+type;trace.push(key);listeners.get(key)?.delete(listener);
      if(failing&&key==='canvas:contextlost')throw contextFailure;
      if(failing&&key==='font:loadingdone')throw fontFailure;
    };
  }
  track(canvas,'canvas:');track(fonts,'font:');
  const spec=config([]),chart=createCanvasChart(canvas,spec,{rasterRevision:()=>undefined});
  assert.equal([...listeners.values()].reduce((sum,list)=>sum+list.size,0),5);
  assert.throws(()=>chart.destroy(),error=>{
    assert.ok(error instanceof AggregateError);assert.deepEqual(error.errors,[contextFailure,fontFailure]);return true;
  });
  assert.deepEqual(trace,['canvas:contextlost','canvas:contextrestored','font:loading','font:loadingdone','font:loadingerror']);
  assert.ok([...listeners.values()].every(list=>list.size===0));
  const count=trace.length;
  chart.destroy();assert.equal(trace.length,count);
  failing=false;
  const retry=createCanvasChart(canvas,spec,{rasterRevision:()=>undefined});
  retry.destroy();
  assert.ok([...listeners.values()].every(list=>list.size===0));
});

test('Canvas caches polygons, circles, and dots without changing the trace or composite order',()=>{
  const rows=Float64Array.from({length:50},(_,i)=>i),y=Float64Array.from(rows,i=>i%10),size=Float64Array.from(rows,i=>1+i%4);
  const data=new ColumnarData({x:rows,y,size});const series=['area','scatter','bubble','step-line','line'].map((kind,i)=>({id:String(i),kind,data,style:{stroke:'rgba(1,2,3,.5)',fill:'rgba(4,5,6,.5)',radius:8}}));
  const first=config(series,{theme:{background:'rgba(255,255,255,.5)'},orientation:'horizontal'}),f=canvasFixture(),chart=createCanvasChart(f.canvas,first,{cachePaths:true,pixelRatio:1.25});
  assert.equal(f.built.length,6);f.calls.length=0;chart.update(first);assert.equal(f.built.length,6);
  const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(first),1.25);assert.deepEqual(paintCalls(f.calls),paintCalls(plain.calls));chart.destroy();
});
test('Canvas path preparation errors occur before changing backing size, and a new realm invalidates paths',()=>{
  const f=canvasFixture(),first=config([stable]),chart=createCanvasChart(f.canvas,first,{cachePaths:true});
  const original=f.canvas.ownerDocument.defaultView.Path2D;
  f.canvas.ownerDocument.defaultView.Path2D=class{constructor(){throw new Error('path allocation failure');}};
  assert.throws(()=>chart.update({...first,width:800}),/path allocation failure/);assert.equal(f.canvas.width,640);assert.equal(chart.getScene().width,640);
  f.canvas.ownerDocument.defaultView.Path2D=original;const n=f.built.length;chart.update(first);assert.equal(f.built.length,n);
  f.canvas.ownerDocument.defaultView.Path2D=class extends original{};chart.update(first);assert.equal(f.built.length,n+1);chart.destroy();
});
test('Canvas does not retain oversized paths and uses immediate commands instead',()=>{
  let created=0,lines=0;
  const ctx=new Proxy({lineTo(){lines++;}},{get(t,k){return k in t?t[k]:()=>{};},set(t,k,v){t[k]=v;return true;}});
  const canvas={width:10,height:10,getContext(){return ctx;},ownerDocument:{defaultView:{Path2D:class{constructor(){created++;throw new Error('unexpected path');}}}}};
  const registry=createRegistry().register('large',{build(){return [{type:'polyline',coordinates:new Float64Array(2_000_002),lineWidth:1,color:'red'}];}});
  const chart=createCanvasChart(canvas,config([{id:'custom',kind:'large',data:[]}]),{cachePaths:true,registry});assert.equal(created,0);assert.ok(lines>=1_000_000);chart.destroy();
});

// Compare full trees and mutation counts, not merely node identity. All
// compositions retain a different mixture of missing source rows.
test('retained SVG native FIFO bars reuse exact ordered suffixes and create only appended rectangles',()=>{
 const n=512,batch=6;
 for(const barLayout of ['overlay','grouped','stacked'])for(const orientation of ['vertical','horizontal']){
  const members=barLayout==='overlay'?1:2;
  const row=(i,j)=>({x:i/100,y:(i+j)%2?null:i%9-4,size:i});
  const rings=Array.from({length:members},(_,j)=>{const ring=new RingBuffer(n);ring.appendMany(Array.from({length:n},(_,i)=>row(i,j)));return ring;});
  const marker={id:'marker',kind:'scatter',data:new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(1)}),style:{fill:'red',stroke:'red'}};
  const make=()=>config([...rings.map((r,j)=>({id:String(j),kind:'bar',data:r.snapshot(),baseline:0,style:{barWidth:3,fill:j?'rgba(0,0,255,.4)':'rgba(255,0,0,.4)',stroke:'red'}})),marker],{barLayout,orientation,yAxis:{domain:[-10,10]},hitTesting:true});
  const {svg,counts}=svgFixture(),chart=createSvgChart(svg,make(),{incremental:true});
  for(let frame=0;frame<4;frame++){
   const plot=role(svg,'plot'),old=[...plot.children],before={...counts};
   for(let j=0;j<members;j++)rings[j].appendMany(Array.from({length:batch},(_,i)=>row(n+frame*batch+i,j)));
   const next=make();chart.update(next);
   assert.equal(role(svg,'plot'),plot);
   assert.equal(counts.create-before.create,members*batch/2);assert.equal(counts.remove-before.remove,members*batch/2);assert.equal(counts.insert-before.insert,members*batch/2);
   for(let j=0;j<members;j++)for(let i=0;i<n/2-batch/2;i++)assert.equal(plot.children[j*n/2+i],old[j*n/2+i+batch/2]);
   assert.equal(plot.children.at(-1),old.at(-1));assert.deepEqual(tree(svg),fullTree(next));
   assert.deepEqual(chart.getScene(),buildScene(next));
  }
  chart.destroy();
 }
});
test('retained SVG FIFO growing and gap-only windows preserve nodes and invalidate on projection changes',()=>{
 const ring=new RingBuffer(16);ring.appendMany([{x:0,y:null},{x:1,y:2},{x:2,y:3}]);
 const make=(extra={})=>config([{id:'bar',kind:'bar',data:ring.snapshot(),style:{fill:'rgba(1,2,3,.4)'}}],extra);
 const {svg,counts}=svgFixture(),chart=createSvgChart(svg,make(),{incremental:true}),plot=role(svg,'plot'),old=[...plot.children],before={...counts};
 ring.append({x:3,y:null});chart.update(make());assert.deepEqual(plot.children,old);assert.equal(counts.create,before.create);
 ring.appendMany([{x:4,y:4},{x:5,y:null}]);chart.update(make());
 assert.equal(plot.children[0],old[0]);assert.equal(plot.children[1],old[1]);assert.equal(counts.create-before.create,1);
 assert.deepEqual(tree(svg),fullTree(make()));
 const current=[...plot.children];chart.update(make({width:800}));assert.ok(plot.children.every(node=>!current.includes(node)));
 assert.deepEqual(tree(svg),fullTree(make({width:800})));chart.destroy();
});
test('retained SVG FIFO preparation failure keeps prior nodes and a host failure forces a full rebuild',()=>{
 const ring=new RingBuffer(16);ring.appendMany(Array.from({length:16},(_,i)=>({x:i,y:i%8})));
 const make=(extra={})=>config([{id:'bar',kind:'bar',data:ring.snapshot(),style:{fill:'red'}}],extra);
 const {svg}=svgFixture(),chart=createSvgChart(svg,make(),{incremental:true}),root=svg.firstChild,plot=role(svg,'plot'),old=[...plot.children],scene=chart.getScene();
 ring.append({x:16,y:4});
 assert.throws(()=>chart.update(make({theme:{background:'invalid-color'}})),TypeError);
 assert.equal(svg.firstChild,root);assert.deepEqual(plot.children,old);assert.deepEqual(chart.getScene(),scene);
 const insert=plot.insertBefore;plot.insertBefore=()=>{throw Error('host insertion failure');};
 assert.throws(()=>chart.update(make()),/host insertion failure/);assert.deepEqual(chart.getScene(),scene);
 plot.insertBefore=insert;chart.update(make());assert.notEqual(svg.firstChild,root);
 assert.deepEqual(tree(svg),fullTree(make()));chart.destroy();
});

test('Canvas clipped Path2D cache retains fully invisible and partially visible marks, invalidating on viewport changes',()=>{
 const n=160,x=Float64Array.from({length:n},(_,i)=>i),y=new Float64Array(n).fill(5);
 const invisible=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i/10),y});
 const crossing=new ColumnarData({x,y,size:new Float64Array(n).fill(1)});
 const series=[{id:'hidden-line',kind:'line',data:invisible,style:{stroke:'red'}},{id:'dots',kind:'scatter',data:crossing,style:{fill:'blue',radius:3}},{id:'bubble',kind:'bubble',data:crossing,style:{fill:'green',radius:3}}];
 const first=config(series,{xAxis:{domain:[0,160],viewport:[60,80]},yAxis:{domain:[0,10]},hitTesting:true});
 const f=canvasFixture(),chart=createCanvasChart(f.canvas,first,{cachePaths:true});
 assert.equal(f.built.length,3);assert.equal(f.built[0].commands.length,0);
 for(const path of f.built.slice(1))assert.equal(path.commands.filter(c=>c[0]==='arc').length,n);
 f.calls.length=0;chart.update({...first,series:series.map(s=>({...s,label:s.id+' renamed'}))});
 assert.equal(f.built.length,3);assert.equal(f.calls.filter(c=>c[0]==='fill').length,2);
 const changed={...first,xAxis:{domain:[0,160],viewport:[0,20]}};
 chart.update(changed);assert.equal(f.built.length,6);assert.ok(f.built[3].commands.length>0);
 const fresh=canvasFixture();renderCanvas(fresh.canvas,buildScene(changed));
 assert.deepEqual(chart.getScene(),buildScene(changed));
 f.calls.length=0;chart.update(changed);assert.deepEqual(paintCalls(f.calls),paintCalls(fresh.calls));
 chart.destroy();
});

test('retained SVG native FIFO path serialization matches fresh markup in both orientations and all contour/disk kinds',()=>{
 const n=1400,batch=11;
 for(const kind of ['line','step-line','area','scatter','bubble'])for(const orientation of ['vertical','horizontal']){
  const ring=new RingBuffer(n),row=i=>({x:i/100,y:i%101===0?null:i%10,size:i%17===0?0:1+i%30});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config([{id:'a',kind,data:ring.snapshot(),...(kind==='step-line'?{step:'middle'}:{}),...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{fill:'rgba(10,20,30,.4)',stroke:'rgba(20,30,40,.5)',radius:4}}],{orientation});
  const {svg}=svgFixture(),chart=createSvgChart(svg,make(),{incremental:true});
  for(let t=0;t<6;t++){
   ring.appendMany(Array.from({length:batch},(_,i)=>row(n+t*batch+i)));
   const next=make();chart.update(next);assert.deepEqual(tree(svg),fullTree(next));assert.deepEqual(chart.getScene(),buildScene(next));
  }
  const next={...make(),width:900};chart.update(next);assert.deepEqual(tree(svg),fullTree(next));chart.destroy();
 }
});

test('Canvas FIFO disk blocks prime only on native transitions and preserve one compound fill',()=>{
 for(const kind of ['scatter','bubble']){
  const n=2300,ring=new RingBuffer(n),row=i=>({x:i/100,y:i%10,size:1+i%30});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config([{id:'a',kind,data:ring.snapshot(),...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{fill:'rgba(1,2,3,.4)',radius:3}}]);
  const f=canvasFixture(),Constructor=f.canvas.ownerDocument.defaultView.Path2D;
  let arcs=0,adds=0;
  const arc=Constructor.prototype.arc;
  Constructor.prototype.arc=function(...a){arcs++;arc.apply(this,a);};
  Constructor.prototype.addPath=function(path){adds++;this.commands.push(...path.commands);};
  const chart=createCanvasChart(f.canvas,make(),{cachePaths:true});
  assert.equal(adds,0);assert.equal(arcs,n);
  for(let t=0;t<3;t++){
   ring.appendMany(Array.from({length:10},(_,i)=>row(n+t*10+i)));
   arcs=0;adds=0;f.calls.length=0;chart.update(make());
   assert.ok(adds>0);assert.ok(t===0?arcs===n:arcs<1100,'unexpected native arc count '+arcs);
   const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(make()));
   assert.deepEqual(paintCalls(f.calls),paintCalls(plain.calls));
   assert.equal(f.calls.filter(c=>c[0]==='fill').length,1);
  }
  chart.destroy();
 }
});

test('rebuilt mutable Canvas paths preserve native Path2D selection and command parity',()=>{
 const rows=Array.from({length:96},(_,i)=>({x:i,y:i%10,size:1+i%30}));
 const make=()=>config([{id:'mutable',kind:'bubble',data:rows,sizeDomainMax:30,style:{radius:3,fill:'rgba(1,2,3,.4)'}}]);
 const f=canvasFixture(),chart=createCanvasChart(f.canvas,make(),{cachePaths:true});
 assert.equal(f.built.length,1);
 for(let t=0;t<3;t++){
  rows[t].y=9;f.calls.length=0;chart.update(make());
  assert.equal(f.built.length,t+2);
  const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(make()));
  assert.deepEqual(paintCalls(f.calls),paintCalls(plain.calls));
 }
 chart.destroy();
});

test('unchanged FIFO disk marks promote once to a single native path and resume streaming exactly',()=>{
 for(const kind of ['scatter','bubble']){
  const n=2300,ring=new RingBuffer(n),row=i=>({x:i%100,y:i%10,size:1+i%30});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config([{id:'a',kind,data:ring.snapshot(),...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{fill:'rgba(1,2,3,.4)',radius:3}}]);
  const f=canvasFixture(),Constructor=f.canvas.ownerDocument.defaultView.Path2D;
  let arcs=0,adds=0;
  const arc=Constructor.prototype.arc;
  Constructor.prototype.arc=function(...a){arcs++;arc.apply(this,a);};
  Constructor.prototype.addPath=function(path){adds++;this.commands.push(...path.commands);};
  const chart=createCanvasChart(f.canvas,make(),{cachePaths:true});
  ring.appendMany(Array.from({length:10},(_,i)=>row(n+i)));
  chart.update(make());assert.ok(adds>0);
  // Commit one unchanged frame without promoting; a failed second
  // unchanged frame must not advance or replace the committed cache.
  arcs=0;adds=0;chart.update(make());assert.ok(adds>0);assert.equal(arcs,0);
  const fill=f.ctx.fill;let fail=true;
  f.ctx.fill=function(path){if(fail&&path)throw Error('promotion failed');return fill.call(this,path);};
  arcs=0;adds=0;
  assert.throws(()=>chart.update(make()),/promotion failed/);
  assert.ok(adds>0);assert.equal(arcs,0);
  fail=false;
  adds=0;chart.update(make());assert.ok(adds>0);
  const promoted=f.built.length;
  for(let i=0;i<5;i++){
   adds=0;arcs=0;f.calls.length=0;chart.update(make());
   assert.equal(adds,0);assert.equal(arcs,0);assert.equal(f.built.length,promoted);
   const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(make()));
   assert.deepEqual(paintCalls(f.calls),paintCalls(plain.calls));
  }
  // The next changed geometry primes chunks again; following FIFO
  // updates can reuse them. No stale full path may be used.
  for(let t=0;t<2;t++){
   ring.appendMany(Array.from({length:10},(_,i)=>row(n+10+t*10+i)));
   adds=0;arcs=0;f.calls.length=0;chart.update(make());
   assert.ok(adds>0);assert.ok(t===0?arcs===n:arcs<1100);
   const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(make()));
   assert.deepEqual(paintCalls(f.calls),paintCalls(plain.calls));
  }
  chart.destroy();
 }
});

test('interleaved changed and unchanged disk frames retain chunks without repeated cold priming',()=>{
 for(const kind of ['scatter','bubble']){
  const n=4096,ring=new RingBuffer(n),row=i=>({x:i%100,y:i%10,size:1+i%30});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config([{id:'a',kind,data:ring.snapshot(),...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{fill:'rgba(1,2,3,.4)',radius:3}}]);
  const f=canvasFixture(),Constructor=f.canvas.ownerDocument.defaultView.Path2D;
  let arcs=0,adds=0;
  const arc=Constructor.prototype.arc;
  Constructor.prototype.arc=function(...a){arcs++;arc.apply(this,a);};
  Constructor.prototype.addPath=function(path){adds++;this.commands.push(...path.commands);};
  const chart=createCanvasChart(f.canvas,make(),{cachePaths:true});
  for(let i=0;i<9;i++){
   ring.appendMany(Array.from({length:10},(_,j)=>row(n+i*10+j)));
   arcs=0;adds=0;chart.update(make());assert.ok(adds>0);assert.ok(i===0?arcs===n:arcs<1100,'Unexpected full re-prime: '+arcs);
   // Failed identity publication is not a successful unchanged frame.
   if(i%3===0){
    const fill=f.ctx.fill;f.ctx.fill=function(path){if(path)throw Error('host fill failure');return fill.call(this,path);};
    assert.throws(()=>chart.update(make()),/host fill failure/);f.ctx.fill=fill;
   }
   arcs=0;adds=0;f.calls.length=0;chart.update(make());
   assert.equal(arcs,0);assert.ok(adds>0);
   const plain=canvasFixture();renderCanvas(plain.canvas,buildScene(make()));
   assert.deepEqual(paintCalls(f.calls),paintCalls(plain.calls));
  }
  // Two consecutive unchanged frames reach promotion; future frames
  // reuse the assembled path until geometry actually changes.
  arcs=0;adds=0;chart.update(make());assert.equal(arcs,0);assert.ok(adds>0);
  adds=0;chart.update(make());assert.equal(adds,0);
  chart.destroy();
 }
});

test('retained SVG invalidates only axes when measured label visibility changes',()=>{
 const {svg}=svgFixture();let width=1;
 const first=config([stable],{xAxis:{domain:[0,100],ticks:25,format:v=>'X'+v},axisLabelLayout:{measure:()=>({width,height:12})}});
 const chart=createSvgChart(svg,first,{incremental:true}),plot=role(svg,'plot'),mark=plot.firstChild,axes=role(svg,'axes'),grid=role(svg,'grid').attrs.get('d');
 const before=role(svg,'labels').children.length;
 width=80;chart.update(first);
 const nextAxes=role(svg,'axes');
 assert.notEqual(nextAxes,axes);assert.equal(role(svg,'plot'),plot);assert.equal(plot.firstChild,mark);
 assert.equal(role(svg,'grid').attrs.get('d'),grid);assert.ok(role(svg,'labels').children.length<before);
 assert.deepEqual(tree(svg),fullTree(first));
 chart.update(first);assert.equal(role(svg,'axes'),nextAxes);
 width=1;chart.update(first);assert.equal(role(svg,'labels').children.length,before);
 assert.deepEqual(tree(svg),fullTree(first));chart.destroy();
});

test('retained SVG includes rotated label position and angle in its axes key',()=>{
 const {svg}=svgFixture(),first=config([stable],{xAxis:{domain:[0,100],labelRotation:45},axisLabelLayout:{measure:()=>({width:60,height:24})}});
 const chart=createSvgChart(svg,first,{incremental:true}),plot=role(svg,'plot'),mark=plot.firstChild,axes=role(svg,'axes');
 const verify=()=>{
  const scene=chart.getScene(),ticks=scene.xTicks.filter(t=>t.labelVisible!==false);
  const nodes=role(svg,'labels').children.filter(n=>n.attrs.has('transform'));
  assert.equal(nodes.length,ticks.length);
  for(let i=0;i<nodes.length;i++){
   const p=ticks[i].labelPlacement,n=nodes[i];
   assert.equal(n.attrs.get('transform'),`rotate(${p.rotation} ${p.x} ${p.y})`);
   assert.equal(n.attrs.get('x'),String(p.x));assert.equal(n.attrs.get('y'),String(p.y));
   assert.equal(n.attrs.get('text-anchor'),'middle');assert.equal(n.attrs.get('dominant-baseline'),'central');
  }
 };
 verify();
 const next={...first,xAxis:{...first.xAxis,labelRotation:-45}};
 chart.update(next);assert.notEqual(role(svg,'axes'),axes);assert.equal(role(svg,'plot'),plot);assert.equal(plot.firstChild,mark);verify();assert.deepEqual(tree(svg),fullTree(next));
 const last=role(svg,'axes');chart.update(next);assert.equal(role(svg,'axes'),last);
 chart.update({...first,xAxis:{...first.xAxis,labelRotation:0}});assert.ok(role(svg,'labels').children.every(n=>!n.attrs.has('transform')));chart.destroy();
});

test('retained SVG invalidates text when only shortened form changes and preserves literal original accessible name',()=>{
 const {svg}=svgFixture();let advance=10;
 const first=config([stable],{xAxis:{domain:[0,100],ticks:3,format:v=>'abcdef<'+v+'>',labelMaxWidth:40},axisLabelLayout:{measure:label=>({width:label.length*advance,height:16})}});
 const chart=createSvgChart(svg,first,{incremental:true}),plot=role(svg,'plot'),mark=plot.firstChild,axes=role(svg,'axes');
 const verify=expected=>{
  const ticks=chart.getScene().xTicks.filter(t=>t.labelVisible!==false);
  const nodes=role(svg,'labels').children.filter(n=>n.attrs.has('aria-label'));
  assert.equal(nodes.length,ticks.length);
  for(let i=0;i<nodes.length;i++){assert.equal(nodes[i].textContent,expected);assert.equal(nodes[i].attrs.get('aria-label'),ticks[i].label);}
 };
 verify('abc…');advance=13;chart.update(first);verify('ab…');
 assert.notEqual(role(svg,'axes'),axes);assert.equal(role(svg,'plot'),plot);assert.equal(plot.firstChild,mark);assert.deepEqual(tree(svg),fullTree(first));
 const last=role(svg,'axes');chart.update(first);assert.equal(role(svg,'axes'),last);chart.destroy();
});

for(const orientation of ['vertical','horizontal']){
 test('retained SVG independently invalidates accessible names and rotated centers, with detached failure recovery ('+orientation+')',()=>{
  let suffix=' <original>',displayWidth=24,displayHeight=10;
  const horizontal=orientation==='horizontal';
  const {svg}=svgFixture();
  const first=config([stable],{width:768,height:512,orientation,
   insets:{left:128,right:128,top:128,bottom:128},
   theme:{tickGap:6},
   xAxis:{domain:[0,100],ticks:3,labelMaxWidth:24,labelRotation:-90,format:v=>'X'+v/50+suffix},
   yAxis:{domain:[0,10],ticks:3,format:v=>'P'+v},
   axisLabelLayout:{measure(label){
    if(/^X[012]…$/.test(label))return {width:displayWidth,height:displayHeight};
    return {width:label.length*8,height:10};
   },minGap:4}});
  const chart=createSvgChart(svg,first,{incremental:true});
  const group=svg.firstChild,plot=role(svg,'plot'),mark=plot.firstChild,bg=role(svg,'background'),grid=role(svg,'grid').attrs.get('d');
  assert.ok(group&&plot&&mark&&bg&&grid);
  let updates=0;chart.on('update',()=>updates++);
  const names=()=>[0,1,2].map(i=>'X'+i+suffix);
  const xNodes=()=>role(svg,'labels').children.filter(n=>n.attrs.get('aria-label')?.startsWith('X')||n.textContent.startsWith('X'));
  function verifyGeometry(){
   assert.equal(svg.firstChild,group);assert.equal(role(svg,'plot'),plot);
   assert.equal(plot.firstChild,mark);assert.equal(role(svg,'background'),bg);
   assert.equal(role(svg,'grid').attrs.get('d'),grid);
   assert.deepEqual(chart.getScene().plot,{x:128,y:128,width:512,height:256});
  }
  function verifyShortened(){
   verifyGeometry();const nodes=xNodes();
   assert.equal(nodes.length,3);
   for(const [i,node] of nodes.entries()){
    const x=horizontal?122-displayHeight/2:128+256*i;
    const y=horizontal?128+128*i:390+displayWidth/2;
    assert.equal(node.textContent,'X'+i+'…');
    assert.equal(node.attrs.get('aria-label'),names()[i]);
    assert.equal(node.attrs.get('x'),String(x));assert.equal(node.attrs.get('y'),String(y));
    assert.equal(node.attrs.get('transform'),'rotate(-90 '+x+' '+y+')');
    assert.equal(node.attrs.get('text-anchor'),'middle');assert.equal(node.attrs.get('dominant-baseline'),'central');
   }
  }
  function changed(action){
   const old=role(svg,'axes'),before=updates;
   action();assert.notEqual(role(svg,'axes'),old);assert.equal(old.parentNode,null);
   assert.equal(updates,before+1);verifyGeometry();
  }
  try{
   verifyShortened();const beforeText=xNodes().map(n=>n.textContent);
   const originalNames=names();
   suffix=' <renamed>';
   changed(()=>chart.update(first));verifyShortened();
   assert.notDeepEqual(names(),originalNames);assert.deepEqual(xNodes().map(n=>n.textContent),beforeText);
   const renamed=role(svg,'axes');chart.update(first);assert.equal(role(svg,'axes'),renamed);
   const priorPositions=xNodes().map(n=>[n.attrs.get('x'),n.attrs.get('y')]);
   if(horizontal)displayHeight=18;else displayWidth=20;
   changed(()=>chart.update(first));verifyShortened();
   for(const [i,node] of xNodes().entries()){
    assert.equal(node.attrs.get(horizontal?'y':'x'),priorPositions[i][horizontal?1:0]);
    assert.notEqual(node.attrs.get(horizontal?'x':'y'),priorPositions[i][horizontal?0:1]);
   }
   const retained=role(svg,'axes'),frame=chart.getFrame(),snapshot=tree(svg),priorUpdates=updates;
   suffix=' <rejected>';
   const error=new Error('detached accessible name assignment failed');
   const doc=svg.ownerDocument,create=doc.createElementNS;
   let failures=0;
   doc.createElementNS=function(ns,tag){
    const node=create.call(this,ns,tag),set=node.setAttribute;
    node.setAttribute=function(k,v){
     set.call(this,k,v);
     if(k==='aria-label'&&v==='X1 <rejected>'){failures++;throw error;}
    };
    return node;
   };
   try{
    assert.throws(()=>chart.update(first),actual=>actual===error);
    assert.equal(failures,1);assert.equal(chart.getFrame(),frame);
    assert.equal(role(svg,'axes'),retained);assert.deepEqual(tree(svg),snapshot);
    assert.equal(updates,priorUpdates);verifyGeometry();
   }finally{doc.createElementNS=create;}
   changed(()=>chart.update(first));verifyShortened();
   const same=role(svg,'axes');chart.update(first);assert.equal(role(svg,'axes'),same);
   // Remove shortening: replacement nodes must not retain an obsolete
   // accessible-name attribute, while the literal label remains intact.
   const expanded={...first,xAxis:{...first.xAxis,labelMaxWidth:200}};
   changed(()=>chart.update(expanded));
   assert.deepEqual(xNodes().map(n=>n.textContent),names());
   assert.ok(xNodes().every(n=>!n.attrs.has('aria-label')));
   // With a zero budget the labels are hidden, but not their grid lines.
   const hidden={...first,xAxis:{...first.xAxis,labelMaxWidth:0}};
   changed(()=>chart.update(hidden));assert.equal(xNodes().length,0);
   changed(()=>chart.update(first));verifyShortened();
  }finally{chart.destroy();}
 });
}

test('adaptive grid changes invalidate only SVG axes when final projection is unchanged',()=>{
 const {svg}=svgFixture(),first=config([stable],{xAxis:{domain:[0,100],ticks:'auto',tickSpacing:40}});
 const chart=createSvgChart(svg,first,{incremental:true}),plot=role(svg,'plot'),mark=plot.firstChild,axes=role(svg,'axes');
 const before=role(svg,'grid').attrs.get('d');
 const next={...first,xAxis:{...first.xAxis,tickSpacing:100}};
 chart.update(next);
 const s=chart.getScene(),after=role(svg,'grid').attrs.get('d');
 assert.notEqual(after,before);assert.notEqual(role(svg,'axes'),axes);assert.equal(role(svg,'plot'),plot);assert.equal(plot.firstChild,mark);
 assert.equal((after.match(/M/g)||[]).length,s.xTicks.length+s.yTicks.length);
 assert.deepEqual(tree(svg),fullTree(next));
 const last=role(svg,'axes');chart.update(next);assert.equal(role(svg,'axes'),last);chart.destroy();
});

test('retained radial SVG switches local coordinate bases without stale transforms or changed paint order',()=>{
  const {svg}=svgFixture(),first={kind:'donut',width:320,height:240,startAngle:.37,data:[{id:'a',value:1},{id:'b',value:3}]};
  const chart=createSvgRadialChart(svg,first,{incremental:true}),bg=role(svg,'background'),plot=role(svg,'plot');
  try{
    for(const next of [
      {...first,innerRadiusRatio:2**-60},
      {...first,innerRadiusRatio:2**-60,width:640,hiddenIds:['a']},
      {...first,kind:'pie',data:[{id:'a',value:4}]},
      first
    ]){
      chart.update(next);
      assert.equal(role(svg,'plot'),plot);
      if(next.width===first.width&&next!==first)assert.equal(role(svg,'axes'),undefined);
      const fresh=svgFixture();renderSvg(fresh.svg,buildRadialScene(next));
      assert.deepEqual(tree(svg),tree(fresh.svg));
      const scene=chart.getScene();
      const translated=scene.marks[0].coordinates[2]>0&&next.innerRadiusRatio===2**-60;
      for(const path of plot.children)assert.equal(path.attrs.has('transform'),translated);
    }
    assert.equal(role(svg,'axes'),undefined);
    // The background is replaced only for the intervening size change.
    assert.notEqual(role(svg,'background'),bg);
  }finally{chart.destroy();}
});

test('Canvas growing native disk paths copy the entire retained prefix and trace only the new tail',()=>{
 for(const kind of ['scatter','bubble']){
  const n=2300,capacity=n+30,ring=new RingBuffer(capacity),row=i=>({x:i%100,y:i%10,size:1+i%30});
  ring.appendMany(Array.from({length:n},(_,i)=>row(i)));
  const make=()=>config([{id:'a',kind,data:ring.snapshot(),...(kind==='bubble'?{sizeDomainMax:30}:{}),style:{fill:'rgba(1,2,3,.4)',radius:3}}]);
  const f=canvasFixture(),Constructor=f.canvas.ownerDocument.defaultView.Path2D,arc=Constructor.prototype.arc;
  let arcs=0,adds=0;
  Constructor.prototype.arc=function(...a){arcs++;arc.apply(this,a);};
  Constructor.prototype.addPath=function(path){adds++;this.commands.push(...path.commands);};
  const chart=createCanvasChart(f.canvas,make(),{cachePaths:true});
  const initial=f.built[0],saved=structuredClone(initial.commands);
  const verify=()=>{
   const fresh=canvasFixture();renderCanvas(fresh.canvas,buildScene(make()));
   assert.deepEqual(paintCalls(f.calls),paintCalls(fresh.calls));
   assert.equal(f.calls.filter(c=>c[0]==='fill').length,1);
   assert.deepEqual(initial.commands,saved,'Committed predecessor path must remain immutable');
  };
  let end=n;
  try{
   for(let t=0;t<3;t++){
    ring.appendMany(Array.from({length:10},(_,i)=>row(end+i)));end+=10;
    const before=f.built.length;
    if(t===1){
     const prior=f.built.at(-1),commands=structuredClone(prior.commands),frame=chart.getFrame(),fill=f.ctx.fill;
     f.ctx.fill=function(path){if(path)throw Error('growth draw failed');return fill.call(this,path);};
     try{assert.throws(()=>chart.update(make()),/growth draw failed/);}
     finally{f.ctx.fill=fill;}
     assert.equal(chart.getFrame(),frame);assert.deepEqual(prior.commands,commands);
     assert.equal(f.built.length,before+1);
    }
    const successfulStart=f.built.length;
    arcs=0;adds=0;f.calls.length=0;chart.update(make());
    assert.equal(arcs,10);assert.equal(adds,0);assert.equal(f.built.length,successfulStart+1);
    assert.equal(f.built.at(-1).copied,true);verify();
    const unchanged=f.built.length;
    arcs=0;adds=0;chart.update(make());assert.equal(arcs+adds,0);assert.equal(f.built.length,unchanged);
   }
   for(let t=0;t<2;t++){
    ring.appendMany(Array.from({length:10},(_,i)=>row(end+i)));end+=10;
    const before=f.built.length;
    arcs=0;adds=0;f.calls.length=0;chart.update(make());
    assert.ok(adds>0);assert.ok(t===0?arcs===capacity:arcs<1100,'Eviction must leave append-only mode');
    assert.ok(f.built.slice(before).every(p=>!p.copied));verify();
   }
   // A changed projection cannot clone the old native prefix.
   const before=f.built.length;arcs=0;adds=0;
   chart.update({...make(),width:700});
   assert.equal(arcs,capacity);assert.equal(adds,0);
   assert.ok(f.built.slice(before).every(p=>!p.copied));
  }finally{chart.destroy();}
 }
});
test('Canvas growth never copies a completely culled predecessor when new disks become visible',()=>{
 const n=2300,ring=new RingBuffer(n+10);
 ring.appendMany(Array.from({length:n},()=>({x:1,y:5})));
 const make=()=>config([{id:'a',kind:'scatter',data:ring.snapshot(),style:{radius:2,fill:'red'}}],{xAxis:{domain:[0,100],viewport:[40,60]}});
 const f=canvasFixture(),Constructor=f.canvas.ownerDocument.defaultView.Path2D,arc=Constructor.prototype.arc;
 let arcs=0,adds=0;
 Constructor.prototype.arc=function(...a){arcs++;arc.apply(this,a);};
 Constructor.prototype.addPath=function(path){adds++;this.commands.push(...path.commands);};
 const chart=createCanvasChart(f.canvas,make(),{cachePaths:true});
 try{
  assert.equal(arcs,0);
  ring.append({x:50,y:5});
  const before=f.built.length;
  f.calls.length=0;chart.update(make());
  assert.equal(arcs,n+1);assert.ok(adds>0);assert.ok(f.built.slice(before).every(p=>!p.copied));
  const fresh=canvasFixture();renderCanvas(fresh.canvas,buildScene(make()));assert.deepEqual(paintCalls(f.calls),paintCalls(fresh.calls));
 }finally{chart.destroy();}
});


test('Canvas FIFO chunk assembly failure leaves the committed model and native paths intact before a fresh retry',()=>{
 const count=2304,ring=new RingBuffer(count);
 const row=i=>({x:1+i%500,y:1+Math.floor(i/500)%250});
 ring.appendMany(Array.from({length:count},(_,i)=>row(i)));
 const spec=()=>({width:640,height:384,insets:{left:64,right:64,top:64,bottom:64},
  xAxis:{domain:[0,512],viewport:[0,512]},yAxis:{domain:[0,256],viewport:[0,256]},
  hitTesting:true,series:[{id:'p',kind:'scatter',data:ring.snapshot(),style:{radius:2,fill:'rgba(1,2,3,.4)'}}]});
 const f=canvasFixture(),Constructor=f.canvas.ownerDocument.defaultView.Path2D,arc=Constructor.prototype.arc;
 let arcs=0,adds=0,failAt=0,updates=0;
 const failure=new Error('native addPath failed after appending a block');
 Constructor.prototype.arc=function(...args){arcs++;arc.apply(this,args);};
 Constructor.prototype.addPath=function(path){
  this.commands.push(...path.commands);adds++;
  if(adds===failAt)throw failure;
 };
 const chart=createCanvasChart(f.canvas,spec(),{cachePaths:true});
 chart.on('update',()=>updates++);
 const expected=start=>Array.from({length:count},(_,i)=>{
  const {x,y}=row(start+i),px=64+x,py=320-y;
  return [['moveTo',px+2,py],['arc',px,py,2,0,2*Math.PI]];
 }).flat();
 function verify(start){
  const fills=f.calls.filter(c=>c[0]==='fill');
  assert.equal(fills.length,1);assert.deepEqual(fills[0][1],expected(start));
  assert.deepEqual(chart.getScene().plot,{x:64,y:64,width:512,height:256});
  assert.equal(chart.getHitTargetCount(),count);
  for(const i of [0,511,512,count-1]){
   const point=chart.getHitTargetAt(i).source.point;
   assert.deepEqual([point.x,point.y],[row(start+i).x,row(start+i).y]);
  }
 }
 try{
  verify(0);
  ring.appendMany(Array.from({length:512},(_,i)=>row(count+i)));
  arcs=adds=0;f.calls.length=0;chart.update(spec());
  verify(512);assert.equal(arcs,count);assert.equal(adds,5);assert.equal(updates,1);
  const old=chart.getFrame(),prior=f.built.map(path=>[path,structuredClone(path.commands)]);
  ring.append(row(count+512));const next=spec();
  arcs=adds=0;failAt=2;f.calls.length=0;
  assert.throws(()=>chart.update(next),error=>error===failure);
  assert.equal(adds,2);assert.equal(chart.getFrame(),old);assert.equal(updates,1);
  assert.deepEqual([f.canvas.width,f.canvas.height],[640,384]);
  assert.deepEqual(paintCalls(f.calls),[],'native path preparation must precede backing drawing');
  assert.deepEqual([chart.getHitTargetAt(0).source.point.x,chart.getHitTargetAt(0).source.point.y],[row(512).x,row(512).y]);
  for(const [path,saved] of prior)assert.deepEqual(path.commands,saved);
  const rejected=f.built.at(-1),rejectedCommands=structuredClone(rejected.commands);
  failAt=0;arcs=adds=0;f.calls.length=0;
  chart.update(next);verify(513);
  assert.equal(updates,2);assert.notEqual(chart.getFrame(),old);
  // Only the two partial boundary chunks are newly traced. The
  // three complete middle chunks still belong to the committed cache.
  assert.equal(arcs,768);assert.equal(adds,5);
  assert.notEqual(f.built.at(-1),rejected);assert.deepEqual(rejected.commands,rejectedCommands);
  for(const [path,saved] of prior)assert.deepEqual(path.commands,saved);
 }finally{chart.destroy();}
});


test('retained SVG FIFO line, step and area paths follow exact source-row geometry across gaps, growth and eviction',()=>{
 const capacity=1536,initialCount=800,gaps=new Set([0,1,770,772,1300,1301,1900,1902,2300,2301]);
 const row=i=>({x:i,y:gaps.has(i)?null:2+(i*17)%250});
 const batches=[1,255,1,256,1,255,256,257,513];
 const modes=[['line',undefined],['step-line','before'],['step-line','after'],['step-line','middle'],['area',undefined]];
 const baseline=8;
 let cases=0,singletons=0,closed=0;
 for(const [kind,step] of modes)for(const orientation of ['vertical','horizontal']){
  const horizontal=orientation==='horizontal',ring=new RingBuffer(capacity),{svg}=svgFixture();
  let end=initialCount;
  ring.appendMany(Array.from({length:end},(_,i)=>row(i)));
  const make=()=>({width:horizontal?384:640,height:horizontal?640:384,orientation,
   insets:{left:64,right:64,top:64,bottom:64},xAxis:{domain:[0,4096],viewport:[0,4096]},
   yAxis:{domain:[0,256],viewport:[0,256]},hitTesting:true,
   series:[{id:'p',kind,data:ring.snapshot(),...(step===undefined?{}:{step}),
    ...(kind==='area'?{baseline}:{}),style:{stroke:'rgba(1,2,3,.4)',fill:'rgba(4,5,6,.5)',radius:3}}]});
  const chart=createSvgChart(svg,make(),{incremental:true});
  const group=svg.firstChild,plot=role(svg,'plot'),axes=role(svg,'axes'),bg=role(svg,'background');
  let updates=0;chart.on('update',()=>updates++);
  const physical=(x,y)=>horizontal?[64+y,64+x/8]:[64+x/8,320-y];
  function path(points){return points.map(([x,y],i)=>(i?'L':'M')+x+' '+y).join('');}
  function expected(rows){
   const runs=[];let run=[];
   for(const r of rows){
    if(r.y===null){if(run.length)runs.push(run);run=[];}
    else run.push(r);
   }
   if(run.length)runs.push(run);
   const result=[];
   for(const points of runs){
    if(points.length===1){
     const [x,y]=physical(points[0].x,points[0].y),r=3,left=(x-r)+' '+y,right=(x+r)+' '+y;
     result.push(['dots','M'+left+'A3 3 0 1 1 '+right+'A3 3 0 1 1 '+left+'Z']);
     singletons++;continue;
    }
    const projected=points.map(p=>physical(p.x,p.y));
    if(kind==='area'){
     result.push(['polygon',path([physical(points[0].x,baseline),...projected,physical(points.at(-1).x,baseline)])+'Z']);
     closed++;
    }
    if(kind==='step-line'){
     const expanded=[projected[0]];
     for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      if(step==='before')expanded.push(physical(a.x,b.y));
      else if(step==='after')expanded.push(physical(b.x,a.y));
      else{
       const mid=(a.x+b.x)/2;
       expanded.push(physical(mid,a.y),physical(mid,b.y));
      }
      expanded.push(projected[i]);
     }
     result.push(['polyline',path(expanded)]);
    }else result.push(['polyline',path(projected)]);
   }
   return result;
  }
  function verify(){
   const start=Math.max(0,end-capacity),rows=Array.from({length:end-start},(_,i)=>row(start+i));
   const wanted=expected(rows);
   assert.deepEqual(plot.children.map(n=>[n.attrs.get('data-plotjs-role'),n.attrs.get('d')]),wanted,
    JSON.stringify({kind,step,orientation,start,end}));
   const actual=chart.getScene();
   assert.deepEqual(actual.plot,horizontal?{x:64,y:64,width:256,height:512}:{x:64,y:64,width:512,height:256});
   const valid=rows.filter(r=>r.y!==null);
   assert.equal(chart.getHitTargetCount(),valid.length);
   for(const i of [0,Math.floor(valid.length/2),valid.length-1]){
    const target=chart.getHitTargetAt(i);
    assert.deepEqual([target.source.point.x,target.source.point.y],[valid[i].x,valid[i].y]);
   }
   assert.equal(svg.firstChild,group);assert.equal(role(svg,'plot'),plot);
   assert.equal(role(svg,'axes'),axes);assert.equal(role(svg,'background'),bg);
   cases++;
  }
  try{
   verify();
   for(const batch of batches){
    ring.appendMany(Array.from({length:batch},(_,i)=>row(end+i)));end+=batch;
    chart.update(make());verify();
   }
   assert.equal(updates,batches.length);
   const nodes=plot.children.slice();chart.update(make());
   assert.equal(plot.children.length,nodes.length);
   for(let i=0;i<nodes.length;i++)assert.equal(plot.children[i],nodes[i]);
  }finally{chart.destroy();}
 }
 assert.equal(cases,100);assert.ok(singletons>0&&closed>0);
});

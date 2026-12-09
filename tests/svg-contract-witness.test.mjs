import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene} from '../dist/index.js';
import {createChart,renderSvg} from '../dist/svg.js';

// Model only the external DOM boundary, including moves and identity.
const NS='http://www.w3.org/2000/svg';
function fixture(){
 let beforeCreate;
 const doc={createElementNS(ns,tag){assert.equal(ns,NS);beforeCreate?.(tag);return new Node(tag);}};
 class Node{
  constructor(tag){this.localName=tag;this.namespaceURI=NS;this.ownerDocument=doc;this.children=[];this.parentNode=null;this.attrs=new Map();this.style={color:'',font:''};this.textContent='';}
  get firstChild(){return this.children[0]??null;}
  get nextSibling(){return this.parentNode?.children[this.parentNode.children.indexOf(this)+1]??null;}
  setAttribute(k,v){this.attrs.set(k,v);}
  insertBefore(node,ref){assert.ok(ref===null||ref.parentNode===this);if(node===ref)return node;if(node.parentNode)node.parentNode.removeChild(node);this.children.splice(ref===null?this.children.length:this.children.indexOf(ref),0,node);node.parentNode=this;return node;}
  append(...nodes){for(const node of nodes)this.insertBefore(node,null);}
  removeChild(node){const i=this.children.indexOf(node);assert.ok(i>=0);this.children.splice(i,1);node.parentNode=null;return node;}
  replaceChild(node,old){this.insertBefore(node,old);return this.removeChild(old);}
  replaceChildren(...nodes){for(const node of [...this.children])this.removeChild(node);this.append(...nodes);}
 }
 return {svg:new Node('svg'),beforeCreate(fn){beforeCreate=fn;}};
}
const role=(n,name)=>n.attrs.get('data-plotjs-role')===name?n:n.children.map(c=>role(c,name)).find(Boolean);
const tree=n=>({tag:n.localName,attrs:[...n.attrs].sort(),style:{...n.style},text:n.textContent,children:n.children.map(tree)});
const config={width:240,height:240,insets:{left:20,right:20,top:20,bottom:20},hitTesting:true,
 xAxis:{domain:[0,100],viewport:[0,100]},yAxis:{domain:[0,100],viewport:[0,100]},series:[
 {id:'a',kind:'area',data:[{x:20,y:40},{x:70,y:20}],style:{stroke:'blue',fill:'cyan',lineWidth:3},baseline:0},
 {id:'b',kind:'bar',data:[{x:20,y:40},{x:70,y:20}],style:{fill:'red',barWidth:20}},
 {id:'c',kind:'scatter',data:[{x:40,y:60}],style:{fill:'green',radius:4}},
 {id:'d',kind:'bubble',data:[{x:20,y:70,size:1},{x:70,y:20,size:4}],style:{fill:'purple',radius:10}}
 ]};
// Hand-worked coordinates: the plot is [20,220] on both axes,
// 2 pixels per unit. Vertical values ascend upwards; horizontal
// logical X ascends downwards. Bars have a 20px physical thickness.
const expected={
 vertical:{area:'M60 220L60 140L160 180L160 220Z',line:'M60 140L160 180',rects:[[50,140,20,80],[150,180,20,40]],dots:'M96 100A4 4 0 1 1 104 100A4 4 0 1 1 96 100Z',circles:'M55 80A5 5 0 1 1 65 80A5 5 0 1 1 55 80ZM150 180A10 10 0 1 1 170 180A10 10 0 1 1 150 180Z'},
 horizontal:{area:'M20 60L100 60L60 160L20 160Z',line:'M100 60L60 160',rects:[[20,50,80,20],[20,150,40,20]],dots:'M136 100A4 4 0 1 1 144 100A4 4 0 1 1 136 100Z',circles:'M155 60A5 5 0 1 1 165 60A5 5 0 1 1 155 60ZM50 160A10 10 0 1 1 70 160A10 10 0 1 1 50 160Z'}
};
function assertGeometry(svg,orientation){
 const e=expected[orientation],p=role(svg,'plot');
 assert.deepEqual(['width','height','viewBox'].map(k=>svg.attrs.get(k)),['240','240','0 0 240 240']);
 assert.deepEqual(['x','y','width','height','viewBox','overflow'].map(k=>p.attrs.get(k)),['20','20','200','200','20 20 200 200','hidden']);
 assert.deepEqual(p.children.map(n=>[n.localName,n.attrs.get('data-plotjs-role'),n.style.color]),[
  ['path','polygon','cyan'],['path','polyline','blue'],['rect',undefined,'red'],['rect',undefined,'red'],['path','dots','green'],['path','circles','purple']]);
 const [area,line,a,b,dots,circles]=p.children;
 assert.deepEqual([area,line,dots,circles].map(n=>n.attrs.get('d')),[e.area,e.line,e.dots,e.circles]);
 assert.deepEqual([a,b].map(n=>['x','y','width','height'].map(k=>n.attrs.get(k))),e.rects.map(r=>r.map(String)));
 for(const n of [area,a,b,dots,circles])assert.equal(n.attrs.get('fill'),'currentColor');
 assert.deepEqual(['fill','stroke','stroke-width'].map(k=>line.attrs.get(k)),['none','currentColor','3']);
}
for(const orientation of ['vertical','horizontal'])test(`SVG preserves literal contours, all rectangle dimensions, circle centers and paint order (${orientation})`,()=>{
 const {svg}=fixture(),spec={...config,orientation};
 renderSvg(svg,buildScene(spec));assertGeometry(svg,orientation);
 const retained=fixture(),chart=createChart(retained.svg,{...spec,series:[]},{incremental:true});
 try{chart.update(spec);assertGeometry(retained.svg,orientation);}
 finally{chart.destroy();}
});

for(const incremental of [false,true])test(`SVG detached DOM creation failure preserves the entire committed target and chart (incremental=${incremental})`,()=>{
 const f=fixture(),{svg}=f;svg.setAttribute('class','consumer-chart');
 const chart=createChart(svg,config,{incremental}),frame=chart.getFrame(),scene=chart.getScene(),old=tree(svg),root=svg.firstChild;
 const oldHit=chart.hitTest(100,100,0);assert.equal(oldHit.source.seriesId,'c');
 const failure=new Error('detached mark creation failed');let paths=0,updates=0;chart.on('update',()=>updates++);
 // The axes and earlier marks have already been prepared when the last
 // variable-radius disk path is requested. No live mutation is permitted yet.
 const next={...config,width:280,theme:{background:'#eeeeee'},series:config.series.map(s=>({...s,style:{...s.style,fill:'orange'}}))};
 try{
  f.beforeCreate(tag=>{if(tag==='path'&&++paths===6)throw failure;});
  assert.throws(()=>chart.update(next),e=>e===failure);assert.equal(paths,6);
  assert.equal(svg.firstChild,root);assert.deepEqual(tree(svg),old);
  assert.equal(chart.getFrame(),frame);assert.deepEqual(chart.getScene(),scene);assert.deepEqual(chart.hitTest(100,100,0),oldHit);assert.equal(updates,0);
  f.beforeCreate(undefined);chart.update(next);
  assert.equal(chart.getFrame().width,280);assert.equal(updates,1);assert.equal(svg.attrs.get('width'),'280');assert.equal(svg.attrs.get('class'),'consumer-chart');
  const reference=fixture();reference.svg.setAttribute('class','consumer-chart');renderSvg(reference.svg,buildScene(next));
  assert.deepEqual(tree(svg),tree(reference.svg));
 }finally{f.beforeCreate(undefined);chart.destroy();}
});

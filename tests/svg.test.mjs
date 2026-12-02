import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, createRegistry } from '../dist/index.js';
import { renderSvg, createChart } from '../dist/svg.js';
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
  chart.destroy();chart.destroy();assert.throws(()=>chart.update(spec()));assert.equal(svg.attrs.get('width'),'800');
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

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine} from '../dist/index.js';
import {observeChartSize} from '../dist/interaction.js';

const config={width:400,height:300,series:[]};
function fixture(onResize){
 let renders=0,observer;
 const chart=createChartEngine(config,{render(){renders++;},destroy(){}});
 class Observer{
  constructor(callback){this.callback=callback;this.observed=[];this.disconnects=0;observer=this;}
  observe(element){this.observed.push(element);}
  disconnect(){this.disconnects++;}
 }
 const target={ownerDocument:{defaultView:{ResizeObserver:Observer}}};
 const binding=observeChartSize(chart,target,onResize);
 const entry=(element,width,height)=>({target:element,contentRect:{width,height}});
 return {chart,binding,observer,target,entry,get renders(){return renders;}};
}
test('resize uses only the observed element from a batch and does not commit chart dimensions',()=>{
 const sizes=[],f=fixture(size=>sizes.push(size)),{chart,binding,observer,target,entry}=f,frame=chart.getFrame(),foreign={};
 try{
  assert.deepEqual(observer.observed,[target]);
  observer.callback([]);observer.callback([entry(foreign,500,500)]);assert.deepEqual(sizes,[]);
  observer.callback([entry(foreign,1000,1000),entry(target,320.5,210.25)]);
  observer.callback([entry(target,320.5,210.25),entry(foreign,640,480)]);
  assert.deepEqual(sizes,[{width:320.5,height:210.25}]);assert.ok(Object.isFrozen(sizes[0]));
  for(const [width,height] of [[NaN,1],[1,NaN],[-1,1],[1,0],[1,Infinity]])observer.callback([entry(target,width,height)]);
  assert.equal(sizes.length,1);
  observer.callback([entry(target,320.5,220)]);assert.deepEqual(sizes,[{width:320.5,height:210.25},{width:320.5,height:220}]);
  assert.equal(chart.getFrame(),frame);assert.equal(f.renders,1);
  binding.destroy();binding.destroy();assert.equal(observer.disconnects,1);
  observer.callback([entry(target,800,600)]);assert.equal(sizes.length,2);
 }finally{binding.destroy();chart.destroy();}
 assert.equal(observer.disconnects,1);
});
test('resize commits the reported size before calling a throwing or reentrant consumer',()=>{
 const failure=Error('application resize rejected'),sizes=[];let reenter=false,f;
 f=fixture(size=>{
  sizes.push(size);
  if(sizes.length===1)throw failure;
  if(reenter){reenter=false;f.observer.callback([f.entry(f.target,size.width,size.height)]);}
 });
 const {chart,binding,observer,target,entry}=f,frame=chart.getFrame();
 try{
  assert.throws(()=>observer.callback([entry(target,320,200)]),error=>error===failure);
  assert.deepEqual(sizes,[{width:320,height:200}]);
  assert.doesNotThrow(()=>observer.callback([entry(target,320,200)]));assert.equal(sizes.length,1);
  reenter=true;observer.callback([entry(target,330,210)]);
  assert.deepEqual(sizes,[{width:320,height:200},{width:330,height:210}]);
  observer.callback([entry(target,340,220)]);assert.deepEqual(sizes.at(-1),{width:340,height:220});assert.equal(sizes.length,3);
  assert.equal(chart.getFrame(),frame);assert.equal(f.renders,1);
  chart.destroy();assert.equal(observer.disconnects,1);
  observer.callback([entry(target,350,230)]);assert.equal(sizes.length,3);
 }finally{binding.destroy();chart.destroy();}
});

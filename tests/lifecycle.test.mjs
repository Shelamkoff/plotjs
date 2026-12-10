import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine,createRadialChartEngine,ChartEventError} from '../dist/index.js';
const spec={width:400,height:300,hitTesting:true,series:[{id:'a',kind:'line',label:'Signal',style:{stroke:'red'},data:[{x:1,y:2}]}]};
const noop={render(){},destroy(){}};
test('frame is lightweight, cached, immutable and includes resolved legend',()=>{
 const c=createChartEngine(spec,noop);const frame=c.getFrame();assert.equal(c.getFrame(),frame);assert.equal(frame.hitTesting,true);assert.equal(frame.width,400);assert.equal(frame.marks,undefined);assert.deepEqual(frame.legend,[{id:'a',label:'Signal',kind:'line',color:'red',visible:true}]);assert.ok(Object.isFrozen(frame.legend[0]));
 c.update({...spec,width:500});assert.equal(c.getFrame().width,500);assert.equal(frame.width,400);c.destroy();assert.throws(()=>c.getFrame(),{name:'Error',message:'Chart has been destroyed'});
});
test('typed lifecycle subscriptions are independent and observe committed frames',()=>{
 const c=createChartEngine(spec,noop),calls=[];
 const fn=e=>{calls.push(e.frame.width);assert.equal(c.getFrame(),e.frame);assert.throws(()=>c.update(spec),/busy/)};
 const a=c.on('update',fn),b=c.on('update',fn);c.update({...spec,width:500});a();a();c.update({...spec,width:600});assert.deepEqual(calls,[500,500,600]);b();c.destroy();assert.throws(()=>c.on('update',fn),{name:'Error',message:'Chart has been destroyed'});
});
test('event addition/removal during emission, no event on failed render',()=>{
 let fail=false;const renderError=Error('render failure');
 const c=createChartEngine(spec,{render(){if(fail)throw renderError;},destroy(){}}),calls=[];
 try{
  let off; c.on('update',()=>{calls.push(1);off();c.on('update',()=>calls.push(3));});off=c.on('update',()=>calls.push(2));
  c.update({...spec,width:410});assert.deepEqual(calls,[1]);
  c.update({...spec,width:420});assert.deepEqual(calls,[1,1,3]);
  const committed=c.getScene(),frame=c.getFrame();
  fail=true;assert.throws(()=>c.update({...spec,width:700}),e=>e===renderError);
  assert.deepEqual(calls,[1,1,3]);assert.equal(c.getFrame(),frame);assert.deepEqual(c.getScene(),committed);
  fail=false;c.update({...spec,width:430});assert.equal(c.getFrame().width,430);assert.deepEqual(calls,[1,1,3,1,3,3]);
 }finally{c.destroy();}
});
test('observer failures do not roll back committed chart or skip other observers',()=>{
 const c=createChartEngine(spec,noop),calls=[],observerError=Error('observer');
 try{
  c.on('update',()=>{throw observerError;});c.on('update',e=>calls.push(e.frame.width));
  assert.throws(()=>c.update({...spec,width:501}),e=>e instanceof ChartEventError&&e.eventType==='update'&&e.errors.length===1&&e.errors[0]===observerError);
  assert.equal(c.getFrame().width,501);assert.equal(c.getScene().width,501);assert.deepEqual(calls,[501]);
 }finally{c.destroy();}
});
test('destroy notifies even after renderer failure and is terminal',()=>{
 let called=0;const cleanupError=Error('cleanup'),c=createChartEngine(spec,{render(){},destroy(){throw cleanupError;}});
 c.on('destroy',()=>{called++;assert.throws(()=>c.getFrame(),/destroyed/);});
 // Identity is intentional: an assertion thrown inside the observer
 // must not be hidden inside a matching aggregate cleanup message.
 assert.throws(()=>c.destroy(),e=>e===cleanupError);
 c.destroy();assert.equal(called,1);assert.throws(()=>c.getFrame(),/destroyed/);
});
test('radial legend includes zero slices and resolved labels',()=>{
 const c=createRadialChartEngine({width:400,height:300,kind:'donut',data:[{id:'zero',value:0},{id:'a',value:2,label:'A',color:'red'}]},noop);
 assert.deepEqual(c.getFrame().legend.map(({id,label,kind})=>({id,label,kind})),[{id:'zero',label:'zero',kind:'donut'},{id:'a',label:'A',kind:'donut'}]);c.destroy();
});

test('destroy observer failures are collected and other cleanup still occurs',()=>{
 const rendererError=Error('renderer'),listenerError=Error('listener');
 const c=createChartEngine(spec,{render(){},destroy(){throw rendererError;}});let count=0;
 const off=c.on('destroy',()=>{throw listenerError;});c.on('destroy',()=>count++);
 assert.throws(()=>c.destroy(),e=>e instanceof AggregateError&&e.errors.length===2&&e.errors[0]===rendererError&&e.errors[1]===listenerError);
 assert.equal(count,1);assert.throws(()=>c.getFrame(),/destroyed/);off();c.destroy();
});

test('destroy detaches owned engine dependencies before invoking renderer and observer cleanup',()=>{
 for(const radial of [false,true]){
  let chart,rendered=0,destroyed=0,notified=0;
  const cleanupError=Error('cleanup');
  const renderer={render(){rendered++;},destroy(){
   destroyed++;assert.throws(()=>chart.getFrame(),/destroyed/);assert.throws(()=>chart.getScene(),/destroyed/);
   assert.throws(()=>chart.update({}),/busy/);throw cleanupError;
  }};
  const cfg=radial?{width:400,height:300,kind:'pie',data:[{id:'a',value:1}]}:spec;
  chart=radial?createRadialChartEngine(cfg,renderer):createChartEngine(cfg,renderer);
  chart.on('destroy',()=>{notified++;assert.throws(()=>chart.hitTest(1,1),/destroyed/);assert.throws(()=>chart.destroy(),/busy/);});
  assert.throws(()=>chart.destroy(),e=>e===cleanupError);chart.destroy();
  assert.equal(rendered,1);assert.equal(destroyed,1);assert.equal(notified,1);
 }
});

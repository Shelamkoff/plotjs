import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine,createRadialChartEngine,ChartEventError} from '../dist/index.js';
import {attachInteractions} from '../dist/interaction.js';

const cartesian={width:240,height:240,insets:{left:20,right:20,top:20,bottom:20},hitTesting:true,
 xAxis:{domain:[0,100]},yAxis:{domain:[0,100]},series:[{id:'p',kind:'scatter',data:[{x:25,y:50}],style:{radius:4}}]};
const radial={width:240,height:240,kind:'donut',startAngle:0,hitTesting:true,data:[{id:'a',value:1}]};

function aggregate(fn,expected,matcher){
 assert.throws(fn,error=>{
  assert.ok(error instanceof AggregateError);
  assert.match(error.message,matcher);
  assert.equal(error.errors.length,expected.length);
  for(const [i,value] of expected.entries())assert.equal(error.errors[i],value,'error identity/order '+i);
  return true;
 });
}
for(const [kind,create,config] of [['cartesian',createChartEngine,cartesian],['radial',createRadialChartEngine,radial]]){
 test(`${kind} update collects every observer failure in delivery order and preserves the committed transition`,()=>{
  let renders=0,disposed=0;
  const chart=create(config,{render(){renders++;},destroy(){disposed++;}});
  const original=chart.getFrame(),calls=[],a=Error('first observer'),b=TypeError('second observer'),c={reason:'third observer'};
  const observed=e=>{assert.equal(e.type,'update');assert.equal(e.frame,chart.getFrame());assert.equal(e.frame.width,280);assert.equal(renders,2);};
  try{
   let removeSkipped,removeLate;
   const offA=chart.on('update',e=>{observed(e);calls.push('a');removeSkipped();removeLate=chart.on('update',event=>calls.push(['late',event.frame.width]));throw a;});
   removeSkipped=chart.on('update',()=>calls.push('removed'));
   const offB=chart.on('update',e=>{observed(e);calls.push('b');throw b;});
   const offC=chart.on('update',e=>{observed(e);calls.push('c');throw c;});
   const offD=chart.on('update',e=>{observed(e);calls.push('d');});
   assert.throws(()=>chart.update({...config,width:280}),error=>{
    assert.ok(error instanceof ChartEventError);assert.equal(error.eventType,'update');
    assert.equal(error.errors.length,3);assert.equal(error.errors[0],a);assert.equal(error.errors[1],b);assert.equal(error.errors[2],c);return true;
   });
   assert.deepEqual(calls,['a','b','c','d']);assert.notEqual(chart.getFrame(),original);
   assert.equal(original.width,240);assert.equal(chart.getFrame().width,280);assert.equal(chart.getScene().width,280);
   offA();offB();offC();offD();removeSkipped();removeSkipped();
   chart.update({...config,width:300});assert.deepEqual(calls,['a','b','c','d',['late',300]]);
   assert.equal(renders,3);assert.equal(chart.getFrame().width,300);removeLate();
   chart.update(config);assert.equal(renders,4);assert.deepEqual(calls,['a','b','c','d',['late',300]]);
  }finally{chart.destroy();}
  assert.equal(disposed,1);
 });
 test(`${kind} destroy reports all cleanup and observer errors once and remains terminal`,()=>{
  const cleanup=Error('renderer cleanup'),a=Error('first destroy observer'),b=TypeError('second destroy observer');
  const order=[];const chart=create(config,{render(){},destroy(){order.push('renderer');throw cleanup;}});
  const first=chart.on('destroy',e=>{assert.deepEqual(e,{type:'destroy'});order.push('a');throw a;});
  chart.on('destroy',()=>{order.push('b');throw b;});
  chart.on('destroy',()=>order.push('c'));
  aggregate(()=>chart.destroy(),[cleanup,a,b],/Chart destroyed; renderer cleanup and listeners failed/);
  assert.deepEqual(order,['renderer','a','b','c']);
  first();first();chart.destroy();assert.deepEqual(order,['renderer','a','b','c']);
  for(const fn of [()=>chart.getScene(),()=>chart.getFrame(),()=>chart.getHitTargetCount(),()=>chart.getHitTargetAt(0),()=>chart.hitTest(70,120,0),()=>chart.update(config),()=>chart.on('destroy',()=>{})])assert.throws(fn,/Chart has been destroyed/);
 });
}

// Model the listener identity at the external host boundary. Unlike
// EventTarget.dispatchEvent, direct invocation permits synchronous
// observation of the exact thrown error without host exception reporting.
class Target{
 listeners=new Map();removed=[];onRemove;
 addEventListener(type,listener){assert.equal(this.listeners.has(type),false);this.listeners.set(type,listener);}
 removeEventListener(type,listener){assert.equal(this.listeners.get(type),listener);this.listeners.delete(type);this.removed.push(type);this.onRemove?.(type,listener);}
}
const pointer={clientX:70,clientY:120,button:0,isPrimary:true};
test('interaction makes retained host callbacks inert before removal and attempts all cleanup after failure',()=>{
 const chart=createChartEngine(cartesian,{render(){},destroy(){}}),target=new Target();
 let mapped=0,queried=0;const trace=[],hostError=Error('host removal failed'),leaveError=Error('leave failure'),destroyError=Error('destroy failure');
 const chartPort={getFrame:()=>chart.getFrame(),on:(...args)=>chart.on(...args),hitTest(...args){queried++;return chart.hitTest(...args);}};
 const binding=attachInteractions(chartPort,target,{tolerance:0,mapPointer(p,frame,element){mapped++;assert.equal(frame,chart.getFrame());assert.equal(element,target);return p;}});
 const retained=new Map(target.listeners);
 try{
  binding.on('move',e=>{trace.push('move');assert.deepEqual(e.position,{x:70,y:120});assert.equal(e.frame,chart.getFrame());assert.equal(e.hit.source.seriesId,'p');assert.equal(e.hit.distance,0);});
  binding.on('select',()=>trace.push('select'));
  binding.on('leave',e=>{trace.push(['leave',e.reason]);throw leaveError;});
  binding.on('leave',e=>trace.push(['leave later',e.reason]));
  binding.on('destroy',()=>{trace.push('destroy');throw destroyError;});
  binding.on('destroy',()=>trace.push('destroy later'));
  retained.get('pointermove')(pointer);assert.deepEqual([mapped,queried],[1,1]);
  target.onRemove=(type,listener)=>{if(type==='pointermove'){listener(pointer);throw hostError;}};
  aggregate(()=>binding.destroy(),[hostError,leaveError,destroyError],/Interaction cleanup failed/);
  assert.deepEqual(target.removed,['pointermove','pointerleave','pointercancel','click','pointerdown','pointerup']);assert.equal(target.listeners.size,0);
  assert.deepEqual(trace,['move',['leave','destroy'],['leave later','destroy'],'destroy','destroy later']);
  assert.deepEqual([mapped,queried],[1,1],'cleanup must not reuse live mapper or chart');
  for(const listener of retained.values())listener(pointer);
  binding.destroy();chart.update({...cartesian,width:280});
  assert.deepEqual([mapped,queried],[1,1]);assert.equal(trace.length,5);
  assert.throws(()=>binding.on('move',()=>{}),/Interaction has been destroyed/);
 }finally{binding.destroy();chart.destroy();}
});

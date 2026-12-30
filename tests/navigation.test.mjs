import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine,createRadialChartEngine,previewChartLayout,prepareViewportLayout} from '../dist/index.js';
import {attachViewportNavigation,observeChartSize} from '../dist/interaction.js';
const base={width:400,height:300,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:10,y:10}]}]};
const renderer={render(){},destroy(){}};
class Target {
 listeners=new Map();captured=new Set();localName='canvas';
 addEventListener(type,fn){const list=this.listeners.get(type)??[];list.push(fn);this.listeners.set(type,list);}
 removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)??[]).filter(f=>f!==fn));}
 setPointerCapture(id){this.captured.add(id);}
 hasPointerCapture(id){return this.captured.has(id);}
 releasePointerCapture(id){this.captured.delete(id);}
 fire(type,fields={}){const event={clientX:200,clientY:100,deltaY:-100,deltaMode:0,button:0,pointerId:1,isPrimary:true,defaultPrevented:false,cancelable:true,preventDefault(){this.defaultPrevented=true;},...fields};for(const fn of [...this.listeners.get(type)??[]])fn(event);return event;}
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,`${a} != ${b}`);
test('wheel zoom is controlled, anchors at logical X, ignores outside and no-op',()=>{
 const chart=createChartEngine(base,renderer),target=new Target(),requests=[];
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,wheelSensitivity:Math.log(2)/100,onChange:request=>requests.push(request)});
 const axis=chart.getFrame().navigation.x,x=(axis.range[0]+axis.range[1])/2;
 assert.equal(target.fire('wheel',{clientX:0}).defaultPrevented,false);
 assert.equal(target.fire('wheel',{clientX:x,deltaY:100}).defaultPrevented,false);
 assert.equal(target.fire('wheel',{clientX:x}).defaultPrevented,true);
 assert.equal(requests.length,1);assert.equal(requests[0].reason,'wheel');assert.deepEqual(requests[0].viewport,[2.5,7.5]);assert.deepEqual(chart.getFrame().navigation.x.domain,[0,10]);
 binding.destroy();target.fire('wheel',{clientX:x});assert.equal(requests.length,1);chart.destroy();
});
test('drag pans incrementally through committed updates, horizontal orientation and capture cleanup',()=>{
 const spec={...base,orientation:'horizontal',xAxis:{viewport:[2,6]}},chart=createChartEngine(spec,renderer),target=new Target(),requests=[];
 attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange:r=>{requests.push(r);chart.update({...spec,xAxis:{viewport:r.viewport}});}});
 const f=chart.getFrame(),axis=f.navigation.x,span=axis.range[1]-axis.range[0],x=f.plot.x+f.plot.width/2,y=(axis.range[0]+axis.range[1])/2;
 target.fire('pointerdown',{clientX:x,clientY:y});assert.ok(target.captured.has(1));
 target.fire('pointermove',{clientX:x,clientY:y-span/4,pointerId:2});assert.equal(requests.length,0);
 target.fire('pointermove',{clientX:x,clientY:y-span/4});assert.equal(requests[0].reason,'pan');close(requests[0].viewport[0],3);close(requests[0].viewport[1],7);
 target.fire('pointermove',{clientX:x,clientY:y-span/2});close(requests[1].viewport[0],4);close(requests[1].viewport[1],8);
 target.fire('pointercancel');assert.equal(target.captured.size,0);target.fire('pointermove',{clientY:0});assert.equal(requests.length,2);
 target.fire('pointerdown',{clientX:x,clientY:y});chart.destroy();assert.equal(target.captured.size,0);assert.ok([...target.listeners.values()].every(a=>a.length===0));
});
test('external update cancels drag, stale mapper result is discarded, disabled controls and radial reject',()=>{
 const chart=createChartEngine({...base,xAxis:{viewport:[2,8]}},renderer),target=new Target();let count=0;
 let reenter=false;const binding=attachViewportNavigation(chart,target,{mapPointer:p=>{if(reenter)chart.update(base);return p;},onChange:()=>count++});
 target.fire('pointerdown');chart.update({...base,width:410});assert.equal(target.captured.size,0);target.fire('pointermove',{clientX:100});assert.equal(count,0);
 reenter=true;target.fire('wheel');assert.equal(count,0);binding.destroy();
 const disabled=attachViewportNavigation(chart,target,{wheel:false,pan:false,onChange:()=>count++});target.fire('wheel');target.fire('pointerdown');assert.equal(count,0);disabled.destroy();
 assert.throws(()=>attachViewportNavigation(chart,target,{onChange(){},wheelSensitivity:0}),{name:'TypeError',message:'Invalid viewport navigation options'});chart.destroy();
 const radial=createRadialChartEngine({width:400,height:300,kind:'pie',data:[]},renderer);assert.throws(()=>attachViewportNavigation(radial,target,{onChange(){}}),{name:'TypeError',message:'Viewport navigation requires a Cartesian chart'});radial.destroy();
});
test('size observation is controlled, ignores duplicate and zero sizes, disconnects on destruction',()=>{
 const chart=createChartEngine(base,renderer),target={},sizes=[];let observer;
 class Observer{constructor(cb){this.cb=cb;observer=this;}observe(e){this.element=e;}disconnect(){this.disconnected=true;}fire(width,height){this.cb([{target:this.element,contentRect:{width,height}}]);}}
 target.ownerDocument={defaultView:{ResizeObserver:Observer}};
 const binding=observeChartSize(chart,target,s=>sizes.push(s));observer.fire(0,200);observer.fire(320,200);observer.fire(320,200);observer.fire(320.5,210);observer.fire(Infinity,20);
 assert.deepEqual(sizes,[{width:320,height:200},{width:320.5,height:210}]);assert.ok(Object.isFrozen(sizes[0]));assert.equal(chart.getFrame().width,400);
 chart.destroy();assert.equal(observer.disconnected,true);observer.fire(500,500);assert.equal(sizes.length,2);binding.destroy();
});
test('size observation setup failure cleans up and missing capability is explicit',()=>{
 const chart=createChartEngine(base,renderer);let disconnected=0;
 class Observer{observe(){throw Error('observe failed');}disconnect(){disconnected++;}}
 assert.throws(()=>observeChartSize(chart,{ownerDocument:{defaultView:{ResizeObserver:Observer}}},()=>{}),/observe failed/);assert.equal(disconnected,1);
 assert.throws(()=>observeChartSize(chart,{ownerDocument:{defaultView:{}}},()=>{}),/ResizeObserver/);chart.destroy();assert.equal(disconnected,1);
});
test('wheel preserves anchor when initial bar padding disappears',()=>{
 const spec={...base,series:[{id:'a',kind:'bar',style:{barWidth:40},data:[{x:0,y:2},{x:10,y:4}]}]};
 const chart=createChartEngine(spec,renderer),target=new Target();
 attachViewportNavigation(chart,target,{mapPointer:p=>p,wheelSensitivity:Math.log(2)/100,onChange:r=>chart.update({...spec,xAxis:{viewport:r.viewport}})});
 const previous=chart.getScene(),x=previous.xScale.map(2.5),y=previous.plot.y+previous.plot.height/2;
 target.fire('wheel',{clientX:x,clientY:y});close(chart.getScene().xScale.map(2.5),x);chart.destroy();
});
test('capture failure and reentrant mapper/resize cleanup do not retain resources',()=>{
 const chart=createChartEngine(base,renderer),target=new Target();const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange(){}});
 target.setPointerCapture=()=>{throw Error('capture failed')};assert.throws(()=>target.fire('pointerdown'),/capture failed/);assert.equal(target.captured.size,0);
 binding.destroy();assert.ok([...target.listeners.values()].every(a=>a.length===0));
 let observer;class Observer{constructor(cb){this.cb=cb;observer=this;}observe(e){this.element=e;}disconnect(){this.done=true;}}
 const element={ownerDocument:{defaultView:{ResizeObserver:Observer}}};let count=0;
 observeChartSize(chart,element,()=>{count++;chart.destroy();});observer.cb([{target:element,contentRect:{width:500,height:300}}]);observer.cb([{target:element,contentRect:{width:600,height:300}}]);assert.equal(count,1);assert.equal(observer.done,true);
});
test('lost capture, nonprimary and disabled wheel controls are isolated',()=>{
 const chart=createChartEngine({...base,xAxis:{viewport:[2,8]}},renderer),target=new Target();let calls=0;
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,wheel:false,onChange(){calls++;}});
 target.fire('wheel');target.fire('pointerdown',{button:2});target.fire('pointerdown',{isPrimary:false});assert.equal(target.captured.size,0);
 target.fire('pointerdown');target.fire('lostpointercapture');assert.equal(target.captured.size,0);target.fire('pointermove',{clientX:100});assert.equal(calls,0);
 binding.destroy();chart.destroy();
});
test('navigation cleanup attempts all listeners even if capture release fails',()=>{
 const chart=createChartEngine({...base,xAxis:{viewport:[2,8]}},renderer),target=new Target();
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange(){}});target.fire('pointerdown');
 target.releasePointerCapture=()=>{throw Error('release failed');};assert.throws(()=>binding.destroy(),/cleanup failed/);
 assert.ok([...target.listeners.values()].every(a=>a.length===0));binding.destroy();chart.destroy();
});

test('reentrant pointer capture cannot survive binding destruction or external update',()=>{
 for(const destroy of [false,true]){
  const chart=createChartEngine(base,renderer),target=new Target();
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange(){}});
  target.setPointerCapture=id=>{if(destroy)binding.destroy();else chart.update({...base,width:410});target.captured.add(id);};
  target.fire('pointerdown');assert.equal(target.captured.size,0);
  binding.destroy();chart.destroy();
 }
});
test('pointer capture that throws after acquiring capture still releases it',()=>{
 const chart=createChartEngine(base,renderer),target=new Target();
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange(){}});
 target.setPointerCapture=id=>{target.captured.add(id);throw Error('capture failed');};
 assert.throws(()=>target.fire('pointerdown'),/capture failed/);assert.equal(target.captured.size,0);
 binding.destroy();chart.destroy();
});

test('capture failure following reentrant destruction also releases acquired capture',()=>{
 const chart=createChartEngine(base,renderer),target=new Target();
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange(){}});
 target.setPointerCapture=id=>{binding.destroy();target.captured.add(id);throw Error('capture failed');};
 assert.throws(()=>target.fire('pointerdown'),/capture failed/);assert.equal(target.captured.size,0);
 chart.destroy();
});

test('layout-aware wheel previews without intermediate commits and publishes one corrected request',()=>{
 for(const orientation of ['vertical','horizontal']){
  let spec={...base,width:600,height:400,orientation,xAxis:{domain:[0,10],ticks:5,format:v=>v>=9?'wide':'short'},
   axisLabelLayout:{autoInsets:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}}};
  let renders=0,previews=0,requests=0;
  const chart=createChartEngine(spec,{render(){renders++;},destroy(){}}),target=new Target();
  const first=chart.getScene(),logical=orientation==='horizontal'?first.yScale:first.xScale,pos=logical.map(4);
  const options={mapPointer:p=>p,wheelSensitivity:Math.log(2)/100,previewZoomRange(viewport,frame){
   assert.equal(this,options);assert.equal(frame,chart.getFrame());assert.equal(renders,1);previews++;
   return previewChartLayout({...spec,xAxis:{...spec.xAxis,viewport}}).navigation.x.range;
  },onChange(request){
   requests++;assert.ok(request.zoom?.converged);assert.equal(request.zoom.passes,previews);assert.equal(request.viewport,request.zoom.viewport);
   spec={...spec,xAxis:{...spec.xAxis,viewport:request.viewport}};chart.update(spec);
  }};
  const binding=attachViewportNavigation(chart,target,options);
  const event=target.fire('wheel',{clientX:orientation==='horizontal'?first.plot.x+first.plot.width/2:pos,clientY:orientation==='horizontal'?pos:first.plot.y+first.plot.height/2});
  assert.equal(event.defaultPrevented,true);assert.equal(requests,1);assert.equal(previews,2);assert.equal(renders,2);
  const next=chart.getScene();close((orientation==='horizontal'?next.yScale:next.xScale).map(4),pos);
  binding.destroy();chart.destroy();
 }
});
test('stale preview, cancellation and reentrant wheel cannot publish or cancel the initiating event',()=>{
 for(const action of ['update','destroy','binding','cancel','throw','nested']){
  const chart=createChartEngine(base,renderer),target=new Target();let calls=0,requests=0,binding;
  binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,previewZoomRange(){
   calls++;
   if(action==='update')chart.update({...base,width:410});
   if(action==='destroy')chart.destroy();
   if(action==='binding')binding.destroy();
   if(action==='throw')throw Error('preview failed');
   if(action==='nested'){assert.equal(target.fire('wheel').defaultPrevented,false);return undefined;}
   return undefined;
  },onChange(){requests++;}});
  if(action==='throw')assert.throws(()=>target.fire('wheel'),/preview failed/);
  else assert.equal(target.fire('wheel').defaultPrevented,false);
  assert.equal(calls,1);assert.equal(requests,0);
  binding.destroy();chart.destroy();
 }
 const chart=createChartEngine(base,renderer),target=new Target();
 assert.throws(()=>attachViewportNavigation(chart,target,{onChange(){},previewZoomRange:null}),TypeError);
 assert.equal(target.listeners.size,0);chart.destroy();
});

test('prepared wheel predictor is created once per changed gesture, not retained across gestures',()=>{
 let spec={...base,width:600,height:400,xAxis:{domain:[0,10],ticks:5,format:v=>v>=9?'wide':'short'},axisLabelLayout:{autoInsets:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}}};
 let prepares=0,previews=0,requests=0;
 const chart=createChartEngine(spec,renderer),target=new Target();
 const options={mapPointer:p=>p,wheelSensitivity:Math.log(2)/100,prepareZoomRange(frame){
  assert.equal(this,options);assert.equal(frame,chart.getFrame());prepares++;
  const prepared=prepareViewportLayout(spec);
  return viewport=>{previews++;return prepared.preview(viewport).navigation.x.range;};
 },onChange(request){
  requests++;assert.ok(request.zoom?.converged);spec={...spec,xAxis:{...spec.xAxis,viewport:request.viewport}};chart.update(spec);
 }};
 const binding=attachViewportNavigation(chart,target,options);
 assert.equal(target.fire('wheel',{clientX:0}).defaultPrevented,false);
 assert.equal(target.fire('wheel',{deltaY:100}).defaultPrevented,false);
 assert.equal(prepares,0);
 const old=chart.getScene(),pos=old.xScale.map(4);
 assert.equal(target.fire('wheel',{clientX:pos,clientY:100}).defaultPrevented,true);
 assert.equal(prepares,1);assert.equal(previews,2);assert.equal(requests,1);
 close(chart.getScene().xScale.map(4),pos);
 target.fire('wheel',{clientX:pos,clientY:100});
 assert.equal(prepares,2);assert.equal(requests,2);assert.ok(previews>=3);
 binding.destroy();chart.destroy();
});
test('prepared wheel factory cancellation, validation and reentrant destruction are atomic',()=>{
 for(const mode of ['cancel','invalid','update','destroy','nested']){
  const chart=createChartEngine(base,renderer),target=new Target();let requests=0,prepares=0,predictions=0;
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,prepareZoomRange(){
   prepares++;
   if(mode==='cancel')return undefined;
   if(mode==='invalid')return 123;
   if(mode==='update')chart.update({...base,width:410});
   if(mode==='destroy')chart.destroy();
   if(mode==='nested'){assert.equal(target.fire('wheel').defaultPrevented,false);return undefined;}
   return ()=>{predictions++;return [64,376];};
  },onChange(){requests++;}});
  if(mode==='invalid')assert.throws(()=>target.fire('wheel'),/Invalid prepared zoom range predictor/);
  else assert.equal(target.fire('wheel').defaultPrevented,false);
  assert.equal(prepares,1);assert.equal(requests,0);assert.equal(predictions,0);
  binding.destroy();chart.destroy();
 }
 const chart=createChartEngine(base,renderer),target=new Target();
 assert.throws(()=>attachViewportNavigation(chart,target,{onChange(){},prepareZoomRange:null}),TypeError);
 assert.throws(()=>attachViewportNavigation(chart,target,{onChange(){},prepareZoomRange(){},previewZoomRange(){}}),TypeError);
 assert.equal(target.listeners.size,0);chart.destroy();
});

test('layout-aware drag creates one prepared predictor per move and preserves anchor across inset changes',()=>{
 for(const orientation of ['vertical','horizontal']){
  let spec={...base,width:600,height:400,orientation,xAxis:{domain:[0,10],viewport:[3,9],ticks:5,format:v=>v>=9?'wide':'short'},
   axisLabelLayout:{autoInsets:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}}};
  let renders=0,prepares=0,predictions=0,requests=0;
  const chart=createChartEngine(spec,{render(){renders++;},destroy(){}}),target=new Target();
  const first=chart.getScene(),logical=s=>orientation==='horizontal'?s.yScale:s.xScale,pos=logical(first).map(6);
  const coord=p=>orientation==='horizontal'?{clientX:first.plot.x+first.plot.width/2,clientY:p}:{clientX:p,clientY:first.plot.y+first.plot.height/2};
  const options={mapPointer:p=>p,preparePanRange(frame){
   assert.equal(this,options);assert.equal(frame,chart.getFrame());assert.equal(renders,requests+1);prepares++;
   const prepared=prepareViewportLayout(spec);
   return viewport=>{predictions++;return prepared.preview(viewport).navigation.x.range;};
  },onChange(request){
   requests++;assert.ok(request.pan?.converged);assert.equal(request.reason,'pan');assert.equal(request.zoom,undefined);assert.equal(request.viewport,request.pan.viewport);
   spec={...spec,xAxis:{...spec.xAxis,viewport:request.viewport}};chart.update(spec);
  }};
  const binding=attachViewportNavigation(chart,target,options);
  target.fire('pointerdown',coord(pos));assert.ok(target.captured.has(1));assert.equal(prepares,0);
  target.fire('pointermove',coord(pos));assert.equal(prepares,0);
  assert.equal(target.fire('pointermove',coord(pos+60)).defaultPrevented,true);
  assert.equal(requests,1);assert.equal(prepares,1);assert.equal(predictions,2);assert.equal(renders,2);
  assert.ok(target.captured.has(1));assert.notDeepEqual(chart.getScene().plot,first.plot);
  close(logical(chart.getScene()).map(6),pos+60);
  target.fire('pointermove',coord(pos+70));
  assert.equal(prepares,2);assert.equal(requests,2);assert.ok(target.captured.has(1));close(logical(chart.getScene()).map(6),pos+70);
  target.fire('pointerup');assert.equal(target.captured.size,0);
  binding.destroy();chart.destroy();
 }
});
test('cancelled or failed pan preview does not consume movement; accepted no-op at a bound advances baseline',()=>{
 const spec={...base,xAxis:{viewport:[2,8]}},chart=createChartEngine(spec,renderer),target=new Target(),requests=[];
 let mode='cancel';
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,previewPanRange(viewport,frame){
  if(mode==='throw')throw Error('pan preview failure');
  return mode==='cancel'?undefined:frame.navigation.x.range;
 },onChange(r){requests.push(r);chart.update({...spec,xAxis:{viewport:r.viewport}});}});
 const range=chart.getFrame().navigation.x.range,pos=(range[0]+range[1])/2,span=range[1]-range[0];
 target.fire('pointerdown',{clientX:pos});
 assert.equal(target.fire('pointermove',{clientX:pos-span/10}).defaultPrevented,false);
 mode='throw';assert.throws(()=>target.fire('pointermove',{clientX:pos-span/5}),/pan preview failure/);
 assert.equal(requests.length,0);assert.ok(target.captured.has(1));
 mode='ok';target.fire('pointermove',{clientX:pos-span/4});
 assert.equal(requests.length,1);close(requests[0].viewport[0],3.5);close(requests[0].viewport[1],9.5);
 target.fire('pointermove',{clientX:pos-span/2});assert.equal(requests.length,2);close(chart.getFrame().navigation.x.domain[1],10);
 assert.equal(target.fire('pointermove',{clientX:pos-span}).defaultPrevented,false);assert.equal(requests.length,2);
 target.fire('pointermove',{clientX:pos-span+span/10});
 assert.equal(requests.length,3);close(chart.getFrame().navigation.x.domain[1],9.4);
 binding.destroy();chart.destroy();
});
// A 32-unit window over a 64-unit domain, with fixed logical ranges.
// Each eighth of the physical range corresponds to exactly four data
// units. These expected proposals do not call the production solver.
function panFixture(orientation,kind){
 const initial={width:720,height:400,insets:{left:40,right:40,top:40,bottom:40},series:[],orientation,
  xAxis:{domain:[0,64],viewport:[16,48]}};
 let current=initial,renders=0,mode='ok',consumer='commit',prepares=0;
 const predictionError=new Error('pan prediction failed'),consumerError=new Error('pan consumer failed');
 const target=new Target(),chart=createChartEngine(current,{render(){renders++;},destroy(){}}),requests=[],predictions=[];
 const range=orientation==='horizontal'?[40,360]:[40,680];
 const span=range[1]-range[0],middle=range[0]+span/2;
 function predict(viewport,frame){
  assert.equal(frame,chart.getFrame());predictions.push({viewport,frame});
  if(mode==='throw')throw predictionError;
  if(mode==='cancel')return undefined;
  if(mode==='invalid')return [40,40];
  return range.slice();
 }
 const options={mapPointer:p=>p,wheel:false,onChange(request){
  assert.equal(request.frame,chart.getFrame());
  assert.equal(request.reason,'pan');assert.ok(Object.isFrozen(request)&&Object.isFrozen(request.viewport));
  assert.equal(request.zoom,undefined);assert.equal(request.pinch,undefined);
  if(kind==='plain')assert.equal(request.pan,undefined);
  else{
   assert.ok(request.pan);assert.equal(request.pan.viewport,request.viewport);
   assert.ok(Object.isFrozen(request.pan));
  }
  requests.push(request);
  if(consumer==='throw')throw consumerError;
  if(consumer==='decline')return;
  current={...current,xAxis:{...current.xAxis,viewport:request.viewport}};chart.update(current);
 }};
 if(kind==='direct')options.previewPanRange=function(viewport,frame){assert.equal(this,options);return predict(viewport,frame);};
 if(kind==='prepared')options.preparePanRange=function(frame){assert.equal(this,options);assert.equal(frame,chart.getFrame());prepares++;return viewport=>predict(viewport,frame);};
 const binding=attachViewportNavigation(chart,target,options);
 function send(type,offset,extra={}){
  const pos=middle+span*offset,coords=orientation==='horizontal'?{clientX:360,clientY:pos}:{clientX:pos,clientY:200};
  return target.fire(type,{...coords,...extra});
 }
 return {chart,target,binding,requests,predictions,range,send,predictionError,consumerError,
  set mode(value){mode=value;},set consumer(value){consumer=value;},get renders(){return renders;},get prepares(){return prepares;},
  destroy(){binding.destroy();chart.destroy();}};
}
for(const orientation of ['vertical','horizontal'])for(const kind of ['direct','prepared']){
 test('rejected pan predictions preserve accepted baseline and bounded no-op advances it ('+orientation+', '+kind+')',()=>{
  const p=panFixture(orientation,kind),{chart,target,send,requests,predictions}=p,initial=chart.getFrame();
  let prevented=0;
  try{
   assert.deepEqual(initial.navigation.x.range,p.range);assert.deepEqual(initial.navigation.x.domain,[16,48]);
   assert.equal(send('pointerdown',0).defaultPrevented,true);assert.deepEqual([...target.captured],[1]);
   assert.equal(send('pointermove',0).defaultPrevented,false);assert.equal(predictions.length,0);assert.equal(p.prepares,0);
   p.mode='cancel';
   assert.equal(send('pointermove',-1/8).defaultPrevented,false);
   p.mode='throw';
   assert.throws(()=>send('pointermove',-1/4,{preventDefault(){prevented++;}}),error=>error===p.predictionError);
   p.mode='invalid';
   assert.throws(()=>send('pointermove',-5/16,{preventDefault(){prevented++;}}),RangeError);
   assert.equal(prevented,0);assert.equal(requests.length,0);assert.equal(chart.getFrame(),initial);assert.equal(p.renders,1);
   assert.deepEqual([...target.captured],[1]);
   assert.deepEqual(predictions.map(x=>x.viewport),[[20,52],[24,56],[26,58]]);
   assert.ok(predictions.every(x=>x.frame===initial));
   p.mode='ok';
   assert.equal(send('pointermove',-3/8).defaultPrevented,true);
   assert.deepEqual(requests[0].viewport,[28,60]);assert.equal(requests[0].frame,initial);
   assert.equal(requests[0].pan.passes,1);assert.equal(requests[0].pan.pixelError,0);assert.equal(requests[0].pan.converged,true);
   assert.deepEqual(chart.getFrame().navigation.x.domain,[28,60]);assert.equal(p.renders,2);
   assert.equal(send('pointermove',-1/2).defaultPrevented,true);
   assert.deepEqual(requests[1].viewport,[32,64]);assert.equal(p.renders,3);
   const bound=chart.getFrame(),before=predictions.length;
   assert.equal(send('pointermove',-3/4).defaultPrevented,false);
   assert.equal(chart.getFrame(),bound);assert.equal(requests.length,2);assert.equal(predictions.length,before);
   assert.equal(send('pointermove',-5/8).defaultPrevented,true);
   assert.deepEqual(requests[2].viewport,[28,60]);assert.equal(requests[2].frame,bound);
   assert.deepEqual(chart.getFrame().navigation.x.domain,[28,60]);assert.equal(p.renders,4);
   assert.equal(predictions.length,6);assert.equal(p.prepares,kind==='prepared'?6:0);
   assert.deepEqual([...target.captured],[1]);send('pointerup',-5/8);assert.equal(target.captured.size,0);
  }finally{p.destroy();}
 });
}
for(const orientation of ['vertical','horizontal'])for(const kind of ['plain','direct','prepared']){
 test('accepted pan advances baseline even if consumer throws or declines ('+orientation+', '+kind+')',()=>{
  const p=panFixture(orientation,kind),{chart,target,send,requests}=p,initial=chart.getFrame();
  let prevented=0;
  try{
   assert.equal(send('pointerdown',0).defaultPrevented,true);
   p.consumer='throw';
   assert.throws(()=>send('pointermove',-1/4,{preventDefault(){prevented++;}}),error=>error===p.consumerError);
   assert.equal(prevented,1);assert.equal(requests.length,1);assert.deepEqual(requests[0].viewport,[24,56]);
   assert.equal(chart.getFrame(),initial);assert.equal(p.renders,1);assert.deepEqual([...target.captured],[1]);
   p.consumer='decline';
   assert.equal(send('pointermove',-3/8).defaultPrevented,true);
   assert.equal(requests.length,2);assert.deepEqual(requests[1].viewport,[20,52]);
   assert.equal(chart.getFrame(),initial);assert.equal(p.renders,1);
   p.consumer='commit';
   assert.equal(send('pointermove',-1/2).defaultPrevented,true);
   assert.equal(requests.length,3);assert.deepEqual(requests[2].viewport,[20,52]);
   assert.equal(requests[2].frame,initial);assert.deepEqual(chart.getFrame().navigation.x.domain,[20,52]);assert.equal(p.renders,2);
   const next=chart.getFrame();
   assert.equal(send('pointermove',-3/8).defaultPrevented,true);
   assert.equal(requests.length,4);assert.deepEqual(requests[3].viewport,[16,48]);assert.equal(requests[3].frame,next);
   assert.deepEqual(chart.getFrame().navigation.x.domain,[16,48]);assert.equal(p.renders,3);
   assert.equal(p.predictions.length,kind==='plain'?0:4);assert.equal(p.prepares,kind==='prepared'?4:0);
   assert.deepEqual([...target.captured],[1]);send('pointerup',-3/8);assert.equal(target.captured.size,0);
  }finally{p.destroy();}
 });
}

test('pan preview reentrant update, capture loss, cancellation and nested input cannot publish stale requests',()=>{
 for(const mode of ['update','destroy','binding','lost','nested','cancel','invalid','predict-update']){
  const spec={...base,xAxis:{viewport:[2,8]}},chart=createChartEngine(spec,renderer),target=new Target();
  let requests=0,prepares=0,predictions=0,binding;
  binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,preparePanRange(){
   prepares++;
   if(mode==='update')chart.update({...spec,width:410});
   if(mode==='destroy')chart.destroy();
   if(mode==='binding')binding.destroy();
   if(mode==='lost')target.fire('lostpointercapture');
   if(mode==='nested'){assert.equal(target.fire('pointermove',{clientX:100}).defaultPrevented,false);return undefined;}
   if(mode==='cancel')return undefined;
   if(mode==='invalid')return 123;
   return ()=>{predictions++;if(mode==='predict-update')chart.update({...spec,width:410});return [64,376];};
  },onChange(){requests++;}});
  target.fire('pointerdown');assert.ok(target.captured.has(1));
  if(mode==='invalid')assert.throws(()=>target.fire('pointermove',{clientX:150}),/Invalid prepared pan range predictor/);
  else assert.equal(target.fire('pointermove',{clientX:150}).defaultPrevented,false);
  assert.equal(prepares,1);assert.equal(requests,0);assert.equal(predictions,mode==='predict-update'?1:0);
  assert.equal(target.captured.size,['nested','cancel','invalid'].includes(mode)?1:0);
  binding.destroy();chart.destroy();assert.equal(target.captured.size,0);
 }
 const chart=createChartEngine(base,renderer),target=new Target();
 for(const options of [{preparePanRange:null},{previewPanRange:null},{preparePanRange(){},previewPanRange(){}}])assert.throws(()=>attachViewportNavigation(chart,target,{...options,onChange(){}}),TypeError);
 assert.equal(target.listeners.size,0);chart.destroy();
});


test('viewport setup removes listeners when registration fails after installing or after destruction',()=>{
 for(const mode of ['throw','destroy','destroy-throw']){
  const chart=createChartEngine(base,renderer),target=new Target(),add=target.addEventListener.bind(target);
  target.addEventListener=(type,fn,opts)=>{
   if(type==='pointermove'&&mode.startsWith('destroy'))chart.destroy();
   add(type,fn,opts);
   if(type==='pointermove'&&mode.includes('throw'))throw Error('late host failure');
  };
  assert.throws(()=>attachViewportNavigation(chart,target,{onChange(){}}),/late host failure|destroyed during initialization/);
  assert.ok([...target.listeners.values()].every(list=>list.length===0));
  chart.destroy();
 }
});
test('viewport setup unsubscribes a destroy registration returned after synchronous destruction',()=>{
 const chart=createChartEngine(base,renderer),target=new Target(),on=chart.on;
 let removed=0;
 chart.on=function(type,listener){const off=on.call(this,type,listener);if(type==='destroy')chart.destroy();return ()=>{removed++;off();};};
 assert.throws(()=>attachViewportNavigation(chart,target,{onChange(){}}),/destroyed during initialization/);
 assert.equal(removed,2);assert.equal(target.listeners.size,0);
});
test('resize observation cannot attach after synchronous destruction or a late host error',()=>{
 for(const throws of [false,true]){
  const chart=createChartEngine(base,renderer);let observer,removed=0;
  class Observer{
   constructor(){observer=this;}
   observe(element){chart.destroy();this.element=element;if(throws)throw Error('late observe failure');}
   disconnect(){removed++;this.element=undefined;}
  }
  const element={ownerDocument:{defaultView:{ResizeObserver:Observer}}};
  assert.throws(()=>observeChartSize(chart,element,()=>{}),/destroyed during initialization|late observe failure/);
  assert.equal(observer.element,undefined);assert.equal(removed,2);
 }
 const chart=createChartEngine(base,renderer),on=chart.on;let disconnects=0,observes=0,unsubscribed=0;
 class Observer{observe(){observes++;}disconnect(){disconnects++;}}
 chart.on=function(type,listener){const off=on.call(this,type,listener);chart.destroy();return ()=>{unsubscribed++;off();};};
 assert.throws(()=>observeChartSize(chart,{ownerDocument:{defaultView:{ResizeObserver:Observer}}},()=>{}),/destroyed during initialization/);
 assert.equal(observes,0);assert.equal(disconnects,1);assert.equal(unsubscribed,1);
});

test('wheel zoom reads line units before legacy pixel-normalized deltas',()=>{
 const chart=createChartEngine(base,renderer),target=new Target(),requests=[];
 attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange:r=>requests.push(r.viewport)});
 try{
  target.fire('wheel',{deltaY:-32,deltaMode:0});
  // Some engines expose pixels until the consumer opts into native units.
  let nativeUnits=false;
  const event={clientX:200,clientY:100,cancelable:true,preventDefault(){this.defaultPrevented=true;},
   get deltaMode(){nativeUnits=true;return 1;},get deltaY(){return nativeUnits?-2:-32;}};
  for(const listener of target.listeners.get('wheel'))listener(event);
  assert.equal(event.defaultPrevented,true);
  assert.equal(requests.length,2);
  assert.deepEqual(requests[1],requests[0]);
 }finally{chart.destroy();}
});

for(const transition of ['update','unbind','destroy']){
 test('wheel does not consume an event or publish a stale request after frame-read '+transition,()=>{
  const chart=createChartEngine(base,renderer),target=new Target(),requests=[];
  let afterRead;
  const adapter={
   on:(type,fn)=>chart.on(type,fn),
   getFrame(){const frame=chart.getFrame(),run=afterRead;afterRead=undefined;run?.();return frame;},
  };
  let armed=true;
  const binding=attachViewportNavigation(adapter,target,{
   mapPointer:p=>{
    if(armed){armed=false;afterRead=()=>{if(transition==='update')chart.update({...base,width:480});else if(transition==='unbind')binding.destroy();else chart.destroy();};}
    return p;
   },
   onChange:r=>requests.push(r),
  });
  const wheel=target.fire('wheel');
  assert.equal(wheel.defaultPrevented,false,transition);
  assert.equal(requests.length,0,transition);
  if(transition==='update'){
   assert.equal(target.fire('wheel').defaultPrevented,true);
   assert.equal(requests.length,1);
   assert.equal(requests[0].frame,chart.getFrame());
  }
  binding.destroy();chart.destroy();
 });
}

test('a pending mouse capture released without a lostpointercapture event cannot publish a pan',()=>{
 for(const mode of ['plain','direct','prepared']){
  const chart=createChartEngine({...base,xAxis:{viewport:[2,8]}},renderer),target=new Target(),requests=[];let previews=0,mappings=0;
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>{mappings++;return p},onChange:r=>requests.push(r),
   ...(mode==='direct'?{previewPanRange(){previews++;return chart.getFrame().navigation.x.range;}}:mode==='prepared'?{preparePanRange(){previews++;return ()=>chart.getFrame().navigation.x.range;}}:{})});
  try{
   const first=chart.getFrame();target.fire('pointerdown');assert.deepEqual([...target.captured],[1]);
   // Native pending capture can be released before its first acquisition
   // event, so the browser has no lostpointercapture event to dispatch.
   target.releasePointerCapture(1);const before=mappings;
   assert.equal(target.fire('pointermove',{clientX:160}).defaultPrevented,false);
   assert.equal(requests.length,0);assert.equal(previews,0);assert.equal(mappings,before);assert.equal(chart.getFrame(),first);
   assert.equal(target.fire('pointermove',{clientX:140}).defaultPrevented,false);
   target.fire('pointerup');target.fire('pointerdown');assert.equal(target.fire('pointermove',{clientX:160}).defaultPrevented,true);
   assert.equal(requests.length,1);assert.equal(requests[0].reason,'pan');assert.equal(target.captured.has(1),true);
  }finally{binding.destroy();chart.destroy();}
 }
});
test('capture-query unavailability retains existing event-based pan behavior',()=>{
 for(const missing of [true,false]){
  const chart=createChartEngine({...base,xAxis:{viewport:[2,8]}},renderer),target=new Target(),requests=[];
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,onChange:r=>requests.push(r)});
  try{
   target.fire('pointerdown');assert.equal(target.captured.has(1),true);
   const check=target.hasPointerCapture;
   target.hasPointerCapture=missing?undefined:()=>{throw Error('capture query unavailable')};
   try{assert.equal(target.fire('pointermove',{clientX:160}).defaultPrevented,true);assert.equal(requests.length,1);}finally{target.hasPointerCapture=check;}
  }finally{binding.destroy();chart.destroy();}
 }
});

test('capture-ownership checks cannot map or publish after a reentrant update or destruction',()=>{
 for(const mode of ['update','destroy']){
  const spec={...base,xAxis:{viewport:[2,8]}},chart=createChartEngine(spec,renderer),target=new Target();let requests=0,mappings=0;
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>{mappings++;return p},onChange(){requests++}});
  try{
   target.fire('pointerdown');const before=mappings,check=target.hasPointerCapture.bind(target);let entered=false;
   target.hasPointerCapture=id=>{const observed=check(id);if(!entered){entered=true;if(mode==='update')chart.update({...spec,width:410});else binding.destroy();}return observed;};
   assert.equal(target.fire('pointermove',{clientX:160}).defaultPrevented,false);assert.equal(requests,0);assert.equal(mappings,before);assert.equal(target.captured.size,0);
  }finally{binding.destroy();chart.destroy();}
 }
});

test('pan drops capture lost inside a mapper, range preview or prepared factory before publishing',()=>{
 for(const mode of ['map-first','map-second','map-empty','preview','prepare','predictor','preview-empty','published']){
  const spec={...base,xAxis:{viewport:[2,8]}},chart=createChartEngine(spec,renderer),target=new Target(),requests=[];
  let armed=false,mapped=0,prepared=0,predicted=0;
  const release=()=>target.releasePointerCapture(1);
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>{
   if(armed){mapped++;if(mode==='map-first'&&mapped===1||mode==='map-second'&&mapped===2||mode==='map-empty'&&mapped===1){release();if(mode==='map-empty')return undefined;}}
   return p;
  },...(mode.startsWith('preview')?{previewPanRange(_viewport,frame){predicted++;if(armed){release();if(mode==='preview-empty')return undefined;}return frame.navigation.x.range;}}:
   mode==='prepare'||mode==='predictor'?{preparePanRange(frame){prepared++;if(armed&&mode==='prepare')release();return ()=>{predicted++;if(armed&&mode==='predictor')release();return frame.navigation.x.range;};}}:{}),
   onChange(request){requests.push(request);if(armed&&mode==='published')release();}});
  try{
   target.fire('pointerdown');const frame=chart.getFrame();armed=true;
   const move=target.fire('pointermove',{clientX:160});
   assert.equal(move.defaultPrevented,mode==='published',mode);
   assert.equal(requests.length,mode==='published'?1:0,mode);assert.equal(chart.getFrame(),frame);
   assert.equal(mapped,mode==='map-first'||mode==='map-empty'?1:2,mode);
   assert.equal(prepared,mode==='prepare'||mode==='predictor'?1:0,mode);
   assert.equal(predicted,mode.startsWith('preview')||mode==='predictor'?1:0,mode);
   assert.equal(target.captured.size,0,mode);
   assert.equal(target.fire('pointermove',{clientX:140}).defaultPrevented,false,mode);
   armed=false;target.fire('pointerup');target.fire('pointerdown');assert.equal(target.fire('pointermove',{clientX:160}).defaultPrevented,true,mode);
   assert.equal(requests.length,mode==='published'?2:1,mode);
  }finally{binding.destroy();chart.destroy();}
 }
});

test('unavailable capture query remains event-based across a valid pan prediction',()=>{
 for(const missing of [true,false]){
  const chart=createChartEngine({...base,xAxis:{viewport:[2,8]}},renderer),target=new Target(),requests=[];
  const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,previewPanRange(_viewport,frame){return frame.navigation.x.range},onChange:r=>requests.push(r)});
  try{target.fire('pointerdown');const query=target.hasPointerCapture;target.hasPointerCapture=missing?undefined:()=>{throw Error('capture query unavailable')};
   try{assert.equal(target.fire('pointermove',{clientX:160}).defaultPrevented,true);assert.equal(requests.length,1);}
   finally{target.hasPointerCapture=query;}
  }finally{binding.destroy();chart.destroy();}
 }
});

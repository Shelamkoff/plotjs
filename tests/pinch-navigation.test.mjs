import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine,prepareViewportLayout} from '../dist/index.js';
import {attachViewportNavigation} from '../dist/interaction.js';
const base={width:600,height:400,series:[],xAxis:{domain:[0,100],viewport:[20,80]}};
const renderer={render(){},destroy(){}};
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b}));
class Target{
 listeners=new Map();captured=new Set();
 addEventListener(type,fn){const list=this.listeners.get(type)??[];list.push(fn);this.listeners.set(type,list);}
 removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)??[]).filter(f=>f!==fn));}
 setPointerCapture(id){this.captured.add(id);}
 hasPointerCapture(id){return this.captured.has(id);}
 releasePointerCapture(id){this.captured.delete(id);}
 fire(type,id=1,x=200,y=150,extra={}){
  const e={pointerId:id,clientX:x,clientY:y,pointerType:'touch',isPrimary:id===1,button:0,deltaY:-100,deltaMode:0,cancelable:true,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};
  for(const fn of [...this.listeners.get(type)??[]])fn(e);return e;
 }
}
const setup=(spec=base,options={})=>{
 let current=spec;const requests=[],chart=createChartEngine(current,renderer),target=new Target();
 const binding=attachViewportNavigation(chart,target,{mapPointer:p=>p,pinch:true,onChange:r=>{requests.push(r);current={...current,xAxis:{...current.xAxis,viewport:r.viewport}};chart.update(current);},...options});
 return {chart,target,binding,requests,destroy(){binding.destroy();chart.destroy();}};
};
function pair(target,a=200,b=280,y=150){target.fire('pointerdown',1,a,y);target.fire('pointerdown',2,b,y);}
test('pinch is opt-in and accepts a nonprimary second touch only; disabled pan waits for two touches',()=>{
 const legacy=setup(base,{pinch:false});pair(legacy.target);assert.deepEqual([...legacy.target.captured],[1]);legacy.target.fire('pointermove',2,350);assert.equal(legacy.requests.length,0);legacy.destroy();
 const p=setup(base,{pan:false,wheel:false});const t=p.target;
 assert.equal(t.fire('pointerdown',2,240).defaultPrevented,false);
 assert.equal(t.fire('pointerdown',1,200,150,{pointerType:'mouse'}).defaultPrevented,false);
 t.fire('pointerdown',1,200);t.fire('pointermove',1,220);assert.equal(p.requests.length,0);
 assert.equal(t.fire('pointerdown',2,280,150,{pointerType:'pen'}).defaultPrevented,false);
 t.fire('pointerdown',2,280);assert.deepEqual([...t.captured],[1,2]);
 assert.equal(t.fire('pointerdown',3,300).defaultPrevented,false);
 t.fire('pointermove',3,500);assert.equal(p.requests.length,0);
 assert.equal(t.fire('pointermove',2,340).defaultPrevented,true);
 assert.equal(p.requests.length,1);assert.equal(p.requests[0].reason,'pinch');
 close(p.chart.getFrame().navigation.x.domain[1]-p.chart.getFrame().navigation.x.domain[0],30);
 t.fire('pointerup',1);assert.deepEqual([...t.captured],[2]);t.fire('pointermove',2,350);assert.equal(p.requests.length,1);
 t.fire('pointerup',2);assert.equal(t.captured.size,0);p.destroy();
});
test('two-touch scaling translates the midpoint, then rebases to single pan without a jump',()=>{
 for(const orientation of ['vertical','horizontal']){
  const p=setup({...base,orientation}),{chart,target:t,requests}=p,first=chart.getScene();
  const scale=s=>orientation==='horizontal'?s.yScale:s.xScale;
  const pos=scale(first).map(50),cross=orientation==='horizontal'?first.plot.x+first.plot.width/2:first.plot.y+first.plot.height/2;
  const send=(type,id,along,extra={})=>orientation==='horizontal'?t.fire(type,id,cross,along,extra):t.fire(type,id,along,cross,extra);
  send('pointerdown',1,pos-40);send('pointerdown',2,pos+40);
  assert.equal(send('wheel',1,pos).defaultPrevented,false);
  assert.equal(send('pointermove',2,pos+120).defaultPrevented,true);
  assert.equal(requests.length,1);assert.equal(requests[0].reason,'pinch');assert.ok(requests[0].pinch.converged);assert.equal(requests[0].zoom,undefined);assert.equal(requests[0].pan,undefined);
  assert.equal(requests[0].pinch.viewport,requests[0].viewport);
  const moved=chart.getScene();close(scale(moved).map(50),pos+40);
  close(moved.navigation.x.domain[1]-moved.navigation.x.domain[0],30);
  send('pointerup',2,pos+120);assert.deepEqual([...t.captured],[1]);
  send('pointermove',1,pos-30);assert.equal(requests.length,2);assert.equal(requests[1].reason,'pan');
  close(scale(chart.getScene()).map(50),pos+50);
  send('pointerup',1,pos-30);assert.equal(t.captured.size,0);p.destroy();
 }
});
test('prepared pinch solves changing insets once per changed move with one controlled update',()=>{
 for(const orientation of ['vertical','horizontal']){
  let spec={width:600,height:400,orientation,series:[{id:'a',kind:'line',data:[{x:0,y:0},{x:10,y:10}]}],
   xAxis:{domain:[0,10],ticks:5,format:v=>v>=9?'wide':'short'},axisLabelLayout:{autoInsets:true,measure:label=>label==='wide'?{width:200,height:120}:{width:20,height:12}}};
  let renders=0,prepares=0,predictions=0,changes=0;
  const chart=createChartEngine(spec,{render(){renders++;},destroy(){}}),target=new Target();
  const first=chart.getScene(),logical=s=>orientation==='horizontal'?s.yScale:s.xScale,pos=logical(first).map(4);
  const cross=orientation==='horizontal'?first.plot.x+first.plot.width/2:first.plot.y+first.plot.height/2;
  const send=(type,id,along)=>orientation==='horizontal'?target.fire(type,id,cross,along):target.fire(type,id,along,cross);
  const options={pinch:true,mapPointer:p=>p,preparePinchRange(frame){
   assert.equal(this,options);assert.equal(frame,chart.getFrame());assert.equal(renders,changes+1);prepares++;
   const session=prepareViewportLayout(spec);
   return viewport=>{predictions++;return session.preview(viewport).navigation.x.range;};
  },onChange(request){
   changes++;assert.ok(request.pinch?.converged);spec={...spec,xAxis:{...spec.xAxis,viewport:request.viewport}};chart.update(spec);
  }};
  const binding=attachViewportNavigation(chart,target,options);
  send('pointerdown',1,pos-20);send('pointerdown',2,pos+20);assert.equal(prepares,0);
  send('pointermove',2,pos+20);assert.equal(prepares,0);
  send('pointermove',2,pos+60);
  assert.equal(changes,1);assert.equal(prepares,1);assert.equal(predictions,2);assert.equal(renders,2);
  const next=chart.getScene();assert.notDeepEqual(next.plot,first.plot);close(logical(next).map(4),pos+20);
  assert.deepEqual([...target.captured],[1,2]);
  send('pointermove',2,pos+70);assert.equal(changes,2);assert.equal(prepares,2);assert.equal(renders,3);
  binding.destroy();assert.equal(target.captured.size,0);chart.destroy();
 }
});
test('cancelled pinch preserves accepted baselines and tracks the latest positions of both fingers',()=>{
 let mode='cancel',calls=0;
 const p=setup(base,{previewPinchRange(viewport,frame){calls++;if(mode==='throw')throw Error('preview failure');return mode==='cancel'?undefined:frame.navigation.x.range;}});
 const {target:t,chart,requests}=p,initial=chart.getScene(),pos=initial.xScale.map(50);
 pair(t,pos-40,pos+40);
 assert.equal(t.fire('pointermove',1,pos-30).defaultPrevented,false);
 mode='throw';assert.throws(()=>t.fire('pointermove',1,pos-20),/preview failure/);
 mode='ok';assert.equal(t.fire('pointermove',2,pos+60).defaultPrevented,true);
 assert.equal(calls,3);assert.equal(requests.length,1);
 close(chart.getScene().xScale.map(50),pos+20);close(chart.getFrame().navigation.x.domain[1]-chart.getFrame().navigation.x.domain[0],60);
 assert.deepEqual([...t.captured],[1,2]);p.destroy();
});
test('coincident touches and subpixel separations rebase without a scale jump',()=>{
 const p=setup(),t=p.target;pair(t,200,240);
 t.fire('pointermove',2,200);assert.equal(p.requests.length,0);
 t.fire('pointermove',2,200.5);assert.equal(p.requests.length,0);
 t.fire('pointermove',2,240);assert.equal(p.requests.length,0);
 t.fire('pointermove',2,280);assert.equal(p.requests.length,1);
 close(p.chart.getFrame().navigation.x.domain[1]-p.chart.getFrame().navigation.x.domain[0],30);p.destroy();
});
test('cancel, lost capture, external update and destruction release both contacts and invalidate stale listeners',()=>{
 for(const mode of ['cancel','lost','update','destroy','binding']){
  const p=setup(),{chart,target:t,binding}=p;pair(t);
  const stale=t.listeners.get('pointermove')[0];
  if(mode==='cancel')t.fire('pointercancel',2);
  if(mode==='lost')t.fire('lostpointercapture',1);
  if(mode==='update')chart.update({...base,width:610});
  if(mode==='destroy')chart.destroy();
  if(mode==='binding')binding.destroy();
  assert.equal(t.captured.size,0);
  t.fire('pointermove',2,350);stale({pointerId:2,clientX:350,clientY:150});
  assert.equal(p.requests.length,0);p.destroy();assert.ok([...t.listeners.values()].every(v=>v.length===0));
 }
});
test('second capture failure or host reentry cannot strand a touch',()=>{
 for(const mode of ['throw','update','destroy','binding','cancel']){
  const p=setup(),{chart,target:t,binding}=p;
  t.fire('pointerdown',1,200);assert.deepEqual([...t.captured],[1]);
  t.setPointerCapture=id=>{
   if(mode==='update')chart.update({...base,width:610});
   if(mode==='destroy')chart.destroy();
   if(mode==='binding')binding.destroy();
   if(mode==='cancel')t.fire('pointercancel',1);
   t.captured.add(id);
   if(mode==='throw')throw Error('second capture failed');
  };
  if(mode==='throw')assert.throws(()=>t.fire('pointerdown',2,280),/second capture failed/);
  else assert.equal(t.fire('pointerdown',2,280).defaultPrevented,false);
  assert.equal(t.captured.size,0);assert.equal(p.requests.length,0);p.destroy();
 }
});
test('pinch predictor reentry and invalid factories never publish stale proposals',()=>{
 for(const mode of ['update','destroy','binding','lost','up','nested','cancel','invalid','predict-update']){
  const chart=createChartEngine(base,renderer),target=new Target();let requests=0,prepares=0,predictions=0,binding;
  binding=attachViewportNavigation(chart,target,{pinch:true,mapPointer:p=>p,preparePinchRange(){
   prepares++;
   if(mode==='update')chart.update({...base,width:610});
   if(mode==='destroy')chart.destroy();
   if(mode==='binding')binding.destroy();
   if(mode==='lost')target.fire('lostpointercapture',2);
   if(mode==='up')target.fire('pointerup',1);
   if(mode==='nested'){assert.equal(target.fire('pointermove',1,180).defaultPrevented,false);assert.equal(target.fire('wheel').defaultPrevented,false);return undefined;}
   if(mode==='cancel')return undefined;
   if(mode==='invalid')return 123;
   return ()=>{predictions++;if(mode==='predict-update')chart.update({...base,width:610});return [64,576];};
  },onChange(){requests++;}});
  pair(target);
  if(mode==='invalid')assert.throws(()=>target.fire('pointermove',2,360),/Invalid prepared pinch range predictor/);
  else assert.equal(target.fire('pointermove',2,360).defaultPrevented,false);
  assert.equal(prepares,1);assert.equal(requests,0);assert.equal(predictions,mode==='predict-update'?1:0);
  assert.equal(target.captured.size,['nested','cancel','invalid'].includes(mode)?2:0);
  binding.destroy();chart.destroy();assert.equal(target.captured.size,0);
 }
});
test('all capture releases and listener removals are attempted even when the host throws',()=>{
 const p=setup(),t=p.target;pair(t);const releases=[];
 t.releasePointerCapture=id=>{releases.push(id);t.captured.delete(id);if(id===1)throw Error('release failure');};
 assert.throws(()=>p.binding.destroy(),/cleanup failed/);assert.deepEqual(releases,[1,2]);assert.equal(t.captured.size,0);
 assert.ok([...t.listeners.values()].every(v=>v.length===0));p.destroy();
 const q=setup(),u=q.target;pair(u);const attempts=[];
 u.releasePointerCapture=id=>{attempts.push(id);u.captured.delete(id);if(id===2)throw Error('transition failure');};
 assert.throws(()=>u.fire('pointerup',2),/cleanup failed/);
 assert.deepEqual(attempts,[2,1]);assert.equal(u.captured.size,0);q.destroy();
});
// A controlled linear window with a fixed 640-pixel logical range.
// Moving a single contact left by 160 pixels shifts its 32-unit
// viewport right by exactly 8 units. Recovery is observed through
// the public request and committed frame, not internal gesture fields.
const captureSpec={...base,width:720,height:400,insets:{left:40,right:40,top:40,bottom:40},
 xAxis:{domain:[0,64],viewport:[16,48]}};
function exactCaptureErrors(error,causes){
 assert.ok(error instanceof AggregateError);assert.equal(error.errors.length,causes.length);
 for(const [i,cause] of causes.entries())assert.equal(error.errors[i],cause);
}
function verifyCaptureRecovery(p,frame){
 const {target:t,chart,requests}=p;
 assert.equal(chart.getFrame(),frame);assert.deepEqual(frame.navigation.x.range,[40,680]);
 assert.deepEqual(frame.navigation.x.domain,[16,48]);assert.equal(requests.length,0);
 for(const id of [1,2]){
  assert.equal(t.fire('pointermove',id,200,200).defaultPrevented,false);
  t.fire('pointerup',id,200,200);
 }
 assert.equal(requests.length,0);assert.equal(t.captured.size,0);
 assert.equal(t.fire('pointerdown',1,360,200).defaultPrevented,true);
 assert.deepEqual([...t.captured],[1]);
 assert.equal(t.fire('pointermove',1,200,200).defaultPrevented,true);
 assert.equal(requests.length,1);const request=requests[0];
 assert.equal(request.reason,'pan');assert.equal(request.frame,frame);
 assert.deepEqual(request.viewport,[24,56]);assert.deepEqual(chart.getFrame().navigation.x.domain,[24,56]);
 assert.equal(request.pinch,undefined);assert.equal(request.zoom,undefined);
 t.fire('pointerup',1,200,200);assert.equal(t.captured.size,0);
}
test('capture failure preserves the acquisition error and all rollback errors, then permits a fresh gesture',()=>{
 let checked=0;
 for(const failedId of [1,2])for(const timing of ['before','after']){
  const p=setup(captureSpec),{target:t,chart}=p,frame=chart.getFrame();
  const acquisition=new Error('capture failed'),releaseErrors=[new Error('first release failed'),new Error('second release failed')],attempts=[];
  const acquire=t.setPointerCapture,release=t.releasePointerCapture;
  let prevented=0;
  try{
   if(failedId===2){
    assert.equal(t.fire('pointerdown',1,360,200).defaultPrevented,true);
    assert.deepEqual([...t.captured],[1]);
   }
   t.setPointerCapture=function(id){
    assert.equal(id,failedId);
    if(timing==='after')acquire.call(this,id);
    throw acquisition;
   };
   t.releasePointerCapture=function(id){
    attempts.push(id);release.call(this,id);throw releaseErrors[id-1];
   };
   const expected=failedId===1?(timing==='after'?[1]:[]):(timing==='after'?[1,2]:[1]);
   assert.throws(()=>t.fire('pointerdown',failedId,failedId===1?360:440,200,{preventDefault(){prevented++;}}),error=>{
    if(expected.length===0)assert.equal(error,acquisition);
    else{
     assert.ok(error instanceof AggregateError);assert.equal(error.errors.length,2);
     assert.equal(error.errors[0],acquisition);
     exactCaptureErrors(error.errors[1],expected.map(id=>releaseErrors[id-1]));
    }
    return true;
   });
   assert.equal(prevented,0);assert.deepEqual(attempts,expected);assert.equal(t.captured.size,0);
   t.setPointerCapture=acquire;t.releasePointerCapture=release;
   verifyCaptureRecovery(p,frame);checked++;
  }finally{t.setPointerCapture=acquire;t.releasePointerCapture=release;p.destroy();}
 }
 assert.equal(checked,4);
});
test('failed pinch-to-pan transition reports both release failures and resets the entire gesture',()=>{
 for(const ended of [1,2]){
  const p=setup(captureSpec),{target:t,chart}=p,frame=chart.getFrame(),release=t.releasePointerCapture;
  const survivor=ended===1?2:1,failures=[new Error('first release failed'),new Error('second release failed')],attempts=[];
  try{
   assert.equal(t.fire('pointerdown',1,360,200).defaultPrevented,true);
   assert.equal(t.fire('pointerdown',2,440,200).defaultPrevented,true);
   assert.deepEqual([...t.captured],[1,2]);
   t.releasePointerCapture=function(id){attempts.push(id);release.call(this,id);throw failures[id-1];};
   assert.throws(()=>t.fire('pointerup',ended,ended===1?360:440,200),error=>{
    assert.ok(error instanceof AggregateError);assert.equal(error.errors.length,2);
    exactCaptureErrors(error.errors[0],[failures[ended-1]]);
    exactCaptureErrors(error.errors[1],[failures[survivor-1]]);return true;
   });
   assert.deepEqual(attempts,[ended,survivor]);assert.equal(t.captured.size,0);
   t.releasePointerCapture=release;
   verifyCaptureRecovery(p,frame);
  }finally{t.releasePointerCapture=release;p.destroy();}
 }
});
test('strict pinch options reject before attaching event listeners',()=>{
 const chart=createChartEngine(base,renderer),target=new Target();
 for(const options of [{pinch:null},{pinch:'true'},{previewPinchRange:null},{preparePinchRange:123},{preparePinchRange(){},previewPinchRange(){}}])assert.throws(()=>attachViewportNavigation(chart,target,{...options,onChange(){}}),TypeError);
 assert.equal(target.listeners.size,0);chart.destroy();
});

test('a pending release of either tracked contact cancels the entire gesture without a capture-loss event',()=>{
 for(const released of [1,2])for(const moved of [1,2]){
  const p=setup(),t=p.target;try{
   pair(t);assert.deepEqual([...t.captured],[1,2]);const original=p.chart.getFrame();
   t.releasePointerCapture(released);
   assert.equal(t.fire('pointermove',moved,moved===1?150:330).defaultPrevented,false);
   assert.equal(p.requests.length,0);assert.equal(p.chart.getFrame(),original);assert.equal(t.captured.size,0);
   t.fire('pointermove',moved,moved===1?130:350);assert.equal(p.requests.length,0);
   t.fire('pointerup',1);t.fire('pointerup',2);pair(t);assert.equal(t.fire('pointermove',2,340).defaultPrevented,true);assert.equal(p.requests.length,1);
  }finally{p.destroy();}
 }
});

test('pinch drops both contacts lost during mapping or prediction without needing a later capture event',()=>{
 for(const released of [1,2])for(const mode of ['map-first','map-last','map-empty','preview','prepare','predictor','preview-empty']){
  const chart=createChartEngine(base,renderer),target=new Target(),requests=[];
  let armed=false,mapped=0,prepared=0,predicted=0;
  const release=()=>target.releasePointerCapture(released);
  const binding=attachViewportNavigation(chart,target,{pinch:true,mapPointer:p=>{
   if(armed){mapped++;if(mode==='map-first'&&mapped===1||mode==='map-last'&&mapped===4||mode==='map-empty'&&mapped===1){release();if(mode==='map-empty')return undefined;}}
   return p;
  },...(mode.startsWith('preview')?{previewPinchRange(_viewport,frame){predicted++;if(armed){release();if(mode==='preview-empty')return undefined;}return frame.navigation.x.range;}}:
   mode==='prepare'||mode==='predictor'?{preparePinchRange(frame){prepared++;if(armed&&mode==='prepare')release();return ()=>{predicted++;if(armed&&mode==='predictor')release();return frame.navigation.x.range;};}}:{}),
   onChange(request){requests.push(request);}});
  try{
   pair(target);const frame=chart.getFrame();armed=true;const label=mode+'/'+released;
   assert.equal(target.fire('pointermove',2,340).defaultPrevented,false,label);
   assert.equal(requests.length,0,label);assert.equal(chart.getFrame(),frame);assert.equal(target.captured.size,0,label);
   assert.equal(mapped,mode==='map-first'||mode==='map-empty'?1:4,label);
   assert.equal(prepared,mode==='prepare'||mode==='predictor'?1:0,label);
   assert.equal(predicted,mode.startsWith('preview')||mode==='predictor'?1:0,label);
   assert.equal(target.fire('pointermove',1,180).defaultPrevented,false,label);
   armed=false;target.fire('pointerup',1);target.fire('pointerup',2);pair(target);
   assert.equal(target.fire('pointermove',2,340).defaultPrevented,true,label);assert.equal(requests.length,1,label);
  }finally{binding.destroy();chart.destroy();}
 }
});

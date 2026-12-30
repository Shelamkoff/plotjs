import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,createChartEngine,createRadialChartEngine} from '../dist/index.js';
import {attachInteractions,mapClientPoint,mountChartOverlay,mountLegend} from '../dist/interaction.js';
const spec={width:400,height:300,hitTesting:true,series:[{id:'a',kind:'scatter',label:'<b>literal</b>',data:[{x:1,y:2}]}]};
const chart=()=>createChartEngine(spec,{render(){},destroy(){}});
class Target extends EventTarget {
 constructor(){super();this.localName='canvas';this.ownerDocument={defaultView:{getComputedStyle:()=>({width:'400px',height:'300px',boxSizing:'content-box',paddingLeft:'0px',paddingRight:'0px',paddingTop:'0px',paddingBottom:'0px',borderLeftWidth:'0px',borderRightWidth:'0px',borderTopWidth:'0px',borderBottomWidth:'0px'})}};}
 getBoundingClientRect(){return {left:10,top:20,width:800,height:600};}
 fire(type,fields={}){const e=new Event(type);Object.assign(e,fields);this.dispatchEvent(e);}
}
class Node {
 constructor(doc){this.ownerDocument=doc;this.children=[];this.style={};this.hidden=false;this.textContent='';this.attrs=new Map();this.onclick=null;}
 focus(){this.ownerDocument.activeElement=this;}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 replaceChildren(...nodes){this.children=[];for(const node of nodes)this.append(...(node.isFragment?node.children:[node]));}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=undefined;}
 setAttribute(name,value){this.attrs.set(name,value);}
}
function rootFixture(){const doc={createElement(){return new Node(doc)},createDocumentFragment(){const n=new Node(doc);n.isFragment=true;return n;}};return new Node(doc);}
test('Canvas logical pointer mapping accounts for CSS padding, borders and scale',()=>{
 const c=chart(),target=new Target();target.ownerDocument.defaultView.getComputedStyle=()=>({width:'400px',height:'300px',boxSizing:'content-box',paddingLeft:'10px',paddingRight:'10px',paddingTop:'5px',paddingBottom:'5px',borderLeftWidth:'2px',borderRightWidth:'2px',borderTopWidth:'1px',borderBottomWidth:'1px'});target.getBoundingClientRect=()=>({left:10,top:20,width:848,height:624});
 assert.deepEqual(mapClientPoint(target,c.getFrame(),{x:434,y:332}),{x:200,y:150});c.destroy();
});
test('SVG inverse screen transform includes translation and scaling',()=>{
 const c=chart(),target=new Target();target.localName='svg';target.getScreenCTM=()=>({is2D:true,inverse:()=>({a:.5,b:0,c:0,d:.25,e:-5,f:-10})});
 assert.deepEqual(mapClientPoint(target,c.getFrame(),{x:410,y:640}),{x:200,y:150});target.getScreenCTM=()=>null;assert.equal(mapClientPoint(target,c.getFrame(),{x:410,y:640}),undefined);c.destroy();
});
test('pointer events carry source and are cleared on update, leave and destruction',()=>{
 const c=chart(),target=new Target(),events=[];const binding=attachInteractions(c,target,{mapPointer:p=>p,tolerance:0});for(const type of ['move','leave','select','destroy'])binding.on(type,e=>events.push(e));
 const s=c.getScene(),x=s.xScale.map(1),y=s.yScale.map(2);target.fire('pointermove',{clientX:x,clientY:y,isPrimary:false});assert.equal(events.length,0);
 target.fire('pointermove',{clientX:x,clientY:y});assert.equal(events[0].hit.source.point.y,2);target.fire('click',{clientX:x,clientY:y,button:0});assert.equal(events[1].type,'select');
 c.update({...spec,hitTesting:false});assert.equal(events[2].reason,'update');target.fire('pointermove',{clientX:x,clientY:y});assert.equal(events.length,3);c.update(spec);target.fire('pointermove',{clientX:x,clientY:y});target.fire('pointerleave',{});assert.equal(events.at(-1).type,'leave');
 c.destroy();assert.equal(events.at(-1).type,'destroy');const n=events.length;target.fire('pointermove',{clientX:x,clientY:y});assert.equal(events.length,n);binding.destroy();
});
test('overlay formats literal text and does not render a new scene on moves',()=>{
 const c=chart(),target=new Target(),root=rootFixture();const binding=mountChartOverlay(c,target,root,{mapPointer:p=>p,formatTooltip:()=>'<img src=x onerror=alert(1)>'});
 const s=c.getScene(),x=s.xScale.map(1),y=s.yScale.map(2),[overlay]=root.children,[vertical,horizontal,tip]=overlay.children;
 target.fire('pointermove',{clientX:x,clientY:y});assert.equal(tip.hidden,false);assert.equal(tip.textContent,'<img src=x onerror=alert(1)>');assert.equal(vertical.hidden,false);assert.equal(horizontal.hidden,false);
 target.fire('pointerleave',{});assert.equal(tip.hidden,true);assert.equal(vertical.hidden,true);binding.destroy();assert.equal(root.children.length,0);c.destroy();
});
test('legend updates text and color, preserves unrelated children and cleans up',()=>{
 const c=chart(),root=rootFixture(),other=new Node(root.ownerDocument);root.append(other);const legend=mountLegend(c,root);const list=root.children[1];assert.equal(list.children[0].children[1].textContent,'<b>literal</b>');c.update({...spec,series:[]});assert.equal(list.children.length,0);c.destroy();assert.deepEqual(root.children,[other]);legend.destroy();
});

test('mapper reentry cannot publish an event from an obsolete frame',()=>{
 const c=chart(),target=new Target();let count=0;
 const binding=attachInteractions(c,target,{mapPointer:p=>{c.update({...spec,width:450});return p;}});binding.on('move',()=>count++);target.fire('pointermove',{clientX:100,clientY:100});assert.equal(count,0);c.destroy();
});
test('tooltip formatter that dispatches leave cannot resurrect tooltip and later moves recover',()=>{
 let renders=0,calls=0;
 const c=createChartEngine(spec,{render(){renders++;},destroy(){}}),target=new Target(),root=rootFixture();
 const binding=mountChartOverlay(c,target,root,{mapPointer:p=>p,formatTooltip:hit=>{
  assert.equal(hit.source.seriesId,'a');assert.deepEqual(hit.source.point,{x:1,y:2});
  if(++calls===1){target.fire('pointerleave');return 'stale';}
  return 'fresh';
 }});
 const s=c.getScene(),event={clientX:s.xScale.map(1),clientY:s.yScale.map(2)},nodes=root.children[0].children;
 try{
  target.fire('pointermove',event);
  assert.equal(calls,1);assert.ok(nodes.every(n=>n.hidden));assert.equal(nodes[2].textContent,'');
  target.fire('pointermove',event);
  assert.equal(calls,2);assert.ok(nodes.every(n=>!n.hidden));assert.equal(nodes[2].textContent,'fresh');
  assert.equal(renders,1);target.fire('pointerleave');assert.ok(nodes.every(n=>n.hidden));assert.equal(nodes[2].textContent,'');
 }finally{binding.destroy();c.destroy();}
 assert.equal(root.children.length,0);
});
test('interaction discards superseded move and select observations at each external read boundary',()=>{
 const config={...spec,insets:{left:20,right:20,top:20,bottom:20},xAxis:{domain:[0,2]},yAxis:{domain:[0,4]},
  series:[{...spec.series[0],style:{radius:4}}]};
 let checked=0;
 for(const type of ['move','select'])for(const stage of ['mapper','position','hit'])for(const action of ['update','destroy','nested']){
  let renders=0,disposed=0,frameReads=0,outerReads=0,armed=true;
  const c=createChartEngine(config,{render(){renders++;},destroy(){disposed++;}});
  // The host is the synchronous listener-registration boundary. The actual
  // engine, projection and hit lookup remain real, not mocked.
  const listeners=new Map(),target={
   addEventListener(name,fn){assert.equal(listeners.has(name),false);listeners.set(name,fn);},
   removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name);}
  };
  const hostType=type==='move'?'pointermove':'click';
  const eventAt=x=>({clientX:x,clientY:150,button:0,isPrimary:true});
  const queries=[],mapped=[],seen=[];
  function invalidate(){
   armed=false;
   if(action==='update')c.update({...config,width:450});
   else if(action==='destroy')c.destroy();
   else listeners.get(hostType)(eventAt(200));
  }
  const port={
   getFrame(){frameReads++;return c.getFrame();},
   on(name,listener){return c.on(name,listener);},
   hitTest(x,y,tolerance){
    queries.push([x,y,tolerance]);
    const result=c.hitTest(x,y,tolerance);
    if(x===180&&stage==='hit'&&armed)invalidate();
    return result;
   }
  };
  const binding=attachInteractions(port,target,{tolerance:0,mapPointer(p,frame,element){
   mapped.push([p.x,p.y]);
   assert.equal(element,target);assert.equal(frame,c.getFrame());
   if(p.x!==180)return p;
   if(stage==='mapper'&&armed)invalidate();
   return {
    get x(){outerReads++;if(stage==='position'&&armed)invalidate();return p.x;},
    get y(){outerReads++;return p.y;}
   };
  }});
  binding.on(type,event=>seen.push(event));
  function verify(event,x,frame){
   assert.equal(event.type,type);assert.equal(event.frame,frame);
   assert.deepEqual(event.position,{x,y:150});
   assert.ok(Object.isFrozen(event));assert.ok(Object.isFrozen(event.position));
   assert.equal(event.hit?.source.seriesId,'a');assert.equal(event.hit.source.pointIndex,0);
   assert.deepEqual(event.hit.source.point,{x:1,y:2});assert.equal(event.hit.distance,0);
  }
  try{
   const firstFrame=c.getFrame(),retained=listeners.get(hostType);
   assert.equal(typeof retained,'function');
   retained(eventAt(180));
   assert.equal(armed,false);
   assert.equal(outerReads,stage==='mapper'?0:2,stage+' coordinate reads');
   assert.deepEqual(mapped,action==='nested'?[[180,150],[200,150]]:[[180,150]]);
   const expectedQueries=stage==='hit'?[[180,150,0]]:[];
   if(action==='nested')expectedQueries.push([200,150,0]);
   assert.deepEqual(queries,expectedQueries);
   assert.equal(seen.length,action==='nested'?1:0,'superseded event must not publish');
   if(action==='update'){
    const leaves=[];
    binding.on('leave',event=>leaves.push(event.reason));
    listeners.get('pointerleave')(eventAt(180));
    assert.deepEqual(leaves,[],'discarded hits must not leave the pointer inside');
   }
   if(action==='destroy'){
    assert.equal(disposed,1);assert.equal(listeners.size,0);
    const before=[frameReads,mapped.length,queries.length];
    retained(eventAt(200));
    assert.deepEqual([frameReads,mapped.length,queries.length],before);
    assert.deepEqual(seen,[]);assert.equal(renders,1);
   }else{
    if(action==='nested'){assert.equal(c.getFrame(),firstFrame);verify(seen[0],200,firstFrame);}
    else{assert.notEqual(c.getFrame(),firstFrame);assert.equal(c.getFrame().width,450);}
    const x=action==='update'?225:200,prior=seen.length;
    retained(eventAt(x));assert.equal(seen.length,prior+1);
    verify(seen.at(-1),x,c.getFrame());
    assert.equal(renders,action==='update'?2:1);
   }
   checked++;
  }finally{binding.destroy();c.destroy();}
  assert.equal(disposed,1);
 }
 assert.equal(checked,18);
});
// getFrame is itself a public structural adapter boundary, not just
// a passive property of the engine. A retired frame must stop subsequent work.
for(const stage of [1,2,3,4]){
 test('interaction retires work during structural frame read '+stage,()=>{
  const config={...spec,insets:{left:20,right:20,top:20,bottom:20},xAxis:{domain:[0,2]},yAxis:{domain:[0,4]}};
  for(const type of ['move','select'])for(const action of ['update','destroy','nested']){
   const c=createChartEngine(config,{render(){},destroy(){}}),listeners=new Map(),seen=[],leaves=[],queries=[],mapped=[],positionReads=[];
   const target={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name)}};
   const hostType=type==='move'?'pointermove':'click',at=x=>({clientX:x,clientY:150,button:0,isPrimary:true});
   let armed=false,reads=0;
   const port={
    getFrame(){
     const frame=c.getFrame();
     if(armed&&++reads===stage){
      armed=false;
      if(action==='update')c.update({...config,width:450});
      else if(action==='destroy')c.destroy();
      else listeners.get(hostType)(at(200));
     }
     return frame;
    },
    on:(name,listener)=>c.on(name,listener),
    hitTest(x,y,tolerance){queries.push(x);return c.hitTest(x,y,tolerance);}
   };
   const binding=attachInteractions(port,target,{tolerance:0,mapPointer(p){
    mapped.push(p.x);
    if(p.x!==180)return p;
    return {get x(){positionReads.push('x');return p.x},get y(){positionReads.push('y');return p.y}};
   }});
   binding.on(type,event=>seen.push(event));binding.on('leave',event=>leaves.push(event.reason));
   const dispatch=listeners.get(hostType);
   try{
    armed=true;
    assert.doesNotThrow(()=>dispatch(at(180)),action+' stage '+stage);
    assert.equal(reads,stage);assert.equal(armed,false);
    assert.deepEqual(mapped.filter(x=>x===180),stage>=2?[180]:[]);
    assert.deepEqual(positionReads,stage>=3?['x','y']:[]);
    assert.deepEqual(queries.filter(x=>x===180),stage>=4?[180]:[]);
    if(action==='destroy'){
     assert.equal(listeners.size,0);assert.deepEqual(seen,[]);assert.deepEqual(leaves,[]);
     const before=[mapped.length,queries.length];dispatch(at(200));assert.deepEqual([mapped.length,queries.length],before);
    }else{
     assert.equal(seen.length,action==='nested'?1:0);
     if(action==='nested'){
      assert.deepEqual(seen[0].position,{x:200,y:150});assert.equal(seen[0].hit.source.point.y,2);
     }
     listeners.get('pointerleave')(at(180));
     assert.deepEqual(leaves,action==='nested'&&type==='move'?['pointer']:[]);
     const previous=seen.length,x=action==='update'?225:200;
     dispatch(at(x));assert.equal(seen.length,previous+1);
     assert.deepEqual(seen.at(-1).position,{x,y:150});assert.equal(seen.at(-1).hit.source.point.y,2);
    }
   }finally{binding.destroy();c.destroy();}
  }
 });
}
test('overlay does not resurrect formatted text after the final structural frame read retires it',()=>{
 const config={...spec,insets:{left:20,right:20,top:20,bottom:20},xAxis:{domain:[0,2]},yAxis:{domain:[0,4]}};
 const c=createChartEngine(config,{render(){},destroy(){}}),target=new Target(),root=rootFixture();
 let armed=false,reads=0;
 const port={
  getFrame(){
   const frame=c.getFrame();
   if(armed&&++reads===5){
    armed=false;c.update({...config,series:[{...config.series[0],data:[{x:0,y:0}]}]});
   }
   return frame;
  },
  on:(type,fn)=>c.on(type,fn),hitTest:(...args)=>c.hitTest(...args)
 };
 const binding=mountChartOverlay(port,target,root,{mapPointer:p=>p,tolerance:0});
 const [vertical,horizontal,tip]=root.children[0].children;
 try{
  armed=true;target.fire('pointermove',{clientX:200,clientY:150});
  assert.equal(reads,5);assert.equal(armed,false);
  assert.ok(vertical.hidden&&horizontal.hidden&&tip.hidden);assert.equal(tip.textContent,'');
  target.fire('pointermove',{clientX:20,clientY:280});
  assert.equal(tip.hidden,false);assert.equal(tip.textContent,'a\nx: 0\ny: 0');
 }finally{binding.destroy();c.destroy();}
});
test('singular SVG, invalid options and disabled attachment',()=>{
 const c=chart(),target=new Target();target.localName='svg';target.getScreenCTM=()=>({is2D:true,inverse(){throw Error('singular')}});
 assert.equal(mapClientPoint(target,c.getFrame(),{x:1,y:2}),undefined);
 assert.throws(()=>attachInteractions(c,target,{tolerance:-1}),{name:'RangeError',message:'Invalid interaction tolerance'});
 const root=rootFixture();
 assert.throws(()=>mountChartOverlay(c,target,root,{crosshair:'bad'}),{name:'TypeError',message:'Invalid overlay options'});
 assert.equal(root.children.length,0);
 c.update({...spec,hitTesting:false});
 assert.throws(()=>attachInteractions(c,target),{name:'Error',message:'Hit testing must be enabled'});c.destroy();
});

test('default mapping emits inside, outside and selection events; no scene redraw',()=>{
 let renders=0;const c=createChartEngine(spec,{render(){renders++},destroy(){}}),target=new Target();
 const binding=attachInteractions(c,target);const events=[];binding.on('move',e=>events.push(e));binding.on('leave',e=>events.push(e));binding.on('select',e=>events.push(e));
 const s=c.getScene(),x=s.xScale.map(1),y=s.yScale.map(2);target.fire('pointermove',{clientX:10+x*2,clientY:20+y*2});assert.equal(events[0].hit.source.seriesId,'a');
 target.fire('click',{button:2,clientX:10+x*2,clientY:20+y*2});assert.equal(events.length,1);
 target.fire('pointermove',{clientX:10,clientY:20});assert.equal(events[1].reason,'outside');
 target.fire('click',{button:0,clientX:10,clientY:20});assert.equal(events.length,2);
 assert.equal(renders,1);binding.destroy();assert.throws(()=>binding.on('move',()=>{}),{name:'Error',message:'Interaction has been destroyed'});c.destroy();
});
test('default tooltip shows original bubble value and radial text without Cartesian crosshair',async()=>{
 const {createRadialChartEngine}=await import('../dist/index.js');
 const c=createChartEngine({...spec,series:[{id:'size',kind:'bubble',data:[{x:1,y:2,size:8}]}]},{render(){},destroy(){}}),target=new Target(),root=rootFixture();
 mountChartOverlay(c,target,root,{mapPointer:p=>p,crosshair:'x'});const [x,y]=c.getScene().marks[0].coordinates;target.fire('pointermove',{clientX:x,clientY:y});const [v,h,tip]=root.children[0].children;assert.equal(v.hidden,false);assert.equal(h.hidden,true);assert.match(tip.textContent,/size: 8/);
 target.fire('pointermove',{clientX:c.getFrame().plot.x,clientY:c.getFrame().plot.y});assert.equal(tip.hidden,true);c.destroy();
 const r=createRadialChartEngine({width:400,height:300,kind:'donut',hitTesting:true,data:[{id:'a',label:'Alpha',value:8}]},{render(){},destroy(){}});
 mountChartOverlay(r,target,root,{mapPointer:p=>p});const [cx,cy,inner,outer]=r.getScene().marks[0].coordinates;target.fire('pointermove',{clientX:cx+(inner+outer)/2,clientY:cy});const [rv,rh,rt]=root.children[0].children;assert.ok(rv.hidden&&rh.hidden);assert.equal(rt.textContent,'Alpha: 8');r.destroy();
});
test('default tooltip preserves the original sign of zero without changing ordinary or custom text',()=>{
 const rows=[{x:-0,y:-0,size:-0},{x:0,y:-1,size:0},{x:1.25,y:1.5},{x:-1.5,y:1.25,size:8.25}];
 const texts=['s\nx: -0\ny: -0\nsize: -0','s\nx: 0\ny: -1\nsize: 0','s\nx: 1.25\ny: 1.5','s\nx: -1.5\ny: 1.25\nsize: 8.25'];
 for(const orientation of ['vertical','horizontal'])for(const data of [rows,new ColumnarData({x:Float64Array.from(rows.map(p=>p.x)),y:Float64Array.from(rows.map(p=>p.y)),size:Float64Array.from(rows.map(p=>p.size??NaN))})]){
  const c=createChartEngine({...spec,orientation,xAxis:{domain:[-2,2]},yAxis:{domain:[-2,2]},series:[{kind:'scatter',id:'s',data}]},{render(){},destroy(){}}),target=new Target(),root=rootFixture();
  const binding=mountChartOverlay(c,target,root,{mapPointer:p=>p});
  const hover=index=>{const {x,y}=c.getHitTargetAt(index).geometry;target.fire('pointermove',{clientX:x,clientY:y});return root.children[0].children[2].textContent};
  try{
   const signed=c.getHitTargetAt(0).source.point;assert.ok(Object.is(signed.x,-0)&&Object.is(signed.y,-0)&&Object.is(signed.size,-0));
   assert.deepEqual(texts.map((_,i)=>hover(i)),texts);
   binding.destroy();const custom=mountChartOverlay(c,target,root,{mapPointer:p=>p,formatTooltip:hit=>String(hit.source.point.x)});
   assert.equal(hover(0),'0');custom.destroy();
  }finally{binding.destroy();c.destroy()}
 }
 const r=createRadialChartEngine({width:400,height:300,kind:'donut',hitTesting:true,data:[{id:'negative-zero',value:-0},{id:'positive-zero',value:0},{id:'positive',label:'Positive',value:8}]},{render(){},destroy(){}});
 const target=new Target(),root=rootFixture(),binding=mountChartOverlay(r,target,root,{mapPointer:p=>p});
 try{assert.equal(r.getHitTargetCount(),1);assert.equal(r.getHitTargetAt(0).source.datum.id,'positive');const [cx,cy,inner,outer]=r.getScene().marks[0].coordinates;target.fire('pointermove',{clientX:cx+(inner+outer)/2,clientY:cy});assert.equal(root.children[0].children[2].textContent,'Positive: 8')}
 finally{binding.destroy();r.destroy()}
});
test('partial attachment failure releases chart and DOM listeners',()=>{
 const c=chart(),target=new Target();const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);let adds=0,removes=0;
 target.addEventListener=(...a)=>{if(++adds===3)throw Error('attach');add(...a);};target.removeEventListener=(...a)=>{removes++;remove(...a);};
 assert.throws(()=>attachInteractions(c,target),/attach/);assert.equal(removes,3);c.update(spec);c.destroy();assert.equal(removes,3);
});
test('destroy removes DOM listeners and overlay even when a leave listener throws',()=>{
 const c=chart(),target=new Target(),root=rootFixture();const binding=mountChartOverlay(c,target,root,{mapPointer:p=>p});const s=c.getScene();target.fire('pointermove',{clientX:s.xScale.map(1),clientY:s.yScale.map(2)});
 binding.on('leave',()=>{throw Error('leave failure')});let destroyed=0;binding.on('destroy',()=>destroyed++);
 assert.throws(()=>c.destroy(),/listeners failed/);assert.equal(destroyed,1);assert.equal(root.children.length,0);binding.destroy();
});


test('controlled legend toggles through native buttons and preserves focus and stable color',()=>{
 const c=chart(),root=rootFixture(),requests=[];const binding=mountLegend(c,root,{onToggle:request=>requests.push(request)});
 const button=root.children[0].children[0].children[0];assert.equal(button.type,'button');assert.equal(button.attrs.get('aria-pressed'),'true');button.focus();
 button.onclick();assert.deepEqual(requests,[{id:'a',visible:false}]);assert.equal(c.getFrame().legend[0].visible,true);
 c.update({...spec,hiddenIds:['a']});const replacement=root.children[0].children[0].children[0];assert.equal(button.onclick,null);assert.equal(root.ownerDocument.activeElement,replacement);assert.equal(replacement.attrs.get('aria-pressed'),'false');replacement.onclick();assert.deepEqual(requests[1],{id:'a',visible:true});
 binding.destroy();assert.equal(replacement.onclick,null);assert.equal(root.children.length,0);c.destroy();
});
test('legend retains a newer host focus selected during list replacement',()=>{
 const c=chart(),root=rootFixture(),other=new Node(root.ownerDocument);root.append(other);
 const binding=mountLegend(c,root,{onToggle(){}}),list=root.children[1],button=()=>list.children[0].children[0];
 try{
  const replace=list.replaceChildren.bind(list);button().focus();
  list.replaceChildren=(...nodes)=>{replace(...nodes);other.focus();};
  c.update({...spec,hiddenIds:['a']});
  assert.equal(root.ownerDocument.activeElement,other,'newer host focus must win');
  assert.equal(button().attrs.get('aria-pressed'),'false');
  list.replaceChildren=replace;button().focus();c.update(spec);
  assert.equal(root.ownerDocument.activeElement,button(),'ordinary same-ID focus still follows the replacement');
 }finally{binding.destroy();c.destroy();}
});
test('legend restores focus only while its owner document remains focused',()=>{
 const c=chart(),root=rootFixture(),doc=root.ownerDocument,body=new Node(doc);doc.body=body;
 let focusedDocument=true;doc.hasFocus=()=>focusedDocument;
 const binding=mountLegend(c,root,{onToggle(){}}),list=root.children[0],button=()=>list.children[0].children[0];
 try{
  const replace=list.replaceChildren.bind(list);
  button().focus();list.replaceChildren=(...nodes)=>{replace(...nodes);doc.activeElement=body;focusedDocument=false;};
  c.update({...spec,hiddenIds:['a']});
  assert.equal(doc.activeElement,body,'native blur redirect to another document must not be overwritten');
  assert.equal(button().attrs.get('aria-pressed'),'false');
  // An inactive document may still retain the previous local activeElement.
  button().focus();list.replaceChildren=replace;const inactive=button();c.update(spec);
  assert.equal(doc.activeElement,inactive,'inactive document must not reclaim focus');
  // Even if the host activates this document during the replacement, the
  // retired control did not own document focus when the edit started.
  button().focus();list.replaceChildren=(...nodes)=>{replace(...nodes);doc.activeElement=body;focusedDocument=true;};
  c.update({...spec,hiddenIds:['a']});
  assert.equal(doc.activeElement,body,'newly activated document does not restore stale focus');
  list.replaceChildren=replace;button().focus();c.update(spec);
  assert.equal(doc.activeElement,button(),'ordinary owned focus is restored');
 }finally{binding.destroy();c.destroy();}
});
test('controlled legend supports synchronous update and detaches callbacks on chart destruction',()=>{
 const c=chart(),root=rootFixture();let calls=0;mountLegend(c,root,{onToggle:({id,visible})=>{assert.equal(id,'a');calls++;c.update({...spec,hiddenIds:visible?[]:[id]});}});
 const first=root.children[0].children[0].children[0];const stale=first.onclick;first.onclick();assert.equal(c.getFrame().legend[0].visible,false);stale();assert.equal(calls,1);
 const second=root.children[0].children[0].children[0];c.destroy();assert.equal(second.onclick,null);assert.equal(root.children.length,0);
});

test('getter on a mapped position cannot publish a stale pointer event or query a destroyed chart',()=>{
 const c=chart(),target=new Target();let count=0;
 attachInteractions(c,target,{mapPointer:()=>({get x(){c.destroy();return 100;},y:100})}).on('move',()=>count++);
 target.fire('pointermove',{clientX:100,clientY:100});assert.equal(count,0);
});
test('retained legend click callback is inert after replacement and manual destruction',()=>{
 const c=chart(),root=rootFixture();let calls=0;
 const binding=mountLegend(c,root,{onToggle(){calls++;}});
 const old=root.children[0].children[0].children[0].onclick;
 c.update(spec);old();assert.equal(calls,0);
 const current=root.children[0].children[0].children[0].onclick;current();assert.equal(calls,1);
 binding.destroy();current();old();assert.equal(calls,1);c.update(spec);c.destroy();
});

for(const kind of ['cartesian','radial'])for(const action of ['normal','update','destroyLegend','destroyChart']){
 test(`legend rechecks ownership after a structural click frame read (${kind}, ${action})`,()=>{
  const config=kind==='cartesian'?spec:{width:400,height:300,kind:'donut',startAngle:0,data:[{id:'a',label:'A',value:1}]};
  const c=(kind==='cartesian'?createChartEngine:createRadialChartEngine)(config,{render(){},destroy(){}});
  const root=rootFixture(),requests=[];let armed=false,reads=0,legend;
  const port={getFrame(){
   const frame=c.getFrame();
   if(armed){
    armed=false;reads++;
    if(action==='update')c.update({...config,hiddenIds:['a']});
    if(action==='destroyLegend')legend.destroy();
    if(action==='destroyChart')c.destroy();
   }
   return frame;
  },on:(...args)=>c.on(...args)};
  legend=mountLegend(port,root,{onToggle:request=>requests.push(request)});
  const first=root.children[0].children[0].children[0].onclick;
  try{
   armed=true;first();
   assert.equal(reads,1);
   assert.deepEqual(requests,action==='normal'?[{id:'a',visible:false}]:[]);
   if(action==='normal')assert.ok(Object.isFrozen(requests[0]));
   if(action==='update'){
    const current=root.children[0].children[0].children[0];
    assert.equal(current.attrs.get('aria-pressed'),'false');first();
    assert.deepEqual(requests,[]);
    current.onclick();assert.deepEqual(requests,[{id:'a',visible:true}]);assert.ok(Object.isFrozen(requests[0]));
   }
   if(action==='destroyLegend'||action==='destroyChart'){
    assert.deepEqual(root.children,[]);first();assert.deepEqual(requests,[]);
   }
  }finally{legend.destroy();c.destroy();}
 });
}
test('legend still propagates current frame-reader and toggle callback exceptions',()=>{
 const c=chart(),root=rootFixture(),readError=Error('frame reader failed'),toggleError=Error('toggle failed'),requests=[];
 let failRead=false,failToggle=false;
 const port={getFrame(){if(failRead)throw readError;return c.getFrame();},on:(...args)=>c.on(...args)};
 const legend=mountLegend(port,root,{onToggle:request=>{if(failToggle)throw toggleError;requests.push(request);}});
 const click=root.children[0].children[0].children[0].onclick;
 try{
  failRead=true;assert.throws(click,error=>error===readError);
  failRead=false;failToggle=true;assert.throws(click,error=>error===toggleError);
  failToggle=false;click();assert.deepEqual(requests,[{id:'a',visible:false}]);
 }finally{legend.destroy();c.destroy();}
});

test('failed legend DOM replacement detaches unpublished click callbacks and later renders recover',()=>{
 const c=chart(),root=rootFixture();let calls=0,stale;
 const binding=mountLegend(c,root,{onToggle(){calls++;}}),list=root.children[0],replace=list.replaceChildren;
 const before=list.children[0].children[0].onclick;
 list.replaceChildren=function(fragment){
  stale=fragment.children[0].children[0].onclick;
  replace.call(this,fragment);
  throw Error('host replacement failed');
 };
 assert.throws(()=>c.update({...spec,hiddenIds:['a']}),/committed/);
 stale();before();assert.equal(calls,0);
 list.replaceChildren=replace;c.update(spec);
 list.children[0].children[0].onclick();assert.equal(calls,1);
 binding.destroy();stale();before();assert.equal(calls,1);c.destroy();
});


test('interaction setup removes a listener installed before a host failure',()=>{
 const c=chart(),target=new Target(),live=new Map();
 const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
 target.addEventListener=(type,fn)=>{add(type,fn);live.set(type,fn);if(type==='pointercancel')throw Error('installed then failed');};
 target.removeEventListener=(type,fn)=>{remove(type,fn);if(live.get(type)===fn)live.delete(type);};
 assert.throws(()=>attachInteractions(c,target),/installed then failed/);assert.equal(live.size,0);
 c.update(spec);c.destroy();assert.equal(live.size,0);
});
test('interaction setup rolls back after synchronous destruction during registration',()=>{
 for(const throws of [false,true]){
  const c=chart(),target=new Target(),live=new Map();
  const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
  target.addEventListener=(type,fn)=>{
   if(type==='pointerleave')c.destroy();
   add(type,fn);live.set(type,fn);
   if(type==='pointerleave'&&throws)throw Error('late host failure');
  };
  target.removeEventListener=(type,fn)=>{remove(type,fn);if(live.get(type)===fn)live.delete(type);};
  assert.throws(()=>attachInteractions(c,target),/destroyed during initialization|late host failure/);
  assert.equal(live.size,0);
 }
});
test('interaction releases a subscription returned after synchronous destruction',()=>{
 const c=chart(),target=new Target(),on=c.on;
 let unsubscribed=0;
 c.on=function(type,listener){
  const off=on.call(this,type,listener);
  if(type==='destroy')c.destroy();
  return ()=>{unsubscribed++;off();};
 };
 assert.throws(()=>attachInteractions(c,target),/destroyed during initialization/);
 assert.equal(unsubscribed,2);
});

test('legend follows a chart update made while its list is being attached',()=>{
 const c=chart(),root=rootFixture(),requests=[];
 const append=root.append.bind(root);
 root.append=list=>{append(list);c.update({...spec,hiddenIds:['a']});};
 try{
  const legend=mountLegend(c,root,{onToggle:request=>requests.push(request)});
  const button=root.children[0].children[0].children[0];
  assert.equal(button.attrs.get('aria-pressed'),'false');
  button.onclick();
  assert.deepEqual(requests,[{id:'a',visible:true}]);
  legend.destroy();
  assert.equal(root.children.length,0);
 }finally{c.destroy();}
});

test('legend releases a subscription returned after synchronous disposal',()=>{
 const c=chart(),root=rootFixture(),active=new Set();
 const port={getFrame:()=>c.getFrame(),on(type,listener){
  const off=c.on(type,listener);
  active.add(type);
  if(type==='destroy')c.destroy();
  return ()=>{active.delete(type);off();};
 }};
 assert.throws(()=>mountLegend(port,root),/destroyed/i);
 assert.deepEqual(root.children,[]);
 assert.equal(active.size,0);
});

test('later subscribers never receive a stale pointer hit after a listener updates the chart',()=>{
 for(const type of ['move','select']){
  const c=chart(),target=new Target(),seen=[];
  const binding=attachInteractions(c,target,{mapPointer:p=>p});
  const stop=binding.on(type,()=>c.update({...spec,width:450}));
  binding.on(type,event=>seen.push(event.frame.width));
  binding.on('leave',event=>seen.push(event.reason));
  const fire=()=>target.fire(type==='move'?'pointermove':'click',{clientX:200,clientY:150,button:0});
  try{
   fire();
   stop();
   fire();
   assert.deepEqual(seen,type==='move'?['update',450]:[450]);
  }finally{c.destroy();}
 }
});

test('a nested pointer entry supersedes the pending leave for later subscribers',()=>{
 const c=chart(),target=new Target(),seen=[];
 const binding=attachInteractions(c,target,{mapPointer:p=>p});
 const enter=()=>target.fire('pointermove',{clientX:200,clientY:150});
 binding.on('leave',event=>{if(event.reason==='pointer')enter();});
 binding.on('move',()=>seen.push('move'));
 binding.on('leave',event=>seen.push(event.reason));
 try{
  enter();
  target.fire('pointerleave');
  assert.deepEqual(seen,['move','move']);
 }finally{c.destroy();}
});

test('a chart update while already outside does not hide the only pointer leave',()=>{
 const c=chart(),target=new Target(),seen=[];
 const binding=attachInteractions(c,target,{mapPointer:p=>p});
 binding.on('leave',()=>c.update({...spec,width:450}));
 binding.on('move',()=>seen.push('move'));
 binding.on('leave',event=>seen.push(event.reason));
 try{
  target.fire('pointermove',{clientX:200,clientY:150});
  target.fire('pointerleave');
  assert.deepEqual(seen,['move','pointer']);
 }finally{c.destroy();}
});

test('primary pointer releases recover browser clicks whose isPrimary flag is false',()=>{
 for(const pointerType of ['mouse','touch','pen']){
  const c=chart(),target=new Target(),events=[];
  const binding=attachInteractions(c,target,{mapPointer:p=>p,tolerance:0});
  binding.on('select',e=>events.push(e));
  const s=c.getScene(),fields={clientX:s.xScale.map(1),clientY:s.yScale.map(2),button:0,pointerId:7,pointerType};
  try{
   target.fire('pointerdown',{...fields,isPrimary:true});
   target.fire('pointerup',{...fields,isPrimary:true});
   // Touch can leave the target immediately after release, before click.
   target.fire('pointerleave',{...fields,isPrimary:true});
   target.fire('click',{...fields,isPrimary:false});
   assert.equal(events.length,1,pointerType);
   assert.deepEqual(events[0].hit.source.point,{x:1,y:2});
   target.fire('click',{...fields,isPrimary:false});
   assert.equal(events.length,1,'a release is consumed by one click');
  }finally{binding.destroy();c.destroy();}
 }
});

test('release evidence cannot admit unrelated, cancelled, secondary or nonprimary clicks',()=>{
 const c=chart(),target=new Target(),events=[];
 const binding=attachInteractions(c,target,{mapPointer:p=>p,tolerance:0});
 binding.on('select',e=>events.push(e));
 const s=c.getScene(),fields={clientX:s.xScale.map(1),clientY:s.yScale.map(2),button:0,pointerId:7,pointerType:'touch'};
 const up=overrides=>target.fire('pointerup',{...fields,isPrimary:true,...overrides});
 const click=overrides=>target.fire('click',{...fields,isPrimary:false,...overrides});
 try{
  click();
  up({isPrimary:false});click();
  up({button:2});click();
  up();click({pointerId:8});click();
  up();click({pointerType:'pen'});click();
  up();target.fire('pointercancel',{...fields,isPrimary:true});click();
  up();target.fire('pointerdown',{...fields,pointerId:8,isPrimary:false});click();
  up();up({pointerId:8,isPrimary:false});click();
  up();click({button:2});click();
  assert.equal(events.length,0);
  // Standard primary PointerEvent and older MouseEvent click shapes continue
  // to work even without the release observation.
  click({isPrimary:true});
  target.fire('click',{clientX:fields.clientX,clientY:fields.clientY,button:0});
  assert.equal(events.length,2);
  assert.ok(events.every(e=>e.hit.source.point.y===2));
 }finally{binding.destroy();c.destroy();}
});

test('release correlation survives only the current binding and cannot be reused by nested input',()=>{
 const c=chart(),target=new Target(),live=new Map();
 const add=target.addEventListener.bind(target),remove=target.removeEventListener.bind(target);
 target.addEventListener=(type,fn)=>{add(type,fn);live.set(type,fn);};
 target.removeEventListener=(type,fn)=>{remove(type,fn);if(live.get(type)===fn)live.delete(type);};
 const s=c.getScene(),fields={clientX:s.xScale.map(1),clientY:s.yScale.map(2),button:0,pointerId:7,pointerType:'touch'};
 let selected=0;
 const click=()=>target.fire('click',{...fields,isPrimary:false});
 const binding=attachInteractions(c,target,{mapPointer:p=>p,tolerance:0});
 binding.on('select',()=>{selected++;click();});
 try{
  // Reading an older host event must not overwrite newer release state.
  const outer=new Event('pointerup');
  Object.assign(outer,{...fields,isPrimary:true});
  Object.defineProperty(outer,'pointerType',{get(){
   target.fire('pointerup',{...fields,isPrimary:false});return 'touch';
  }});
  target.dispatchEvent(outer);click();
  assert.equal(selected,0);
  target.fire('pointerup',{...fields,isPrimary:true});click();
  assert.equal(selected,1,'nested click cannot consume the release twice');
  target.fire('pointerup',{...fields,isPrimary:true});
  const staleRelease=live.get('pointerup'),staleSelection=live.get('click');
  binding.destroy();assert.equal(live.size,0);
  staleRelease({...fields,isPrimary:true,isTrusted:false});
  staleSelection({...fields,isPrimary:false,isTrusted:false});
  const next=attachInteractions(c,target,{mapPointer:p=>p,tolerance:0});
  next.on('select',()=>{selected++;});
  click();assert.equal(selected,1,'a replacement binding cannot inherit a prior release');
  target.fire('pointerup',{...fields,isPrimary:true});click();
  assert.equal(selected,2);
  next.destroy();assert.equal(live.size,0);
 }finally{binding.destroy();c.destroy();}
});

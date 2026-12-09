import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createChartEngine,createRadialChartEngine,ChartEventError} from '../dist/index.js';
import {mountLegend} from '../dist/interaction.js';

// Model only the synchronous host operations used by mountLegend. A
// setter can fail before or after changing the host's property; its
// exception is not supplied by an assertion inside the library call.
function host(){
 const buttons=[],assignments=[];
 const doc={createElement(tag){return new Node(tag);},createDocumentFragment(){return new Node('fragment');}};
 const control={beforeSet:undefined,afterSet:undefined};
 class Node {
  #click=null;
  constructor(tag){this.tag=tag;this.ownerDocument=doc;this.children=[];this.style={};this.attrs=new Map();if(tag==='button')buttons.push(this);}
  get onclick(){return this.#click;}
  set onclick(fn){
   assignments.push({node:this,fn});control.beforeSet?.(this,fn);this.#click=fn;control.afterSet?.(this,fn);
  }
  append(...nodes){for(const node of nodes){node.removeFromParent();node.parent=this;this.children.push(node);}}
  replaceChildren(fragment){
   for(const node of this.children)node.parent=undefined;
   this.children=[];this.append(...fragment.children.slice());
  }
  removeFromParent(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=undefined;}
  remove(){this.removeFromParent();}
  focus(){doc.activeElement=this;}
  setAttribute(name,value){this.attrs.set(name,value);}
 }
 const root=doc.createElement('div'),foreign=doc.createElement('aside');root.append(foreign);
 return {root,foreign,buttons,assignments,control};
}
function fixture(kind){
 const radial=kind==='radial',ids=['a','b','c'];
 const spec=(hiddenIds=[])=>({width:192,height:192,hiddenIds,...(radial?{kind:'pie',data:ids.map((id,i)=>({id,label:id.toUpperCase(),color:['red','green','blue'][i],value:i+1}))}:{series:ids.map((id,i)=>({id,label:id.toUpperCase(),kind:'scatter',data:[{x:i,y:i+1}],style:{fill:['red','green','blue'][i]}}))})});
 let renders=0,disposed=0;
 const chart=(radial?createRadialChartEngine:createChartEngine)(spec(),{render(){renders++;},destroy(){disposed++;}});
 const requests=[],registered=[],unsubscribed=[];
 const port={getFrame:()=>chart.getFrame(),on(type,listener){const off=chart.on(type,listener);registered.push(type);return ()=>{unsubscribed.push(type);off();};}};
 return {chart,port,spec,requests,registered,unsubscribed,options:{onToggle(request){requests.push(request);}},counts:()=>[renders,disposed]};
}
function activeButtons(h){return h.root.children[1].children.map(li=>li.children[0]);}
function callbacks(h,buttons){return h.assignments.filter(({node,fn})=>buttons.includes(node)&&typeof fn==='function').map(({fn})=>fn);}
function cleared(h,buttons){
 const removed=h.assignments.filter(({node,fn})=>buttons.includes(node)&&fn===null).map(({node})=>node);
 for(const button of buttons)assert.ok(removed.includes(button));
}
function verifyLive(h,f,hidden=[]){
 assert.equal(h.root.children.length,2);assert.equal(h.root.children[0],h.foreign);
 const live=activeButtons(h),expected=['a','b','c'].map(id=>({id,visible:hidden.includes(id)}));
 assert.deepEqual(live.map(button=>button.attrs.get('aria-pressed')),expected.map(request=>String(!request.visible)));
 assert.deepEqual(live.map(button=>button.children[1].textContent),['A','B','C']);
 const before=f.requests.length;
 for(const button of live){assert.equal(typeof button.onclick,'function','published button must remain interactive');button.onclick();}
 assert.deepEqual(f.requests.slice(before),expected);assert.ok(f.requests.slice(before).every(Object.isFrozen));
 assert.deepEqual(f.chart.getFrame().legend.map(item=>item.visible),expected.map(request=>!request.visible));
 return live;
}
function inert(f,handlers){const n=f.requests.length;for(const fn of handlers)fn();assert.equal(f.requests.length,n);}
function observerError(error,expected){
 assert.ok(error instanceof ChartEventError);assert.equal(error.eventType,'update');assert.equal(error.errors.length,1);assert.equal(error.errors[0],expected);return true;
}
function exactAggregate(error,message,causes){
 assert.ok(error instanceof AggregateError);assert.equal(error.message,message);assert.equal(error.errors.length,causes.length);
 for(const [i,cause] of causes.entries())assert.equal(error.errors[i],cause);
}

test('legend clears every prepared button after failed handler installation without losing the setup error or foreign nodes',()=>{
 let checked=0;
 for(const kind of ['cartesian','radial'])for(const stage of ['mount','update'])for(const timing of ['beforeSet','afterSet'])for(const failed of [0,1,2]){
  const h=host(),f=fixture(kind),setupError=new Error('button install failed'),frame=f.chart.getFrame();let binding,prior=[],old=[];
  try{
   if(stage==='update'){binding=mountLegend(f.port,h.root,f.options);prior=verifyLive(h,f);old=callbacks(h,prior);}
   const start=h.buttons.length;
   h.control[timing]=(node,fn)=>{if(fn!==null&&h.buttons.indexOf(node)===start+failed)throw setupError;};
   const fail=stage==='mount'?()=>mountLegend(f.port,h.root,f.options):()=>f.chart.update(f.spec(['b']));
   assert.throws(fail,e=>stage==='mount'?e===setupError:observerError(e,setupError));
   const attempted=h.buttons.slice(start);
   assert.equal(attempted.length,failed+1);cleared(h,attempted);assert.ok(attempted.every(button=>button.onclick===null));
   inert(f,callbacks(h,attempted));inert(f,old);
   assert.equal(h.root.children[0],h.foreign);
   if(stage==='mount'){
    assert.deepEqual(h.root.children,[h.foreign]);assert.equal(f.chart.getFrame(),frame);assert.deepEqual(f.registered,[]);assert.deepEqual(f.unsubscribed,[]);
   }else{
    assert.deepEqual(activeButtons(h),prior);assert.notEqual(f.chart.getFrame(),frame);assert.deepEqual(f.chart.getFrame().legend.map(i=>i.visible),[true,false,true]);
   }
   assert.deepEqual(f.counts(),[stage==='mount'?1:2,0]);
   h.control[timing]=undefined;
   if(stage==='mount')binding=mountLegend(f.port,h.root,f.options);else f.chart.update(f.spec(['c']));
   const live=verifyLive(h,f,stage==='mount'?[]:['c']),saved=callbacks(h,live);
   inert(f,callbacks(h,attempted));inert(f,old);binding.destroy();binding.destroy();
   assert.deepEqual(h.root.children,[h.foreign]);assert.ok(live.every(node=>node.onclick===null));inert(f,saved);
   assert.deepEqual(f.registered.slice().sort(),['destroy','update']);assert.deepEqual(f.unsubscribed.slice().sort(),['destroy','update']);
   assert.equal(f.counts()[1],0);f.chart.update(f.spec());assert.deepEqual(h.root.children,[h.foreign]);checked++;
  }finally{h.control[timing]=undefined;binding?.destroy();f.chart.destroy();}
  assert.equal(f.counts()[1],1);
 }
 assert.equal(checked,24);
});

test('legend retires all old handlers after a cleanup error and retains the successfully published new buttons',()=>{
 let checked=0;
 for(const kind of ['cartesian','radial'])for(const timing of ['beforeSet','afterSet'])for(const failed of [0,1,2]){
  const h=host(),f=fixture(kind),binding=mountLegend(f.port,h.root,f.options),error=new Error('old handler removal failed');
  try{
   const prior=verifyLive(h,f),old=callbacks(h,prior),before=f.chart.getFrame();
   h.control[timing]=(node,fn)=>{if(node===prior[failed]&&fn===null)throw error;};
   assert.throws(()=>f.chart.update(f.spec(['b'])),e=>{
    assert.ok(e instanceof ChartEventError);assert.equal(e.eventType,'update');assert.equal(e.errors.length,1);
    exactAggregate(e.errors[0],'Legend button cleanup failed',[error]);return true;
   });
   assert.notEqual(f.chart.getFrame(),before);cleared(h,prior);
   for(const [i,node] of prior.entries())if(i!==failed||timing==='afterSet')assert.equal(node.onclick,null);
   inert(f,old);assert.deepEqual(f.counts(),[2,0]);
   const current=verifyLive(h,f,['b']),currentCallbacks=callbacks(h,current);assert.ok(current.every(node=>!prior.includes(node)));
   // The next update and final destroy must own and detach the list that
   // actually reached the host, even though its observer reported error.
   h.control[timing]=undefined;f.chart.update(f.spec(['a','c']));cleared(h,current);inert(f,currentCallbacks);
   const latest=verifyLive(h,f,['a','c']),latestCallbacks=callbacks(h,latest);
   binding.destroy();binding.destroy();cleared(h,latest);inert(f,latestCallbacks);inert(f,old);
   assert.deepEqual(h.root.children,[h.foreign]);assert.deepEqual(f.unsubscribed.slice().sort(),['destroy','update']);assert.deepEqual(f.counts(),[3,0]);
   f.chart.update(f.spec());assert.deepEqual(h.root.children,[h.foreign]);checked++;
  }finally{h.control[timing]=undefined;binding.destroy();f.chart.destroy();}
  assert.equal(f.counts()[1],1);
 }
 assert.equal(checked,12);
});

test('legend preserves both preparation and rollback errors while attempting all handler removals',()=>{
 let checked=0;
 for(const kind of ['cartesian','radial'])for(const stage of ['mount','update'])for(const timing of ['beforeSet','afterSet']){
  const h=host(),f=fixture(kind),setupError=new Error('button preparation failed'),cleanupError=new Error('button rollback failed');let binding,prior=[],old=[];
  try{
   if(stage==='update'){binding=mountLegend(f.port,h.root,f.options);prior=verifyLive(h,f);old=callbacks(h,prior);}
   const start=h.buttons.length;
   h.control.afterSet=(node,fn)=>{if(fn!==null&&h.buttons.indexOf(node)===start+2)throw setupError;};
   const failRemoval=(node,fn)=>{if(fn===null&&h.buttons.indexOf(node)===start+1)throw cleanupError;};
   if(timing==='beforeSet')h.control.beforeSet=failRemoval;else{
    const after=h.control.afterSet;h.control.afterSet=(node,fn)=>{after(node,fn);failRemoval(node,fn);};
   }
   assert.throws(stage==='mount'?()=>mountLegend(f.port,h.root,f.options):()=>f.chart.update(f.spec(['b'])),error=>{
    const failed=stage==='mount'?error:(()=>{assert.ok(error instanceof ChartEventError);assert.equal(error.eventType,'update');assert.equal(error.errors.length,1);return error.errors[0];})();
    assert.ok(failed instanceof AggregateError);assert.equal(failed.message,'Legend render and cleanup failed');assert.equal(failed.errors.length,2);assert.equal(failed.errors[0],setupError);
    exactAggregate(failed.errors[1],'Legend button cleanup failed',[cleanupError]);return true;
   });
   const attempted=h.buttons.slice(start);assert.equal(attempted.length,3);cleared(h,attempted);
   for(const [i,node] of attempted.entries())if(i!==1||timing==='afterSet')assert.equal(node.onclick,null);
   inert(f,callbacks(h,attempted));inert(f,old);
   assert.equal(h.root.children[0],h.foreign);
   if(stage==='mount')assert.deepEqual(h.root.children,[h.foreign]);else assert.deepEqual(activeButtons(h),prior);
   h.control.beforeSet=h.control.afterSet=undefined;
   if(stage==='mount')binding=mountLegend(f.port,h.root,f.options);else f.chart.update(f.spec(['a']));
   const live=verifyLive(h,f,stage==='mount'?[]:['a']),saved=callbacks(h,live);
   binding.destroy();cleared(h,live);inert(f,saved);inert(f,callbacks(h,attempted));inert(f,old);
   assert.deepEqual(h.root.children,[h.foreign]);assert.deepEqual(f.unsubscribed.slice().sort(),['destroy','update']);checked++;
  }finally{h.control.beforeSet=h.control.afterSet=undefined;binding?.destroy();f.chart.destroy();}
 }
 assert.equal(checked,8);
});

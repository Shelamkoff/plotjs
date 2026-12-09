import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildScene,prepareViewportLayout,previewChartLayout} from '../dist/index.js';

test('hidden secondary labels reserve stroke rather than a text gap',()=>{
 const spec={width:500,height:300,series:[],theme:{tickGap:30,axisWidth:2},xAxis:{domain:[0,1],ticks:2},
  yAxes:[{id:'a',domain:[0,1],ticks:5,labelMaxWidth:0},{id:'b',domain:[0,1],ticks:5,labelMaxWidth:0}],
  axisLabelLayout:{measure:()=>({width:20,height:12}),autoInsets:true,autoAxisSpacing:true,minGap:4}};
 const s=buildScene(spec),a=s.valueAxes[1],b=s.valueAxes[2];
 assert.deepEqual([a.id,b.id],['a','b']);
 for(const axis of [a,b]){
  assert.deepEqual(axis.ticks.map(t=>t.value),[0,.25,.5,.75,1]);
  assert.ok(axis.ticks.every(t=>t.labelVisible===false));
 }
 assert.equal(b.position-a.position,6);
 assert.deepEqual(prepareViewportLayout(spec).preview([.2,.8]),previewChartLayout({...spec,xAxis:{...spec.xAxis,viewport:[.2,.8]}}));
});

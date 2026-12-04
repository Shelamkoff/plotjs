// Small, deterministic witnesses for mutation jobs that otherwise exhaust
// runner resources while formatting large failures. Broad oracle and engine
// integration suites remain part of the normal test gate.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ColumnarData,createRegistry,buildScene} from '../dist/index.js';
import {orderedStack,INDEPENDENT_X} from '../dist/ordered-stack.js';
import {buildCachedScene} from '../dist/scene.js';
import {sameGeometryKey} from '../dist/geometry-cache.js';

test('ordered stack assigns a shared ordinal even to a category present in exactly two members',()=>{
 const n=16384;
 const a=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i-n+1),y:new Float64Array(n).fill(1)});
 const b=new ColumnarData({x:Float64Array.from({length:n},(_,i)=>i===0?-0:i),y:Float64Array.from({length:n},(_,i)=>i===0?NaN:2)});
 const c=new ColumnarData({x:Float64Array.of(-1,0,1),y:Float64Array.of(3,3,3)});
 // Signed zeros compare as one X category, including missing Y.
 // With only two members, the single shared category must have ordinal 0.
 const p=orderedStack([{id:'a',data:a},{id:'b',data:b}]);
 assert.ok(p);assert.equal(p.shared,1);
 assert.equal(p.rows.get(a)[n-1],0);assert.equal(p.rows.get(b)[0],0);
 assert.equal(p.rows.get(a)[n-2],INDEPENDENT_X);assert.equal(p.rows.get(b)[1],INDEPENDENT_X);
 const q=orderedStack([{id:'a',data:a},{id:'b',data:b},{id:'c',data:c}]);
 assert.ok(q);assert.equal(q.shared,3);
 assert.equal(q.rows.get(a)[n-2],0);assert.equal(q.rows.get(c)[0],0);
 assert.equal(q.rows.get(a)[n-1],1);assert.equal(q.rows.get(b)[0],1);assert.equal(q.rows.get(c)[1],1);
 assert.equal(q.rows.get(b)[1],2);assert.equal(q.rows.get(c)[2],2);
});
test('exact geometry cache rejects changed stack lineage when the member source and projection are identical',()=>{
 const data=y=>new ColumnarData({x:Float64Array.of(1),y:Float64Array.of(y)});
 const a=data(2),changed=data(4),b=data(3),registry=createRegistry();
 const spec=first=>({width:800,height:450,xAxis:{domain:[0,2]},yAxis:{domain:[-10,10]},barLayout:'stacked',hitTesting:true,series:[{id:'a',kind:'bar',data:first},{id:'b',kind:'bar',data:b}]});
 const prior=buildCachedScene(spec(a),registry),nextSpec=spec(changed);
 const next=buildCachedScene(nextSpec,registry,prior),oldKey=prior.geometry.get('b').key,newKey=next.geometry.get('b').key;
 assert.equal(oldKey[0],newKey[0]);
 assert.equal(oldKey.length,newKey.length);
 for(let i=0;i<oldKey.length-1;i++)assert.ok(Object.is(oldKey[i],newKey[i]));
 assert.notEqual(prior.stacks.get('a').members[1].lineage,next.stacks.get('a').members[1].lineage);
 assert.equal(sameGeometryKey(oldKey,newKey),false);
 assert.notEqual(next.scene.marks[1],prior.scene.marks[1]);
 assert.deepEqual(next.scene,buildScene(nextSpec,registry));
});

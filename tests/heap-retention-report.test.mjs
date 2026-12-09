import test from 'node:test';
import assert from 'node:assert/strict';
import {retentionReport} from '../scripts/heap-retention-report.mjs';

// Minimal V8 graph: root owns a labelled weak handle and a strong owner.
// The weak handle is shorter than the true retaining path. A separate
// conditional WeakMap edge is deliberately not treated as unconditional.
test('heap retention report excludes weak and conditional edges',()=>{
 const strings=['root','WeakRef','source:0','source:1','source:2','plotjsRetentionLabel','target','owner','Object','data','part of key (Object @1) -> value (Object @2) pair in WeakMap (table @3)','labelled','Context'];
 const nodes=[],edges=[];
 const meta={node_fields:['type','name','id','self_size','edge_count'],node_types:[['synthetic','object','string'],'string','number','number','number'],
 edge_fields:['type','name_or_index','to_node'],edge_types:[['property','weak','internal','shortcut'],'string_or_number','node']};
 function add(type,name,list){
  const i=nodes.length/5;nodes.push(type,name,i+1,0,list.length);
  for(const [t,n,d] of list)edges.push(t,n,d*5);
 }
 add(0,0,[[0,11,1],[0,11,2],[0,11,3],[0,7,4],[3,9,6],[2,10,7]]);
 add(1,1,[[0,5,8],[1,6,6]]);
 add(1,1,[[0,5,9],[1,6,7]]);
 add(1,1,[[0,5,10]]);
 add(1,12,[[0,9,6]]);
 add(1,8,[]);
 add(1,8,[]);
 add(1,8,[]);
 add(2,2,[]);
 add(2,3,[]);
 add(2,4,[]);
 const result=retentionReport({snapshot:{meta},nodes,edges,strings});
 assert.deepEqual(result.map(x=>[x.label,x.status]),[['source:0','strong-path'],['source:1','no-unconditional-path'],['source:2','cleared']]);
 assert.deepEqual(result[0].path.map(x=>x.edge),['owner','data']);
 assert.throws(()=>retentionReport({snapshot:{meta:{...meta,node_fields:['name']}},nodes,edges,strings}),/schema/);
});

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
 assert.deepEqual(result,[
  {label:'source:0',status:'strong-path',root:{type:'synthetic',name:'root',id:1},
   path:[{edgeType:'property',edge:'owner',node:{type:'object',name:'labelled',id:5}},
    {edgeType:'property',edge:'data',node:{type:'object',name:'Object',id:7}}]},
  {label:'source:1',status:'no-unconditional-path',target:{type:'object',name:'Object',id:8}},
  {label:'source:2',status:'cleared'}
 ]);
 assert.throws(()=>retentionReport({snapshot:{meta:{...meta,node_fields:['name']}},nodes,edges,strings}),{name:'Error',message:'Unsupported heap snapshot schema'});
 assert.throws(()=>retentionReport({snapshot:{meta},nodes,edges:edges.slice(0,-3),strings}),{name:'Error',message:'Invalid heap edge extent'});
});

test('retention report chooses a shortest strong path across cycles with permuted schema and numeric edges',()=>{
 // Two routes reach the same target: 0->1->2->5 and 0->3->5.
 // A direct weak edge and shortcut are not unconditional paths.
 // The back edge 5->3 is a cycle. The labelled WeakRef is node 4.
 const strings=['root','Object','WeakRef','source:short','plotjsRetentionLabel','target','long','next','back'];
 const meta={node_fields:['id','edge_count','name','type','self_size'],
  node_types:['number','number','string',['synthetic','object','string'],'number'],
  edge_fields:['to_node','name_or_index','type'],
  edge_types:['node','string_or_number',['property','weak','shortcut','element','hidden','internal']]};
 const nodes=[],edges=[];
 function add(id,type,name,list){
  nodes.push(id,list.length,name,type,0);
  for(const [to,edgeName,edgeType] of list)edges.push(to*5,edgeName,edgeType);
 }
 add(100,0,0,[[1,6,0],[3,12,3],[4,7,0],[5,5,1],[5,5,2]]);
 add(101,1,1,[[2,7,0]]);
 add(102,1,1,[[5,7,0]]);
 add(103,1,1,[[5,17,4]]);
 add(104,1,2,[[6,4,0],[5,5,1]]);
 add(105,1,1,[[3,8,0]]);
 add(106,2,3,[]);
 const input={snapshot:{meta},nodes,edges,strings};
 const expected=[{label:'source:short',status:'strong-path',root:{type:'synthetic',name:'root',id:100},
  path:[{edgeType:'element',edge:'12',node:{type:'object',name:'Object',id:103}},
   {edgeType:'hidden',edge:'17',node:{type:'object',name:'Object',id:105}}]}];
 assert.deepEqual(retentionReport(input),expected);
 assert.deepEqual(retentionReport(input),expected);
 assert.throws(()=>retentionReport({...input,nodes:nodes.slice(0,-1)}),{name:'Error',message:'Unsupported heap snapshot schema'});
});

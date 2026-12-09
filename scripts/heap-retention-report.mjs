import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

/** Find ordinary strong paths from V8's synthetic GC roots to labelled
 * WeakRef targets. Conditional ephemeron edges are intentionally excluded.
 * A missing strong path is diagnostic, not proof of unreachability. */
export function retentionReport(snapshot){
 const {nodes,edges,strings}=snapshot,{meta}=snapshot.snapshot;
 const nf=meta.node_fields,ef=meta.edge_fields,ns=nf.length,es=ef.length;
 const nodeCount=nodes.length/ns;
 const typeAt=nf.indexOf('type'),nameAt=nf.indexOf('name'),idAt=nf.indexOf('id'),countAt=nf.indexOf('edge_count');
 const edgeTypeAt=ef.indexOf('type'),edgeNameAt=ef.indexOf('name_or_index'),toAt=ef.indexOf('to_node');
 if([typeAt,nameAt,idAt,countAt,edgeTypeAt,edgeNameAt,toAt].some(i=>i<0)||!Number.isInteger(nodeCount))throw Error('Unsupported heap snapshot schema');
 const nt=meta.node_types[typeAt],et=meta.edge_types[edgeTypeAt];
 const begin=new Uint32Array(nodeCount+1);
 for(let i=0;i<nodeCount;i++)begin[i+1]=begin[i]+nodes[i*ns+countAt]*es;
 if(begin[nodeCount]!==edges.length)throw Error('Invalid heap edge extent');
 const nodeType=i=>nt[nodes[i*ns+typeAt]],nodeName=i=>strings[nodes[i*ns+nameAt]];
 const edgeType=i=>et[edges[i+edgeTypeAt]],edgeName=i=>{const t=edgeType(i),n=edges[i+edgeNameAt];return t==='element'||t==='hidden'?String(n):strings[n];};
 const target=i=>edges[i+toAt]/ns;
 const labelled=[];
 for(let i=0;i<nodeCount;i++){
  if(nodeType(i)!=='object'||nodeName(i)!=='WeakRef')continue;
  let label,weakTarget;
  for(let j=begin[i];j<begin[i+1];j+=es){
   const t=edgeType(j),name=edgeName(j);
   if(t==='property'&&name==='plotjsRetentionLabel')label=nodeName(target(j));
   if(t==='weak'&&name==='target')weakTarget=target(j);
  }
  if(label!==undefined)labelled.push({label,target:weakTarget});
 }
 const previous=new Int32Array(nodeCount).fill(-1),via=new Uint32Array(nodeCount),queue=new Uint32Array(nodeCount);
 let from=0,to=1;queue[0]=0;previous[0]=0;
 for(;from<to;from++){
  const i=queue[from];
  for(let j=begin[i];j<begin[i+1];j+=es){
   const t=edgeType(j),dest=target(j);
   if(t==='weak'||t==='shortcut'||previous[dest]!==-1)continue;
   if(t==='internal'&&/part of key .*pair in WeakMap/.test(edgeName(j)))continue;
   previous[dest]=i;via[dest]=j;queue[to++]=dest;
  }
 }
 const describe=i=>({type:nodeType(i),name:nodeName(i).slice(0,160),id:nodes[i*ns+idAt]});
 return labelled.map(({label,target:i})=>{
  if(i===undefined)return {label,status:'cleared'};
  if(previous[i]===-1)return {label,status:'no-unconditional-path',target:describe(i)};
  const path=[];
  let at=i;
  while(at!==0){
   const j=via[at];
   path.push({edgeType:edgeType(j),edge:edgeName(j).slice(0,240),node:describe(at)});
   at=previous[at];
  }
  return {label,status:'strong-path',root:describe(0),path:path.reverse()};
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const file=process.argv[2];if(!file)throw Error('Expected heap snapshot path');
 const report=retentionReport(JSON.parse(readFileSync(file,'utf8')));
 console.log('PLOTJS_RETENTION_PATHS '+JSON.stringify(report));
}

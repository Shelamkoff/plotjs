import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DuplicateRunBuilder,duplicateSkip,createDuplicateSkipper,resumeDuplicateRuns} from '../dist/hit-runs.js';

// Each label denotes one independently chosen geometry. Adjacent equal
// labels form an interval; the documented acceleration threshold is 32.
// This reference does not consult the production comparator, builder,
// resumed metadata or binary search to compute its expected intervals.
function reference(labels,base){
 const ranges=[];let start=0;
 for(let i=1;i<=labels.length;i++){
  if(i<labels.length&&labels[i]===labels[start])continue;
  if(i-start>=32)ranges.push(base+start,base+i);
  if(i===labels.length)return {ranges,tailStart:base+start};
  start=i;
 }
 return {ranges,tailStart:base};
}
function referenceSkip(ranges,id){
 for(let i=0;i<ranges.length;i+=2)if(ranges[i]<=id&&id<ranges[i+1])return id-ranges[i];
 return 0;
}
function verify(actual,labels,base){
 const expected=reference(labels,base);
 assert.deepEqual(actual,expected);
 assert.ok(Object.isFrozen(actual)&&Object.isFrozen(actual.ranges));
 const skip=createDuplicateSkipper(actual.ranges);
 const ids=Array.from({length:labels.length+2},(_,i)=>base+i-1);
 for(const id of ids.concat(ids.slice().reverse())){
  const distance=referenceSkip(expected.ranges,id);
  assert.equal(duplicateSkip(actual.ranges,id),distance);
  assert.equal(skip(id),distance);
 }
}
const point={kind:'point',x:0,y:0};
const circle={...point,kind:'circle',radius:2};
const rect={...point,kind:'rect',width:2,height:3};
const sector={...point,kind:'sector',innerRadius:1,outerRadius:5,startAngle:.25,sweep:1};
const pairs=[
 ...[point,circle,rect,sector].flatMap(g=>[['x',1],['y',1],['x',-0],['y',-0]].map(([key,value])=>[g,{...g,[key]:value}])),
 [circle,{...circle,radius:3}],
 [rect,{...rect,width:1}],[rect,{...rect,height:4}],
 [{...rect,width:0},{...rect,width:-0}], [{...rect,height:0},{...rect,height:-0}],
 [sector,{...sector,innerRadius:2}],[sector,{...sector,outerRadius:6}],
 [sector,{...sector,startAngle:.5}],[sector,{...sector,sweep:2}],
 [point,circle],[circle,rect],[rect,sector]
];
test('every geometry field and kind separates complete duplicate intervals, including both zero signs',()=>{
 let checks=0;
 const labels=[...Array(31).fill(0),...Array(32).fill(1),...Array(33).fill(0),1,...Array(32).fill(0)];
 for(const pair of pairs)for(const shapes of [pair,pair.slice().reverse()])for(const base of [0,2**32-labels.length]){
  const builder=new DuplicateRunBuilder();
  labels.forEach((label,i)=>builder.add(base+i,{...shapes[label]}));
  verify(builder.finish(base+labels.length),labels,base);checks++;
 }
 assert.equal(checks,112);
});
test('resumed duplicate metadata contains every qualifying retained and appended interval, not just sound intervals',()=>{
 const geometry=label=>({kind:'point',x:label,y:label});
 let checks=0;
 for(const widths of [[31,32,33,1,65,31],[32,32,32],Array.from({length:40},(_,i)=>[1,31,32,33,65][i%5])]){
  const labels=widths.flatMap((width,i)=>Array(width).fill(i));
  for(const origin of [0,2**32-labels.length-66]){
   const oldBuilder=new DuplicateRunBuilder();labels.forEach((label,i)=>oldBuilder.add(origin+i,geometry(label)));
   const end=origin+labels.length,old=oldBuilder.finish(end),saved=reference(labels,origin);
   assert.deepEqual(old,saved);
   for(const removed of [0,1,31,32,labels.length-33,labels.length-32,labels.length-1])for(const firstChanged of [false,true])for(const lastChanged of [false,true]){
    const retained=labels.slice(removed),base=origin+removed;
    if(firstChanged)retained[0]=-1;
    if(lastChanged)retained[retained.length-1]=-2;
    for(const tail of [[],[-3],Array(31).fill(retained.at(-1)),[...Array(33).fill(retained.at(-1)),...Array(33).fill(-3)]]){
     const builder=resumeDuplicateRuns(old,base,retained.length,firstChanged,lastChanged,geometry(retained.at(-1)));
     tail.forEach((label,i)=>builder.add(end+i,geometry(label)));
     const wanted=retained.concat(tail),actual=builder.finish(end+tail.length);
     verify(actual,wanted,base);assert.deepEqual(old,saved);checks++;
    }
   }
  }
 }
 assert.equal(checks,672);
});

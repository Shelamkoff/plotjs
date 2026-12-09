import assert from 'node:assert/strict';

/** Oracle for the benchmark's one anonymous primary-axis stack. Each
 * source is an equal-length window of a generated, strictly increasing
 * X lattice: equal absolute ordinals mean equal X across members.
 * Accumulate the documented legacy Kahan recurrence per category/sign,
 * without production summaries, mappings, caches or scale methods.
 * This is bitwise policy parity, not a correctly rounded real sum. */
export function assertStackPreparation(plan,windows,length){
 assert.ok(plan,'Missing measured stack preparation');
 assert.equal(plan.bars.size,windows.length,'Prepared member count');
 let checked=0,min=Infinity,max=-Infinity;
 const slots=[];
 for(const [j,w] of windows.entries()){
  const bar=plan.bars.get(w.id);
  assert.equal(bar?.kind,'stacked-columns','Prepared member '+w.id);
  assert.equal(bar.data,w.data,'Stale prepared source '+w.id);
  assert.equal(w.data.length,length,'Source length '+w.id);
  assert.ok(bar.endpoints instanceof Float64Array,'Missing endpoint buffer '+w.id);
  assert.equal(bar.slot.width,1,'Bar width '+w.id);slots.push(bar.slot);
  let out=0;
  for(let i=0;i<length;i++){
   const ordinal=w.start+i,point=w.rowAt(ordinal),value=point.y;
   if(!Object.is(w.data.xAt(i),point.x)||!Object.is(w.data.yAt(i),value))assert.fail('Generated source mismatch '+w.id+':'+i);
   if(value===null)continue;
   const negative=value<0;
   let sum=0,correction=0;
   function add(v){
    if(v===null||v===0||(v<0)!==negative)return;
    const adjusted=Math.abs(v)-correction,next=sum+adjusted;
    correction=(next-sum)-adjusted;sum=next;
   }
   for(let k=0;k<j;k++){
    const prior=windows[k];
    if(ordinal>=prior.start&&ordinal<prior.start+length)add(prior.rowAt(ordinal).y);
   }
   const from=negative&&sum!==0?-sum:sum;
   add(value);
   const to=negative&&sum!==0?-sum:sum;
   if(!Object.is(bar.endpoints[out],from)||!Object.is(bar.endpoints[out+1],to))assert.fail('Stack endpoints '+w.id+':'+i+' expected '+from+','+to+' got '+bar.endpoints[out]+','+bar.endpoints[out+1]);
   min=Math.min(min,from,to);max=Math.max(max,from,to);out+=2;checked++;
  }
  assert.equal(bar.endpoints.length,out,'Endpoint count '+w.id);
 }
 assert.deepEqual(plan.yValues,new Map(checked?[['primary',[min,max]]]:[]),'Prepared extent');
 assert.equal(plan.xPadding,checked?.5:0,'Prepared padding');
 for(const slot of slots)assert.equal(slot.offset,checked?-.5:0,'Prepared slot offset');
 return checked;
}

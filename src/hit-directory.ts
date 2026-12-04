// Each sorted membership bucket begins with its smallest ordinal. Store
// one exact minimum per fixed block of buckets; no geometry or source.
export const DIRECTORY_BLOCK=32;
const MAX_ORDINAL=0xffffffff;
type Buckets=readonly (Uint32Array|undefined)[];
function minimum(bins:Buckets,block:number):number {
  const start=block*DIRECTORY_BLOCK,end=Math.min(bins.length,start+DIRECTORY_BLOCK);
  let min=MAX_ORDINAL;
  for(let id=start;id<end;id++){
    const first=bins[id]?.[0];
    if(first!==undefined&&first<min)min=first;
  }
  return min;
}
/** MAX_ORDINAL is also the empty-block sentinel. Expiration always uses
 * a strict < base comparison, and a valid nonempty grid's base fits uint32. */
export function buildBucketDirectory(bins:Buckets):Uint32Array {
  const blocks=new Uint32Array(Math.ceil(bins.length/DIRECTORY_BLOCK));
  for(let i=0;i<blocks.length;i++)blocks[i]=minimum(bins,i);
  return blocks;
}
/** Immutable-by-ownership. Recompute just blocks containing changed
 * bucket references, preserving the old directory and unchanged minima. */
export function refreshBucketDirectory(previous:Uint32Array|undefined,bins:Buckets,dirty:ReadonlySet<number>):Uint32Array {
  if(previous===undefined||previous.length!==Math.ceil(bins.length/DIRECTORY_BLOCK))return buildBucketDirectory(bins);
  if(!dirty.size)return previous;
  const next=previous.slice();
  for(const block of dirty)next[block]=minimum(bins,block);
  return next;
}
/** Exact expired-prefix discovery. An untouched block cannot contain an
 * expired ordinal if its smallest first ordinal is >= the new base. */
export function visitExpiredBuckets(bins:Buckets,directory:Uint32Array|undefined,base:number,visit:(id:number)=>void):void {
  const blocks=Math.ceil(bins.length/DIRECTORY_BLOCK);
  const known=directory?.length===blocks?directory:undefined;
  for(let block=0;block<blocks;block++){
    if(known&&known[block]!>=base)continue;
    const start=block*DIRECTORY_BLOCK,end=Math.min(bins.length,start+DIRECTORY_BLOCK);
    for(let id=start;id<end;id++){
      const first=bins[id]?.[0];
      if(first!==undefined&&first<base)visit(id);
    }
  }
}

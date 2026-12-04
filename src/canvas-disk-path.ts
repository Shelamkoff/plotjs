import type {Dots,Circles} from './series.js';

export type DiskMark=Dots|Circles;
export const DISK_PATH_MIN_COORDINATES=4096;
const BLOCK=512,TAU=2*Math.PI,SAFE_EXTENT=2**20;
interface DiskChunk {readonly count:number;readonly path:Path2D}
export interface DiskBlocks {
  readonly kind:DiskMark['type'];
  readonly count:number;
  readonly phase:number;
  readonly chunks:readonly DiskChunk[];
}
interface Overlap {readonly expired:number;readonly retained:number}
interface PreparedDiskPath {readonly path:Path2D;readonly blocks:DiskBlocks}
export function diskMarkCount(mark:DiskMark):number {
  return mark.coordinates.length/(mark.type==='circles'?3:2);
}
export function isDiskMark(mark:{readonly type:string}):mark is DiskMark {
  return mark.type==='dots'||mark.type==='circles';
}
/** Same ordered commands as the direct compound path. Hoist the stride
 * and fixed radius out of the hot loop. No per-disk independent fills. */
export function traceDisks(sink:Pick<Path2D,'moveTo'|'arc'>,mark:DiskMark,start=0,end=diskMarkCount(mark)):void {
  const c=mark.coordinates;
  if(mark.type==='dots'){
    const r=mark.radius;
    for(let i=start*2;i<end*2;i+=2){
      const x=c[i]!,y=c[i+1]!;sink.moveTo(x+r,y);sink.arc(x,y,r,0,TAU);
    }
  }else{
    for(let i=start*3;i<end*3;i+=3){
      const x=c[i]!,y=c[i+1]!,r=c[i+2]!;sink.moveTo(x+r,y);sink.arc(x,y,r,0,TAU);
    }
  }
}
function buildChunk(Constructor:typeof Path2D,mark:DiskMark,start:number,count:number):DiskChunk|undefined {
  const stride=mark.type==='circles'?3:2,c=mark.coordinates,end=(start+count)*stride;
  // Leave extreme or unrepresentable extents to the established native
  // drawing path. Check newly constructed chunks only; shared chunks
  // have already passed the identical invariant.
  for(let i=start*stride;i<end;i+=stride){
    const x=c[i]!,y=c[i+1]!,r=mark.type==='circles'?c[i+2]!:mark.radius;
    if(!(r>0&&Math.abs(x)+r<=SAFE_EXTENT&&Math.abs(y)+r<=SAFE_EXTENT))return undefined;
  }
  const path=new Constructor();traceDisks(path,mark,start,start+count);
  return Object.freeze({count,path});
}
export function assembleDiskPath(Constructor:typeof Path2D,blocks:DiskBlocks):Path2D {
  const path=new Constructor();
  for(const chunk of blocks.chunks)path.addPath(chunk.path);
  return path;
}
/** Only complete independent subpaths may be concatenated. The final path
 * has every original disk in order and is filled exactly once. Old native
 * paths are never mutated; only the chunk objects of the current window
 * survive. The assembled compound path is a transient draw object. */
export function prepareDiskPath(Constructor:typeof Path2D,mark:DiskMark,previous?:DiskBlocks,overlap?:Overlap):PreparedDiskPath|undefined {
  if(typeof Constructor.prototype.addPath!=='function')return undefined;
  const count=diskMarkCount(mark);
  const old=previous&&overlap&&previous.kind===mark.type&&
    Number.isSafeInteger(overlap.expired)&&overlap.expired>=0&&Number.isSafeInteger(overlap.retained)&&overlap.retained>0&&
    overlap.expired+overlap.retained===previous.count&&overlap.retained<=count?previous:undefined;
  const phase=old?(old.phase+overlap!.expired)%BLOCK:0,firstSize=old?Math.min(BLOCK-old.phase,old.count):0;
  const chunks:DiskChunk[]=[];
  for(let start=0;start<count;){
    const length=Math.min(BLOCK-(phase+start)%BLOCK,count-start);
    let chunk:DiskChunk|undefined;
    if(old&&start+length<=overlap!.retained){
      const offset=overlap!.expired+start;
      let index=-1;
      if(offset===0)index=0;
      else if(offset>=firstSize&&(offset-firstSize)%BLOCK===0)index=1+(offset-firstSize)/BLOCK;
      const found=old.chunks[index];if(found?.count===length)chunk=found;
    }
    chunk??=buildChunk(Constructor,mark,start,length);
    if(!chunk)return undefined;
    chunks.push(chunk);start+=length;
  }
  const blocks=Object.freeze({kind:mark.type,count,phase,chunks:Object.freeze(chunks)});
  return {path:assembleDiskPath(Constructor,blocks),blocks};
}

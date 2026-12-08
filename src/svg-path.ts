import type {PathMark} from './path-transition.js';
import {isPathMark,pathCoreCount} from './path-transition.js';
import type {Mark} from './series.js';

/** Store only bounded chunks of canonical command text. No substring of a
 * large historical path, per-vertex offset table or previous cache link. */
const BLOCK=256;
export const SVG_SERIALIZE_BLOCK=1024;
export const SVG_PATH_MIN_COORDINATES=512;
export const SVG_PATH_MAX_COORDINATES=1_000_000;
export const SVG_PATH_MAX_CHARACTERS=16_000_000;
interface CommandChunk {readonly count:number;readonly text:string}
export interface SerializedPath {
  readonly kind:PathMark['type'];
  readonly count:number;
  readonly phase:number;
  readonly characters:number;
  readonly chunks:readonly CommandChunk[];
}
interface Overlap {readonly expired:number;readonly retained:number}
interface PreparedPath {readonly d:string;readonly cache:SerializedPath}
interface PreparedCandidate {readonly d:string;readonly cache:SerializedPath|undefined}

/** Share canonical disk commands between full and retained serialization.
 * Reuse the left endpoint and arc text; fixed-radius marks format the arc
 * only once per bounded block. No numeric rounding or path splitting. */
function serializeDiskRange(mark:Extract<PathMark,{type:'dots'|'circles'}>,start:number,end:number):string {
  const c=mark.coordinates,commands:string[]=[];
  if(mark.type==='dots'){
    const r=mark.radius,arc=`A${r} ${r} 0 1 1 `;
    for(let i=start*2;i<end*2;i+=2){
      const x=c[i]!,y=String(c[i+1]!),a=x-r,b=x+r;
      if(!Number.isFinite(a)||!Number.isFinite(b))throw new RangeError('Unrepresentable SVG dot extent');
      const left=`${a} ${y}`;
      commands.push(`M${left}${arc}${b} ${y}${arc}${left}Z`);
    }
  }else{
    for(let i=start*3;i<end*3;i+=3){
      const x=c[i]!,y=String(c[i+1]!),r=c[i+2]!,a=x-r,b=x+r;
      if(!Number.isFinite(a)||!Number.isFinite(b))throw new RangeError('Unrepresentable SVG dot extent');
      const radius=String(r),arc=`A${radius} ${radius} 0 1 1 `,left=`${a} ${y}`;
      commands.push(`M${left}${arc}${b} ${y}${arc}${left}Z`);
    }
  }
  return commands.join('');
}
function polygonHead(mark:PathMark):string {
  return `M${mark.coordinates[0]!} ${mark.coordinates[1]!}`;
}
function polygonTail(mark:PathMark):string {
  const c=mark.coordinates,n=c.length;
  return `L${c[n-2]!} ${c[n-1]!}Z`;
}
/** Serialize a range of complete original vertices/disks. Keep each
 * temporary per-command list bounded, without splitting the SVG path. */
function serializeRange(mark:PathMark,start:number,end:number):string {
  if(mark.type==='dots'||mark.type==='circles')return serializeDiskRange(mark,start,end);
  const c=mark.coordinates,commands:string[]=[];
  if(mark.type==='polyline'||mark.type==='polygon'){
    for(let i=start*2;i<end*2;i+=2)commands.push(`${i===0?'M':'L'}${c[i]!} ${c[i+1]!}`);
    if(mark.type==='polygon'&&end*2===c.length)commands.push('Z');
  }else throw new TypeError('Unsupported mark');
  return commands.join('');
}
/** Uncached serialization retains joined text blocks, not one live
 * command string per vertex. The final grammar and single path remain exact. */
export function serializeSvgPath(mark:PathMark):string {
  const count=mark.coordinates.length/(mark.type==='circles'?3:2);
  if(count<=SVG_SERIALIZE_BLOCK)return serializeRange(mark,0,count);
  const parts:string[]=[];
  for(let start=0;start<count;start+=SVG_SERIALIZE_BLOCK)parts.push(serializeRange(mark,start,Math.min(count,start+SVG_SERIALIZE_BLOCK)));
  return parts.join('');
}
function serializeChunkText(mark:PathMark,start:number,count:number):string {
  if(mark.type==='dots'||mark.type==='circles')return serializeDiskRange(mark,start,start+count);
  const parts=new Array<string>(count),c=mark.coordinates,offset=start+(mark.type==='polygon'?1:0);
  for(let i=0;i<count;i++){const j=(offset+i)*2;parts[i]=`L${c[j]!} ${c[j+1]!}`;}
  return parts.join('');
}
function assemble(mark:PathMark,parts:string[]):string {
  if(mark.type==='polyline'&&parts.length)parts[0]='M'+parts[0]!.slice(1);
  if(mark.type==='polygon'){parts.unshift(polygonHead(mark));parts.push(polygonTail(mark));}
  return parts.join('');
}
/** The phase tracks block boundaries across FIFO shifts. Rebuild the at
 * most two partial boundaries and the new tail; reuse aligned full chunks.
 * First/last chunks may be partial, all interior chunks are BLOCK-sized.
 * No growing list of historical fragments is retained. */
export function prepareSvgPath(mark:PathMark,previous?:SerializedPath,overlap?:Overlap):PreparedPath;
export function prepareSvgPath(mark:PathMark,previous:SerializedPath|undefined,overlap:Overlap|undefined,maxCharacters:number):PreparedCandidate;
export function prepareSvgPath(mark:PathMark,previous?:SerializedPath,overlap?:Overlap,maxCharacters=Infinity):PreparedCandidate {
  if(!(maxCharacters>=0))throw new RangeError('Invalid SVG path character budget');
  const count=pathCoreCount(mark);
  const old=previous&&overlap&&previous.kind===mark.type&&
    overlap.expired+overlap.retained===previous.count&&overlap.retained<=count&&overlap.expired>=0&&overlap.retained>0?previous:undefined;
  const phase=old?(old.phase+overlap!.expired)%BLOCK:0;
  const firstSize=old?Math.min(BLOCK-old.phase,old.count):0;
  let chunks:CommandChunk[]|undefined=[];
  let overBudget:string[]|undefined;
  let characters=0;
  for(let start=0;start<count;){
    const length=Math.min(BLOCK-(phase+start)%BLOCK,count-start);
    let chunk:CommandChunk|undefined;
    if(old&&start+length<=overlap!.retained){
      const offset=overlap!.expired+start;
      let index=-1;
      if(offset===0)index=0;
      else if(offset>=firstSize&&(offset-firstSize)%BLOCK===0)index=1+(offset-firstSize)/BLOCK;
      const found=old.chunks[index];
      if(found?.count===length)chunk=found;
    }
    const text=chunk?.text??serializeChunkText(mark,start,length);
    characters+=text.length;
    // Keep the ordinary single chunk-list assembly path. Only an
    // over-budget candidate switches to plain text blocks; copy its
    // already prepared prefix once and continue without cache objects.
    if(chunks&&characters>maxCharacters){
      overBudget=chunks.map(c=>c.text);chunks=undefined;
    }
    if(chunks)chunks.push(chunk??Object.freeze({count:length,text}));
    else overBudget!.push(text);
    start+=length;
  }
  if(chunks)return {d:assemble(mark,chunks.map(c=>c.text)),cache:Object.freeze({kind:mark.type,count,phase,characters,chunks:Object.freeze(chunks)})};
  return {d:assemble(mark,overBudget!),cache:undefined};
}

/** Candidate-local retention budget. No cross-frame ownership: each
 * render constructs a fresh budget and retains only accepted current marks.
 * An over-budget path still needs its complete d attribute, but no
 * further cache metadata is accumulated after the budget is crossed. */
export class SvgPathCache {
  readonly #paths=new Map<PathMark,SerializedPath>();
  #scalarsLeft=SVG_PATH_MAX_COORDINATES;
  #charactersLeft=SVG_PATH_MAX_CHARACTERS;
  get paths():ReadonlyMap<PathMark,SerializedPath>{return this.#paths;}
  get retainedScalars():number{return SVG_PATH_MAX_COORDINATES-this.#scalarsLeft;}
  get retainedCharacters():number{return SVG_PATH_MAX_CHARACTERS-this.#charactersLeft;}
  get remainingCharacters():number{return this.#charactersLeft;}
  eligible(mark:Mark):mark is PathMark {
    return isPathMark(mark)&&mark.coordinates.length>=SVG_PATH_MIN_COORDINATES&&mark.coordinates.length<=this.#scalarsLeft&&this.#charactersLeft>0;
  }
  retain(mark:PathMark,cache:SerializedPath):boolean {
    if(this.#paths.has(mark)||!this.eligible(mark)||cache.kind!==mark.type||cache.count!==pathCoreCount(mark)||cache.characters>this.#charactersLeft)return false;
    this.#paths.set(mark,cache);
    this.#scalarsLeft-=mark.coordinates.length;this.#charactersLeft-=cache.characters;
    return true;
  }
}

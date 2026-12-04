import type {PathMark} from './path-transition.js';
import {isPathMark,pathCoreCount} from './path-transition.js';
import type {Mark} from './series.js';

/** Store only bounded chunks of canonical command text. No substring of a
 * large historical path, per-vertex offset table or previous cache link. */
const BLOCK=256;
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

function command(mark:PathMark,i:number):string {
  const c=mark.coordinates;
  if(mark.type==='dots'||mark.type==='circles'){
    const stride=mark.type==='circles'?3:2,j=i*stride;
    const x=c[j]!,y=c[j+1]!,r=mark.type==='circles'?c[j+2]!:mark.radius,a=x-r,b=x+r;
    if(!Number.isFinite(a)||!Number.isFinite(b))throw new RangeError('Unrepresentable SVG dot extent');
    return `M${a} ${y}A${r} ${r} 0 1 1 ${b} ${y}A${r} ${r} 0 1 1 ${a} ${y}Z`;
  }
  const j=(i+(mark.type==='polygon'?1:0))*2;
  return `L${c[j]!} ${c[j+1]!}`;
}
function polygonHead(mark:PathMark):string {
  return `M${mark.coordinates[0]!} ${mark.coordinates[1]!}`;
}
function polygonTail(mark:PathMark):string {
  const c=mark.coordinates,n=c.length;
  return `L${c[n-2]!} ${c[n-1]!}Z`;
}
/** Preserve the specialized full-render loops. Uncached serialization
 * neither builds block metadata nor calls the generic command per vertex. */
export function serializeSvgPath(mark:PathMark):string {
  const c=mark.coordinates,commands:string[]=[];
  if(mark.type==='dots'||mark.type==='circles'){
    const stride=mark.type==='circles'?3:2;
    for(let i=0;i<c.length;i+=stride){
      const x=c[i]!,y=c[i+1]!,r=mark.type==='circles'?c[i+2]!:mark.radius,a=x-r,b=x+r;
      if(!Number.isFinite(a)||!Number.isFinite(b))throw new RangeError('Unrepresentable SVG dot extent');
      commands.push(`M${a} ${y}A${r} ${r} 0 1 1 ${b} ${y}A${r} ${r} 0 1 1 ${a} ${y}Z`);
    }
  }else if(mark.type==='polyline'||mark.type==='polygon'){
    for(let i=0;i<c.length;i+=2)commands.push(`${i===0?'M':'L'}${c[i]!} ${c[i+1]!}`);
    if(mark.type==='polygon')commands.push('Z');
  }else throw new TypeError('Unsupported mark');
  return commands.join('');
}
function serializeChunk(mark:PathMark,start:number,count:number):CommandChunk {
  const parts=new Array<string>(count);
  for(let i=0;i<count;i++)parts[i]=command(mark,start+i);
  return Object.freeze({count,text:parts.join('')});
}
function assemble(mark:PathMark,chunks:readonly CommandChunk[]):string {
  const parts=chunks.map(chunk=>chunk.text);
  if(mark.type==='polyline'&&parts.length)parts[0]='M'+parts[0]!.slice(1);
  if(mark.type==='polygon'){parts.unshift(polygonHead(mark));parts.push(polygonTail(mark));}
  return parts.join('');
}
/** The phase tracks block boundaries across FIFO shifts. Rebuild the at
 * most two partial boundaries and the new tail; reuse aligned full chunks.
 * First/last chunks may be partial, all interior chunks are BLOCK-sized.
 * No growing list of historical fragments is retained. */
export function prepareSvgPath(mark:PathMark,previous?:SerializedPath,overlap?:Overlap):PreparedPath {
  const count=pathCoreCount(mark);
  const old=previous&&overlap&&previous.kind===mark.type&&
    overlap.expired+overlap.retained===previous.count&&overlap.retained<=count&&overlap.expired>=0&&overlap.retained>0?previous:undefined;
  const phase=old?(old.phase+overlap!.expired)%BLOCK:0;
  const firstSize=old?Math.min(BLOCK-old.phase,old.count):0;
  const chunks:CommandChunk[]=[];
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
    chunk??=serializeChunk(mark,start,length);
    chunks.push(chunk);characters+=chunk.text.length;start+=length;
  }
  return {d:assemble(mark,chunks),cache:Object.freeze({kind:mark.type,count,phase,characters,chunks:Object.freeze(chunks)})};
}

/** Candidate-local retention budget. No cross-frame ownership: each
 * render constructs a fresh budget and retains only accepted current marks.
 * The serializer may temporarily build a path larger than the text budget,
 * but that path is never committed to this cache. */
export class SvgPathCache {
  readonly #paths=new Map<PathMark,SerializedPath>();
  #scalarsLeft=SVG_PATH_MAX_COORDINATES;
  #charactersLeft=SVG_PATH_MAX_CHARACTERS;
  get paths():ReadonlyMap<PathMark,SerializedPath>{return this.#paths;}
  get retainedScalars():number{return SVG_PATH_MAX_COORDINATES-this.#scalarsLeft;}
  get retainedCharacters():number{return SVG_PATH_MAX_CHARACTERS-this.#charactersLeft;}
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

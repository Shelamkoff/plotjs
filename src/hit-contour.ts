import type {HitGeometry} from './hit.js';
import type {HitRange} from './hit-storage.js';

/** Record only singleton membership and the uniform native singleton
 * radius. Null rejects an incompatible internal geometry sequence. */
function recordShape(words:Uint32Array,i:number,g:HitGeometry,radius:number|undefined):number|undefined|null {
  const word=Math.floor(i/32),bit=1<<(i%32);
  if(g.kind==='point'){words[word]=words[word]!&~bit;return radius;}
  if(g.kind!=='circle'||(radius!==undefined&&!Object.is(g.radius,radius)))return null;
  words[word]=words[word]!|bit;
  return g.radius;
}
/** A one-use ordered collector for the existing grid measurement pass. */
export interface ContourShapeCollector {
  add(ordinal:number,geometry:HitGeometry):void;
  finish():ContourShapes|undefined;
}
/** Immutable-by-ownership, indexed by hit ordinal rather than source row.
 * No source, geometry objects, previous bitmap or range is retained. */
export class ContourShapes {
  readonly #words:Uint32Array;
  private constructor(readonly length:number,words:Uint32Array,readonly singletonRadius:number|undefined){
    this.#words=words;Object.freeze(this);
  }
  get byteLength():number{return this.#words.byteLength;}
  isSingleton(ordinal:number):boolean {
    if(!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>=this.length)throw new RangeError('Invalid contour shape ordinal');
    return (this.#words[Math.floor(ordinal/32)]!&(1<<(ordinal%32)))!==0;
  }
  /** Build a proof while an independent geometry scan is in progress.
   * An incomplete/invalid attempt must never certify a published grid.
   * The sink closes before the owned bitmap is published. */
  static builder(length:number):ContourShapeCollector {
    if(!Number.isSafeInteger(length)||length<0||length>0xffffffff)throw new RangeError('Invalid contour shape length');
    const words=new Uint32Array(Math.ceil(length/32));
    let radius:number|undefined|null,seen=0,open=true;
    return {
      add(ordinal,g){
        if(!open)throw new Error('Contour shape collector is closed');
        if(ordinal!==seen||seen>=length)throw new RangeError('Invalid contour shape order');
        seen++;
        if(radius!==null)radius=recordShape(words,ordinal,g,radius);
      },
      finish(){
        if(!open)throw new Error('Contour shape collector is closed');
        open=false;
        return seen===length&&radius!==null?new ContourShapes(length,words,radius):undefined;
      }
    };
  }
  static collect(targets:HitRange):ContourShapes|undefined {
    const length=targets.length,words=new Uint32Array(Math.ceil(length/32));
    let radius:number|undefined;
    for(let i=0;i<length;i++){
      const next=recordShape(words,i,targets.geometryAt(i),radius);
      if(next===null)return undefined;
      radius=next;
    }
    return new ContourShapes(length,words,radius);
  }
  /** Surviving interior shapes are invariant under the native FIFO proof.
   * Shift the compact bitmap and refresh only changed boundaries/new hits. */
  advance(removed:number,retained:number,targets:HitRange,firstChanged:boolean,lastChanged:boolean):ContourShapes|undefined {
    const length=targets.length;
    if(!Number.isSafeInteger(removed)||!Number.isSafeInteger(retained)||removed<0||retained<0||
       removed+retained!==this.length||retained>length||(retained===0&&(firstChanged||lastChanged)))throw new RangeError('Invalid contour shape overlap');
    if(removed===0&&retained===length&&!firstChanged&&!lastChanged)return this;
    const words=new Uint32Array(Math.ceil(length/32)),whole=Math.floor(removed/32),shift=removed%32;
    const count=Math.ceil(retained/32);
    for(let i=0;i<count;i++){
      const low=this.#words[whole+i]??0;
      words[i]=shift===0?low:(low>>>shift)|((this.#words[whole+i+1]??0)<<(32-shift));
    }
    if(retained%32)words[count-1]=words[count-1]!&(0xffffffff>>>(32-retained%32));
    let radius=this.singletonRadius;
    if(firstChanged){
      const next=recordShape(words,0,targets.geometryAt(0),radius);
      if(next===null)return undefined;
      radius=next;
    }
    if(lastChanged&&(!firstChanged||retained>1)){
      const i=retained-1,next=recordShape(words,i,targets.geometryAt(i),radius);
      if(next===null)return undefined;
      radius=next;
    }
    for(let i=retained;i<length;i++){
      const next=recordShape(words,i,targets.geometryAt(i),radius);
      if(next===null)return undefined;
      radius=next;
    }
    return new ContourShapes(length,words,radius);
  }
}

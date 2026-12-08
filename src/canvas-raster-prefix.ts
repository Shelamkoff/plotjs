import type {RenderScene} from './radial.js';

/** Bound the retained RGBA8 allocation independently of the Canvas
 * backing limit. Native readback may require additional transient bytes. */
export const MAX_PREFIX_BYTES=4*1024*1024;
const MIN_DENSE_SCALARS=4096,MAX_TAIL_SCALARS=4096,MAX_TAIL_MARKS=128;

export interface RasterPrefixPlan {
  readonly end:number;
  readonly key:readonly unknown[];
}
export interface RasterPrefixDraw {
  readonly end:number;
  readonly image?:ImageData;
  captured?:ImageData;
}

/** The input frame key has already been certified by the cached builder.
 * Retain an ordered prefix ending at the last individually dense mark.
 * No comparison of mutable coordinate contents, and no shape splitting. */
export function rasterPrefixPlan(scene:RenderScene,frame:readonly unknown[],ratio:number):RasterPrefixPlan|undefined {
  const width=Math.max(1,Math.round(scene.width*ratio)),height=Math.max(1,Math.round(scene.height*ratio));
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width*height>MAX_PREFIX_BYTES/4)return undefined;
  let end=scene.marks.length,tail=0;
  while(end>0&&scene.marks[end-1]!.coordinates.length<MIN_DENSE_SCALARS){
    tail+=scene.marks[--end]!.coordinates.length;
    if(tail>MAX_TAIL_SCALARS||scene.marks.length-end>MAX_TAIL_MARKS)return undefined;
  }
  if(end===0)return undefined;
  const key=frame.slice(0,frame.length-scene.marks.length-1);
  key.push(end);
  for(let i=0;i<end;i++)key.push(scene.marks[i]!);
  return {end,key};
}

/** Unknown or higher-precision backing formats are not certified.
 * Do not assume the default readback color space matches the target. */
function supported(ctx:CanvasRenderingContext2D):boolean {
  const a=ctx.getContextAttributes?.() as (CanvasRenderingContext2DSettings&{colorType?:string})|undefined;
  return !!a&&a.colorSpace==='srgb'&&(a.colorType===undefined||a.colorType==='unorm8')&&
    typeof ctx.getImageData==='function'&&typeof ctx.putImageData==='function'&&!ctx.isContextLost?.();
}
function matches(image:ImageData,width:number,height:number):boolean {
  return image.width===width&&image.height===height&&
    (image.colorSpace===undefined||image.colorSpace==='srgb')&&
    image.data instanceof Uint8ClampedArray&&image.data.byteLength===width*height*4&&image.data.byteLength<=MAX_PREFIX_BYTES;
}

/** Never restore nonopaque RGBA: unpremultiplication/re-premultiplication
 * can lose information used by a later source-over draw. The prefix is
 * captured on the actual rendering target, not a second raster backend. */
export function captureRasterPrefix(ctx:CanvasRenderingContext2D,width:number,height:number):ImageData|undefined {
  try{
    if(width*height>MAX_PREFIX_BYTES/4||!supported(ctx))return undefined;
    const image=ctx.getImageData(0,0,width,height);
    if(!matches(image,width,height))return undefined;
    for(let i=3;i<image.data.length;i+=4)if(image.data[i]!==255)return undefined;
    return image;
  }catch{return undefined;}
}
export function restoreRasterPrefix(ctx:CanvasRenderingContext2D,image:ImageData,width:number,height:number):boolean {
  try{
    if(!supported(ctx)||!matches(image,width,height))return false;
    ctx.putImageData(image,0,0);return true;
  }catch{return false;}
}

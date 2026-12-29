import type {RenderScene} from './radial.js';
import type {Tick} from './scene.js';
import type {AxisView} from './viewport.js';
import {hasRasterSceneReuse} from './geometry-cache.js';
import {rasterPrefixPlan} from './canvas-raster-prefix.js';
import type {RasterPrefixDraw} from './canvas-raster-prefix.js';

/** The application must change this token when external raster
 * dependencies change. Undefined requests a full draw without reuse. */
export type RasterRevision=()=>string|number|undefined;
type Key=readonly unknown[];
type Certificate={readonly frame:Key;readonly environment:Key};
// undefined image = probation; null = checkpoint rejected for this key.
type PrefixCertificate=Certificate&{readonly image:ImageData|null|undefined};
type CapturePaints=(ctx:CanvasRenderingContext2D,scene:RenderScene,key:unknown[])=>void;
const MAX_MARKS=4096,MAX_FACES=128,MAX_KEY_VALUES=65536;
const FONT_EVENTS=['loading','loadingdone','loadingerror'] as const;
const CONTEXT_EVENTS=['contextlost','contextrestored'] as const;

/** A host can remove a listener and still report a failure. Continue
 * releasing the other registrations and preserve their individual errors. */
function removeListeners(target:EventTarget|undefined,events:readonly string[],listener:()=>void):unknown[] {
  const errors:unknown[]=[];
  for(const event of events){
    try{target?.removeEventListener?.(event,listener);}catch(error){errors.push(error);}
  }
  return errors;
}

/** A bounded, renderer-only key. Scene-level native ownership proves
 * mark identity independently of Path2D admission or primitive size. */
export function rasterFrameKey(scene:RenderScene,ratio:number):Key|undefined {
  if(scene.coordinateSystem!=='cartesian'||scene.marks.length>MAX_MARKS||!hasRasterSceneReuse(scene))return undefined;
  const {x,y,width,height}=scene.plot,t=scene.theme;
  const key:unknown[]=[ratio,scene.width,scene.height,scene.orientation,x,y,width,height,
    t.background,t.foreground,t.grid,t.axis,t.font,t.gridWidth,t.axisWidth,t.tickGap];
  function view(v:AxisView):void {key.push(v.domain[0],v.domain[1],v.fullDomain[0],v.fullDomain[1]);}
  view(scene.navigation.x);
  key.push(scene.navigation.yAxes.length);
  for(const a of scene.navigation.yAxes){if(key.length>MAX_KEY_VALUES)return undefined;view(a);}
  function ticks(values:readonly Tick[]):boolean {
    key.push(values.length);
    for(const v of values){
      if(key.length>MAX_KEY_VALUES)return false;
      const p=v.labelPlacement;
      key.push(v.position,v.displayLabel??v.label,v.labelVisible!==false,p!==undefined);
      if(p)key.push(p.x,p.y,p.rotation);
    }
    return true;
  }
  if(!ticks(scene.xTicks)||!ticks(scene.yTicks))return undefined;
  key.push(scene.valueAxes.length);
  for(let i=1;i<scene.valueAxes.length;i++){
    const a=scene.valueAxes[i]!;
    key.push(a.side,a.position);
    if(!ticks(a.ticks))return undefined;
  }
  key.push(scene.marks.length);
  for(const mark of scene.marks)key.push(mark);
  return key.length<=MAX_KEY_VALUES?key:undefined;
}
function equalKey(a:Key|undefined,b:Key|undefined):boolean {
  return a!==undefined&&b!==undefined&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
}
/** One certificate for the last successful raster, not a bitmap cache.
 * Unknown host dependencies disable the optimization, not rendering. */
export class RasterFrameReuse {
  #target:HTMLCanvasElement|undefined;
  #revision:RasterRevision|undefined;
  #capturePaints:CapturePaints|undefined;
  readonly #ratio:number;
  #fonts:FontFaceSet|undefined;
  #previous:Certificate|undefined;
  #prefix:PrefixCertificate|undefined;
  readonly #cachePrefix:boolean;
  #generation=0;
  readonly #invalidate=():void=>{this.#previous=undefined;this.#prefix=undefined;this.#generation++;};
  constructor(target:HTMLCanvasElement,ratio:number,revision:RasterRevision,capturePaints:CapturePaints,cachePrefix=false){
    this.#target=target;this.#ratio=ratio;this.#revision=revision;this.#capturePaints=capturePaints;this.#cachePrefix=cachePrefix;
    const attempted:string[]=[];
    try{
      for(const event of CONTEXT_EVENTS){
        // Record ownership before the native call: a host can install and
        // then throw, leaving an already-registered callback to unwind.
        attempted.push(event);
        target.addEventListener?.(event,this.#invalidate);
      }
    }catch(error){
      this.#target=undefined;this.#revision=undefined;this.#capturePaints=undefined;
      const cleanup=removeListeners(target,attempted.reverse(),this.#invalidate);
      if(cleanup.length)throw new AggregateError([error,...cleanup],'Raster frame initialization and cleanup failed');
      throw error;
    }
  }
  #syncFonts(target:HTMLCanvasElement):void {
    const next=target.ownerDocument?.fonts;
    if(next===this.#fonts)return;
    for(const event of FONT_EVENTS)this.#fonts?.removeEventListener(event,this.#invalidate);
    this.#fonts=next;
    for(const event of FONT_EVENTS)next?.addEventListener(event,this.#invalidate);
    this.#invalidate();
  }
  #environment(target:HTMLCanvasElement,scene:RenderScene,revision:string|number):Key|undefined {
    try{
      const doc=target.ownerDocument,view=doc?.defaultView,fonts=doc?.fonts,ctx=target.getContext('2d');
      if(!view||!fonts||fonts!==this.#fonts||fonts.status!=='loaded'||!ctx||ctx.isContextLost?.()||
        typeof fonts.forEach!=='function'||typeof target.addEventListener!=='function')return undefined;
      const size=(fonts as FontFaceSet&{readonly size?:number}).size;
      if(size!==undefined&&size>MAX_FACES)return undefined;
      const css=view.getComputedStyle(target);
      const key:unknown[]=[doc,ctx,fonts,view.Path2D,target.width,target.height,revision,
        css.color,css.colorScheme,css.direction,css.font,css.fontSize,css.fontFamily,
        css.fontWeight,css.fontStyle,css.fontStretch,css.fontVariant,css.lineHeight,
        css.fontKerning,css.fontFeatureSettings,css.fontVariationSettings,css.letterSpacing,css.wordSpacing,css.textRendering,
        target.closest('[lang]')?.getAttribute('lang')??doc.documentElement.lang];
      // Already-loaded FontFaces can be added without a loading event.
      // Capture membership and exposed mutable descriptors, with a bound.
      let count=0;
      fonts.forEach(face=>{
        if(++count>MAX_FACES)return;
        key.push(face,face.status,face.family,face.style,face.weight,face.stretch,
          face.unicodeRange,face.display,face.featureSettings,face.ascentOverride,face.descentOverride,face.lineGapOverride);
      });
      if(count>MAX_FACES)return undefined;
      this.#capturePaints!(ctx,scene,key);
      return key.length<=MAX_KEY_VALUES?key:undefined;
    }catch{
      // The ordinary draw path still validates paints and reports actual
      // host failures. A failed optional inspection cannot certify reuse.
      return undefined;
    }
  }
  render(scene:RenderScene,draw:(prefix?:RasterPrefixDraw)=>void):void {
    const target=this.#target;
    if(!target)throw new Error('Raster frame reuse destroyed');
    this.#syncFonts(target);
    const prior=this.#previous,priorPrefix=this.#prefix;
    // Do not preserve a certificate if a callback or draw fails.
    this.#previous=undefined;this.#prefix=undefined;
    const token=this.#revision!();
    if(token!==undefined&&typeof token!=='string'&&(typeof token!=='number'||!Number.isFinite(token)))throw new TypeError('Invalid raster revision');
    const key=token===undefined?undefined:rasterFrameKey(scene,this.#ratio),generation=this.#generation;
    const prefix=this.#cachePrefix&&key?rasterPrefixPlan(scene,key,this.#ratio):undefined;
    let before:Key|undefined,compatiblePrefix:PrefixCertificate|undefined;
    if(key&&token!==undefined&&(equalKey(prior?.frame,key)||prefix&&equalKey(priorPrefix?.frame,prefix.key))){
      before=this.#environment(target,scene,token);
      if(generation===this.#generation){
        if(equalKey(prior?.frame,key)&&equalKey(prior?.environment,before)){
          this.#previous=prior;this.#prefix=priorPrefix;return;
        }
        if(prefix&&equalKey(priorPrefix?.frame,prefix.key)&&equalKey(priorPrefix?.environment,before))compatiblePrefix=priorPrefix;
      }
    }
    // Only the second compatible complete draw pays readback setup.
    // Once rejected, do not repeatedly capture an unsupported/transparent
    // checkpoint until the prefix or visual environment actually changes.
    let plan:RasterPrefixDraw|undefined;
    if(prefix&&compatiblePrefix&&compatiblePrefix.image!==null){
      plan=compatiblePrefix.image?{end:prefix.end,image:compatiblePrefix.image}:{end:prefix.end};
    }
    draw(plan);
    if(key&&token!==undefined&&generation===this.#generation){
      const environment=this.#environment(target,scene,token);
      if(environment&&generation===this.#generation){
        this.#previous={frame:key,environment};
        if(prefix){
          const image=compatiblePrefix&&equalKey(before,environment)?plan?plan.captured??null:compatiblePrefix.image:undefined;
          this.#prefix={frame:prefix.key,environment,image};
        }
      }
    }
  }
  destroy():void {
    const target=this.#target;
    if(!target)return;
    const fonts=this.#fonts;
    this.#previous=undefined;this.#prefix=undefined;this.#target=undefined;this.#revision=undefined;this.#capturePaints=undefined;this.#fonts=undefined;
    const errors=[...removeListeners(target,CONTEXT_EVENTS,this.#invalidate),...removeListeners(fonts,FONT_EVENTS,this.#invalidate)];
    if(errors.length===1)throw errors[0];
    if(errors.length>1)throw new AggregateError(errors,'Raster frame cleanup failed');
  }
}

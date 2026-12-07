import {LinearScale,LogScale,TimeScale} from './scales.js';
import type {Bounds,NumericScale} from './scales.js';
import type {SeriesScale} from './series.js';
import {exactAffine,exactLogAnchorResidual,exactViewportBounds,relativeLogOffsets} from './affine-fallback.js';
import {logDistance as logDelta,scaledLogShift} from './log-arithmetic.js';

export type AxisKind='linear'|'log'|'time'|'category';
/** All domains ascend; range follows the physical orientation of the logical axis. */
export interface AxisView {
  readonly kind:AxisKind;
  readonly fullDomain:Bounds;
  readonly domain:Bounds;
  readonly range:Bounds;
}
export interface ValueAxisView extends AxisView {readonly id:string}
export interface CartesianNavigation {
  readonly orientation:'vertical'|'horizontal';
  readonly x:AxisView;
  readonly yAxes:readonly ValueAxisView[];
}
export function numericScale(kind:AxisKind,domain:Bounds,range:Bounds):NumericScale {
  switch(kind){
    case 'log':return new LogScale(domain,range);
    case 'time':return new TimeScale(domain,range);
    case 'linear':case 'category':return new LinearScale(domain,range);
    default:throw new TypeError('Unknown axis kind');
  }
}
function validViewport(full:NumericScale,viewport:Bounds|undefined):Bounds {
  if(viewport===undefined)return full.domain;
  if(!Array.isArray(viewport)||viewport.length!==2)throw new TypeError('Viewport must be a pair');
  const [a,b]=viewport;
  if(!Number.isFinite(a)||!Number.isFinite(b)||!(a<b)||a<full.domain[0]||b>full.domain[1])throw new RangeError('Viewport must ascend within the full domain');
  return [a,b];
}
/** Internal: one full domain and one strict visible scale. */
export function resolveAxisView(kind:AxisKind,fullDomain:Bounds,range:Bounds,viewport?:Bounds):{scale:NumericScale;view:AxisView} {
  const full=numericScale(kind,fullDomain,range),window=validViewport(full,viewport);
  const scale=viewport===undefined?full:numericScale(kind,window,range);
  return {scale,view:Object.freeze({kind,fullDomain:full.domain,domain:scale.domain,range:scale.range})};
}
/** An exterior log point is measured from the adjacent visible edge.
 * Recover from exceptional affine arithmetic using the observed log
 * distances directly, not an already rounded normalized quotient. */
function projectLogOutside(value:number,a:number,b:number,c:number,d:number,span:number):number {
  const lower=value<a,origin=lower?c:d,end=lower?d:c;
  const offset=logDelta(lower?a:b,value),signedSpan=lower?span:-span;
  const t=offset/signedSpan,physicalSpan=end-origin;
  const displacement=physicalSpan*t,projected=origin+displacement;
  const lossy=Math.abs(physicalSpan)<2**-1022||Math.abs(t)<2**-1022||
    (origin!==0&&Math.abs(projected)<=Math.abs(origin)*2**-26&&Math.sign(origin)!==Math.sign(displacement));
  if(Number.isFinite(projected)&&!lossy)return projected;
  const recovered=exactAffine(offset,0,signedSpan,origin,end);
  if(!Number.isFinite(recovered))throw new UnrepresentableProjectionError();
  return recovered;
}
function outsideFraction(value:number,a:number,b:number):number {
  const span=b-a,delta=value-a;
  if(Number.isFinite(span)&&Number.isFinite(delta))return delta/span;
  return (value/2-a/2)/(b/2-a/2);
}
/** Internal distinction: a valid source value cannot be projected finitely. */
export class UnrepresentableProjectionError extends RangeError {
  constructor(){super('Unrepresentable viewport projection');}
}
/** Internal series projection; strict public scales remain unchanged. */
export function projectionScale(scale:NumericScale,view:AxisView):SeriesScale {
  const [a,b]=scale.domain;
  if(a===view.fullDomain[0]&&b===view.fullDomain[1])return scale;
  const [c,d]=scale.range,log=view.kind==='log',span=log?logDelta(a,b):0;
  return Object.freeze({domain:scale.domain,range:scale.range,ticks:(count?:number)=>scale.ticks(count),invert:(p:number)=>scale.invert(p),map(value:number):number {
    if(value>=a&&value<=b)return scale.map(value);
    if(!Number.isFinite(value)||value<view.fullDomain[0]||value>view.fullDomain[1])throw new RangeError('Value outside full scale domain');
    if(view.kind==='time'&&!Number.isInteger(value))throw new RangeError('Expected integral UTC epoch milliseconds');
    if(log)return projectLogOutside(value,a,b,c,d,span);
    const t=outsideFraction(value,a,b);
    const displacement=(d-c)*t,p=c+displacement;
    // A finite intermediate does not prove a finite-precision result
    // retained the real displacement. Recover affine underflow or
    // severe cancellation even when the ordinary result is finite.
    const risky=Math.abs(t)<2**-1022||Math.abs(d-c)<2**-1022||
      (c!==0&&Math.abs(p)<=Math.abs(c)*2**-26&&Math.sign(c)!==Math.sign(displacement));
    if(Number.isFinite(p)&&!risky)return p;
    // A quotient/product can overflow or underflow, or cancellation
    // can erase a representable coordinate. Only the exceptional path
    // uses exact binary64 rational arithmetic.
    const recovered=exactAffine(value,a,b,c,d);
    if(!Number.isFinite(recovered))throw new UnrepresentableProjectionError();
    return recovered;
  }});
}
function normalizedView(axis:AxisView):{full:NumericScale;a:number;b:number} {
  const full=numericScale(axis.kind,axis.fullDomain,[0,1]);
  const domain=validViewport(full,axis.domain);
  // Validate time and log endpoints even for manually supplied views.
  numericScale(axis.kind,domain,[0,1]);
  return {full,a:full.map(domain[0]),b:full.map(domain[1])};
}
function interval(axis:AxisView,full:NumericScale,start:number,span:number):Bounds {
  const original=()=>Object.freeze([axis.domain[0],axis.domain[1]] as const);
  if(!(span>0))return original();
  if(span>=1)return full.domain;
  const lo=Math.max(0,Math.min(1-span,start)),hi=Math.min(1,lo+span);
  const a=full.invert(lo),b=full.invert(hi);
  return a<b?Object.freeze([a,b] as const):original();
}
// Subtracting nearby full-domain fractions can lose most or all of a
// narrow visible span. Preserve the established ordinary operation
// order; recover local windows before normalized error dominates.
const NARROW_NORMALIZED_SPAN=2**-26;
/** Local logarithmic recovery, including narrow windows whose full-domain
 * fractions coincide. Clamp in relative log coordinates, then reconstruct
 * from the nearest old endpoint or an exact full-domain boundary. */
function localLogWindow(axis:AxisView,full:Bounds,factor:number,sourceFraction:number,targetFraction:number):Bounds {
  const [a,b]=axis.domain,[lower,upper]=full;
  const width=logDelta(a,b),span=width/factor,fullSpan=logDelta(lower,upper);
  const original=()=>Object.freeze([a,b] as const);
  if(span>=fullSpan)return full;
  if(!(span>0))return original();
  const [start,end]=relativeLogOffsets(width,factor,sourceFraction,targetFraction);
  let lo:number,hi:number;
  if(start<=logDelta(a,lower)){
    lo=lower;hi=scaledLogShift(lower,span);
  }else if(end>=logDelta(b,upper)){
    hi=upper;lo=scaledLogShift(upper,-span);
  }else if(span<=NARROW_NORMALIZED_SPAN*fullSpan&&Math.max(Math.abs(start),Math.abs(end))>.5){
    // A large common log displacement can erase a tiny endpoint
    // difference even in local log coordinates. Reconstruct the other
    // endpoint relative to the closer translated anchor instead.
    if(Math.abs(start)<=Math.abs(end)){
      lo=scaledLogShift(a,start);hi=scaledLogShift(lo,span);
    }else{
      hi=scaledLogShift(b,end);lo=scaledLogShift(hi,-span);
    }
  }else{
    lo=scaledLogShift(a,start);hi=scaledLogShift(b,end);
  }
  lo=Math.max(lower,Math.min(upper,lo));hi=Math.max(lower,Math.min(upper,hi));
  return lo<hi?Object.freeze([lo,hi] as const):original();
}
function transformedWindow(axis:AxisView,full:NumericScale,a:number,b:number,factor:number,sourceFraction:number,targetFraction:number):Bounds {
  const width=b-a,span=width/factor;
  const start=a+width*sourceFraction-span*targetFraction;
  if(width<=NARROW_NORMALIZED_SPAN||span<=NARROW_NORMALIZED_SPAN||!Number.isFinite(start)){
    if(axis.kind==='log')return localLogWindow(axis,full.domain,factor,sourceFraction,targetFraction);
    const [lo,hi]=exactViewportBounds(full.domain,axis.domain,factor,sourceFraction,targetFraction,axis.kind==='time');
    return Object.freeze([lo,hi] as const);
  }
  return interval(axis,full,start,span);
}
/** Factor > 1 zooms in; anchor is a fraction of the current transformed window. */
export function zoomViewport(axis:AxisView,factor:number,anchor=.5):Bounds {
  return zoomViewportAt(axis,factor,anchor,anchor);
}
/** Internal: different source/target anchors compensate for padding changes. */
export function zoomViewportAt(axis:AxisView,factor:number,anchor:number,targetAnchor:number):Bounds {
  if(!Number.isFinite(factor)||factor<=0||!Number.isFinite(anchor)||anchor<0||anchor>1||!Number.isFinite(targetAnchor)||targetAnchor<0||targetAnchor>1)throw new RangeError('Invalid zoom factor or anchor');
  const {full,a,b}=normalizedView(axis);
  if(factor===1)return Object.freeze([axis.domain[0],axis.domain[1]] as const);
  return transformedWindow(axis,full,a,b,factor,anchor,targetAnchor);
}
/** Delta is measured in current transformed viewport widths. */
export function panViewport(axis:AxisView,delta:number):Bounds {
  if(!Number.isFinite(delta))throw new RangeError('Invalid pan delta');
  const {full,a,b}=normalizedView(axis);
  if(delta===0)return Object.freeze([axis.domain[0],axis.domain[1]] as const);
  return transformedWindow(axis,full,a,b,1,delta,0);
}


/** Synchronous, controlled prediction of the next logical-X pixel range. */
interface ViewportRangePreviewOptions {
  /** Initial predicted range (normally the current plot without mark padding). */
  readonly nextRange:Bounds;
  /** Return undefined to cancel the complete proposal. No chart update here. */
  readonly previewRange:(viewport:Bounds)=>Bounds|undefined;
  /** Maximum distinct candidate evaluations, 1..8 (default 6). */
  readonly maxPasses?:number;
  /** Acceptable absolute anchor error in logical pixels (default 0.25). */
  readonly tolerance?:number;
}
export interface ViewportZoomOptions extends ViewportRangePreviewOptions {
  readonly position:number;
}
export interface ViewportPanOptions extends ViewportRangePreviewOptions {
  /** Previous and current pointer coordinates along logical X. */
  readonly sourcePosition:number;
  readonly targetPosition:number;
}
export interface ViewportZoomResult {
  readonly viewport:Bounds;
  readonly pixelError:number;
  readonly converged:boolean;
  readonly passes:number;
}
/** Pan and zoom report the same bounded prediction diagnostics. */
export type ViewportPanResult=ViewportZoomResult;
/** The pinch midpoint may move while the transformed viewport is scaled. */
export type ViewportPinchOptions=ViewportPanOptions;
export type ViewportPinchResult=ViewportZoomResult;
function zoomRange(range:Bounds):Bounds {
  if(!Array.isArray(range)||range.length!==2)throw new TypeError('Expected zoom pixel range pair');
  const [a,b]=range;
  if(!Number.isFinite(a)||!Number.isFinite(b)||!(a<b)||!Number.isFinite(b-a))throw new RangeError('Zoom pixel range must be finite and ascending');
  return [a,b];
}
function rangeFraction(position:number,range:Bounds):number {
  return Math.max(0,Math.min(1,(position-range[0])/(range[1]-range[0])));
}
function sameBounds(a:Bounds,b:Bounds):boolean{return a[0]===b[0]&&a[1]===b[1];}
/** Solve a wheel-like zoom against candidate-dependent layout. Every
 * candidate derives from the original axis and factor, never from an
 * already zoomed candidate. No rendering, mutation or unbounded retry. */
export function solveViewportZoom(axis:AxisView,factor:number,options:ViewportZoomOptions):ViewportZoomResult|undefined {
  const {position,nextRange,previewRange,maxPasses=6,tolerance=.25}=options;
  if(!Number.isFinite(position)||!Number.isFinite(factor)||factor<=0||!Number.isInteger(maxPasses)||maxPasses<1||maxPasses>8||!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid layout zoom options');
  if(typeof previewRange!=='function')throw new TypeError('Invalid zoom range preview');
  const originalRange=zoomRange(axis.range);
  const predicted=zoomRange(nextRange);
  const sourceAnchor=rangeFraction(position,originalRange);
  const sourcePixel=Math.max(originalRange[0],Math.min(originalRange[1],position));
  if(axis.kind==='log'){
    // A cursor between adjacent data values is a valid virtual logarithmic
    // coordinate, even when inversion rounds it to an endpoint.
    return solveRangeCandidates(axis,predicted,previewRange,maxPasses,tolerance,
      range=>zoomViewportAt(axis,factor,sourceAnchor,rangeFraction(position,range)),
      (viewport,range)=>logAnchorError(axis,viewport,range,sourcePixel,position),Math.abs(sourcePixel-position));
  }
  // Time uses a continuous millisecond coordinate for error measurement,
  // while proposed viewport endpoints still obey TimeScale's integer rule.
  const scoringKind=axis.kind==='time'?'linear':axis.kind;
  const anchorValue=numericScale(scoringKind,axis.domain,originalRange).invert(sourcePixel);
  return solveRangeCandidates(axis,predicted,previewRange,maxPasses,tolerance,
    range=>zoomViewportAt(axis,factor,sourceAnchor,rangeFraction(position,range)),
    (viewport,range)=>{
      const scale=numericScale(scoringKind,viewport,range);
      try{
        const projected=projectionScale(scale,{kind:scoringKind,fullDomain:axis.fullDomain,domain:viewport,range}).map(anchorValue);
        return Math.abs(projected-position);
      }catch(error){
        if(!(error instanceof UnrepresentableProjectionError))throw error;
        return Infinity;
      }
    },Math.abs(sourcePixel-position));
}
function solveRangeCandidates(axis:AxisView,predicted:Bounds,previewRange:ViewportRangePreviewOptions['previewRange'],maxPasses:number,tolerance:number,
  propose:(range:Bounds)=>Bounds,score:(viewport:Bounds,range:Bounds)=>number,unchangedError:number):ViewportZoomResult|undefined {
  const seen:Bounds[]=[];
  let best:Bounds|undefined,bestError=Infinity;
  for(let pass=0;pass<maxPasses;pass++){
    const viewport=propose(predicted);
    if(sameBounds(viewport,axis.domain)){
      if(best===undefined)return Object.freeze({viewport,pixelError:unchangedError,converged:unchangedError<=tolerance,passes:0});
      break;
    }
    if(seen.some(domain=>sameBounds(domain,viewport)))break;
    const observed=previewRange(viewport);
    if(observed===undefined)return undefined;
    const range=zoomRange(observed);
    seen.push(viewport);
    const error=score(viewport,range);
    if(best===undefined||error<bestError){best=viewport;bestError=error;}
    if(bestError<=tolerance)break;
    predicted=range;
  }
  return Object.freeze({viewport:best!,pixelError:bestError,converged:bestError<=tolerance,passes:seen.length});
}
function panFraction(position:number,range:Bounds):number {
  const fraction=outsideFraction(position,range[0],range[1]);
  if(!Number.isFinite(fraction))throw new RangeError('Unrepresentable pan anchor');
  return fraction;
}
function linearSpanRatio(a:number,b:number,c:number,d:number):number {
  const original=b-a,candidate=d-c;
  return Number.isFinite(original)&&Number.isFinite(candidate)?original/candidate:(b/2-a/2)/(d/2-c/2);
}
/** Evaluate the virtual log anchor relative to the nearer source
 * endpoint and the candidate endpoint nearer the target pixel. The
 * residual is formed before rounding to a physical coordinate, so even
 * a large origin or exterior cursor cannot hide a representable error.
 * Logarithms themselves remain approximate binary64 operands. */
function logAnchorError(axis:AxisView,viewport:Bounds,range:Bounds,sourcePosition:number,target:number):number {
  const old=axis.range;
  const sourceUpper=sourcePosition>old[0]+(old[1]-old[0])/2;
  const targetUpper=target>range[0]+(range[1]-range[0])/2;
  const sourceRange:Bounds=sourceUpper?[old[1],old[0]]:old;
  const candidateRange:Bounds=targetUpper?[range[1],range[0]]:range;
  const sourceOrigin=axis.domain[sourceUpper?1:0],candidateOrigin=viewport[targetUpper?1:0];
  return exactLogAnchorResidual(logDelta(candidateOrigin,sourceOrigin),
    logDelta(sourceOrigin,axis.domain[sourceUpper?0:1]),logDelta(candidateOrigin,viewport[targetUpper?0:1]),
    sourcePosition,sourceRange,candidateRange,target);
}
/** Predict a virtual anchor without converting it to a rounded datum. */
function panAnchorError(axis:AxisView,viewport:Bounds,range:Bounds,sourceFraction:number,sourcePosition:number,target:number):number {
  if(axis.kind==='log')return logAnchorError(axis,viewport,range,sourcePosition,target);
  const [a,b]=axis.domain,[c,d]=viewport;
  const origin=outsideFraction(a,c,d);
  const ratio=linearSpanRatio(a,b,c,d);
  const fraction=origin+sourceFraction*ratio;
  if(!Number.isFinite(fraction))return Infinity;
  const projected=range[0]+(range[1]-range[0])*fraction;
  const finite=Number.isFinite(projected)?projected:exactAffine(fraction,0,1,range[0],range[1]);
  return Number.isFinite(finite)?Math.abs(finite-target):Infinity;
}
/** Pan by preserving the original transformed window span and carrying
 * a virtual cursor anchor from sourcePosition to targetPosition. */
export function solveViewportPan(axis:AxisView,options:ViewportPanOptions):ViewportPanResult|undefined {
  const {sourcePosition,targetPosition,nextRange,previewRange,maxPasses=6,tolerance=.25}=options;
  if(!Number.isFinite(sourcePosition)||!Number.isFinite(targetPosition)||!Number.isInteger(maxPasses)||maxPasses<1||maxPasses>8||!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid layout pan options');
  if(typeof previewRange!=='function')throw new TypeError('Invalid pan range preview');
  const original=zoomRange(axis.range),predicted=zoomRange(nextRange);
  // Validate even a no-op; equal pointer positions must not change the
  // window merely because the caller predicts another physical range.
  const sourceFraction=panFraction(sourcePosition,original);
  const unchangedError=Math.abs(sourcePosition-targetPosition);
  return solveRangeCandidates(axis,predicted,previewRange,maxPasses,tolerance,range=>{
    if(sourcePosition===targetPosition)return panViewport(axis,0);
    // Keep the established displacement expression on a fixed range.
    const delta=sourceFraction-panFraction(targetPosition,range);
    const difference=sourcePosition-targetPosition;
    const shift=sameBounds(range,original)&&Number.isFinite(difference)?difference/(original[1]-original[0]):delta;
    return panViewport(axis,shift);
  },(viewport,range)=>panAnchorError(axis,viewport,range,sourceFraction,sourcePosition,targetPosition),unchangedError);
}


/** Scale the original transformed window and carry the virtual midpoint
 * to a new physical position, using the same bounded range prediction
 * as wheel/pan. Factor describes domain magnification, not a guarantee
 * of physical pixel magnification when the plot size changes. */
export function solveViewportPinch(axis:AxisView,factor:number,options:ViewportPinchOptions):ViewportPinchResult|undefined {
  const {sourcePosition,targetPosition,nextRange,previewRange,maxPasses=6,tolerance=.25}=options;
  if(!Number.isFinite(factor)||factor<=0||!Number.isFinite(sourcePosition)||!Number.isFinite(targetPosition)||!Number.isInteger(maxPasses)||maxPasses<1||maxPasses>8||!Number.isFinite(tolerance)||tolerance<0)throw new RangeError('Invalid layout pinch options');
  if(typeof previewRange!=='function')throw new TypeError('Invalid pinch range preview');
  if(factor===1)return solveViewportPan(axis,options);
  const original=zoomRange(axis.range),predicted=zoomRange(nextRange);
  const sourceFraction=panFraction(sourcePosition,original);
  const {full,a,b}=normalizedView(axis),span=(b-a)/factor;
  return solveRangeCandidates(axis,predicted,previewRange,maxPasses,tolerance,range=>{
    if(span>=1&&b-a>NARROW_NORMALIZED_SPAN)return full.domain;
    const targetFraction=panFraction(targetPosition,range);
    return transformedWindow(axis,full,a,b,factor,sourceFraction,targetFraction);
  },(viewport,range)=>panAnchorError(axis,viewport,range,sourceFraction,sourcePosition,targetPosition),Math.abs(sourcePosition-targetPosition));
}

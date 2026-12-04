import {LinearScale,LogScale,TimeScale} from './scales.js';
import type {Bounds,NumericScale} from './scales.js';
import type {SeriesScale} from './series.js';
import {exactAffine} from './affine-fallback.js';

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
function logDelta(a:number,b:number):number {
  if(b<a)return -logDelta(b,a);
  const relative=(b-a)/a;
  return Number.isFinite(relative)?Math.log1p(relative):Math.log(b)-Math.log(a);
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
    const t=log?logDelta(a,value)/span:outsideFraction(value,a,b);
    const p=c+(d-c)*t;
    if(Number.isFinite(p))return p;
    // A quotient or product can overflow even though the final physical
    // coordinate is finite (tiny output range or cancellation at c).
    // Only the exceptional path uses exact binary64 rational arithmetic.
    const recovered=log?(Number.isFinite(t)?exactAffine(t,0,1,c,d):NaN):exactAffine(value,a,b,c,d);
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
/** Factor > 1 zooms in; anchor is a fraction of the current transformed window. */
export function zoomViewport(axis:AxisView,factor:number,anchor=.5):Bounds {
  return zoomViewportAt(axis,factor,anchor,anchor);
}
/** Internal: different source/target anchors compensate for padding changes. */
export function zoomViewportAt(axis:AxisView,factor:number,anchor:number,targetAnchor:number):Bounds {
  if(!Number.isFinite(factor)||factor<=0||!Number.isFinite(anchor)||anchor<0||anchor>1||!Number.isFinite(targetAnchor)||targetAnchor<0||targetAnchor>1)throw new RangeError('Invalid zoom factor or anchor');
  const {full,a,b}=normalizedView(axis);
  if(factor===1||!(b>a))return Object.freeze([axis.domain[0],axis.domain[1]] as const);
  const span=(b-a)/factor;
  return interval(axis,full,a+(b-a)*anchor-span*targetAnchor,span);
}
/** Delta is measured in current transformed viewport widths. */
export function panViewport(axis:AxisView,delta:number):Bounds {
  if(!Number.isFinite(delta))throw new RangeError('Invalid pan delta');
  const {full,a,b}=normalizedView(axis);
  if(delta===0||!(b>a))return Object.freeze([axis.domain[0],axis.domain[1]] as const);
  return interval(axis,full,a+delta*(b-a),b-a);
}

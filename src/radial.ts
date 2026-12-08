import { layout } from './scene.js';
import type { Insets, Scene, SceneBase } from './scene.js';
import type { Mark } from './series.js';
import { validateMark } from './series.js';
import type { Theme } from './theme.js';
import { nonempty, resolveTheme } from './theme.js';
import { radialHit } from './hit.js';
import type { HitTarget } from './hit.js';
import {resolveHiddenIds} from './visibility.js';
import {createExactRadialPrefix,createExactRadialTail,exactFittingRadius,sumResidual} from './affine-fallback.js';

import {TAU} from './radial-angle.js';
export interface RadialDatum {readonly id:string;readonly value:number;readonly label?:string;readonly color?:string}
interface RadialOptions {readonly hiddenIds?:readonly string[];readonly hitTesting?:boolean;readonly width:number;readonly height:number;readonly insets?:Partial<Insets>;readonly theme?:Partial<Theme>;readonly startAngle?:number;readonly data:readonly RadialDatum[]}
export type RadialChartSpec=RadialOptions & ({readonly kind:'pie';readonly innerRadiusRatio?:never}|{readonly kind:'donut';readonly innerRadiusRatio?:number});
export interface RadialSlice {readonly id:string;readonly label:string;readonly color:string;readonly value:number;readonly startAngle:number;readonly sweep:number;readonly visible:boolean}
export interface RadialScene extends SceneBase {readonly coordinateSystem:'radial';readonly slices:readonly RadialSlice[]}
export type RenderScene=Scene|RadialScene;

// Kahan summation of nonnegative normalized weights avoids overflow and limits
// cumulative error. The scale of the largest term is always one.
function accumulator(){
  let sum=0,error=0;
  return {add(value:number):number{const adjusted=value-error,next=sum+adjusted;error=(next-sum)-adjusted;sum=next;return sum;}};
}
/** Exact predecessor of a positive finite sweep. Arithmetic ULP estimates
 * can themselves round to half a quantum near the subnormal transition.
 * This rare fallback needs no approximation or exponent-dependent math. */
function previousSweep(sweep:number):number {
  const bits=new DataView(new ArrayBuffer(8));
  bits.setFloat64(0,sweep);
  bits.setBigUint64(0,bits.getBigUint64(0)-1n);
  return bits.getFloat64(0);
}
/** Encode an absolute boundary using the existing start+sweep buffer.
 * If the desired boundary is unreachable by adding a binary64 sweep,
 * choose the lower neighbor and carry its actual sum to the next slice.
 * Never use the full-ring sentinel after an earlier drawable sector. */
function encodeSweep(start:number,target:number,origin:number,final:boolean):number {
  if(!(target>start))return 0;
  if(start===origin&&final)return TAU;
  let sweep=Math.min(TAU,target-start);
  if((sweep===TAU&&start!==origin)||start+sweep>target)sweep=previousSweep(sweep);
  return start+sweep>start?sweep:0;
}
/** Ordinary rounded comparisons decide strict inequalities. Only
 * equality can conceal an exact extent beyond a represented edge. */
function fitsRadialAxis(origin:number,span:number,center:number,radius:number):boolean {
  const left=center-radius,right=center+radius,end=origin+span;
  if(!Number.isFinite(right)||left<origin||right>end)return false;
  if(left===origin&&sumResidual(center,-radius,left)<0)return false;
  if(right===end&&sumResidual(center,radius,right)>Math.min(0,sumResidual(origin,span,end)))return false;
  return true;
}
export function buildRadialScene(spec:RadialChartSpec):RadialScene {
  if(spec.hitTesting!==undefined&&typeof spec.hitTesting!=='boolean')throw new TypeError('Invalid hitTesting option');
  if(spec.kind!=='pie'&&spec.kind!=='donut')throw new TypeError('Unknown radial kind');
  if(spec.kind==='pie'&&spec.innerRadiusRatio!==undefined)throw new TypeError('Pie does not accept an inner radius');
  const ratio=spec.kind==='donut'?(spec.innerRadiusRatio??.6):0;
  if(!Number.isFinite(ratio)||ratio<0||ratio>=1||(spec.kind==='donut'&&ratio===0))throw new RangeError('Invalid inner radius ratio');
  const angle=spec.startAngle??-Math.PI/2;
  if(!Number.isFinite(angle))throw new RangeError('Start angle must be finite');
  const raw=angle%TAU,normalized=raw<0?raw+TAU:raw;
  const startAngle=normalized===TAU||normalized===0?0:normalized;
  const plot=layout(spec,true),theme=resolveTheme(spec.theme);
  const cx=plot.x+plot.width/2,cy=plot.y+plot.height/2,nominal=Math.min(plot.width,plot.height)/2;
  if(!Number.isFinite(cx)||!Number.isFinite(cy)||!(nominal>0))throw new RangeError('Unrepresentable radial layout');
  const outer=fitsRadialAxis(plot.x,plot.width,cx,nominal)&&fitsRadialAxis(plot.y,plot.height,cy,nominal)
    ?nominal:exactFittingRadius(plot.x,plot.y,plot.width,plot.height,cx,cy,nominal);
  const inner=outer*ratio;
  if(!(outer>0)||!(inner<outer)||(ratio>0&&inner===0)||!(cx-outer<cx&&cx+outer>cx&&cy-outer<cy&&cy+outer>cy)||!Number.isFinite(cx+outer)||!Number.isFinite(cy+outer))throw new RangeError('Unrepresentable radial layout');
  if(!Array.isArray(spec.data))throw new TypeError('Expected radial data array');
  const hidden=resolveHiddenIds(spec.hiddenIds,spec.data);
  const ids=new Set<string>(),data: {id:string;label:string;color:string;value:number;visible:boolean}[]=[];
  let max=0,lastPositive=-1;
  for(const [index,d] of spec.data.entries()){
    const id=nonempty(d.id),label=d.label??id,color=nonempty(d.color??theme.palette[index%theme.palette.length]!);
    if(ids.has(id))throw new TypeError('Duplicate radial datum ID: '+id);
    ids.add(id);
    if(typeof label!=='string')throw new TypeError('Radial label must be a string');
    if(!Number.isFinite(d.value)||d.value<0)throw new RangeError('Radial value must be finite and nonnegative');
    const visible=!hidden.has(id);
    if(visible&&d.value>0){max=Math.max(max,d.value);lastPositive=index;}
    data.push({id,label,color,value:d.value===0?0:d.value,visible});
  }
  const totalSum=accumulator();let total=0;
  if(max>0)for(const d of data)if(d.visible&&d.value>0)total=totalSum.add(d.value/max);
  const running=accumulator(),slices:RadialSlice[]=[],marks:Mark[]=[],hitTargets=spec.hitTesting?[] as HitTarget[]:undefined;
  // Treat very small leading fractions symmetrically with the exact
  // closing tail. Ordinary leading weights skip the extra raw-total pass.
  // The normalized threshold only selects the exceptional path; its
  // denominator and absolute boundaries use the original raw weights.
  const tinyPrefixLimit=total*2**-40;
  let leading=true,prefix:ReturnType<typeof createExactRadialPrefix>|undefined;
  const closingAngle=startAngle+TAU,tailLimit=TAU*(1-2**-40);
  let tail:ReturnType<typeof createExactRadialTail>|undefined;
  let previous=0,boundary=startAngle,planned=startAngle;
  for(const [index,d] of data.entries()){
    let end=previous,target=planned,advance=false,final=false;
    if(d.visible&&d.value>0){
      if(tail===undefined){
        const weight=d.value/max;
        let offset:number,exactTarget:number|undefined;
        if(leading&&(prefix!==undefined||weight<tinyPrefixLimit)){
          prefix??=createExactRadialPrefix(data,max,startAngle,TAU);
          const [normalized,angle,absolute]=prefix(d.value);
          if(normalized<tinyPrefixLimit){offset=angle;exactTarget=absolute;}
          else{
            // Seed the ordinary accumulator with the complete recovered
            // prefix exactly once, rather than replaying rounded weights.
            offset=(running.add(normalized)/total)*TAU;
            prefix=undefined;leading=false;
          }
        }else{
          leading=false;
          offset=(running.add(weight)/total)*TAU;
        }
        end=index===lastPositive?TAU:Math.max(previous,Math.min(TAU,offset));
        target=Math.max(planned,startAngle+end);advance=end>previous;final=end===TAU;
        if(exactTarget!==undefined&&index!==lastPositive){
          target=Math.max(planned,Math.min(closingAngle,exactTarget));
          advance=target>planned;final=target===closingAngle;
        }
        // A rounded compensated denominator may swallow a small final
        // weight. Enter a permanent exact tail before the last positive
        // row; ordinary completed turns never need this extra pass.
        if(index!==lastPositive&&end>=tailLimit)tail=createExactRadialTail(data,index,startAngle,TAU);
      }
      if(tail!==undefined){
        target=index===lastPositive?closingAngle:tail(d.value);
        // Keep the already planned boundary monotone at handoff.
        // Equal rounded targets must not consume an encoding gap.
        target=Math.max(planned,Math.min(closingAngle,target));
        advance=target>planned;final=target===closingAngle;
      }
    }
    // Carry the actual encoded endpoint; a zero planned interval must
    // not borrow an unreachable quantum from the preceding interval.
    const start=boundary;
    const sweep=advance?encodeSweep(start,target,startAngle,final):0;
    boundary=start+sweep;
    slices.push(Object.freeze({...d,startAngle:start,sweep}));
    if(sweep>0){const mark:Extract<Mark,{type:'sector'}>=Object.freeze({type:'sector',coordinates:new Float64Array([cx,cy,inner,outer,start,sweep]),color:d.color});validateMark(mark);marks.push(mark);if(hitTargets)hitTargets.push(radialHit(mark,{id:d.id,label:d.label,color:d.color,value:d.value},index));}
    previous=end;planned=target;
  }
  const legend=Object.freeze(slices.map(s=>Object.freeze({id:s.id,label:s.label,kind:spec.kind,color:s.color,visible:s.visible})));
  return Object.freeze({coordinateSystem:'radial',legend,width:spec.width,height:spec.height,plot,theme,slices:Object.freeze(slices),marks:Object.freeze(marks),...(hitTargets?{hitTargets:Object.freeze(hitTargets)}:{})});
}

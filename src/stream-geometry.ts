import {ColumnarData,columnarSummary} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import type {GeometryEntry} from './geometry-cache.js';
import type {Scene} from './scene.js';
import {writeStep} from './series.js';
import type {Dots,Polyline,SeriesContext,StepMode} from './series.js';
type LineMark=Polyline|Dots;
/** Internal: reuse retained native line runs; no mutation of the committed frame.
 * Undefined means the caller must perform a complete build. */
export function tryExtendLine(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean):readonly LineMark[]|undefined {
  return extendRuns(data,key,old,previous,context,horizontal);
}
/** Step edges only depend on two adjacent projected observations. A retained
 * run suffix starts at an original vertex, never at an artificial corner. */
export function tryExtendStepLine(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,mode:StepMode):readonly LineMark[]|undefined {
  if(mode!=='before'&&mode!=='after'&&mode!=='middle')throw new TypeError('Unknown step mode');
  return extendRuns(data,key,old,previous,context,horizontal,mode);
}
function extendRuns(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,mode?:StepMode):readonly LineMark[]|undefined {
  const stride=mode===undefined?2:mode==='middle'?6:4;
  const coordinateLength=(length:number)=>2+(length-1)*stride;
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key))return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap)return undefined;
  const oldRuns=columnarSummary(source).runs,runs=columnarSummary(data).runs;
  if(!oldRuns||!runs||old.markEnd-old.markStart!==oldRuns.length)return undefined;
  const {offset,count}=overlap,marks:LineMark[]=[];
  let oldRunIndex=0;
  for(const run of runs){
    const {start,end}=run,length=end-start,retained=Math.max(0,Math.min(end,count)-start);
    let prior:LineMark|undefined,from=0;
    if(retained>0){
      // Both summaries describe the same immutable rows in the overlapping
      // interval. Advancing monotonically is linear in the number of runs.
      const originalStart=start+offset;
      while(oldRunIndex<oldRuns.length&&oldRuns[oldRunIndex]!.end<=originalStart){
        oldRunIndex++;
      }
      const original=oldRuns[oldRunIndex],mark=previous.marks[old.markStart+oldRunIndex];
      if(!original||original.start>originalStart||original.end<originalStart+retained||
        (mark?.type!=='polyline'&&mark?.type!=='dots')||mark.coordinates.length!==coordinateLength(original.end-original.start)||
        ((original.end-original.start===1)!==(mark.type==='dots')))return undefined;
      prior=mark;from=originalStart-original.start;
    }
    let mark:LineMark;
    if(prior&&from===0&&retained===length&&prior.coordinates.length===coordinateLength(length)){
      mark=prior;
    }else{
      const coordinates=new Float64Array(coordinateLength(length));
      if(prior)coordinates.set(prior.coordinates.subarray(from*stride,from*stride+coordinateLength(retained)));
      if(mode===undefined){
        for(let j=retained;j<length;j++){
          const i=start+j,x=context.x.map(data.xAt(i)!),y=context.y.map(data.yAt(i)!);
          if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
          coordinates[j*2]=horizontal?y:x;coordinates[j*2+1]=horizontal?x:y;
        }
      }else{
        let first=retained;
        if(first===0){
          const x=context.x.map(data.xAt(start)!),y=context.y.map(data.yAt(start)!);
          if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
          coordinates[0]=horizontal?y:x;coordinates[1]=horizontal?x:y;
          first=1;
        }
        // Recover the logical endpoint from the physical retained vertex.
        let out=coordinateLength(first),x0=coordinates[out-(horizontal?1:2)]!,y0=coordinates[out-(horizontal?2:1)]!;
        const tailStart=out;
        for(let j=first;j<length;j++){
          const i=start+j,x=context.x.map(data.xAt(i)!),y=context.y.map(data.yAt(i)!);
          if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
          out=writeStep(coordinates,out,mode,x0,y0,x,y);
          x0=x;y0=y;
        }
        // Midpoint arithmetic itself can overflow even with finite endpoints.
        // Validate only new coordinates, and transpose only the new logical tail.
        for(let i=tailStart;i<out;i+=2){
          const x=coordinates[i]!,y=coordinates[i+1]!;
          if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
          if(horizontal){coordinates[i]=y;coordinates[i+1]=x;}
        }
      }
      mark=Object.freeze(length===1?{type:'dots',coordinates,color:context.style.fill,radius:context.style.radius}:{type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth});
    }
    marks.push(mark);
  }
  return marks;
}

/** Count visible row ordinals, not logical rows; gaps never occupy a vertex. */
function runCounts(runs:readonly {readonly start:number;readonly end:number}[],cutoff:number):{total:number;before:number} {
  let total=0,before=0;
  for(const {start,end} of runs){
    total+=end-start;before+=Math.max(0,Math.min(end,cutoff)-start);
  }
  return {total,before};
}
/** Native scatter has one dense dot buffer in original nonmissing-row order.
 * Copy the surviving suffix and project only the newly appended nonmissing rows.
 * The old mark can be reused if only missing rows entered/left the window. */
export function tryExtendScatter(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean):readonly Dots[]|undefined {
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key))return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap)return undefined;
  const oldRuns=columnarSummary(source).runs,runs=columnarSummary(data).runs;
  if(oldRuns===undefined||runs===undefined)return undefined;
  const prior=runCounts(oldRuns,overlap.offset),current=runCounts(runs,overlap.count);
  if(old.markEnd-old.markStart!==(prior.total===0?0:1))return undefined;
  if(prior.total-prior.before!==current.before)return undefined;
  if(current.total===0)return [];
  if(current.before===0)return undefined;
  const mark=previous.marks[old.markStart];
  if(mark?.type!=='dots'||mark.coordinates.length!==prior.total*2)return undefined;
  if(prior.before===0&&current.before===current.total&&prior.total===current.total)return [mark];
  const coordinates=new Float64Array(current.total*2);
  coordinates.set(mark.coordinates.subarray(prior.before*2));
  let out=current.before*2;
  for(const {start,end} of runs){
    for(let i=Math.max(start,overlap.count);i<end;i++){
      const x=context.x.map(data.xAt(i)!),y=context.y.map(data.yAt(i)!);
      if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
      coordinates[out++]=horizontal?y:x;coordinates[out++]=horizontal?x:y;
    }
  }
  return [Object.freeze({type:'dots',coordinates,color:context.style.fill,radius:context.style.radius})];
}

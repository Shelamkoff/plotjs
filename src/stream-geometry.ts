import {ColumnarData,columnarSummary} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import type {GeometryEntry} from './geometry-cache.js';
import type {Scene} from './scene.js';
import type {Dots,Polyline,SeriesContext} from './series.js';
import type {HitGeometry,HitTarget} from './hit.js';

type LineMark=Polyline|Dots;
interface ExtendedLine {readonly marks:readonly LineMark[];readonly hits:readonly HitTarget[]}
function geometry(mark:LineMark,index:number):HitGeometry {
  const x=mark.coordinates[index*2]!,y=mark.coordinates[index*2+1]!;
  return Object.freeze(mark.type==='dots'?{kind:'circle',x,y,radius:mark.radius}:{kind:'point',x,y});
}
function retainedHit(target:HitTarget,index:number,mark:LineMark,vertex:number):HitTarget {
  // Every retained target belongs to the same native line series. Only its
  // window-relative index or singleton geometry may have changed.
  const source=target.source;
  if(source.kind!=='cartesian')throw new Error('Invalid committed line hit');
  const sameIndex=source.pointIndex===index,sameShape=target.geometry.kind===(mark.type==='dots'?'circle':'point');
  if(sameIndex&&sameShape)return target;
  return Object.freeze({source:sameIndex?source:Object.freeze({kind:'cartesian',seriesId:source.seriesId,pointIndex:index,point:source.point}),geometry:sameShape?target.geometry:geometry(mark,vertex)});
}

/** Internal: reuse retained native line runs; no mutation of the committed frame.
 * Undefined means the caller must perform a complete build. */
export function tryExtendLine(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,seriesId:string):ExtendedLine|undefined {
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key))return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap)return undefined;
  const oldRuns=columnarSummary(source).runs,runs=columnarSummary(data).runs;
  if(!oldRuns||!runs||old.markEnd-old.markStart!==oldRuns.length)return undefined;
  const previousHits=previous.hitTargets;
  if(context.hitTesting&&!previousHits)return undefined;
  const {offset,count}=overlap,marks:LineMark[]=[],hits:HitTarget[]=[];
  let oldRunIndex=0,oldHitStart=old.hitStart;
  for(const run of runs){
    const {start,end}=run,length=end-start,retained=Math.max(0,Math.min(end,count)-start);
    let prior:LineMark|undefined,from=0;
    if(retained>0){
      // Both summaries describe the same immutable rows in the overlapping
      // interval. Advancing monotonically is linear in the number of runs.
      const originalStart=start+offset;
      while(oldRunIndex<oldRuns.length&&oldRuns[oldRunIndex]!.end<=originalStart){
        const skipped=oldRuns[oldRunIndex++]!;oldHitStart+=skipped.end-skipped.start;
      }
      const original=oldRuns[oldRunIndex],mark=previous.marks[old.markStart+oldRunIndex];
      if(!original||original.start>originalStart||original.end<originalStart+retained||
        (mark?.type!=='polyline'&&mark?.type!=='dots')||mark.coordinates.length!==(original.end-original.start)*2)return undefined;
      prior=mark;from=originalStart-original.start;
    }
    let mark:LineMark;
    if(prior&&from===0&&retained===length&&prior.coordinates.length===length*2){
      mark=prior;
    }else{
      const coordinates=new Float64Array(length*2);
      if(prior)coordinates.set(prior.coordinates.subarray(from*2,(from+retained)*2));
      for(let j=retained;j<length;j++){
        const i=start+j,x=context.x.map(data.xAt(i)!),y=context.y.map(data.yAt(i)!);
        if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
        coordinates[j*2]=horizontal?y:x;coordinates[j*2+1]=horizontal?x:y;
      }
      mark=Object.freeze(length===1?{type:'dots',coordinates,color:context.style.fill,radius:context.style.radius}:{type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth});
    }
    marks.push(mark);
    if(context.hitTesting){
      for(let j=0;j<retained;j++)hits.push(retainedHit(previousHits![oldHitStart+from+j]!,start+j,mark,j));
      for(let j=retained;j<length;j++){
        const pointIndex=start+j,point=Object.freeze(data.at(pointIndex)!);
        hits.push(Object.freeze({source:Object.freeze({kind:'cartesian',seriesId,pointIndex,point}),geometry:geometry(mark,j)}));
      }
    }
  }
  return {marks,hits};
}

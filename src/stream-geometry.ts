import {ColumnarData,columnarSummary} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import type {GeometryEntry} from './geometry-cache.js';
import type {Scene} from './scene.js';
import type {Dots,Polyline,SeriesContext} from './series.js';
type LineMark=Polyline|Dots;
/** Internal: reuse retained native line runs; no mutation of the committed frame.
 * Undefined means the caller must perform a complete build. */
export function tryExtendLine(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean):readonly LineMark[]|undefined {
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
  }
  return marks;
}

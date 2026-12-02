import {ColumnarData,columnarSummary} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import type {GeometryEntry} from './geometry-cache.js';
import type {Scene} from './scene.js';
import type {Polyline,SeriesContext} from './series.js';

/** Internal: reuse only a proven suffix of a committed uninterrupted native line. */
export function tryExtendLine(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean):Polyline|undefined {
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key)||old.markEnd-old.markStart!==1||data.length<2)return undefined;
  const mark=previous.marks[old.markStart];
  if(mark?.type!=='polyline'||mark.coordinates.length!==source.length*2)return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap)return undefined;
  const runs=columnarSummary(data).runs;
  if(runs?.length!==1||runs[0]!.start!==0||runs[0]!.end!==data.length)return undefined;
  const {offset,count}=overlap;
  const coordinates=new Float64Array(data.length*2);
  coordinates.set(mark.coordinates.subarray(offset*2,(offset+count)*2));
  for(let i=count;i<data.length;i++){
    const x=context.x.map(data.xAt(i)!),y=context.y.map(data.yAt(i)!);
    // Previously committed coordinates are already finite; only the new tail needs checking.
    if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
    coordinates[i*2]=horizontal?y:x;coordinates[i*2+1]=horizontal?x:y;
  }
  return Object.freeze({type:'polyline',coordinates,color:mark.color,lineWidth:mark.lineWidth});
}

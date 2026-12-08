import {ColumnarData,columnarSummary,countColumnarVisibleRange,visitSegmentedRows,hasSegmentedRows,visitRuns} from './data.js';
import type {DataRun} from './data.js';
import {snapshotOverlap} from './ring-buffer.js';
import {sameProjectionKey} from './geometry-cache.js';
import type {GeometryEntry} from './geometry-cache.js';
import type {Scene} from './scene.js';
import {areaPolygon,bubbleRadius,validateMark,writeBarRect,writeStep} from './series.js';
import {writeComposedRect} from './bar-layout.js';
import {recordRectTransition} from './rect-transition.js';
import {recordPathTransition} from './path-transition.js';
import type {Circles,Dots,Polyline,Polygon,Rects,SeriesContext,StepMode} from './series.js';
import {BubbleHitRange} from './hit-storage.js';
import type {HitRange} from './hit-storage.js';
import {compactRowSelection} from './row-mask.js';
import type {RowSelection} from './row-mask.js';
type LineMark=Polyline|Dots;
type RunMark=LineMark|Polygon;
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
/** Area retains both marks of an unchanged run. On a changed run, close
 * the updated contour against the same physical baseline. */
export function tryExtendArea(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,base:number):readonly RunMark[]|undefined {
  return extendRuns(data,key,old,previous,context,horizontal,undefined,base);
}
function extendRuns(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,mode?:StepMode):readonly LineMark[]|undefined;
function extendRuns(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,mode:undefined,areaBaseline:number):readonly RunMark[]|undefined;
function extendRuns(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,mode?:StepMode,areaBaseline?:number):readonly RunMark[]|undefined {
  const stride=mode===undefined?2:mode==='middle'?6:4;
  const coordinateLength=(length:number)=>2+(length-1)*stride;
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key))return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap)return undefined;
  const oldSummary=columnarSummary(source),summary=columnarSummary(data);
  const oldRuns=oldSummary.runs,runs=summary.runs;
  const area=areaBaseline!==undefined;
  if(oldRuns&&runs){
    const expectedMarkCount=area?oldRuns.reduce((n,run)=>n+(run.end-run.start===1?1:2),0):oldRuns.length;
    if(old.markEnd-old.markStart!==expectedMarkCount)return undefined;
  }
  // Match the native Area builder: map the baseline only for nonempty runs.
  const projectedBase=areaBaseline!==undefined&&summary.visibleCount>0?context.y.map(areaBaseline):0;
  const {offset,count}=overlap,marks:RunMark[]=[];
  // Both bounded and streamed run matching use the same physical
  // coordinate construction and transition certificates.
  function emit(start:number,end:number,retained:number,prior:LineMark|undefined,priorFill:Polygon|undefined,from:number):void {
    const length=end-start;
    let mark:LineMark;
    if(prior&&from===0&&retained===length&&prior.coordinates.length===coordinateLength(length)){
      if(priorFill)marks.push(priorFill);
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
        // The shared midpoint writer handles opposite-sign extremes.
        // Validate only new coordinates, and transpose only the new logical tail.
        for(let i=tailStart;i<out;i+=2){
          const x=coordinates[i]!,y=coordinates[i+1]!;
          if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
          if(horizontal){coordinates[i]=y;coordinates[i+1]=x;}
        }
      }
      if(area&&length>1){
        if(!Number.isFinite(projectedBase))throw new RangeError('Nonfinite coordinate');
        const fill:Polygon=Object.freeze({type:'polygon',coordinates:areaPolygon(coordinates,projectedBase,horizontal),color:context.style.fill});
        if(priorFill)recordPathTransition(fill,priorFill,from*stride/2,coordinateLength(retained)/2);
        marks.push(fill);
      }
      mark=Object.freeze(length===1?{type:'dots',coordinates,color:context.style.fill,radius:context.style.radius}:{type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth});
      if(prior?.type==='polyline'&&mark.type==='polyline')recordPathTransition(mark,prior,from*stride/2,coordinateLength(retained)/2);
    }
    marks.push(mark);
  }
  if(oldRuns&&runs){
    let oldRunIndex=0,oldMarkIndex=old.markStart;
    for(const run of runs){
      const {start,end}=run,retained=Math.max(0,Math.min(end,count)-start);
      if(area&&!run.ascending)throw new RangeError('Area requires nondecreasing X order within a segment');
      let prior:LineMark|undefined,priorFill:Polygon|undefined,from=0;
      if(retained>0){
        // Both summaries describe the same immutable overlapping rows.
        const originalStart=start+offset;
        while(oldRunIndex<oldRuns.length&&oldRuns[oldRunIndex]!.end<=originalStart){
          const run=oldRuns[oldRunIndex++]!;
          oldMarkIndex+=area&&run.end-run.start>1?2:1;
        }
        const original=oldRuns[oldRunIndex];
        if(!original||original.start>originalStart||original.end<originalStart+retained)return undefined;
        const filled=area&&original.end-original.start>1;
        const mark=previous.marks[oldMarkIndex+(filled?1:0)];
        if((mark?.type!=='polyline'&&mark?.type!=='dots')||mark.coordinates.length!==coordinateLength(original.end-original.start)||
          ((original.end-original.start===1)!==(mark.type==='dots')))return undefined;
        if(filled){
          const fill=previous.marks[oldMarkIndex];
          if(fill?.type!=='polygon'||fill.coordinates.length!==mark.coordinates.length+4)return undefined;
          priorFill=fill;
        }
        prior=mark;from=originalStart-original.start;
      }
      emit(start,end,retained,prior,priorFill,from);
    }
  }else{
    // Old native marks already encode run lengths. Count only the smaller
    // expired/retained interval, then consume old marks in visible ordinal
    // order while streaming current run boundaries. No new run table.
    const surviving=offset<=count?oldSummary.visibleCount-countColumnarVisibleRange(source,0,offset):countColumnarVisibleRange(data,0,count);
    if(surviving<=0||surviving>summary.visibleCount)return undefined;
    let skip=oldSummary.visibleCount-surviving,oldMarkIndex=old.markStart,matched=0,failed=false;
    function consumeOld():{mark:LineMark;fill:Polygon|undefined;length:number}|undefined {
      let mark=previous.marks[oldMarkIndex++],fill:Polygon|undefined;
      if(area&&mark?.type==='polygon'){
        fill=mark;mark=previous.marks[oldMarkIndex++];
      }
      if(oldMarkIndex>old.markEnd||(mark?.type!=='dots'&&mark?.type!=='polyline'))return undefined;
      const length=1+(mark.coordinates.length-2)/stride;
      if(!Number.isSafeInteger(length)||length<1||((length===1)!==(mark.type==='dots'))||
         (area&&(length>1)!==Boolean(fill))||(fill&&fill.coordinates.length!==mark.coordinates.length+4))return undefined;
      return {mark,fill,length};
    }
    visitRuns(data,area,(start,end)=>{
      if(failed)return;
      const retained=Math.max(0,Math.min(end,count)-start);
      if(retained===0){emit(start,end,0,undefined,undefined,0);return;}
      let original=consumeOld();
      while(original&&skip>=original.length){skip-=original.length;original=consumeOld();}
      if(!original||original.length-skip!==retained){failed=true;return;}
      emit(start,end,retained,original.mark,original.fill,skip);
      skip=0;matched+=retained;
    });
    if(failed||matched!==surviving||oldMarkIndex!==old.markEnd)return undefined;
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
/** Count only the nonmissing rows intersecting the expired prefix. */
export function countRunPrefix(runs:readonly DataRun[],cutoff:number):number {
  let count=0;
  for(let i=0;i<runs.length;i++){
    const run=runs[i]!;
    if(run.start>=cutoff)break;
    count+=Math.min(run.end,cutoff)-run.start;
  }
  return count;
}
/** Count the appended suffix backwards and retain its first run index. */
export function countRunTail(runs:readonly DataRun[],cutoff:number):{count:number;firstRun:number} {
  let count=0,firstRun=runs.length;
  while(firstRun>0){
    const run=runs[firstRun-1]!;
    if(run.end<=cutoff)break;
    firstRun--;
    count+=run.end-Math.max(run.start,cutoff);
  }
  return {count,firstRun};
}
/** Dense native marks have one primitive per nonmissing observation. */
export function tryExtendScatter(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean):readonly Dots[]|undefined {
  return extendDense(data,key,old,previous,context,horizontal,'dots');
}
/** Overlay and grouped native columns are independent once all scalar
 * projection and resolved slot dependencies match. */
export function tryExtendBar(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,base:number,groupedOffset?:number):readonly Rects[]|undefined {
  return extendDense(data,key,old,previous,context,horizontal,'rects',base,groupedOffset);
}
/** Stacked geometry is reusable only with a matching composition lineage
 * in both projection keys. The candidate's endpoints already passed the
 * entire logical stack preparation and validation. */
export function tryExtendStackedBar(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,offset:number,endpoints:Float64Array):readonly Rects[]|undefined {
  return extendDense(data,key,old,previous,context,horizontal,'rects',0,offset,endpoints);
}
function extendDense(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,kind:'dots'):readonly Dots[]|undefined;
function extendDense(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,kind:'rects',base:number,groupedOffset?:number,stackEndpoints?:Float64Array):readonly Rects[]|undefined;
function extendDense(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,kind:'dots'|'rects',base?:number,groupedOffset?:number,stackEndpoints?:Float64Array):readonly (Dots|Rects)[]|undefined {
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key))return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap)return undefined;
  const oldSummary=columnarSummary(source),summary=columnarSummary(data);
  const oldRuns=oldSummary.runs,runs=summary.runs;
  let prior:{total:number;before:number},current:{total:number;before:number},firstTailRun=0;
  // Each changed row intersects at most one run. Bound the boundary
  // traversal by churn; keep the established full count for large edits.
  const smallChurn=oldRuns!==undefined&&runs!==undefined&&
    overlap.offset+data.length-overlap.count<=(oldRuns.length+runs.length)/4;
  if(oldRuns!==undefined&&runs!==undefined&&!smallChurn){
    prior=runCounts(oldRuns,overlap.offset);current=runCounts(runs,overlap.count);
  }else{
    // Scatter, overlay and grouped bars are independent per nonmissing
    // row once the projection and slot dependencies match. Stacked bars
    // additionally require matching composition lineage and endpoint count.
    // A validated committed native mark certifies the old visible count.
    // Count only changed rows, using boundary runs on the small-churn path.
    const oldMark=previous.marks[old.markStart],stride=kind==='dots'?2:4;
    const total=old.markStart===old.markEnd?0:oldMark?.type===kind?oldMark.coordinates.length/stride:-1;
    if(!Number.isSafeInteger(total)||total<0)return undefined;
    let expired=0,added=0;
    if(smallChurn){
      expired=countRunPrefix(oldRuns,overlap.offset);
      const tail=countRunTail(runs,overlap.count);
      added=tail.count;firstTailRun=tail.firstRun;
    }else{
      // Fragmented snapshots still publish exact nonmissing totals.
      // In one FIFO epoch length never shrinks, so the appended tail
      // cannot be shorter than the expired prefix. Count the smaller
      // of the expired prefix and retained overlap; derive the rest.
      if(total!==oldSummary.visibleCount)return undefined;
      const tail=data.length-overlap.count,nextTotal=summary.visibleCount;
      let retained:number;
      if(overlap.offset<=overlap.count){
        retained=total-countColumnarVisibleRange(source,0,overlap.offset);
      }else{
        retained=countColumnarVisibleRange(data,0,overlap.count);
      }
      expired=total-retained;added=nextTotal-retained;
      if(retained<0||expired<0||added<0||expired>overlap.offset||added>tail)return undefined;
      if(runs!==undefined){
        // Locate the first intersecting run without visiting a retained
        // prefix when only the old snapshot lacks bounded run metadata.
        let lo=0,hi=runs.length;
        while(lo<hi){
          const mid=lo+Math.floor((hi-lo)/2);
          if(runs[mid]!.end<=overlap.count)lo=mid+1;else hi=mid;
        }
        firstTailRun=lo;
      }
    }
    if(expired>total||total-expired>overlap.count)return undefined;
    prior={total,before:expired};current={total:total-expired+added,before:total-expired};
  }
  if(old.markEnd-old.markStart!==(prior.total===0?0:1))return undefined;
  if(prior.total-prior.before!==current.before)return undefined;
  if(stackEndpoints!==undefined&&stackEndpoints.length!==current.total*2)return undefined;
  if(current.total===0)return [];
  if(current.before===0)return undefined;
  const mark=previous.marks[old.markStart],stride=kind==='dots'?2:4;
  if(mark?.type!==kind||mark.coordinates.length!==prior.total*stride)return undefined;
  if(prior.before===0&&current.before===current.total&&prior.total===current.total)return [mark];
  const coordinates=new Float64Array(current.total*stride);
  coordinates.set(mark.coordinates.subarray(prior.before*stride));
  let out=current.before*stride;
  if(kind==='dots'){
    const project=(rawX:number,rawY:number):void=>{
      const x=context.x.map(rawX),y=context.y.map(rawY);
      if(!Number.isFinite(x)||!Number.isFinite(y))throw new RangeError('Nonfinite coordinate');
      coordinates[out++]=horizontal?y:x;coordinates[out++]=horizontal?x:y;
    };
    if(runs!==undefined){
      for(let r=firstTailRun;r<runs.length;r++){
        const {start,end}=runs[r]!;
        for(let i=Math.max(start,overlap.count);i<end;i++)project(data.xAt(i)!,data.yAt(i)!);
      }
    }else if(!visitSegmentedRows(data,overlap.count,data.length,(_i,x,y)=>{project(x,y);})){
      for(let i=overlap.count;i<data.length;i++){
        const y=data.yAt(i);if(y!==null)project(data.xAt(i)!,y!);
      }
    }
    if(out!==coordinates.length)throw new Error('Invalid native scatter extension count');
    const result:Dots=Object.freeze({type:'dots',coordinates,color:context.style.fill,radius:context.style.radius});
    if(mark.type!=='dots')throw new Error('Invalid prior scatter mark');
    recordPathTransition(result,mark,prior.before,current.before);
    return [result];
  }
  let projectedBase=groupedOffset===undefined?context.y.map(base!):undefined;
  const width=context.style.barWidth,tail=out;
  function project(rawX:number,rawY:number):void {
    if(groupedOffset===undefined){
      const y=context.y.map(rawY);
      writeBarRect(coordinates,out,context.x.map(rawX),y,projectedBase!,width);
    }else{
      const x=context.x.map(rawX)+groupedOffset;
      if(stackEndpoints!==undefined){
        const endpoint=out/2;
        const from=context.y.map(stackEndpoints[endpoint]!),to=context.y.map(stackEndpoints[endpoint+1]!);
        writeComposedRect(coordinates,out,x,from,to,width);
      }else{
        projectedBase??=context.y.map(base!);
        writeComposedRect(coordinates,out,x,projectedBase,context.y.map(rawY),width);
      }
    }
    out+=4;
  }
  if(runs!==undefined){
    for(let r=firstTailRun;r<runs.length;r++){
      const {start,end}=runs[r]!;
      for(let i=Math.max(start,overlap.count);i<end;i++)project(data.xAt(i)!,stackEndpoints===undefined?data.yAt(i)!:0);
    }
  }else if(!visitSegmentedRows(data,overlap.count,data.length,(_i,x,y)=>{project(x,y);})){
    for(let i=overlap.count;i<data.length;i++){
      const y=data.yAt(i);if(y!==null)project(data.xAt(i)!,y!);
    }
  }
  if(out!==coordinates.length)throw new Error('Invalid native rectangle extension count');
  // Old physical rectangles are already validated. Check only the new
  // logical suffix, using the same validation as the fresh native builder.
  if(tail<out){
    validateMark({type:'rects',coordinates:coordinates.subarray(tail),color:context.style.fill});
    if(horizontal)for(let i=tail;i<out;i+=4){
      const x=coordinates[i]!,w=coordinates[i+2]!;
      coordinates[i]=coordinates[i+1]!;coordinates[i+1]=x;
      coordinates[i+2]=coordinates[i+3]!;coordinates[i+3]=w;
    }
  }
  const result:Rects=Object.freeze({type:'rects',coordinates,color:context.style.fill});
  if(mark.type!=='rects')throw new Error('Invalid prior rectangle mark');
  recordRectTransition(result,mark,prior.before,current.before);
  return [result];
}

interface ExtendedBubble {
  readonly mark:Circles;
  readonly hits?:BubbleHitRange;
}
/** Native bubble hits are ordered and contain exactly the nonzero-radius
 * observations. The effective size domain is part of the geometry key. */
export function tryExtendBubble(data:ColumnarData,key:readonly unknown[],old:GeometryEntry,previous:Scene,context:SeriesContext,horizontal:boolean,domain:number,priorHits:HitRange|undefined,seriesId:string):ExtendedBubble|undefined {
  const source=old.key[0];
  if(data!==key[0]||!(source instanceof ColumnarData)||!sameProjectionKey(key,old.key)||domain<=0)return undefined;
  const overlap=snapshotOverlap(source,data);
  if(!overlap||overlap.offset+data.length-overlap.count>=Math.max(source.length,data.length)/2)return undefined;
  const mark=previous.marks[old.markStart];
  if(old.markEnd-old.markStart!==1||mark?.type!=='circles')return undefined;
  const oldCount=mark.coordinates.length/3,rootDomain=Math.sqrt(domain),maxRadius=context.style.radius;
  function radiusAt(source:ColumnarData,index:number):number {
    if(source.yAt(index)===null)return 0;
    const size=source.sizeAt(index)!;
    return size===0?0:bubbleRadius(size,rootDomain,maxRadius);
  }
  // Use the same binary64 radius expression for selection and geometry.
  // Segmented sources expose only scalar values, never borrowed blocks.
  const segmented=hasSegmentedRows(data);
  function visitDisks(input:ColumnarData,start:number,end:number,visit:(i:number,x:number,y:number,radius:number)=>void):void {
    if(!visitSegmentedRows(input,start,end,(i,x,y,size)=>{
      if(size===0)return;
      const radius=bubbleRadius(size,rootDomain,maxRadius);
      if(radius>0)visit(i,x,y,radius);
    }))throw new Error('Expected segmented Bubble source');
  }
  let removed=0,mask:RowSelection|undefined;
  if(context.hitTesting){
    if(!(priorHits instanceof BubbleHitRange)||priorHits.length!==oldCount)return undefined;
    removed=priorHits.mask.rank(overlap.offset);
    mask=compactRowSelection(segmented?
      priorHits.mask.advanceSelected(overlap.offset,overlap.count,data.length,add=>{
        visitDisks(data,overlap.count,data.length,i=>{add(i);});
      }):priorHits.mask.advance(overlap.offset,overlap.count,data.length,i=>radiusAt(data,i)>0));
  }else{
    // No persistent hit mapping is needed when hit testing is disabled.
    if(segmented)visitDisks(source,0,overlap.offset,()=>{removed++;});
    else for(let i=0;i<overlap.offset;i++)if(radiusAt(source,i)>0)removed++;
  }
  const retained=oldCount-removed;
  if(retained<=0)return undefined;
  // Exact-size allocation, including cases where positive sizes underflow.
  let added=mask?mask.count-retained:0;
  if(!mask){
    if(segmented)visitDisks(data,overlap.count,data.length,()=>{added++;});
    else for(let i=overlap.count;i<data.length;i++)if(radiusAt(data,i)>0)added++;
  }
  const length=retained+added;
  function result(mark:Circles):ExtendedBubble {
    return {mark,...(mask?{hits:new BubbleHitRange(data,seriesId,mark,mask)}:{})};
  }
  if(removed===0&&added===0)return result(mark);
  const coordinates=new Float64Array(length*3);
  coordinates.set(mark.coordinates.subarray(removed*3));
  let out=retained*3;
  function project(rawX:number,rawY:number,radius:number):void {
    const x=context.x.map(rawX),y=context.y.map(rawY);
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(radius))throw new RangeError('Nonfinite coordinate');
    if(!Number.isFinite(x-radius)||!Number.isFinite(x+radius)||!Number.isFinite(y-radius)||!Number.isFinite(y+radius))throw new RangeError('Invalid circle extent');
    coordinates[out++]=horizontal?y:x;coordinates[out++]=horizontal?x:y;coordinates[out++]=radius;
  }
  if(segmented)visitDisks(data,overlap.count,data.length,(_i,x,y,radius)=>{project(x,y,radius);});
  else for(let i=overlap.count;i<data.length;i++){
    const radius=radiusAt(data,i);
    if(radius===0)continue;
    project(data.xAt(i)!,data.yAt(i)!,radius);
  }
  if(out!==coordinates.length)throw new Error('Invalid native bubble extension count');
  const next:Circles=Object.freeze({type:'circles',coordinates,color:context.style.fill});
  recordPathTransition(next,mark,removed,retained);
  return result(next);
}

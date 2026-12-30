import {spawnSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runTestEvidence,requirePassingEvidence,mutationOutcome} from './test-run-evidence.mjs';

// A deliberately small, reproducible set of correctness-critical mutants.
// This is not a whole-library mutation coverage percentage.
const mutants=[
  {"id":"stack-stream-ignore-expired-ordinal-base","path":"src/hit.ts","before":"base=old.base+removed;n=old.n;","after":"base=old.base;n=old.n;","tests":["stack-stream-grid.test.mjs"]},
  {"id":"viewport-zoom-ignore-requested-anchor","path":"src/viewport.ts","before":"return zoomViewportAt(axis,factor,anchor,anchor);","after":"return zoomViewportAt(axis,factor,anchor,.5);","tests":["viewport.test.mjs"]},
  {"id":"packed-contour-forward-locality-stale","path":"src/hit-storage.ts","before":"if(i>=end&&i<ends[last+1]!)return this.#last=last+1;","after":"if(i>=end&&i<ends[last+1]!)return this.#last=last;","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"exact-edge-cross-product-sign","path":"src/affine-fallback.ts","before":"const cross=subtract(multiply(du,dy),multiply(dv,dx));","after":"const cross=add(multiply(du,dy),multiply(dv,dx));","tests":["exact-geometry-fast-path.test.mjs"]},
  {"id":"segmented-run-include-gap-end","path":"src/ring-segments.ts","before":"if(start>=0){visit(start,index,ascending);start=-1;}","after":"if(start>=0){visit(start,index+1,ascending);start=-1;}","tests":["segmented-runs.test.mjs"]},
  {"id":"aligned-stack-omit-last-tail-x","path":"src/stack-alignment.ts","before":"for(let j=overlap.count;j<first.length;j++)if(first.xAt(j)!==b.xAt(j))return undefined;","after":"for(let j=overlap.count;j<first.length-1;j++)if(first.xAt(j)!==b.xAt(j))return undefined;","tests":["stack-alignment.test.mjs"]},
  {"id":"dense-equal-count-stale-mark","path":"src/stream-geometry.ts","before":"if(prior.before===0&&current.before===current.total&&prior.total===current.total)return [mark];","after":"if(prior.total===current.total)return [mark];","tests":["mutation-targets.test.mjs"]},
  {"id":"bubble-explicit-mapping-drawable-ordinal","path":"src/series.ts","before":"if(pointIndices)pointIndices[i/3]=index;","after":"if(pointIndices)pointIndices[i/3]=i/3;","tests":["mutation-targets.test.mjs"]},
  {"id":"axis-label-numeric-cap-exclusive","path":"src/axis-label-layout.ts","before":"metric=>metric.width<=maxWidth","after":"metric=>metric.width<maxWidth","tests":["axis-label-truncation.test.mjs"]},
  {"id":"datum-highlight-ignore-height-radius-limit","path":"src/datum-highlight.ts","before":"const radius=Math.min(5,p.width/4,p.height/4);","after":"const radius=Math.min(5,p.width/4);","tests":["datum-highlight.test.mjs"]},
  {"id":"source-duplicate-empty-series","path":"src/source-data.ts","before":"if(ids.has(id))throw new TypeError('Duplicate series ID: '+id);","after":"if(ids.has(id)&&series.data.length>0)throw new TypeError('Duplicate series ID: '+id);","tests":["source-data.test.mjs"]},
  {"id":"inspection-disabled-invalid-ordinal-precedence","path":"src/engine.ts","before":"if(!frame!.hitTesting)throw new Error('Hit testing is disabled');\n      if(!Number.isSafeInteger(i)||i<0)return undefined;","after":"if(!Number.isSafeInteger(i)||i<0)return undefined;\n      if(!frame!.hitTesting)throw new Error('Hit testing is disabled');","tests":["datum-inspection.test.mjs"]},
  {"id":"segmented-bubble-expiry-without-hits","path":"src/stream-geometry.ts","before":"if(segmented)visitDisks(source,0,overlap.offset,()=>{removed++;});","after":"if(segmented)visitDisks(source,0,overlap.offset,()=>{removed+=0;});","tests":["segmented-bubble-extension.test.mjs"]},
  {"id":"scale-affine-ignore-terminal-origin","path":"src/scales.ts","before":"return Math.abs(d)<Math.abs(c)*CANCELLATION_RATIO?1:0;","after":"return Math.abs(d)<Math.abs(c)*CANCELLATION_RATIO?0:0;","tests":["scale-fast-path-parity.test.mjs"]},
  {"id":"middle-step-first-corner-value","path":"src/series.ts","before":"coordinates[out++]=mid;coordinates[out++]=y0;","after":"coordinates[out++]=mid;coordinates[out++]=y;","tests":["affine-fallback.test.mjs"]},
  {"id":"log-exterior-upper-span-direction","path":"src/viewport.ts","before":"const offset=logDelta(lower?a:b,value),signedSpan=lower?span:-span;","after":"const offset=logDelta(lower?a:b,value),signedSpan=span;","tests":["log-extrapolation.test.mjs"]},
  {"id":"bubble-summary-reuse-expired-block-prefix","path":"src/bubble-size.ts","before":"if(oldStart===original&&oldEnd===end+overlap.offset)summary=old!.blocks[block];","after":"if(oldStart<=original&&oldEnd===end+overlap.offset)summary=old!.blocks[block];","tests":["bubble-size-stream.test.mjs"]},
  {"id":"composed-summary-skip-reversal-uniqueness","path":"src/composed-summary.ts","before":"if(order==='unordered')order=fullOrder(data);","after":"if(order==='unordered')order='unordered';","tests":["composed-summary.test.mjs"]},
  {"id":"scalar-bubble-compact-source-ordinal","path":"src/series.ts","before":"select?.(index);","after":"select?.(i/3);","tests":["mutation-targets.test.mjs"]},
  {"id":"segmented-visible-range-drop-last","path":"src/ring-segments.ts","before":"for(let i=from,limit=from+n;i<limit;i++)if(!Number.isNaN(y[i]!))count++;","after":"for(let i=from,limit=from+n;i<limit-1;i++)if(!Number.isNaN(y[i]!))count++;","tests":["mutation-targets.test.mjs"]},
  {"id":"stream-line-singleton-radius","path":"src/stream-geometry.ts","before":"mark=Object.freeze(length===1?{type:'dots',coordinates,color:context.style.fill,radius:context.style.radius}:{type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth});","after":"mark=Object.freeze(length===1?{type:'dots',coordinates,color:context.style.fill,radius:context.style.lineWidth}:{type:'polyline',coordinates,color:context.style.stroke,lineWidth:context.style.lineWidth});","tests":["stream-geometry.test.mjs"]},
  {"id":"grouped-columns-ignore-singleton-extent","path":"src/bar-layout.ts","before":"if(count){\n        const y=columnarSummary(data).y!;","after":"if(count>1){\n        const y=columnarSummary(data).y!;","tests":["grouped-columns.test.mjs"]},
  {"id":"named-axis-default-offset-half","path":"src/scene.ts","before":"const offset = requested === undefined ? (autoSpacing?0:index*64) : requested;","after":"const offset = requested === undefined ? (autoSpacing?0:index*32) : requested;","tests":["multi-axis.test.mjs"]},
  {"id":"viewport-repeat-candidate-preview","path":"src/viewport.ts","before":"if(seen.some(domain=>sameBounds(domain,viewport)))break;","after":"if(Boolean(0)&&seen.some(domain=>sameBounds(domain,viewport)))break;","tests":["layout-pan.test.mjs","layout-zoom.test.mjs"]},
  {"id":"prepared-layout-stays-busy-after-preview","path":"src/scene.ts","before":"try{return previewPreparedLayout(state,viewport);}finally{busy=false;}","after":"try{return previewPreparedLayout(state,viewport);}finally{busy=true;}","tests":["prepared-layout.test.mjs"]},
  {"id":"axis-insets-ignore-secondary-offset","path":"src/axis-label-layout.ts","before":"const outward=offset+gap+(horizontal?height:width);","after":"const outward=gap+(horizontal?height:width);","tests":["auto-insets.test.mjs"]},
  {"id":"axis-rotation-ignore-outward-sign","path":"src/axis-label-layout.ts","before":"const center=position+outward*(gap+(horizontal?height:width)/2);","after":"const center=position+(gap+(horizontal?height:width)/2);","tests":["axis-label-rotation.test.mjs"]},
  {"id":"svg-render-hidden-x-label","path":"src/svg.ts","before":"for(const tick of scene.xTicks){if(tick.labelVisible===false)continue;labels.append(axisLabel(doc,tick,{x:tick.position,y:bottom+scene.theme.tickGap","after":"for(const tick of scene.xTicks){labels.append(axisLabel(doc,tick,{x:tick.position,y:bottom+scene.theme.tickGap","tests":["svg.test.mjs"]},
  {"id":"path-admission-exclusive-coordinate-boundary","path":"src/path-transition.ts","before":"mark.coordinates.length>=PATH_REUSE_MIN_COORDINATES","after":"mark.coordinates.length>PATH_REUSE_MIN_COORDINATES","tests":["renderer-path-admission.test.mjs"]},
  {"id":"path-transition-ignore-expired-prefix","path":"src/path-transition.ts","before":"expired+retained!==pathCoreCount(prior)","after":"expired+retained>pathCoreCount(prior)","tests":["renderer-path-admission.test.mjs"]},
  {"id":"stream-grid-reject-exact-membership-budget","path":"src/hit.ts","before":"total+=memberships;\n      if(total>limit)return undefined;","after":"total+=memberships;\n      if(total>=limit)return undefined;","tests":["grid-budget-stream.test.mjs"]},
  {"id":"directory-include-equal-expiry-ordinal","path":"src/hit-directory.ts","before":"if(first!==undefined&&first<base)visit(id);","after":"if(first!==undefined&&first<=base)visit(id);","tests":["hit-directory.test.mjs"]},
  {"id":"stream-detach-exclusive-threshold","path":"src/hit.ts","before":"stream.targets.length>=DETACH_STREAM_MIN?detachStream(stream,cached.plot)??cached:cached","after":"stream.targets.length>DETACH_STREAM_MIN?detachStream(stream,cached.plot)??cached:cached","tests":["detached-stream-seed.test.mjs"]},
  {"id":"native-mapping-use-source-row-as-vertex","path":"src/hit-storage.ts","before":"rows[j]=index;vertices[j++]=i;","after":"rows[j]=index;vertices[j++]=index;","tests":["native-buffer.test.mjs"]},
  {"id":"native-copy-borrowed-coordinate-alias","path":"src/series.ts","before":"return sealMark(mark,new Float64Array(source));","after":"return sealMark(mark,source);","tests":["native-buffer.test.mjs"]},
  {"id":"column-summary-ignore-missing-x","path":"src/data.ts","before":"x.add(xv);","after":"if(yv!==null)x.add(xv);","tests":["mutation-targets.test.mjs"]},
  {"id":"column-summary-equal-x-descending","path":"src/data.ts","before":"else if(xv<previous)ascending=false;","after":"else if(xv<=previous)ascending=false;","tests":["mutation-targets.test.mjs"]},
  {"id":"column-summary-run-limit-early","path":"src/data.ts","before":"if(runs.length===runLimit)runs=undefined;","after":"if(runs.length===runLimit-1)runs=undefined;","tests":["mutation-targets.test.mjs"]},
  {"id":"radial-point-wrong-center-axis","path":"src/radial-angle.ts","before":"return [cx+radius*u,cy+radius*v];","after":"return [cy+radius*u,cx+radius*v];","tests":["radial-angle.test.mjs"]},
  {"id":"radial-center-wrong-paint-order","path":"src/hit.ts","before":"if(dx===0&&dy===0)return last.innerRadius<=tolerance?result(n-1,last.innerRadius):undefined;","after":"if(dx===0&&dy===0)return last.innerRadius<=tolerance?result(0,last.innerRadius):undefined;","tests":["radial-nearest.test.mjs","radial-index.test.mjs"]},
  {"id":"sector-edge-outer-endpoint-clamp","path":"src/affine-fallback.ts","before":"else if(subtract(dot,multiply(norm,hi)).n>=0n)edge=hi;","after":"else if(subtract(dot,multiply(norm,hi)).n>=0n)edge=lo;","tests":["sector-hit-precision.test.mjs"]},
  {"id":"sector-center-hole-distance","path":"src/hit.ts","before":"if(d===0)return g.innerRadius;","after":"if(d===0)return 0;","tests":["radial-layout-precision.test.mjs"]},
  {"id":"time-ticks-double-rounding","path":"src/scales.ts","before":"const v=exactEpochAffine(i,0,count-1,a,b)||0;","after":"const v=Math.round(exactAffine(i,0,count-1,a,b))||0;","tests":["scale-projection-precision.test.mjs"]},
  {"id":"viewport-time-double-rounding","path":"src/affine-fallback.ts","before":"time?roundEpoch(value,f):roundQuotient(value.n,f.n,value.e-f.e)","after":"time?Math.round(roundQuotient(value.n,f.n,value.e-f.e))||0:roundQuotient(value.n,f.n,value.e-f.e)","tests":["viewport-precision.test.mjs"]},
  {"id":"stack-negative-start-signed-zero","path":"src/stack-totals.ts","before":"out[offset]=negative?(previous===0?0:-previous):previous;","after":"out[offset]=negative?-previous:previous;","tests":["stacked-columns.test.mjs"]},
  {"id":"stack-clear-retains-numeric-pages","path":"src/stack-totals.ts","before":"this.#indices?.clear();this.#pages.length=0;","after":"this.#indices?.clear();","tests":["stacked-columns.test.mjs"]},
  {"id":"bubble-cache-invalid-prefix-precedence","path":"src/series.ts","before":"if(explicit!==undefined&&max>explicit)throw new RangeError('Bubble size exceeds sizeDomainMax');\n    if(invalid)throw new RangeError('Bubble size must be finite and nonnegative');","after":"if(invalid)throw new RangeError('Bubble size must be finite and nonnegative');\n    if(explicit!==undefined&&max>explicit)throw new RangeError('Bubble size exceeds sizeDomainMax');","tests":["bubble-cache.test.mjs"]},
  {"id":"geometry-key-ignore-radius","path":"src/geometry-cache.ts","before":"style.stroke,style.fill,style.lineWidth,style.radius,style.barWidth,","after":"style.stroke,style.fill,style.lineWidth,undefined,style.barWidth,","tests":["geometry-cache.test.mjs"]},
  {"id":"geometry-key-ignore-picking-mode","path":"src/geometry-cache.ts","before":"horizontal,hitTesting,bubbleDomain,composedOffset,stackLineage","after":"horizontal,undefined,bubbleDomain,composedOffset,stackLineage","tests":["geometry-cache.test.mjs"]},
  {"id":"stream-contour-retained-vertex-offset","path":"src/stream-geometry.ts","before":"if(prior)coordinates.set(prior.coordinates.subarray(from*stride,from*stride+coordinateLength(retained)));","after":"if(prior)coordinates.set(prior.coordinates.subarray((from+1)*stride,from*stride+coordinateLength(retained)));","tests":["stream-area.test.mjs","stream-step.test.mjs"]},
  {"id":"stream-area-wrong-baseline-closure","path":"src/stream-geometry.ts","before":"areaPolygon(coordinates,projectedBase,horizontal)","after":"areaPolygon(coordinates,0,horizontal)","tests":["stream-area.test.mjs"]},
  {"id":"stream-step-wrong-tail-mode","path":"src/stream-geometry.ts","before":"out=writeStep(coordinates,out,mode,x0,y0,x,y);","after":"out=writeStep(coordinates,out,mode==='before'?'after':mode==='after'?'before':mode,x0,y0,x,y);","tests":["stream-step.test.mjs"]},
  {"id":"stream-dense-retained-copy-offset","path":"src/stream-geometry.ts","before":"coordinates.set(mark.coordinates.subarray(prior.before*stride));","after":"coordinates.set(mark.coordinates.subarray((prior.before+1)*stride));","tests":["stream-bar.test.mjs"]},
  {"id":"stream-bubble-retained-copy-offset","path":"src/stream-geometry.ts","before":"coordinates.set(mark.coordinates.subarray(removed*3));","after":"coordinates.set(mark.coordinates.subarray((removed+1)*3));","tests":["stream-bubble.test.mjs"]},
  {"id":"packed-grid-terminal-offset","path":"src/hit.ts","before":"offsets[counts.length]=start;","after":"offsets[counts.length]=start-1;","tests":["packed-grid.test.mjs"]},
  {"id":"packed-grid-membership-ordinal","path":"src/hit.ts","before":"ids[j]=i;counts[id]=j+1;","after":"ids[j]=Math.max(0,i-1);counts[id]=j+1;","tests":["packed-grid.test.mjs"]},
  {"id":"packed-contour-row-offset","path":"src/hit-storage.ts","before":"return this.#starts[run]!+i-(this.#ends[run-1]??0);","after":"return i;","tests":["packed-fragmented-hits.test.mjs"]},
  {"id":"packed-contour-rank-prefix","path":"src/hit-storage.ts","before":"return prefix+(lo<starts.length?Math.max(0,row-starts[lo]!):0);","after":"return prefix;","tests":["packed-fragmented-hits.test.mjs"]},
  {"id":"hit-list-route-global-ordinal","path":"src/hit-storage.ts","before":"return this.#ranges[j]!.at(i-(this.#ends[j-1]??0));","after":"return this.#ranges[j]!.at(i);","tests":["hit-list-witness.test.mjs"]},
  {"id":"hit-window-geometry-ignore-offset","path":"src/hit-storage.ts","before":"geometryAt:i=>range.geometryAt(start+i)","after":"geometryAt:i=>range.geometryAt(i)","tests":["hit-list-witness.test.mjs"]},
  {"id":"hit-list-slice-drop-leading-offset","path":"src/hit-storage.ts","before":"Math.max(0,start-first),Math.min(last,end)-first","after":"Math.max(0,start-first-1),Math.min(last,end)-first","tests":["hit-list-witness.test.mjs"]},
  {"id":"hit-list-materialize-no-cache","path":"src/hit-storage.ts","before":"return this.#materialized=Object.freeze(hits);","after":"return Object.freeze(hits);","tests":["hit-list-witness.test.mjs"]},
  {"id":"hit-list-materialize-publish-partial","path":"src/hit-storage.ts","before":"const hits:HitTarget[]=[];\n    for(const range of this.#ranges)","after":"const hits:HitTarget[]=[];this.#materialized=hits;\n    for(const range of this.#ranges)","tests":["hit-list-witness.test.mjs"]},
  {"id":"engine-inspection-eager-count","path":"src/engine.ts","before":"return current!.hits?.length??scene.hitTargets!.length;","after":"return scene.hitTargets!.length;","tests":["hit-list-witness.test.mjs"]},
  {"id":"engine-inspection-eager-record","path":"src/engine.ts","before":"if(hits)return i<hits.length?hits.at(i):undefined;","after":"if(hits)return i<hits.length?hits.materialize()[i]:undefined;","tests":["hit-list-witness.test.mjs"]},
  {"id":"row-mask-rank-include-current-bit","path":"src/row-mask.ts","before":"this.#words[word]!&(0xffffffff>>>(32-bit))","after":"this.#words[word]!&(0xffffffff>>>(31-bit))","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"row-mask-select-ignore-cursor-offset","path":"src/row-mask.ts","before":"mask=this.#words[word]!&(-1<<(start%32));","after":"mask=this.#words[word]!;","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"row-mask-shift-sign-extension","path":"src/row-mask.ts","before":"(low>>>shift)|((this.#words[whole+i+1]??0)<<(32-shift))","after":"(low>>shift)|((this.#words[whole+i+1]??0)<<(32-shift))","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"row-mask-shift-drop-next-word","path":"src/row-mask.ts","before":"(low>>>shift)|((this.#words[whole+i+1]??0)<<(32-shift))","after":"low>>>shift","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"row-mask-signed-length-limit","path":"src/row-mask.ts","before":"length>0xffffffff","after":"length>0x7fffffff","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"row-mask-sparse-signed-rank","path":"src/row-mask.ts","before":"if(this.rows[mid]!<row)lo=mid+1;else hi=mid;","after":"if((this.rows[mid]!|0)<row)lo=mid+1;else hi=mid;","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"row-mask-sparse-signed-rebase","path":"src/row-mask.ts","before":"for(let i=first;i<this.count;i++)add(this.rows[i]!-offset);\n      produceTail","after":"for(let i=first;i<this.count;i++)add((this.rows[i]!-offset)|0);\n      produceTail","tests":["row-mask-boundary-witness.test.mjs"]},
  {"id":"lttb-segmented-centroid-omit-last","path":"src/sampling.ts","before":"visitSegmentedRows(data,start,end,(_i,x,y)=>{cx+=nx(x);cy+=ny(y);});","after":"visitSegmentedRows(data,start,end-1,(_i,x,y)=>{cx+=nx(x);cy+=ny(y);});","tests":["lttb-segment-witness.test.mjs"]},
  {"id":"lttb-segmented-candidate-omit-last","path":"src/sampling.ts","before":"visitSegmentedRows(data,from,to,(i,rawX,rawY)=>{","after":"visitSegmentedRows(data,from,to-1,(i,rawX,rawY)=>{","tests":["lttb-segment-witness.test.mjs"]},
  {"id":"lttb-stale-selected-y","path":"src/sampling.ts","before":"result[b+1]=chosen;ax=bx;ay=by;","after":"result[b+1]=chosen;ax=bx;ay=ay;","tests":["lttb-segment-witness.test.mjs"]},
  {"id":"lttb-constant-axis-last-candidate","path":"src/sampling.ts","before":"for(let b=0;b<buckets;b++)result[b+1]=boundary(b);","after":"for(let b=0;b<buckets;b++)result[b+1]=boundary(b+1)-1;","tests":["lttb-segment-witness.test.mjs"]},
  {"id":"sampling-round-bucket-boundaries-up","path":"src/sampling.ts","before":"(product-product%count)/count","after":"Math.ceil(product/count)","tests":["lttb-segment-witness.test.mjs"]},
  {"id":"grouped-slot-ignore-gap","path":"src/bar-layout.ts","before":"const next = span + gap;","after":"const next = span + gap*0;","tests":["grouped-projection-witness.test.mjs"]},
  {"id":"grouped-slot-center-incorrectly","path":"src/bar-layout.ts","before":"for (const slot of slots) slot.offset -= half;","after":"for (const slot of slots) slot.offset -= half+slot.width/2;","tests":["grouped-projection-witness.test.mjs"]},
  {"id":"grouped-columns-ignore-baseline-extent","path":"src/bar-layout.ts","before":"const min=Math.min(base,lo),max=Math.max(base,hi),bounds=extents.get(axis);","after":"const min=lo,max=hi,bounds=extents.get(axis);","tests":["grouped-projection-witness.test.mjs"]},
  {"id":"grouped-columns-ignore-baseline-value","path":"src/bar-layout.ts","before":"bars.set(series.id,{kind:'grouped-columns',slot,data,baseline:base,count});","after":"bars.set(series.id,{kind:'grouped-columns',slot,data,baseline:1,count});","tests":["grouped-projection-witness.test.mjs"]},
  {"id":"grouped-accept-lost-gap","path":"src/bar-layout.ts","before":"if (gap > 0 && next <= span) throw new RangeError('Unrepresentable bar gap');","after":"if (gap > 0 && next < span) throw new RangeError('Unrepresentable bar gap');","tests":["grouped-projection-witness.test.mjs"]},
  {"id":"grouped-accept-lost-width","path":"src/bar-layout.ts","before":"if (!Number.isFinite(next) || next <= span) throw new RangeError('Unrepresentable bar span');","after":"if (!Number.isFinite(next) || next < span) throw new RangeError('Unrepresentable bar span');","tests":["grouped-projection-witness.test.mjs"]},
  {"id":"stack-zero-discard-correction","path":"src/stack-totals.ts","before":"if(value===0){out[offset]=previous;out[offset+1]=previous;return;}","after":"if(value===0){page[lane+1]=0;out[offset]=previous;out[offset+1]=previous;return;}","tests":["stack-prefix.test.mjs"]},
  {"id":"stack-prefix-aligned-shift-ordinal","path":"src/stack-prefix.ts","before":"if(y!==null)totals.append(undefined,y,scratch,0,i);","after":"if(y!==null)totals.append(undefined,y,scratch,0,Math.floor(i/2));","tests":["stack-prefix.test.mjs"]},
  {"id":"stack-prefix-replay-negative-omission","path":"src/stack-prefix.ts","before":"if(y!==null)totals.append(data.xAt(i)!,y,scratch,0);","after":"if(y!==null&&y>=0)totals.append(data.xAt(i)!,y,scratch,0);","tests":["stack-prefix.test.mjs"]},
  {"id":"stack-prefix-selective-repeat-restore","path":"src/stack-prefix.ts","before":"if(restored.has(x))return;","after":"if(restored.has(x)&&Boolean(0))return;","tests":["stack-prefix.test.mjs"]},
  {"id":"stack-prefix-descending-search","path":"src/stack-prefix.ts","before":"if(descending?value>x:value<x)lo=mid+1;else hi=mid;","after":"if(value<x)lo=mid+1;else hi=mid;","tests":["stack-prefix.test.mjs"]},
  {"id":"bubble-radius-reorder-product","path":"src/bubble-size.ts","before":"return radius*(Math.sqrt(size)/rootDomain);","after":"return (radius*Math.sqrt(size))/rootDomain;","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"bubble-radius-divide-before-root","path":"src/bubble-size.ts","before":"return radius*(Math.sqrt(size)/rootDomain);","after":"return radius*Math.sqrt(size/(rootDomain*rootDomain));","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"bubble-visibility-cache-ignore-radius","path":"src/bubble-size.ts","before":"if(cached?.rootDomain===rootDomain&&cached.radius===radius)return cached;","after":"if(cached?.rootDomain===rootDomain)return cached;","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"bubble-visibility-admit-mixed-block","path":"src/bubble-size.ts","before":"if(s.minPositive>=visibleMin)return s.count;","after":"if(s.max>=visibleMin)return s.count;","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"bubble-summary-ignore-block-minimum","path":"src/bubble-size.ts","before":"if(summary.minPositive<minPositive)minPositive=summary.minPositive;","after":"if(summary.max<minPositive)minPositive=summary.max;","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"bubble-summary-continue-invalid-prefix","path":"src/bubble-size.ts","before":"if(summary.invalid){invalid=true;break;}","after":"if(summary.invalid){invalid=true;}","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"radial-exact-gate-exclusive","path":"src/radial.ts","before":"min/max<=total*2**-39","after":"min/max<total*2**-39","tests":["radial-tail.test.mjs"]},
  {"id":"radial-exact-gate-too-wide","path":"src/radial.ts","before":"min/max<=total*2**-39","after":"min/max<=total*2**-38","tests":["radial-tail.test.mjs"]},
  {"id":"radial-hidden-minimum-selects-exact","path":"src/radial.ts","before":"const visible=!hidden.has(id);\n    if(visible&&value>0)","after":"const visible=!hidden.has(id);\n    if(!visible&&value>0)min=Math.min(min,value);\n    if(visible&&value>0)","tests":["radial-tail.test.mjs"]},
  {"id":"radial-total-lose-compensation","path":"src/radial.ts","before":"const totalSum=accumulator();","after":"const totalSum={sum:0,add(value:number){return this.sum+=value;}};","tests":["radial-tail.test.mjs"]},
  {"id":"radial-prefix-lose-compensation","path":"src/radial.ts","before":"const running=accumulator(),slices:","after":"const running={sum:0,add(value:number){return this.sum+=value;}},slices:","tests":["radial-tail.test.mjs"]},
  {"id":"radial-certify-terminal-continuity","path":"src/hit.ts","before":"if(last.startAngle!==boundary)return undefined;","after":"if(last.startAngle!==boundary&&Boolean(0))return undefined;","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"radial-certify-ignore-inner-radius","path":"src/hit.ts","before":"Object.is(g.innerRadius,first.innerRadius)&&Object.is(g.outerRadius,first.outerRadius)&&","after":"Object.is(g.outerRadius,first.outerRadius)&&","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"radial-certify-ignore-center-y","path":"src/hit.ts","before":"Object.is(g.x,first.x)&&Object.is(g.y,first.y)&&","after":"Object.is(g.x,first.x)&&","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"radial-center-exclusive-hole","path":"src/hit.ts","before":"last.innerRadius<=tolerance?result(n-1,last.innerRadius):undefined","after":"last.innerRadius<tolerance?result(n-1,last.innerRadius):undefined","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"radial-ignore-first-terminal-hit","path":"src/hit.ts","before":"if(firstDistance===0)return result(0,0);","after":"if(firstDistance<0)return result(0,0);","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"radial-linear-omit-first-terminal","path":"src/hit.ts","before":"scanRange(1,n-1,lastRay,undefined);\n    consider(0,firstDistance);","after":"scanRange(1,n-1,lastRay,undefined);","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"radial-pruned-omit-first-terminal","path":"src/hit.ts","before":"consider(candidate,candidateDistance);\n    consider(0,firstDistance);","after":"consider(candidate,candidateDistance);","tests":["radial-search-contract-witness.test.mjs"]},
  {"id":"dense-bound-ignore-extended-extent","path":"src/hit-dense.ts","before":"if(r>maxX)maxX=r;if(b>maxY)maxY=b;","after":"if(x>maxX)maxX=x;if(y>maxY)maxY=y;","tests":["dense-refinement-witness.test.mjs"]},
  {"id":"dense-bound-misalign-swapped-extents","path":"src/hit-dense.ts","before":"right[i]=right[j]!;bottom[i]=bottom[j]!;right[j]=r;bottom[j]=b;","after":"right[i]=right[j]!;bottom[i]=bottom[j]!;right[j]=Math.min(r,right[i]!);bottom[j]=Math.min(b,bottom[i]!);","tests":["dense-refinement-witness.test.mjs"]},
  {"id":"dense-prune-inclusive-boundary","path":"src/hit-dense.ts","before":"if(gap>=MIN_NORMAL&&Number.isFinite(gap)&&gap>limit)return;","after":"if(gap>=MIN_NORMAL&&Number.isFinite(gap)&&gap>=limit)return;","tests":["dense-refinement-witness.test.mjs"]},
  {"id":"dense-keep-original-search-limit","path":"src/hit-dense.ts","before":"if(distance<nearest){nearest=distance;limit=pad(distance);}","after":"if(distance<nearest){nearest=distance;limit=limit;}","tests":["dense-refinement-witness.test.mjs"]},
  {"id":"dense-packed-ignore-later-zero-tie","path":"src/hit.ts","before":"if(nearest!==0||i>best)consider(i,treeDedup);","after":"if(nearest!==0)consider(i,treeDedup);","tests":["dense-refinement-witness.test.mjs"]},
  {"id":"dense-stream-ignore-later-zero-tie","path":"src/hit.ts","before":"if(nearest!==0||id-base>best)consider(id,treeRepeat);","after":"if(nearest!==0)consider(id,treeRepeat);","tests":["dense-refinement-witness.test.mjs"]},
  {"id":"hit-grid-spill-exact-64","path":"src/hit.ts","before":"if((r-l+1)*(b-t+1)>64)return 1;","after":"if((r-l+1)*(b-t+1)>=64)return 1;","tests":["grid-ordinal-boundary-witness.test.mjs"]},
  {"id":"hit-stream-reject-last-uint32","path":"src/hit.ts","before":"old.base+removed+targets.length<=UINT32_MAX+1","after":"old.base+removed+targets.length<UINT32_MAX+1","tests":["grid-ordinal-boundary-witness.test.mjs"]},
  {"id":"hit-stream-permit-ordinal-wrap","path":"src/hit.ts","before":"old.base+removed+targets.length<=UINT32_MAX+1","after":"old.base+removed+targets.length<=UINT32_MAX+2","tests":["grid-ordinal-boundary-witness.test.mjs"]},
  {"id":"hit-stream-expire-retained-bucket-end","path":"src/hit.ts","before":"const expired=bucket[bucket.length-1]!<base?bucket.length:lowerBound(bucket,base);","after":"const expired=bucket[bucket.length-1]!<=base?bucket.length:lowerBound(bucket,base);","tests":["grid-ordinal-boundary-witness.test.mjs"]},
  {"id":"hit-stream-detached-drop-spill-expiry","path":"src/hit.ts","before":"if(old.spill.length&&old.spill[0]!<base)editFor(-1);","after":"if(old.spill.length&&old.spill[0]!<base&&Boolean(0))editFor(-1);","tests":["grid-ordinal-boundary-witness.test.mjs"]},
  {"id":"hit-partition-drop-leading-span","path":"src/hit.ts","before":"if(cursor<hitStart)grids.push(indexTargets(targets.slice(cursor,hitStart),plot));","after":"if(cursor!==0&&cursor<hitStart)grids.push(indexTargets(targets.slice(cursor,hitStart),plot));","tests":["hit-partition-boundary-witness.test.mjs"]},
  {"id":"hit-partition-drop-trailing-span","path":"src/hit.ts","before":"if(cursor<targets.length)grids.push(indexTargets(targets.slice(cursor,targets.length),plot));","after":"if(cursor<targets.length&&Boolean(0))grids.push(indexTargets(targets.slice(cursor,targets.length),plot));","tests":["hit-partition-boundary-witness.test.mjs"]},
  {"id":"hit-partition-reject-exact-minimum","path":"src/hit.ts","before":"if(entry.hitEnd-entry.hitStart>=MIN_REUSABLE_TARGETS){","after":"if(entry.hitEnd-entry.hitStart>MIN_REUSABLE_TARGETS){","tests":["hit-partition-boundary-witness.test.mjs"]},
  {"id":"hit-partition-reject-exact-maximum","path":"src/hit.ts","before":"if(eligible.length>MAX_REUSABLE_GRIDS)return indexTargets(targets,plot);","after":"if(eligible.length>=MAX_REUSABLE_GRIDS)return indexTargets(targets,plot);","tests":["hit-partition-boundary-witness.test.mjs"]},
  {"id":"hit-partition-keep-earlier-tie","path":"src/hit.ts","before":"for(const grid of grids){const hit=grid.hitTest(x,y,best?.distance??tolerance);if(hit)best=hit;}","after":"for(const grid of grids){const hit=grid.hitTest(x,y,best?.distance??tolerance);if(hit&&(!best||hit.distance<best.distance))best=hit;}","tests":["hit-partition-boundary-witness.test.mjs"]},
  {"id":"path-proof-publish-on-predecessor","path":"src/path-transition.ts","before":"transitions.set(mark,Object.freeze({previous:token,expired,retained}));","after":"transitions.set(prior,Object.freeze({previous:token,expired,retained}));","tests":["renderer-transition-witness.test.mjs"]},
  {"id":"rect-proof-bind-wrong-token","path":"src/rect-transition.ts","before":"tokens.set(prior,token);","after":"tokens.set(mark,token);","tests":["renderer-transition-witness.test.mjs"]},
  {"id":"path-proof-expired-step-edges","path":"src/stream-geometry.ts","before":"recordPathTransition(mark,prior,from*stride/2,coordinateLength(retained)/2);","after":"recordPathTransition(mark,prior,from,coordinateLength(retained)/2);","tests":["renderer-transition-witness.test.mjs"]},
  {"id":"geometry-key-ignore-fill","path":"src/geometry-cache.ts","before":"style.stroke,style.fill,style.lineWidth,style.radius,style.barWidth,","after":"style.stroke,undefined,style.lineWidth,style.radius,style.barWidth,","tests":["renderer-transition-witness.test.mjs"]},
  {"id":"geometry-key-ignore-step","path":"src/geometry-cache.ts","before":"series.kind,series.baseline,series.step,series.sizeDomainMax,","after":"series.kind,series.baseline,undefined,series.sizeDomainMax,","tests":["renderer-transition-witness.test.mjs"]},
  {"id":"svg-fifo-exact-retained-boundary","path":"src/svg-path.ts","before":"if(old&&start+length<=overlap!.retained){","after":"if(old&&start+length<overlap!.retained){","tests":["svg-path-cache.test.mjs"]},
  {"id":"svg-budget-reject-exact-fit","path":"src/svg-path.ts","before":"if(chunks&&characters>maxCharacters){","after":"if(chunks&&characters>=maxCharacters){","tests":["svg-path-cache.test.mjs"]},
  {"id":"svg-budget-truncate-overflow-blocks","path":"src/svg-path.ts","before":"else overBudget!.push(text);","after":"else if(overBudget!.length===0)overBudget!.push(text);","tests":["svg-path-cache.test.mjs"]},
  {"id":"svg-fifo-polygon-lose-baseline-head","path":"src/svg-path.ts","before":"parts.unshift(polygonHead(mark));","after":"parts.unshift('M'+parts[0]!.slice(1).split('L')[0]!);","tests":["svg-path-cache.test.mjs","retained-renderers.test.mjs"]},
  {"id":"svg-fifo-polyline-lose-move-command","path":"src/svg-path.ts","before":"if(mark.type==='polyline'&&parts.length)parts[0]='M'+parts[0]!.slice(1);","after":"if(mark.type==='polyline'&&parts.length)parts[0]='L'+parts[0]!.slice(1);","tests":["svg-path-cache.test.mjs","retained-renderers.test.mjs"]},
  {"id":"canvas-disk-reverse-block-order","path":"src/canvas-disk-path.ts","before":"for(const chunk of blocks.chunks)path.addPath(chunk.path);","after":"for(const chunk of [...blocks.chunks].reverse())path.addPath(chunk.path);","tests":["canvas-disk-path.test.mjs","retained-renderers.test.mjs"]},
  {"id":"canvas-disk-drop-retained-boundary","path":"src/canvas-disk-path.ts","before":"if(old&&start+length<=overlap!.retained){","after":"if(old&&start+length<overlap!.retained){","tests":["canvas-disk-path.test.mjs"]},
  {"id":"canvas-disk-reset-fifo-phase","path":"src/canvas-disk-path.ts","before":"const phase=old?(old.phase+overlap!.expired)%BLOCK:0,","after":"const phase=0,","tests":["canvas-disk-path.test.mjs","retained-renderers.test.mjs"]},
  {"id":"canvas-disk-discard-complete-chunk","path":"src/canvas-disk-path.ts","before":"const found=old.chunks[index];if(found?.count===length)chunk=found;","after":"const found=old.chunks[index];if(found?.count===length&&Boolean(0))chunk=found;","tests":["canvas-disk-path.test.mjs","retained-renderers.test.mjs"]},
  {"id":"raster-prefix-ignore-image-dimensions","path":"src/canvas-raster-prefix.ts","before":"return image.width===width&&image.height===height&&","after":"return width>0&&height>0&&","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"raster-prefix-ignore-image-color-space","path":"src/canvas-raster-prefix.ts","before":"(image.colorSpace===undefined||image.colorSpace==='srgb')&&","after":"(image.colorSpace===undefined||typeof image.colorSpace==='string')&&","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"raster-prefix-ignore-clamped-storage","path":"src/canvas-raster-prefix.ts","before":"image.data instanceof Uint8ClampedArray&&","after":"image.data!==undefined&&","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"raster-prefix-ignore-image-length","path":"src/canvas-raster-prefix.ts","before":"image.data.byteLength===width*height*4&&","after":"image.data.byteLength>=0&&","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"raster-prefix-capture-after-suffix","path":"src/canvas.ts","before":"if(prefix&&!prefix.image&&i+1===prefix.end){","after":"if(prefix&&!prefix.image&&i+1===scene.marks.length){","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"raster-prefix-skip-last-suffix","path":"src/canvas.ts","before":"for(let i=start;i<scene.marks.length;i++){","after":"for(let i=start;i<scene.marks.length-(start>0?1:0);i++){","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"raster-admit-after-invalidation","path":"src/canvas-raster.ts","before":"if(generation===this.#generation){\n        if(equalKey(prior?.frame,key)","after":"if(generation>=0){\n        if(equalKey(prior?.frame,key)","tests":["canvas-raster-revision.test.mjs"]},
  {"id":"raster-certify-after-inspection-invalidation","path":"src/canvas-raster.ts","before":"if(environment&&generation===this.#generation){","after":"if(environment){","tests":["canvas-raster-revision.test.mjs"]},
  {"id":"raster-retain-replaced-font-listeners","path":"src/canvas-raster.ts","before":"for(const event of FONT_EVENTS)this.#fonts?.removeEventListener(event,this.#invalidate);\n    this.#fonts=next;","after":"this.#fonts=next;","tests":["canvas-raster-revision.test.mjs"]},
  {"id":"raster-prefix-certify-interrupted-draw","path":"src/canvas-raster.ts","before":"if(key&&token!==undefined&&generation===this.#generation){\n      const environment=this.#environment(target,scene,token);\n      if(environment&&generation===this.#generation){","after":"if(key&&token!==undefined){\n      const environment=this.#environment(target,scene,token);\n      if(environment){","tests":["canvas-raster-prefix.test.mjs"]},
  {"id":"svg-axes-key-ignore-original-accessible-name","path":"src/svg.ts","before":"key.push(v.position,v.label,v.displayLabel===undefined?0:1,v.displayLabel??v.label,v.labelVisible===false?0:1,p===undefined?0:1);","after":"key.push(v.position,v.displayLabel??v.label,v.displayLabel===undefined?0:1,v.displayLabel??v.label,v.labelVisible===false?0:1,p===undefined?0:1);","tests":["retained-renderers.test.mjs"]},
  {"id":"svg-axes-key-ignore-rotated-x","path":"src/svg.ts","before":"if(p!==undefined)key.push(p.x,p.y,p.rotation);","after":"if(p!==undefined)key.push(p.y,p.rotation);","tests":["retained-renderers.test.mjs"]},
  {"id":"svg-axes-key-ignore-rotated-y","path":"src/svg.ts","before":"if(p!==undefined)key.push(p.x,p.y,p.rotation);","after":"if(p!==undefined)key.push(p.x,p.rotation);","tests":["retained-renderers.test.mjs"]},
  {"id":"canvas-label-restore-on-success-only","path":"src/canvas.ts","before":"ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,0,0);\n  }finally{ctx.restore();}","after":"ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,0,0);\n  }catch(error){throw error;}\n  ctx.restore();","tests":["canvas-label-contract-witness.test.mjs"]},
  {"id":"canvas-label-transform-order","path":"src/canvas.ts","before":"ctx.translate(placement.x,placement.y);ctx.rotate(placement.rotation*Math.PI/180);","after":"ctx.rotate(placement.rotation*Math.PI/180);ctx.translate(placement.x,placement.y);","tests":["canvas-label-contract-witness.test.mjs"]},
  {"id":"canvas-measurer-ignore-advance","path":"src/canvas.ts","before":"const w=2*Math.max(width/2,Math.abs(left),Math.abs(right));","after":"const w=2*Math.max(Math.abs(left),Math.abs(right));","tests":["canvas-label-contract-witness.test.mjs"]},
  {"id":"canvas-measurer-ignore-font-box","path":"src/canvas.ts","before":"const h=2*Math.max(Math.abs(ascent),Math.abs(descent),Number.isFinite(fontAscent)?Math.abs(fontAscent):0,Number.isFinite(fontDescent)?Math.abs(fontDescent):0);","after":"const h=2*Math.max(Math.abs(ascent),Math.abs(descent));","tests":["canvas-label-contract-witness.test.mjs"]},
  {"id":"adaptive-angle-later-tie","path":"src/scene.ts","before":"visible===best.visible&&full>best.full","after":"visible===best.visible&&full>=best.full","tests":["adaptive-axis-labels.test.mjs"]},
  {"id":"adaptive-angle-ignore-full-labels","path":"src/scene.ts","before":"if(best===undefined||visible>best.visible||visible===best.visible&&full>best.full)","after":"if(best===undefined||visible>best.visible)","tests":["adaptive-axis-labels.test.mjs"]},
  {"id":"adaptive-width-ignore-outward-budget","path":"src/axis-label-layout.ts","before":"return (horizontal?box.width:box.height)<=slots[i]!&&(horizontal?box.height:box.width)<=outward;","after":"return (horizontal?box.width:box.height)<=slots[i]!&&outward>=0;","tests":["adaptive-axis-labels.test.mjs"]},
  {"id":"axis-label-split-grapheme","path":"src/axis-label-layout.ts","before":"const cut=segment.index;","after":"const cut=mid;","tests":["adaptive-axis-labels.test.mjs","axis-label-truncation.test.mjs"]},
  {"id":"axis-measure-replace-user-error","path":"src/axis-label-layout.ts","before":"const metrics=options.measure(label,font);","after":"const metrics=(()=>{try{return options.measure(label,font);}catch{throw new RangeError('Axis label measurement failed');}})();","tests":["adaptive-axis-labels.test.mjs"]},
  {"id":"axis-label-tie-later-start","path":"src/axis-label-layout.ts","before":"intervals.sort((a,b)=>a.end-b.end||a.start-b.start||a.index-b.index);","after":"intervals.sort((a,b)=>a.end-b.end||b.start-a.start||a.index-b.index);","tests":["axis-label-layout.test.mjs"]},
  {"id":"axis-corner-filter-hidden-x","path":"src/axis-label-layout.ts","before":"if(ticks[i]!.labelVisible!==false)boxes.push(labelBox(ticks[i]!,metrics[i]!,side,position,gap));","after":"boxes.push(labelBox(ticks[i]!,metrics[i]!,side,position,gap));","tests":["axis-label-layout.test.mjs"]},
  {"id":"axis-label-spacing-exclusive","path":"src/axis-label-layout.ts","before":"if(interval.start>=lastEnd&&interval.start-lastEnd>=minGap){","after":"if(interval.start>=lastEnd&&interval.start-lastEnd>minGap){","tests":["axis-label-layout.test.mjs"]},
  {"id":"adaptive-grid-metrics-prefix","path":"src/scene.ts","before":"metrics:metrics===undefined?undefined:kept.map(i=>metrics[i]!)","after":"metrics:metrics===undefined?undefined:metrics.slice(0,kept.length)","tests":["adaptive-grid.test.mjs"]},
  {"id":"adaptive-grid-spacing-exclusive","path":"src/scene.ts","before":"if(Math.abs(position-last)>=tickSpacing){last=position;kept?.push(i);}","after":"if(Math.abs(position-last)>tickSpacing){last=position;kept?.push(i);}","tests":["adaptive-grid.test.mjs"]},
  {"id":"adaptive-grid-rejected-baseline","path":"src/scene.ts","before":"else if(kept===undefined)kept=Array.from({length:i},(_,index)=>index);","after":"else {last=position;if(kept===undefined)kept=Array.from({length:i},(_,index)=>index);}","tests":["adaptive-grid.test.mjs"]},
  {"id":"calendar-month-truncate-first","path":"src/scales.ts","before":"const first=Math.ceil(firstMonth/step),last=Math.floor(lastMonth/step),n=last-first+1;","after":"const first=Math.trunc(firstMonth/step),last=Math.floor(lastMonth/step),n=last-first+1;","tests":["calendar-grid-witness.test.mjs"]},
  {"id":"calendar-month-truncate-last","path":"src/scales.ts","before":"const first=Math.ceil(firstMonth/step),last=Math.floor(lastMonth/step),n=last-first+1;","after":"const first=Math.ceil(firstMonth/step),last=Math.trunc(lastMonth/step),n=last-first+1;","tests":["calendar-grid-witness.test.mjs"]},
  {"id":"nice-decimal-retain-negative-zero","path":"src/scales.ts","before":"if(Number.isFinite(value)&&value>=a&&value<=b&&(!result.length||value>result[result.length-1]!))result.push(value===0?0:value);","after":"if(Number.isFinite(value)&&value>=a&&value<=b&&(!result.length||value>result[result.length-1]!))result.push(value);","tests":["nice-ticks.test.mjs"]},
  {"id":"nice-decimal-pre-round-step","path":"src/scales.ts","before":"const value=Number(String(k*step)+'e'+unit);","after":"const value=Number(k)*Number(String(step)+'e'+unit);","tests":["nice-ticks.test.mjs"]},
  {"id":"log-ticks-lower-ordinal","path":"src/scales.ts","before":"const v=i<=last-i?this.#at(i/last,false):this.#at((last-i)/last,true);","after":"const v=i<=last-i?this.#at(i/count,false):this.#at((last-i)/last,true);","tests":["log-scale-precision.test.mjs"]},
  {"id":"log-ticks-upper-ordinal","path":"src/scales.ts","before":"const v=i<=last-i?this.#at(i/last,false):this.#at((last-i)/last,true);","after":"const v=i<=last-i?this.#at(i/last,false):this.#at((last-i)/count,true);","tests":["log-scale-precision.test.mjs"]},
  {"id":"log-ticks-retain-duplicate","path":"src/scales.ts","before":"const v=i<=last-i?this.#at(i/last,false):this.#at((last-i)/last,true);\n      if(!result.length||v>result[result.length-1]!)result.push(v);","after":"const v=i<=last-i?this.#at(i/last,false):this.#at((last-i)/last,true);\n      result.push(v);","tests":["log-scale-precision.test.mjs"]},
  {"id":"scale-affine-tie-rounds-up","path":"src/affine-fallback.ts","before":"if(twiceRemainder>d||(twiceRemainder===d&&(rounded&1n)!==0n))rounded++;","after":"if(twiceRemainder>=d)rounded++;","tests":["scale-binade-witness.test.mjs"]},
  {"id":"scale-affine-loses-binade-precision","path":"src/affine-fallback.ts","before":"const unit=Math.max(-1074,exponent-52),shift=e-unit;","after":"const unit=Math.max(-1074,exponent-51),shift=e-unit;","tests":["scale-binade-witness.test.mjs"]},
  {"id":"viewport-time-round-virtual-zoom-anchor","path":"src/viewport.ts","before":"exactAffineAnchorResidual(axis.domain,viewport,sourcePixel,originalRange,range,position)","after":"axis.kind==='time'?Math.abs(exactAffine(Math.round(exactAffine(sourcePixel,...originalRange,...axis.domain)),...viewport,...range)-position):exactAffineAnchorResidual(axis.domain,viewport,sourcePixel,originalRange,range,position)","tests":["viewport-transformed-witness.test.mjs"]},
  {"id":"viewport-category-round-endpoints","path":"src/viewport.ts","before":"const a=full.invert(lo),b=full.invert(hi);","after":"const a=axis.kind==='category'?Math.round(full.invert(lo)):full.invert(lo),b=axis.kind==='category'?Math.round(full.invert(hi)):full.invert(hi);","tests":["viewport-transformed-witness.test.mjs"]},
  {"id":"viewport-log-pan-affine-residual","path":"src/viewport.ts","before":"if(axis.kind==='log')return logAnchorError(axis,viewport,range,sourcePosition,target);","after":"if(axis.kind==='log'&&Boolean(0))return logAnchorError(axis,viewport,range,sourcePosition,target);","tests":["viewport-transformed-witness.test.mjs"]},
  {"id":"viewport-pinch-clamp-exterior-target","path":"src/viewport.ts","before":"const targetFraction=panFraction(targetPosition,range);\n    return transformedWindow(axis,full,a,b,factor,sourceFraction,targetFraction);","after":"const targetFraction=rangeFraction(targetPosition,range);\n    return transformedWindow(axis,full,a,b,factor,sourceFraction,targetFraction);","tests":["viewport-transformed-witness.test.mjs"]},
  {"id":"pan-preview-consume-rejected-movement","path":"src/navigation.ts","before":"const result=withRangePreview(owned,frame,token,'pan',","after":"moved.last=client;\n      const result=withRangePreview(owned,frame,token,'pan',","tests":["navigation.test.mjs"]},
  {"id":"pan-bound-noop-retains-old-baseline","path":"src/navigation.ts","before":"moved.last=client;\n      publish(owned,'pan',result.viewport,frame,event,{pan:result});","after":"if(result.viewport[0]!==axis.domain[0]||result.viewport[1]!==axis.domain[1])moved.last=client;\n      publish(owned,'pan',result.viewport,frame,event,{pan:result});","tests":["navigation.test.mjs"]},
  {"id":"pan-preview-consumer-before-baseline","path":"src/navigation.ts","before":"moved.last=client;\n      publish(owned,'pan',result.viewport,frame,event,{pan:result});","after":"publish(owned,'pan',result.viewport,frame,event,{pan:result});\n      moved.last=client;","tests":["navigation.test.mjs"]},
  {"id":"pan-plain-consumer-before-baseline","path":"src/navigation.ts","before":"moved.last=client;\n    publish(owned,'pan',panViewport(axis,delta),frame,event);","after":"publish(owned,'pan',panViewport(axis,delta),frame,event);\n    moved.last=client;","tests":["navigation.test.mjs"]},
  {"id":"navigation-pending-capture-unchecked","path":"src/navigation.ts","before":"if(!moved||!stillCaptured(owned,old))return;","after":"if(!moved)return;","tests":["navigation.test.mjs","pinch-navigation.test.mjs"]},
  {"id":"navigation-pending-capture-first-only","path":"src/navigation.ts","before":"for(const {id} of contacts(old)){","after":"for(const {id} of contacts(old).slice(0,1)){","tests":["pinch-navigation.test.mjs"]},
  {"id":"navigation-pending-capture-reject-unavailable","path":"src/navigation.ts","before":"catch{/* Unavailable native capture query. */}","after":"catch{captured=false;}","tests":["navigation.test.mjs"]},
  {"id":"navigation-pending-capture-ignore-reentry","path":"src/navigation.ts","before":"if(owner!==owned||gesture!==old)return false;","after":"/* ignore capture query reentry */","tests":["navigation.test.mjs"]},
  {"id":"navigation-pan-map-first-ignore-lost-capture","path":"src/navigation.ts","before":"if(!valid()||!before)return;","after":"if(!before||!current(owned,frame,token)||gesture!==old)return;","tests":["navigation.test.mjs"]},
  {"id":"navigation-pan-map-last-ignore-lost-capture","path":"src/navigation.ts","before":"if(!valid()||!after)return;","after":"if(!after||!current(owned,frame,token)||gesture!==old)return;","tests":["navigation.test.mjs"]},
  {"id":"navigation-pan-predictor-ignore-lost-capture","path":"src/navigation.ts","before":"withRangePreview(owned,frame,token,'pan',captured,preview,prepare,predict=>","after":"withRangePreview(owned,frame,token,'pan',()=>gesture===old,preview,prepare,predict=>","tests":["navigation.test.mjs"]},
  {"id":"navigation-pinch-map-ignore-lost-capture","path":"src/navigation.ts","before":"return valid()?p:undefined;","after":"return p;","tests":["pinch-navigation.test.mjs"]},
  {"id":"navigation-pinch-predictor-ignore-lost-capture","path":"src/navigation.ts","before":"withRangePreview(owned,frame,token,'pinch',captured,preview,prepare,solve)","after":"withRangePreview(owned,frame,token,'pinch',()=>gesture===old,preview,prepare,solve)","tests":["pinch-navigation.test.mjs"]},
  {"id":"navigation-capture-drop-rollback-error","path":"src/navigation.ts","before":"throw new AggregateError([error,cleanup],'Pointer capture and cleanup failed');","after":"throw error;","tests":["pinch-navigation.test.mjs"]},
  {"id":"navigation-capture-release-first-only","path":"src/navigation.ts","before":"cleanupAll(items.map(({id})=>()=>{if(target.hasPointerCapture(id))target.releasePointerCapture(id);}),","after":"cleanupAll(items.slice(0,1).map(({id})=>()=>{if(target.hasPointerCapture(id))target.releasePointerCapture(id);}),","tests":["pinch-navigation.test.mjs"]},
  {"id":"navigation-transition-drop-survivor-error","path":"src/navigation.ts","before":"throw new AggregateError([error,cleanup],'Pointer transition cleanup failed');","after":"throw error;","tests":["pinch-navigation.test.mjs"]},
  {"id":"interaction-read-superseded-mapped-position","path":"src/interaction.ts","before":"if(!current())return;\n    const position=mapped&&point(mapped.x,mapped.y),p=frame.plot;","after":"const position=mapped&&point(mapped.x,mapped.y),p=frame.plot;","tests":["interaction.test.mjs"]},
  {"id":"interaction-query-superseded-position","path":"src/interaction.ts","before":"if(!current())return;\n    if(!position||position.x<p.x","after":"if(!position||position.x<p.x","tests":["interaction.test.mjs"]},
  {"id":"interaction-publish-superseded-hit","path":"src/interaction.ts","before":"if(!current())return;\n    if(type==='move'){","after":"if(type==='move'){","tests":["interaction.test.mjs"]},
  {"id":"overlay-tooltip-normalizes-negative-zero","path":"src/interaction.ts","before":"function tooltipNumber(value:number|null):string {return Object.is(value,-0)?'-0':String(value);}","after":"function tooltipNumber(value:number|null):string {return String(value);}","tests":["interaction.test.mjs"]},
  {"id":"overlay-tooltip-x-ignores-signed-zero","path":"src/interaction.ts","before":"${tooltipNumber(s.point.x)}","after":"${s.point.x}","tests":["interaction.test.mjs"]},
  {"id":"overlay-tooltip-y-ignores-signed-zero","path":"src/interaction.ts","before":"${tooltipNumber(s.point.y)}","after":"${s.point.y}","tests":["interaction.test.mjs"]},
  {"id":"overlay-tooltip-size-ignores-signed-zero","path":"src/interaction.ts","before":"${tooltipNumber(s.point.size)}","after":"${s.point.size}","tests":["interaction.test.mjs"]},
  {"id":"overlay-publish-superseded-tooltip","path":"src/interaction.ts","before":"if(token!==revision)return;\n      try{if(chart.getFrame()!==frame||token!==revision)return;}catch{return;}","after":"void token;\n      try{if(chart.getFrame()!==frame)return;}catch{return;}","tests":["interaction.test.mjs"]},
  {"id":"datum-observer-drop-later-error","path":"src/datum-navigator.ts","before":"if(errors.length)throw new AggregateError(errors,'Datum selection committed; observers failed');","after":"if(errors.length)throw new AggregateError(errors.slice(0,1),'Datum selection committed; observers failed');","tests":["datum-navigator.test.mjs"]},
  {"id":"datum-nested-delivery-clears-outer-guard","path":"src/datum-navigator.ts","before":"finally{notifying=prior;}","after":"finally{notifying=false;}","tests":["datum-navigator.test.mjs"]},
  {"id":"datum-refresh-invalidates-committed-selection","path":"src/datum-navigator.ts","before":"if(owns(owned,token)&&failed.frame!==observed){","after":"if(owns(owned,token)){","tests":["datum-navigator.test.mjs"]},
  {"id":"datum-invalidation-loses-observer-error","path":"src/datum-navigator.ts","before":"try{notifyChange();}catch(cleanup){throw new AggregateError([error,cleanup],'Datum refresh and invalidation failed');}","after":"try{notifyChange();}catch{throw error;}","tests":["datum-navigator.test.mjs"]},
  {"id":"datum-highlight-retain-owner-after-destroy","path":"src/datum-highlight.ts","before":"const owned=owner;if(!owned)return;owner=undefined;revision++;","after":"const owned=owner;if(!owned)return;revision++;","tests":["datum-navigator.test.mjs"]},
  {"id":"datum-highlight-stop-cleanup-after-error","path":"src/datum-highlight.ts","before":"for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}","after":"for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);break;}","tests":["datum-navigator.test.mjs"]},
  {"id":"datum-highlight-drop-initialization-cause","path":"src/datum-highlight.ts","before":"throw new AggregateError([error,cleanup],'Datum highlight initialization and cleanup failed');","after":"throw cleanup;","tests":["datum-navigator.test.mjs"]},
  {"id":"source-table-publish-reader-before-complete-page","path":"src/source-table.ts","before":"fragment.append(rowOf(doc,source,labels));","after":"fragment.append(rowOf(doc,source,labels));owned.reader=reader;","tests":["source-table.test.mjs"]},
  {"id":"legend-unpublished-handlers","path":"src/interaction.ts","before":"try{clearLegendButtons(nextButtons);}catch(cleanup){throw new AggregateError([error,cleanup],'Legend render and cleanup failed');}","after":"void nextButtons;","tests":["legend-ownership-witness.test.mjs"]},
  {"id":"legend-cleanup-stops-first","path":"src/interaction.ts","before":"for(const {node} of buttons.values())try{node.onclick=null;}catch(error){errors.push(error);}","after":"for(const {node} of buttons.values())try{node.onclick=null;}catch(error){errors.push(error);break;}","tests":["legend-ownership-witness.test.mjs"]},
  {"id":"legend-publish-before-cleanup","path":"src/interaction.ts","before":"generation=revision;buttons=nextButtons;published=true;\n    clearLegendButtons(previous);","after":"clearLegendButtons(previous);\n    generation=revision;buttons=nextButtons;published=true;","tests":["legend-ownership-witness.test.mjs"]},
  {"id":"dom-late-install-rollback-cause","path":"src/dom-lifecycle.ts","before":"throw new AggregateError([error,cleanup],message+'; rollback failed');","after":"throw error;","tests":["dom-initialization-witness.test.mjs"]},
  {"id":"dom-late-subscription-cause","path":"src/dom-lifecycle.ts","before":"const off=subscribe();\n  if(!current()){off();throw new Error(message);}","after":"const off=subscribe();\n  if(!current()){try{off();}catch{}throw new Error(message);}","tests":["dom-initialization-witness.test.mjs"]},
  {"id":"resize-late-observe-rollback-cause","path":"src/navigation.ts","before":"if(!current())try{observer.disconnect();}catch(cleanup){throw new AggregateError([error,cleanup],message+'; rollback failed');}","after":"if(!current())try{observer.disconnect();}catch(cleanup){throw error;}","tests":["dom-initialization-witness.test.mjs"]},
  {"id":"event-clear-first-bucket","path":"src/events.ts","before":"for(const bucket of this.#listeners.values()){","after":"for(const bucket of [...this.#listeners.values()].slice(0,1)){","tests":["event-release-witness.test.mjs"]},
  {"id":"event-clear-retains-remove","path":"src/events.ts","before":"for(const record of bucket){record.invoke=undefined;record.remove=undefined;}","after":"for(const record of bucket){record.invoke=undefined;}","tests":["event-release-witness.test.mjs"]},
  {"id":"public-scheduler-retain-superseded-factory","path":"src/frame-updater.ts","before":"ticket.invoke=()=>{\n      if(!owner||pending!==ticket)return;","after":"ticket.invoke=()=>{\n      if(payload.kind==='factory'&&typeof payload.factory!=='function')return;\n      if(!owner||pending!==ticket)return;","tests":["frame-release-witness.test.mjs"]},
  {"id":"public-scheduler-retain-failed-request","path":"src/frame-updater.ts","before":"}catch(error){detach(ticket);throw error;}","after":"}catch(error){if(pending===ticket)pending=undefined;throw error;}","tests":["frame-release-witness.test.mjs"]},
  {"id":"public-scheduler-early-handle-cancel","path":"src/frame-updater.ts","before":"detach(ticket);owned.cancel(ticket.handle);","after":"detach(ticket);","tests":["frame-updater-witness.test.mjs"]},
  {"id":"public-scheduler-reentrant-cancel-handle","path":"src/frame-updater.ts","before":"if(!owner||pending!==ticket)owned.cancel(ticket.handle);","after":"if(!owner)owned.cancel(ticket.handle);","tests":["frame-updater-witness.test.mjs"]},
  {"id":"public-scheduler-failure-discards-next","path":"src/frame-updater.ts","before":"}finally{committing=false;}","after":"}catch(error){take(owner?.cancel);throw error;}finally{committing=false;}","tests":["frame-updater-witness.test.mjs"]},
  {"id":"ring-position-count-kept","path":"src/ring-buffer.ts","before":"this.#advance(count);","after":"this.#advance(kept);","tests":["ring-provenance-witness.test.mjs"]},
  {"id":"ring-position-same-publication","path":"src/ring-buffer.ts","before":"b.end<=a.end","after":"b.end<a.end","tests":["ring-provenance-witness.test.mjs"]},
  {"id":"ring-position-empty-overlap","path":"src/ring-buffer.ts","before":"start>=a.end","after":"start>a.end","tests":["ring-provenance-witness.test.mjs"]},
  {"id":"public-ring-append-busy","path":"src/ring-buffer.ts","before":"append(point:DataPoint):void {\n    this.#assertIdle();this.#busy=true;","after":"append(point:DataPoint):void {\n    this.#assertIdle();this.#busy=false;","tests":["ring-reentry-witness.test.mjs"]},
  {"id":"public-ring-cold-snapshot-during-validation","path":"src/ring-buffer.ts","before":"if(this.#snapshot!==undefined)return this.#snapshot;\n    const start=this.#physical(0);","after":"if(this.#snapshot!==undefined)return this.#snapshot;\n    this.#assertIdle();\n    const start=this.#physical(0);","tests":["ring-reentry-witness.test.mjs"]},
  {"id":"public-column-copy-view-offset","path":"src/data.ts","before":"if(window===undefined)return new Float64Array(source);","after":"if(window===undefined)return new Float64Array(source.buffer,0,source.length).slice();","tests":["columnar-access-witness.test.mjs"]},
  {"id":"public-point-at-row-index","path":"src/data.ts","before":"if(!Number.isInteger(index)||index<0||index>=data.length)return undefined;","after":"if(index<0||index>=data.length)return undefined;","tests":["columnar-access-witness.test.mjs"]},
  {"id":"public-column-missing-y-size-validation","path":"src/data.ts","before":"(this.#size!==undefined&&!finiteOrMissing(this.#size[i]!))","after":"(this.#size!==undefined&&!Number.isNaN(this.#y[i]!)&&!finiteOrMissing(this.#size[i]!))","tests":["columnar-access-witness.test.mjs"]},
  {"id":"public-update-unknown-error-kind","path":"src/data-update.ts","before":"throw new RangeError('Unknown series: '+id);","after":"throw new TypeError('Unknown series: '+id);","tests":["data-update-preflight.test.mjs"]},
  {"id":"public-append-invalid-limit-read","path":"src/data-update.ts","before":"if(limit!==undefined&&(!Number.isSafeInteger(limit)||limit<0||limit>0xffffffff))throw new RangeError('Invalid maxPoints');","after":"if(limit!==undefined&&(!Number.isSafeInteger(limit)||limit<0||limit>0xffffffff)){if(Array.isArray(series.data))void series.data[0];throw new RangeError('Invalid maxPoints');}","tests":["data-update-preflight.test.mjs"]},
  {"id":"public-append-retained-error-identity","path":"src/data-update.ts","before":"const {x:px,y:py,size:ps}=p;","after":"const {x:px,y:py,size:ps}=(()=>{try{return {x:p.x,y:p.y,size:p.size};}catch{throw new RangeError('Invalid retained row');}})();","tests":["data-update-preflight.test.mjs"]},
  {"id":"public-update-series-array-freeze","path":"src/data-update.ts","before":"return {...spec,series:Object.freeze(next)};","after":"return {...spec,series:next};","tests":["data-update-preflight.test.mjs"]},
  {"id":"public-formatter-preserve-duplicate-labels","path":"src/scene.ts","before":"if(!spec.format && new Set(labels).size!==labels.length) labels=values.map(String);","after":"if(labels.every(label=>typeof label==='string') && new Set(labels).size!==labels.length) labels=values.map(String);","tests":["formatter-cache-witness.test.mjs"]},
  {"id":"public-formatter-validate-later-label","path":"src/scene.ts","before":"for(const label of labels) if(typeof label!=='string') throw new TypeError('Axis formatter must return a string');","after":"for(const label of labels.slice(0,1)) if(typeof label!=='string') throw new TypeError('Axis formatter must return a string');","tests":["formatter-cache-witness.test.mjs"]},
  {"id":"public-composed-empty-column-slot","path":"src/bar-layout.ts","before":"axisSlots.set(key, slot); slots.push(slot);","after":"axisSlots.set(key, slot); if(!(series.data instanceof ColumnarData&&columnarSummary(series.data).visibleCount===0))slots.push(slot);","tests":["empty-composed-slot-witness.test.mjs"]},
  {"id":"public-bubble-visibility-domain","path":"src/bubble-size.ts","before":"if(cached?.rootDomain===rootDomain&&cached.radius===radius)return cached;","after":"if(cached!==undefined&&cached.radius===radius)return cached;","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"public-bubble-effective-domain","path":"src/geometry-cache.ts","before":",hitTesting,bubbleDomain,composedOffset,","after":",hitTesting,undefined,composedOffset,","tests":["bubble-normalization-witness.test.mjs"]},
  {"id":"public-geometry-bar-width","path":"src/geometry-cache.ts","before":"style.barWidth,","after":"undefined,","tests":["bar-cache-witness.test.mjs"]},
  {"id":"public-geometry-composed-offset","path":"src/geometry-cache.ts","before":",composedOffset,","after":",undefined,","tests":["bar-cache-witness.test.mjs"]},
  {"id":"public-geometry-sampling-algorithm","path":"src/geometry-cache.ts","before":"series.sampling?.algorithm,series.sampling?.maxPointsPerSegment,","after":"undefined,series.sampling?.maxPointsPerSegment,","tests":["geometry-cache-witness.test.mjs"]},
  {"id":"public-geometry-value-scale-kind","path":"src/geometry-cache.ts","before":"y.kind,...y.fullDomain,...y.domain,...y.range,","after":"undefined,...y.fullDomain,...y.domain,...y.range,","tests":["geometry-cache-witness.test.mjs"]},
  {"id":"summary-first-zero-sign","path":"src/data.ts","before":"if(v<min)min=v;if(v>max)max=v;","after":"if(v<min)min=v===0?0:v;if(v>max)max=v===0?0:v;","tests":["ring-summary.test.mjs"]},
  {"id":"summary-negative-zero-flag","path":"src/data.ts","before":"if(Object.is(v,-0))negativeZero=true;","after":"if(Object.is(v,-0))negativeZero=false;","tests":["ring-summary.test.mjs"]},
  {"id":"public-culling-infinite-guard","path":"src/culling.ts","before":"&&Number.isFinite(leftGuard)&&Number.isFinite(rightGuard)","after":"","tests":["culling-exception-witness.test.mjs"]},
  {"id":"public-culling-equal-guard-span","path":"src/culling.ts","before":"margin<=right-left","after":"margin<right-left","tests":["culling-exception-witness.test.mjs"]},
  {"id":"public-culling-cached-nonmonotone","path":"src/culling.ts","before":"if(ascending===false)return [start,end];","after":"if(ascending===false&&Boolean(0))return [start,end];","tests":["culling-exception-witness.test.mjs"]},
  {"id":"public-culling-left-guard-open","path":"src/culling.ts","before":"return x>=lo||probe(x)>=leftGuard;","after":"return x>=lo||probe(x)>leftGuard;","tests":["culling-sampling-witness.test.mjs"]},
  {"id":"public-culling-right-guard-open","path":"src/culling.ts","before":"return x>hi&&probe(x)>rightGuard;","after":"return x>hi&&probe(x)>=rightGuard;","tests":["culling-sampling-witness.test.mjs"]},
  {"id":"public-area-fill-unsampled","path":"src/series.ts","before":"const polygon=areaPolygon(coordinates,base);","after":"const polygon=areaPolygon(project(series.data,from,end,context),base);","tests":["culling-sampling-witness.test.mjs"]},
  {"id":"minmax-segmented-last-equal-extrema","path":"src/sampling.ts","before":"    if(v<lo){min=i;lo=v;}if(v>hi){max=i;hi=v;}\n  });\n  return {min,max};","after":"    if(v<=lo){min=i;lo=v;}if(v>=hi){max=i;hi=v;}\n  });\n  return {min,max};","tests":["minmax-segment-witness.test.mjs"]},
  {"id":"minmax-segmented-last-row","path":"src/sampling.ts","before":"visitSegmentedRows(data,from+1,to,(i,_x,v)=>{","after":"visitSegmentedRows(data,from+1,to-1,(i,_x,v)=>{","tests":["minmax-segment-witness.test.mjs"]},
  {"id":"sampling-fragmented-gap-order","path":"src/sampling.ts","before":"if(start>previous)selected.push(previous);","after":"if(start>previous)selected.push(start-1);","tests":["minmax-segment-witness.test.mjs"]},
  {"id":"sampling-fragmented-tail","path":"src/sampling.ts","before":"if(previous<data.length)selected.push(previous);","after":"if(previous<data.length&&Boolean(0))selected.push(previous);","tests":["minmax-segment-witness.test.mjs"]},
  {"id":"fragmented-contour-mark-kind-validation","path":"src/hit-storage.ts","before":"((count===1)!==(mark.type==='dots'))||runIndex>=starts.length","after":"runIndex>=starts.length","tests":["fragmented-contour-witness.test.mjs"]},
  {"id":"row-selection-bitmap-capacity","path":"src/row-mask.ts","before":"if(mask.count>upper)throw new RangeError('Invalid row selection capacity');","after":"if(mask.count>upper&&Boolean(0))throw new RangeError('Invalid row selection capacity');","tests":["row-selection-witness.test.mjs"]},
  {"id":"row-selection-bitmap-compaction","path":"src/row-mask.ts","before":"return compactRowSelection(mask);","after":"return mask;","tests":["row-selection-witness.test.mjs"]},
  {"id":"row-selection-sink-open","path":"src/row-mask.ts","before":"}finally{open=false;}\n    return new RowMask(length,words);","after":"}finally{open=true;}\n    return new RowMask(length,words);","tests":["row-selection-witness.test.mjs"]},
  {"id":"mapped-primitive-packed-ordinal","path":"src/hit-storage.ts","before":"const j=(vertices?vertices[i]!:i)*stride,x=c[j]!,y=c[j+1]!;","after":"const j=(vertices&&mark.type==='polyline'?vertices[i]!:i)*stride,x=c[j]!,y=c[j+1]!;","tests":["mapped-hit-witness.test.mjs"]},
  {"id":"mapped-invalid-later-row","path":"src/hit-storage.ts","before":"if(y===null||y===undefined)throw new RangeError('Pick mapping must reference a non-null point');\n    length++;","after":"if(length===0&&(y===null||y===undefined))throw new RangeError('Pick mapping must reference a non-null point');\n    length++;","tests":["mapped-hit-witness.test.mjs"]},
  {"id":"mapped-borrowed-view","path":"src/hit-storage.ts","before":"const indices=owned&&mapping.byteOffset===0&&mapping.byteLength===mapping.buffer.byteLength?mapping:new Uint32Array(mapping);","after":"const indices=owned||mapping.byteOffset!==0?mapping:new Uint32Array(mapping);","tests":["mapped-hit-witness.test.mjs"]},
  {"id":"directory-refresh-full-rescan","path":"src/hit-directory.ts","before":"  const next=previous.slice();\n  for(const block of dirty)next[block]=minimum(bins,block);\n  return next;","after":"  return buildBucketDirectory(bins);","tests":["hit-directory-refresh.test.mjs"]},
  {"id":"dense-total-budget-ignored","path":"src/hit-dense.ts","before":"this.#points+count<=DENSE_CELL_MAX","after":"count<=DENSE_CELL_MAX","tests":["dense-cell-budget.test.mjs"]},
  {"id":"dense-total-budget-equality","path":"src/hit-dense.ts","before":"this.#points+count<=DENSE_CELL_MAX","after":"this.#points+count<DENSE_CELL_MAX","tests":["dense-cell-budget.test.mjs"]},
  {"id":"dense-total-budget-charge-failed","path":"src/hit-dense.ts","before":"if(cell)this.#points+=count;","after":"this.#points+=count;","tests":["dense-cell-budget.test.mjs"]},
  {"id":"duplicate-rect-height","path":"src/hit-runs.ts","before":"&&Object.is(a.height,b.height)","after":"","tests":["hit-run-contract-witness.test.mjs"]},
  {"id":"duplicate-sector-start","path":"src/hit-runs.ts","before":"&&Object.is(a.startAngle,b.startAngle)","after":"","tests":["hit-run-contract-witness.test.mjs"]},
  {"id":"duplicate-sector-inner","path":"src/hit-runs.ts","before":"b.kind==='sector'&&Object.is(a.innerRadius,b.innerRadius)","after":"b.kind==='sector'","tests":["hit-run-contract-witness.test.mjs"]},
  {"id":"duplicate-sector-outer","path":"src/hit-runs.ts","before":"&&Object.is(a.outerRadius,b.outerRadius)","after":"","tests":["hit-run-contract-witness.test.mjs"]},
  {"id":"duplicate-resume-omit-interval","path":"src/hit-runs.ts","before":"retainedDuplicateRanges(old.ranges,lo,start),start,last","after":"retainedDuplicateRanges(old.ranges,lo,start).slice(2),start,last","tests":["hit-run-contract-witness.test.mjs"]},
  {"id":"public-hit-closed-rectangle-far-boundary","path":"src/hit.ts","before":"  if(g.kind==='point')return false;\n  const w=","after":"  if(g.kind==='rect'&&(x0===right||y0===bottom))return true;\n  if(g.kind==='point')return false;\n  const w=","tests":["clipped-hit-witness.test.mjs"]},
  {"id":"public-hit-partition-nearest","path":"src/hit.ts","before":"for(const grid of grids){const hit=grid.hitTest(x,y,best?.distance??tolerance);if(hit)best=hit;}","after":"for(const grid of grids){const hit=grid.hitTest(x,y,tolerance);if(hit)best=hit;}","tests":["clipped-hit-witness.test.mjs"]},
  {"id":"public-sector-signed-cardinal-projection","path":"src/affine-fallback.ts","before":"const dot=add(multiply(dx,du),multiply(dy,dv));","after":"let dot=add(multiply(dx,du),multiply(dy,dv));\n  if((u===0||v===0)&&dot.n<0n)dot=absDyadic(dot);","tests":["radial-cardinal-witness.test.mjs"]},
  {"id":"public-affine-underflow-zero-sign","path":"src/affine-fallback.ts","before":"if(exponent< -1075)return negative?-0:0;","after":"if(exponent< -1075)return 0;","tests":["signed-zero-projection.test.mjs"]},
  {"id":"public-affine-tie-zero-sign","path":"src/affine-fallback.ts","before":"return negative?-value:value;","after":"return negative&&value!==0?-value:value;","tests":["signed-zero-projection.test.mjs"]},
  {"id":"public-viewport-pair-error-kind","path":"src/viewport.ts","before":"if(!Array.isArray(viewport)||viewport.length!==2)throw new TypeError('Viewport must be a pair');","after":"if(!Array.isArray(viewport)||viewport.length!==2)throw new RangeError('Viewport must be a pair');","tests":["viewport-update-witness.test.mjs"]},
  {"id":"public-viewport-invalid-render","path":"src/engine.ts","before":"        const candidate=owned.build(next,current);","after":"        let candidate:B;try{candidate=owned.build(next,current);}catch(error){if(error instanceof RangeError&&error.message==='Viewport must ascend within the full domain')owned.renderer.render(current!.scene);throw error;}","tests":["viewport-update-witness.test.mjs"]},
  {"id":"public-viewport-best-tie","path":"src/viewport.ts","before":"if(best===undefined||error<bestError){best=viewport;bestError=error;}","after":"if(best===undefined||error<=bestError){best=viewport;bestError=error;}","tests":["viewport-solver-witness.test.mjs"]},
  {"id":"public-viewport-best-last","path":"src/viewport.ts","before":"if(best===undefined||error<bestError){best=viewport;bestError=error;}","after":"if(best===undefined||Number.isFinite(error)){best=viewport;bestError=error;}","tests":["viewport-solver-witness.test.mjs"]},
  {"id":"public-viewport-tolerance-equality","path":"src/viewport.ts","before":"if(bestError<=tolerance)break;","after":"if(bestError<tolerance)break;","tests":["viewport-solver-witness.test.mjs"]},
  {"id":"public-wheel-line-units","path":"src/navigation.ts","before":"event.deltaMode===1?16:","after":"event.deltaMode===1?1:","tests":["wheel-contract-witness.test.mjs"]},
  {"id":"public-wheel-page-height","path":"src/navigation.ts","before":"event.deltaMode===2?frame.height:1","after":"event.deltaMode===2?frame.width:1","tests":["wheel-contract-witness.test.mjs"]},
  {"id":"public-wheel-clamp","path":"src/navigation.ts","before":"Math.exp(Math.max(-4,Math.min(4,-delta*owned.sensitivity)))","after":"Math.exp(Math.max(-8,Math.min(8,-delta*owned.sensitivity)))","tests":["wheel-contract-witness.test.mjs"]},
  {"id":"public-wheel-consumer-recovery","path":"src/navigation.ts","before":"try{if(owner===owned)owned.onChange(Object.freeze({reason,viewport,frame,...details}));}finally{publishing=false;}","after":"if(owner===owned)owned.onChange(Object.freeze({reason,viewport,frame,...details}));publishing=false;","tests":["wheel-contract-witness.test.mjs"]},
  {"id":"public-resize-observed-target","path":"src/navigation.ts","before":"entries.find(e=>e.target===owned.element)","after":"entries[0]","tests":["resize-contract-witness.test.mjs"]},
  {"id":"public-resize-report-before-callback","path":"src/navigation.ts","before":"last=Object.freeze({width,height});owned.onResize(last);","after":"const next=Object.freeze({width,height});owned.onResize(next);last=next;","tests":["resize-contract-witness.test.mjs"]},
  {"id":"public-observer-all-errors","path":"src/events.ts","before":"catch(error){errors.push(error);}","after":"catch(error){if(!errors.length)errors.push(error);}","tests":["event-contract-witness.test.mjs"]},
  {"id":"public-interaction-detach-before-host-cleanup","path":"src/interaction.ts","before":"    if(!owner)return;owner=undefined;\n    const errors:unknown[]=[];\n    try{\n      for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}\n      errors.push(...leave('destroy'),","after":"    if(!owner)return;\n    const errors:unknown[]=[];\n    try{\n      for(const cleanup of cleanups.splice(0))try{cleanup();}catch(error){errors.push(error);}\n      owner=undefined;\n      errors.push(...leave('destroy'),","tests":["event-contract-witness.test.mjs"]},
  {"id":"public-mixed-append-old-offset","path":"src/data-update.ts","before":"const j=from+i,p=","after":"const j=old instanceof ColumnarData?from+i:i,p=","tests":["mixed-append-witness.test.mjs"]},
  {"id":"public-mixed-append-discarded-old-read","path":"src/data-update.ts","before":"    let hasSize=false;","after":"    if(!(old instanceof ColumnarData))for(let i=0;i<Math.min(from,old.length);i++)void old[i]?.x;\n    let hasSize=false;","tests":["mixed-append-witness.test.mjs"]},
  {"id":"public-named-log-missing-ticks","path":"src/scene.ts","before":"ticks:positionedAxisTicks(draft,side,position,theme,labelLayout,metrics,cornerFilter)","after":"ticks:!primary&&draft.view.kind==='log'?Object.freeze([]):positionedAxisTicks(draft,side,position,theme,labelLayout,metrics,cornerFilter)","tests":["named-axis-witness.test.mjs"]},
  {"id":"public-named-axis-offset-error-kind","path":"src/scene.ts","before":"throw new RangeError('Invalid or duplicate value axis offset');","after":"throw new TypeError('Invalid or duplicate value axis offset');","tests":["named-axis-witness.test.mjs"]},
  {"id":"public-extension-rectangle-tail","path":"src/series.ts","before":"for(let i=0;i<mark.coordinates.length;i+=4) {","after":"for(let i=0;i<4;i+=4) {","tests":["extension-contract-witness.test.mjs"]},
  {"id":"public-extension-y-padding","path":"src/scene.ts","before":"plan.padding=Math.max(plan.padding,yp);","after":"plan.padding=Math.max(plan.padding,isBuiltInSeries(definition)?yp:0);","tests":["extension-contract-witness.test.mjs"]},
  {"id":"public-unqueried-frame-stale","path":"src/engine.ts","before":"current=candidate;frame=frameOf(candidate.scene);index=undefined;","after":"current=candidate;frame=index!==undefined?frameOf(candidate.scene):frame!;index=undefined;","tests":["stream-hit.test.mjs","stream-scatter-grid.test.mjs"]},
  {"id":"public-radial-invalid-render","path":"src/engine.ts","before":"        const candidate=owned.build(next,current);","after":"        let candidate:B;try{candidate=owned.build(next,current);}catch(error){if(current?.scene.coordinateSystem==='radial')owned.renderer.render(current.scene);throw error;}","tests":["radial.test.mjs"]},
  {"id":"public-radial-value-error-kind","path":"src/radial.ts","before":"throw new RangeError('Radial value must be finite and nonnegative');","after":"throw new TypeError('Radial value must be finite and nonnegative');","tests":["radial.test.mjs"]},
  {"id":"stack-fifo-retained-y-scan","path":"src/stack-fifo.ts","before":"  let expired=0;","after":"  for(let i=0;i<overlap.count;i++)void data.yAt(i);\n  let expired=0;","tests":["stack-fifo.test.mjs"]},
  {"id":"ordered-warm-ordinal-alias","path":"src/ordered-stack.ts","before":"c.ids[c.row]=ordinal;c.row+=c.step;","after":"c.ids[c.row]=previousSources&&ordinal!==INDEPENDENT_X?0:ordinal;c.row+=c.step;","tests":["algorithm-oracles.test.mjs"]},
  {"id":"public-label-collision-ordinal","path":"src/scene.ts","before":"if(!spec.format && new Set(labels).size!==labels.length) labels=values.map(String);","after":"if(!spec.format && new Set(labels).size!==labels.length) labels=values.map((_,i)=>String(i));","tests":["core.test.mjs"]},
  {"id":"public-label-wrong-magnitude","path":"src/scene.ts","before":"return String(Number.isFinite(rounded) ? rounded : n);","after":"return String((Number.isFinite(rounded) ? rounded : n)/2);","tests":["core.test.mjs"]},
  {"id":"public-stack-axis-slots","path":"src/bar-layout.ts","before":"let axisSlots = stacksByAxis.get(axis);\n    if (!axisSlots) { axisSlots = new Map(); stacksByAxis.set(axis, axisSlots); }","after":"let axisSlots = stacksByAxis.get(\"primary\");\n    if (!axisSlots) { axisSlots = new Map(); stacksByAxis.set(\"primary\", axisSlots); }","tests":["stack-contract-witness.test.mjs"]},
  {"id":"public-stack-cache-axis","path":"src/bar-layout.ts","before":"const axis=series.yAxis===undefined?'primary':series.yAxis;","after":"const axis=\"primary\";","tests":["stack-contract-witness.test.mjs"]},
  {"id":"public-stack-tail-gap-ordinal","path":"src/stack-fifo.ts","before":"totals.append(undefined,y,endpoints,out,i-overlap.count);","after":"totals.append(undefined,y,endpoints,out,out/2-retained);","tests":["stack-contract-witness.test.mjs"]},
  {"id":"public-log-inverse-lower-overflow","path":"src/scales.ts","before":"const t=strictAffine(position,c,d,0,1,this.#invertMode);","after":"const t=(position-c)/(d-c);","tests":["log-projection-witness.test.mjs"]},
  {"id":"public-log-inverse-upper-overflow","path":"src/scales.ts","before":"this.#at(strictAffine(position,d,c,0,1,this.#reverseInvertMode),true);","after":"this.#at((position-d)/(c-d),true);","tests":["log-projection-witness.test.mjs"]},
  {"id":"public-calendar-grid-20ms","path":"src/scales.ts","before":"  1,2,5,10,20,50,100,200,500,","after":"  1,2,5,10,50,100,200,500,","tests":["calendar-grid-witness.test.mjs"]},
  {"id":"public-calendar-biweekly-origin","path":"src/scales.ts","before":"anchor=duration>=7*DAY_MS?BigInt(4*DAY_MS):0n","after":"anchor=duration===7*DAY_MS?BigInt(4*DAY_MS):0n","tests":["calendar-grid-witness.test.mjs"]},
  {"id":"public-calendar-month-midnight","path":"src/scales.ts","before":"start.getUTCDate()===1&&a%DAY_MS===0?0:1","after":"start.getUTCDate()===1?0:1","tests":["calendar-grid-witness.test.mjs"]},
  {"id":"public-nice-fallback-interior","path":"src/scales.ts","before":"return result.length>=2?result:scale.ticks(count);","after":"return result.length>=2?result:[a,b];","tests":["nice-ticks.test.mjs"]},
  {"id":"public-svg-rect-y","path":"src/svg.ts","before":"{x:c[i]!,y:c[i+1]!,width:c[i+2]!,height:c[i+3]!}","after":"{x:c[i]!,y:c[i+1]!+1,width:c[i+2]!,height:c[i+3]!}","tests":["svg-contract-witness.test.mjs"]},
  {"id":"public-svg-bubble-center","path":"src/svg-path.ts","before":"const x=c[i]!,y=String(c[i+1]!),r=c[i+2]!,a=x-r,b=x+r;","after":"const x=c[i]!,y=String(c[i+1]!+1),r=c[i+2]!,a=x-r,b=x+r;","tests":["svg-contract-witness.test.mjs"]},
  {"id":"public-svg-early-size","path":"src/svg.ts","before":"const doc=svg.ownerDocument;\n  // Prepare and validate everything off-DOM.","after":"const doc=svg.ownerDocument;sizeTarget(svg,scene);\n  // Prepare and validate everything off-DOM.","tests":["svg-contract-witness.test.mjs"]},
  {"id":"public-svg-retained-early-size","path":"src/svg.ts","before":"checkTarget(svg);const doc=svg.ownerDocument;\n      const previous=","after":"checkTarget(svg);const doc=svg.ownerDocument;sizeTarget(svg,scene);\n      const previous=","tests":["svg-contract-witness.test.mjs"]},
  {"id":"public-canvas-rounded-dpr","path":"src/canvas.ts","before":"ctx.setTransform(sx,0,0,sy,0,0);","after":"ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);","tests":["canvas.test.mjs"]},
  {"id":"public-canvas-failed-clip-restore","path":"src/canvas.ts","before":"    } finally {ctx.restore();}\n  } finally {\n    // The current path","after":"    } catch(error){throw error;}\n    ctx.restore();\n  } finally {\n    // The current path","tests":["canvas.test.mjs"]},
  {"id":"public-scatter-radius","path":"src/hit.ts","before":"case 'circle':return circleDistance(x,y,g.x,g.y,g.radius);","after":"case 'circle':return circleDistance(x,y,g.x,g.y,g.radius+1);","tests":["stream-contract-witness.test.mjs"]},
  {"id":"public-destroyed-frame","path":"src/engine.ts","before":"getFrame(){active();return frame!;}","after":"getFrame(){return frame!;}","tests":["lifecycle.test.mjs"]},
  {"id":"public-observer-error","path":"src/engine.ts","before":"if(errors.length)throw new ChartEventError('update',errors);","after":"if(errors.length&&Boolean(0))throw new ChartEventError('update',errors);","tests":["lifecycle.test.mjs"]},
  {"id":"public-render-before-commit","path":"src/engine.ts","before":"owned.renderer.render(candidate.scene);","after":"current=candidate;frame=frameOf(candidate.scene);index=undefined;owned.renderer.render(candidate.scene);","tests":["lifecycle.test.mjs"]},
  {"id":"public-stale-index","path":"src/engine.ts","before":"current=candidate;frame=frameOf(candidate.scene);index=undefined;","after":"current=candidate;frame=frameOf(candidate.scene);","tests":["sampling.test.mjs"]},
  {"id":"public-scheduler-latest","path":"src/frame-updater.ts","before":"if(pending){pending.payload=payload;return;}","after":"if(pending){return;}","tests":["frame-updater.test.mjs"]},
  {"id":"public-scheduler-cancel-order","path":"src/frame-updater.ts","before":"const payload=detach(ticket);\n    // Detach before cancellation: even an already-dispatched callback is stale.\n    if(cancelFrame&&ticket.handle!==undefined)cancelFrame(ticket.handle);\n    return payload;","after":"if(cancelFrame&&ticket.handle!==undefined)cancelFrame(ticket.handle);\n    return detach(ticket);","tests":["frame-updater.test.mjs"]},
  {"id":"public-scheduler-cancel-commits","path":"src/frame-updater.ts","before":"cancel():void {take(owner?.cancel);},","after":"cancel():void {const payload=take(owner?.cancel);if(payload)commit(payload);},","tests":["frame-updater.test.mjs"]},
  {"id":"public-scheduler-host-receiver","path":"src/frame-updater.ts","before":"return {request:globalThis.requestAnimationFrame.bind(globalThis),cancel:globalThis.cancelAnimationFrame.bind(globalThis)};","after":"return {request:globalThis.requestAnimationFrame,cancel:globalThis.cancelAnimationFrame};","tests":["frame-updater.test.mjs"]},
  {"id":"public-append-retained-offset","path":"src/data-update.ts","before":"const sourceIndex=from+i;","after":"const sourceIndex=i;","tests":["data-update.test.mjs"]},
  {"id":"public-replace-input-array","path":"src/data-update.ts","before":"const next=spec.series.slice();","after":"const next=spec.series as SeriesSpec[];","tests":["data-update.test.mjs"]},
  {"id":"datum-jump-invalid","path":"src/datum-navigator.ts","before":"set(owner.nodes.input,'aria-invalid','true');text(owner.nodes.status,owner.labels.invalid);","after":"set(owner.nodes.input,'aria-invalid','false');text(owner.nodes.status,owner.labels.invalid);","tests":["datum-navigator.test.mjs"]},
  {"id":"source-jump-invalid","path":"src/source-table.ts","before":"owned.nodes.input.setAttribute('aria-invalid','true');","after":"owned.nodes.input.setAttribute('aria-invalid','false');","tests":["source-table.test.mjs"]},
  {"id":"datum-jump-preserve-error","path":"src/datum-navigator.ts","before":"const draft=nodes.input.valueAsNumber,invalid=preserveDraft&&","after":"const draft=nodes.input.valueAsNumber,invalid=Boolean(0)&&preserveDraft&&","tests":["datum-navigator.test.mjs"]},
  {"id":"source-jump-preserve-error","path":"src/source-table.ts","before":"const draft=nodes.input.valueAsNumber,invalid=preserveDraft&&","after":"const draft=nodes.input.valueAsNumber,invalid=Boolean(0)&&preserveDraft&&","tests":["source-table.test.mjs"]},
  {"id":"dom-install-rollback","path":"src/dom-lifecycle.ts","before":"cleanups.push(off);\n  try{install();}","after":"try{install();cleanups.push(off);}","tests":["interaction.test.mjs","navigation.test.mjs"]},
  {"id":"dom-install-destroyed","path":"src/dom-lifecycle.ts","before":"if(!current()){off();throw new Error(message);}\n}\n/** A synchronous subscription","after":"if(!current())throw new Error(message);\n}\n/** A synchronous subscription","tests":["interaction.test.mjs","navigation.test.mjs"]},
  {"id":"dom-subscribe-destroyed","path":"src/dom-lifecycle.ts","before":"const off=subscribe();\n  if(!current()){off();throw new Error(message);}","after":"const off=subscribe();\n  if(!current())throw new Error(message);","tests":["interaction.test.mjs","navigation.test.mjs"]},
  {
    "id": "kahan-correction",
    "path": "src/stack-totals.ts",
    "before": "const adjusted=Math.abs(value)-page[lane+1]!;",
    "after": "const adjusted=Math.abs(value);",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "overflow",
    "path": "src/stack-totals.ts",
    "before": "if(!Number.isFinite(next))throw new RangeError('Stack total must be finite (overflow)');",
    "after": "if(false&&!Number.isFinite(next))throw new RangeError('Stack total must be finite (overflow)');",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "zero-lane",
    "path": "src/stack-totals.ts",
    "before": "const negative=value<0,lane=row*LANES+(negative?2:0);",
    "after": "const negative=value<=0,lane=row*LANES+(negative?2:0);",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "ordered-shared",
    "path": "src/ordered-stack.ts",
    "before": "const ordinal=matches>1?shared++:INDEPENDENT_X;",
    "after": "const ordinal=matches>2?shared++:INDEPENDENT_X;",
    "tests": [
      "mutation-targets.test.mjs"
    ]
  },
  {
    "id": "ordered-touch",
    "path": "src/ordered-stack.ts",
    "before": "ranges[i-1]!.max<range.min",
    "after": "ranges[i-1]!.max<=range.min",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "ordered-zero",
    "path": "src/ordered-stack.ts",
    "before": "out[offset+1]=value===0?0:value;",
    "after": "out[offset+1]=value;",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "directory-minimum",
    "path": "src/hit-directory.ts",
    "before": "first<min)min=first;",
    "after": "first>min)min=first;",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "directory-skip",
    "path": "src/hit-directory.ts",
    "before": "known[block]!>=base",
    "after": "known[block]!<base",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "directory-refresh",
    "path": "src/hit-directory.ts",
    "before": "for(const block of dirty)next[block]=minimum(bins,block);",
    "after": "for(const block of dirty)next[block]=previous[block]!;",
    "tests": [
      "algorithm-oracles.test.mjs"
    ]
  },
  {
    "id": "ring-epoch",
    "path": "src/ring-buffer.ts",
    "before": "a.epoch!==b.epoch||b.end<=a.end",
    "after": "b.end<=a.end",
    "tests": [
      "algorithm-oracles.test.mjs",
      "detached-stream-seed.test.mjs"
    ]
  },
  {
    "id": "fifo-tail",
    "path": "src/stack-alignment.ts",
    "before": "for(let j=overlap.count;j<first.length;j++)",
    "after": "for(let j=first.length;j<first.length;j++)",
    "tests": [
      "stack-fifo.test.mjs"
    ]
  },
  {
    "id": "fifo-extent",
    "path": "src/stack-fifo.ts",
    "before": "if(expired===0&&old.extent){",
    "after": "if(old.extent){",
    "tests": [
      "stack-fifo.test.mjs",
      "stack-contract-witness.test.mjs"
    ]
  },
  {
    "id": "stack-projection-lineage",
    "path": "src/geometry-cache.ts",
    "before": "index===0||Object.is(value,b[index])",
    "after": "index===0||index===a.length-1||Object.is(value,b[index])",
    "tests": [
      "stack-stream-grid.test.mjs"
    ]
  },
  {
    "id": "stack-exact-lineage",
    "path": "src/geometry-cache.ts",
    "before": "a.every((value,index)=>Object.is(value,b[index]));",
    "after": "a.every((value,index)=>index===a.length-1||Object.is(value,b[index]));",
    "tests": [
      "mutation-targets.test.mjs"
    ]
  },
  {
    "id": "layout-density-gap",
    "path": "src/scene.ts",
    "before": "Math.abs(position-last)>=tickSpacing",
    "after": "Math.abs(position-last)>=tickSpacing/2",
    "tests": [
      "adaptive-grid.test.mjs"
    ]
  },
  {
    "id": "layout-rotated-height",
    "path": "src/axis-label-layout.ts",
    "before": "height:metric.width*s+metric.height*c",
    "after": "height:metric.width*c+metric.height*s",
    "tests": [
      "axis-label-rotation.test.mjs"
    ]
  },
  {
    "id": "layout-hidden-band",
    "path": "src/axis-label-layout.ts",
    "before": "const band=Math.max(stroke/2,any?gap+extent:0);",
    "after": "const band=Math.max(stroke/2,gap+extent);",
    "tests": [
      "axis-layout-audit.test.mjs"
    ]
  },
  {
    "id": "layout-pinch-midpoint",
    "path": "src/viewport.ts",
    "before": "transformedWindow(axis,full,a,b,factor,sourceFraction,targetFraction);",
    "after": "transformedWindow(axis,full,a,b,factor,sourceFraction,sourceFraction);",
    "tests": [
      "layout-pinch.test.mjs"
    ]
  },
  {
    "id": "layout-pinch-cancel",
    "path": "src/navigation.ts",
    "before": "if(result===undefined||!valid())return;\n    rebase(old);",
    "after": "if(result===undefined||!valid()){rebase(old);return;}\n    rebase(old);",
    "tests": [
      "pinch-navigation.test.mjs"
    ]
  },
  {
    "id": "layout-pinch-capture",
    "path": "src/navigation.ts",
    "before": "if(old.second===undefined||previewing||captureBusy){endGesture(owned.target);return;}",
    "after": "if(old.second===undefined||captureBusy){endGesture(owned.target);return;}",
    "tests": [
      "pinch-navigation.test.mjs"
    ]
  },
  {
    "id": "log-local-recovery",
    "path": "src/viewport.ts",
    "before": "if(axis.kind==='log')return localLogWindow(axis,full.domain,factor,sourceFraction,targetFraction);",
    "after": "if(axis.kind==='log')return interval(axis,full,start,span);",
    "tests": [
      "log-viewport-precision.test.mjs"
    ]
  },
  {
    "id": "log-virtual-anchor",
    "path": "src/viewport.ts",
    "before": "(viewport,range)=>logAnchorError(axis,viewport,range,sourcePixel,position),Math.abs(sourcePixel-position)",
    "after": "(viewport,range)=>Math.abs(numericScale('log',viewport,range).map(numericScale('log',axis.domain,originalRange).invert(sourcePixel))-position),Math.abs(sourcePixel-position)",
    "tests": [
      "log-viewport-precision.test.mjs"
    ]
  },
  {
    "id": "scale-affine-underflow",
    "path": "src/scales.ts",
    "before": "if(t<MIN_NORMAL)return exactAffine(value,a,b,c,d);\n  if(t===1)return d;",
    "after": "if(t<0)return exactAffine(value,a,b,c,d);\n  if(t===1)return d;",
    "tests": [
      "scale-projection-precision.test.mjs"
    ]
  },
  {
    "id": "scale-time-rounding",
    "path": "src/scales.ts",
    "before": "return exactEpochAffine(position,a,b,c,d)||0;",
    "after": "return Math.round(this.#linear.invert(position))||0;",
    "tests": [
      "scale-projection-precision.test.mjs"
    ]
  },
  {
    "id": "scale-offscreen-underflow",
    "path": "src/viewport.ts",
    "before": "if(Number.isFinite(p)&&!risky)return p;",
    "after": "if(Number.isFinite(p))return p;",
    "tests": [
      "scale-projection-precision.test.mjs"
    ]
  },
  {
    "id": "log-forward-tail",
    "path": "src/scales.ts",
    "before": "const u=Math.min(.5,Math.max(0,logDistance(value,b)/this.#span));",
    "after": "const u=Math.min(.5,Math.max(0,1-t));",
    "tests": [
      "log-scale-precision.test.mjs"
    ]
  },
  {
    "id": "log-inverse-tail",
    "path": "src/scales.ts",
    "before": "this.#at(strictAffine(position,d,c,0,1,this.#reverseInvertMode),true);",
    "after": "this.#at(1-t,true);",
    "tests": [
      "log-scale-precision.test.mjs"
    ]
  },
  {
    "id": "log-subnormal-rounding",
    "path": "src/log-arithmetic.ts",
    "before": "if(value<2*MIN_NORMAL)return exactAffine(adjustment,0,1,value,2*value);",
    "after": "if(value<2*MIN_NORMAL)return value+value*adjustment;",
    "tests": [
      "log-scale-precision.test.mjs"
    ]
  },
  {
    "id": "log-exterior-origin",
    "path": "src/viewport.ts",
    "before": "const lower=value<a,origin=lower?c:d,end=lower?d:c;",
    "after": "const lower=true,origin=lower?c:d,end=lower?d:c;",
    "tests": [
      "log-extrapolation.test.mjs"
    ]
  },
  {
    "id": "log-residual-rounding",
    "path": "src/affine-fallback.ts",
    "before": "const numerator=add(multiply(subtract(candidateStart,decode(target)),denominator),multiply(candidatePixels,relative));\n  return Math.abs(roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e));",
    "after": "const numerator=add(multiply(candidateStart,denominator),multiply(candidatePixels,relative));\n  return Math.abs(roundQuotient(numerator.n,denominator.n,numerator.e-denominator.e)-target);",
    "tests": [
      "log-extrapolation.test.mjs"
    ]
  },
  {
    "id": "log-shared-reconstruction",
    "path": "src/viewport.ts",
    "before": "lo=scaledLogShift(a,start);hi=scaledLogShift(b,end);",
    "after": "lo=a+a*Math.expm1(start);hi=b+b*Math.expm1(end);",
    "tests": [
      "log-extrapolation.test.mjs"
    ]
  },
  {
    "id": "hit-disk-boundary",
    "path": "src/hit.ts",
    "before": "return exactRadialGap(x,y,cx,cy,r,inner);",
    "after": "return Math.max(0,gap);",
    "tests": [
      "hit-geometry-precision.test.mjs"
    ]
  },
  {
    "id": "hit-rect-boundary",
    "path": "src/hit.ts",
    "before": "if(gap===0)return Math.max(0,-sumResidual(origin,extent,end));",
    "after": "if(gap===0)return 0;",
    "tests": [
      "hit-geometry-precision.test.mjs"
    ]
  },
  {
    "id": "hit-rounded-clip",
    "path": "src/hit.ts",
    "before": "if((x1===plot.x&&sumResidual(g.x,w,x1)<0)||(y1===plot.y&&sumResidual(g.y,h,y1)<0))return true;",
    "after": "if((x1===plot.x&&sumResidual(g.x,w,x1)>0)||(y1===plot.y&&sumResidual(g.y,h,y1)>0))return true;",
    "tests": [
      "hit-geometry-precision.test.mjs"
    ]
  },
  {
    "id": "sector-ray-side",
    "path": "src/hit.ts",
    "before": "if(v===0)return Math.sign(u)*compareCoordinate(y,cy);",
    "after": "if(v===0)return 0;",
    "tests": [
      "sector-hit-precision.test.mjs"
    ]
  },
  {
    "id": "sector-edge-clamp",
    "path": "src/affine-fallback.ts",
    "before": "if(subtract(dot,multiply(norm,lo)).n<=0n)edge=lo;",
    "after": "if(subtract(dot,multiply(norm,lo)).n<=0n)edge={n:0n,e:0};",
    "tests": [
      "sector-hit-precision.test.mjs"
    ]
  },
  {
    "id": "sector-edge-recovery",
    "path": "src/hit.ts",
    "before": "return exactSectorEdgeGap(x,y,g.x,g.y,u,v,g.innerRadius,g.outerRadius);",
    "after": "return Math.hypot(dx,dy);",
    "tests": [
      "sector-hit-precision.test.mjs"
    ]
  },
  {
    "id": "grid-window-rounding",
    "path": "src/hit.ts",
    "before": "return tolerance===0?0:tolerance*(1+2**-20)+Number.MIN_VALUE;",
    "after": "return tolerance;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-window-gap-amplification",
    "path": "src/hit.ts",
    "before": "return tolerance===0?0:tolerance*(1+2**-20)+Number.MIN_VALUE;",
    "after": "return tolerance===0?0:tolerance*(1+Number.EPSILON)+Number.MIN_VALUE;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "radial-shared-boundary",
    "path": "src/radial.ts",
    "before": "const start=boundary;",
    "after": "const start=boundary+(planned-boundary);",
    "tests": ["radial-boundaries.test.mjs"]
  },
  {
    "id": "radial-full-sentinel",
    "path": "src/radial.ts",
    "before": "if((sweep===TAU&&start!==origin)||start+sweep>target)sweep=previousSweep(sweep);",
    "after": "if(start+sweep>target)sweep=previousSweep(sweep);",
    "tests": ["radial-boundaries.test.mjs"]
  },
  {
    "id": "radial-end-rounding",
    "path": "src/radial.ts",
    "before": "if((sweep===TAU&&start!==origin)||start+sweep>target)sweep=previousSweep(sweep);",
    "after": "if(sweep===TAU&&start!==origin)sweep=previousSweep(sweep);",
    "tests": ["radial-boundaries.test.mjs"]
  },
  {
    "id": "radial-exact-predecessor",
    "path": "src/radial.ts",
    "before": "return bits.getFloat64(0);",
    "after": "return sweep-Math.max(Number.MIN_VALUE,sweep*2**-53);",
    "tests": ["radial-boundaries.test.mjs"]
  },
  {
    "id": "radial-index-upper-bound",
    "path": "src/hit.ts",
    "before": "if(order>=0)lo=mid+1;else hi=mid;",
    "after": "if(order>0)lo=mid+1;else hi=mid;",
    "tests": ["radial-index.test.mjs"]
  },
  {
    "id": "radial-index-seam",
    "path": "src/hit.ts",
    "before": "if(lastDistance===0)return result(n-1,0);",
    "after": "if(lastDistance<0)return result(n-1,0);",
    "tests": ["radial-index.test.mjs"]
  },
  {
    "id": "radial-index-continuity",
    "path": "src/hit.ts",
    "before": "if(!sameSectorRing(g,first)||g.startAngle!==boundary||g.sweep>Math.PI/2)return undefined;",
    "after": "if(!sameSectorRing(g,first)||g.sweep>Math.PI/2)return undefined;",
    "tests": ["radial-index.test.mjs"]
  },
  {
    "id": "radial-index-fallback",
    "path": "src/hit.ts",
    "before": "return tolerance===0?undefined:scanRadialEdges(targets,first,last,x,y,dx,dy,centerDistance,tolerance,firstDistance,lastDistance,candidate,candidateDistance,boundedRays,origin);",
    "after": "return undefined;",
    "tests": ["radial-index.test.mjs"]
  },
  {
    "id": "radial-nearest-tie",
    "path": "src/hit.ts",
    "before": "if(value<nearest||(value===nearest&&i>winner)){nearest=value;winner=i;}",
    "after": "if(value<=nearest){nearest=value;winner=i;}",
    "tests": ["radial-nearest.test.mjs"]
  },
  {
    "id": "radial-nearest-edge-reuse",
    "path": "src/hit.ts",
    "before": "const right=rightDistance??sectorEdgeDistance(x,y,first,rightRay,dx,dy);",
    "after": "const right=sectorEdgeDistance(x,y,first,rightRay,dx,dy)+(rightDistance===undefined?0:0);",
    "tests": ["radial-nearest.test.mjs"]
  },
  {
    "id": "radial-nearest-edge-invalidation",
    "path": "src/hit.ts",
    "before": "rightRay=leftRay;rightSide=leftSide;rightDistance=leftDistance;",
    "after": "rightRay=leftRay;rightSide=leftSide;rightDistance=leftDistance??rightDistance;",
    "tests": ["radial-nearest.test.mjs"]
  },
  {
    "id": "radial-nearest-band-admission",
    "path": "src/hit.ts",
    "before": "if(leftSide>=0&&rightSide<=0){",
    "after": "if(leftSide<0&&rightSide>0){",
    "tests": ["radial-nearest.test.mjs"]
  },
  {
    "id": "radial-band-miss-rejection",
    "path": "src/hit.ts",
    "before": "if(boundedRays&&radialBandMiss(first,dx,dy,centerDistance,tolerance))return undefined;",
    "after": "if(false&&boundedRays&&radialBandMiss(first,dx,dy,centerDistance,tolerance))return undefined;",
    "tests": ["radial-band-miss.test.mjs"]
  },
  {
    "id": "radial-band-miss-margin",
    "path": "src/hit.ts",
    "before": "return gap-tolerance>scale*2**-20;",
    "after": "return gap-tolerance>0;",
    "tests": ["radial-band-miss.test.mjs"]
  },
  {
    "id": "radial-band-miss-scale",
    "path": "src/hit.ts",
    "before": "if(!(scale>=2**-970&&scale<=2**970&&Number.isFinite(d)))return false;",
    "after": "if(!(scale>0&&Number.isFinite(scale)&&Number.isFinite(d)))return false;",
    "tests": ["radial-band-miss.test.mjs"]
  },
  {
    "id": "radial-range-prune",
    "path": "src/hit.ts",
    "before": "if((hi<=candidate-1||lo>candidate)&&Math.min(leftDistance,rightDistance)-nearest>margin)return;",
    "after": "if(false&&(hi<=candidate-1||lo>candidate)&&Math.min(leftDistance,rightDistance)-nearest>margin)return;",
    "tests": ["radial-range-pruning.test.mjs"]
  },
  {
    "id": "radial-range-protect-direction",
    "path": "src/hit.ts",
    "before": "if((hi<=candidate-1||lo>candidate)&&Math.min(leftDistance,rightDistance)-nearest>margin)return;",
    "after": "if(Math.min(leftDistance,rightDistance)-nearest>margin)return;",
    "tests": ["radial-range-pruning.test.mjs"]
  },
  {
    "id": "radial-range-nearer-boundary",
    "path": "src/hit.ts",
    "before": "if((hi<=candidate-1||lo>candidate)&&Math.min(leftDistance,rightDistance)-nearest>margin)return;",
    "after": "if((hi<=candidate-1||lo>candidate)&&Math.max(leftDistance,rightDistance)-nearest>margin)return;",
    "tests": ["radial-range-pruning.test.mjs"]
  },
  {
    "id": "radial-canvas-full-turn",
    "path": "src/canvas.ts",
    "before": "const split=end-start>=tau,mid=split?start+sweep/2:start;",
    "after": "const split=false,mid=split?start+sweep/2:start;",
    "tests": ["canvas.test.mjs"]
  },
  {
    "id": "radial-canvas-inner-winding",
    "path": "src/canvas.ts",
    "before": "if(split)path.arc(x,y,inner,end,mid,true);",
    "after": "if(split)path.arc(x,y,inner,end,mid);",
    "tests": ["canvas.test.mjs"]
  },
  {
    "id": "radial-shared-cardinal",
    "path": "src/radial-angle.ts",
    "before": "if(a===3*Math.PI/2)return [0,-1];",
    "after": "if(a===3*Math.PI/2)return [Math.cos(a),Math.sin(a)];",
    "tests": ["radial-angle.test.mjs"]
  },
  {
    "id": "radial-canvas-explicit-ray",
    "path": "src/canvas.ts",
    "before": "path.moveTo(...sectorPoint(x,y,outer,start));",
    "after": "path.moveTo(x+outer*Math.cos(start),y+outer*Math.sin(start));",
    "tests": ["canvas.test.mjs"]
  },
  {
    "id": "radial-svg-explicit-ray",
    "path": "src/svg.ts",
    "before": "const [px,py]=sectorPoint(x,y,r,a);return",
    "after": "const [px,py]=sectorPoint(x,y,r,a);return Number.isFinite(px+py)?(x+r*Math.cos(a))+' '+(y+r*Math.sin(a)):",
    "tests": ["svg.test.mjs"]
  },
  {
    "id": "radial-marker-admission",
    "path": "src/datum-highlight.ts",
    "before": "if(sectorDistance(x,y,g)!==0)return undefined;",
    "after": "if(sectorDistance(x,y,g)<0)return undefined;",
    "tests": ["datum-highlight.test.mjs"]
  },
  {
    "id": "radial-svg-antipodal",
    "path": "src/svg.ts",
    "before": "const steps=sweep>3*Math.PI/2?4:sweep>3*Math.PI/4?2:1;",
    "after": "const steps=sweep>Math.PI?2:1;",
    "tests": ["svg.test.mjs"]
  },
  {
    "id": "radial-svg-full-quarter",
    "path": "src/svg.ts",
    "before": "for(let i=1;i<4;i++)commands.push(arc(r,(clockwise?i:4-i)*Math.PI/2,clockwise));",
    "after": "for(let i=2;i<4;i+=2)commands.push(arc(r,(clockwise?i:4-i)*Math.PI/2,clockwise));",
    "tests": ["svg.test.mjs"]
  },
  {
    "id": "radial-svg-local-basis",
    "path": "src/svg.ts",
    "before": "const local=Math.max(Math.abs(cx),Math.abs(cy))*2**-20>(inner>0?inner:outer);",
    "after": "const local=Math.max(Math.abs(cx),Math.abs(cy))*2**-20>outer&&inner===0;",
    "tests": ["svg.test.mjs"]
  },
  {
    "id": "radial-svg-local-translation",
    "path": "src/svg.ts",
    "before": "if(translation!==undefined)path.setAttribute('transform',translation);",
    "after": "if(translation!==undefined)path.setAttribute('transform','translate(0 0)');",
    "tests": ["svg.test.mjs"]
  },
  {
    "id": "radial-layout-fit",
    "path": "src/radial.ts",
    "before": "?nominal:exactFittingRadius(plot.x,plot.y,plot.width,plot.height,cx,cy,nominal);",
    "after": "?nominal:Math.max(nominal,exactFittingRadius(plot.x,plot.y,plot.width,plot.height,cx,cy,nominal));",
    "tests": ["radial-layout-precision.test.mjs"]
  },
  {
    "id": "radial-layout-far-residual",
    "path": "src/radial.ts",
    "before": "if(right===end&&sumResidual(center,radius,right)>Math.min(0,sumResidual(origin,span,end)))return false;",
    "after": "if(right===end&&sumResidual(center,radius,right)>Math.max(0,sumResidual(origin,span,end)))return false;",
    "tests": ["radial-layout-precision.test.mjs"]
  },
  {
    "id": "radial-layout-floor",
    "path": "src/affine-fallback.ts",
    "before": "return subtract(decode(radius),allowed).n>0n?positiveFloat(positiveBits(radius)-1n):radius;",
    "after": "return radius;",
    "tests": ["radial-layout-precision.test.mjs"]
  },
  {
    "id": "radial-exact-admission",
    "path": "src/radial.ts",
    "before": "const exact=max>0&&min/max<=total*2**-39?createExactRadialBoundaries(data,startAngle,TAU):undefined;",
    "after": "const exact=max>0&&min/max<=total*0-1?createExactRadialBoundaries(data,startAngle,TAU):undefined;",
    "tests": ["radial-prefix.test.mjs","radial-tail.test.mjs"]
  },
  {
    "id": "radial-exact-raw-total",
    "path": "src/affine-fallback.ts",
    "before": "total=add(total,decode(row.value));",
    "after": "total=add(total,decode(row.value<2**-1000?0:row.value));",
    "tests": ["radial-prefix.test.mjs"]
  },
  {
    "id": "radial-exact-absolute-rounding",
    "path": "src/affine-fallback.ts",
    "before": "return quotient(numerator);",
    "after": "return origin+roundQuotient(numerator-base,denominator,exponent)+(quotient(numerator)===0?0:0);",
    "tests": ["radial-prefix.test.mjs","radial-tail.test.mjs"]
  },
  {
    "id": "radial-exact-prefix",
    "path": "src/affine-fallback.ts",
    "before": "if(row.n!==0n)numerator+=(angle.n*row.n)<<BigInt(angleShift+row.e-total.e);",
    "after": "if(row.n!==0n)numerator=base+((angle.n*row.n)<<BigInt(angleShift+row.e-total.e));",
    "tests": ["radial-tail.test.mjs"]
  },
  {
    "id": "radial-exact-hidden-weight",
    "path": "src/affine-fallback.ts",
    "before": "if(!row.visible||row.value===0)continue;",
    "after": "if(row.value===0)continue;",
    "tests": ["radial-tail.test.mjs"]
  },
  {
    "id": "radial-quotient-stale-binade",
    "path": "src/affine-fallback.ts",
    "before": "if(n>=threshold){",
    "after": "if(n>=threshold&&unit===-1074){",
    "tests": ["radial-tail.test.mjs"]
  },
  {
    "id": "radial-quotient-subnormal",
    "path": "src/affine-fallback.ts",
    "before": "prepare(-1074);",
    "after": "prepare(-1073);",
    "tests": ["radial-tail.test.mjs"]
  },
  {
    "id": "radial-quotient-tie-even",
    "path": "src/affine-fallback.ts",
    "before": "if(twiceRemainder>divisor||(twiceRemainder===divisor&&(rounded&1n)!==0n))rounded++;",
    "after": "if(twiceRemainder>=divisor)rounded++;",
    "tests": ["radial-tail.test.mjs"]
  },
  {
    "id": "lttb-ambiguous-ranking",
    "path": "src/sampling.ts",
    "before": "if(best-second<=margin){",
    "after": "if(best-second< -margin){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-candidate-admission",
    "path": "src/sampling.ts",
    "before": "if(best-area<=margin&&rank(rawX,rawY))",
    "after": "if(best-area<=0&&rank(rawX,rawY))",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-anchor",
    "path": "src/affine-fallback.ts",
    "before": "dx=subtract(sumX??triangleCoordinate(sx),multiply(n,anchorX)),dy=subtract(sumY??triangleCoordinate(sy),multiply(n,anchorY));",
    "after": "dx=add(sumX??triangleCoordinate(sx),multiply(n,anchorX)),dy=add(sumY??triangleCoordinate(sy),multiply(n,anchorY));",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-earliest-exact-tie",
    "path": "src/affine-fallback.ts",
    "before": "if(score>best){\n      best=score;return true;",
    "after": "if(score>=best){\n      best=score;return true;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-integer-admission",
    "path": "src/affine-fallback.ts",
    "before": "let integer=true,sx=0,sy=0,count=0;\n  let sumX:Dyadic|undefined,sumY:Dyadic|undefined;",
    "after": "let integer=false,sx=0,sy=0,count=0;\n  let sumX:Dyadic|undefined=ZERO,sumY:Dyadic|undefined=ZERO;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-anchor-independent",
    "path": "src/affine-fallback.ts",
    "before": "let integer=true,sx=0,sy=0,count=0;\n  let sumX:Dyadic|undefined,sumY:Dyadic|undefined;",
    "after": "let integer=Number.isSafeInteger(ax)&&Number.isSafeInteger(ay),sx=0,sy=0,count=0;\n  let sumX:Dyadic|undefined=integer?undefined:ZERO,sumY:Dyadic|undefined=integer?undefined:ZERO;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-fractional-anchor-guard",
    "path": "src/affine-fallback.ts",
    "before": "if(Number.isSafeInteger(ax)&&Number.isSafeInteger(ay)){",
    "after": "if(true){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-integer-product-guard",
    "path": "src/affine-fallback.ts",
    "before": "Number.isSafeInteger(p)&&Number.isSafeInteger(q)&&Number.isSafeInteger(cross)",
    "after": "Number.isInteger(p)&&Number.isInteger(q)&&Number.isSafeInteger(cross)",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-integer-centroid-guard",
    "path": "src/affine-fallback.ts",
    "before": "Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&Number.isSafeInteger(nx)&&Number.isSafeInteger(ny)",
    "after": "Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&Number.isInteger(nx)&&Number.isInteger(ny)",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-x-independent",
    "path": "src/affine-fallback.ts",
    "before": "if(Number.isSafeInteger(x)&&Number.isSafeInteger(nx))sx=nx;",
    "after": "if(sumY===undefined&&Number.isSafeInteger(x)&&Number.isSafeInteger(nx))sx=nx;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-y-independent",
    "path": "src/affine-fallback.ts",
    "before": "if(Number.isSafeInteger(y)&&Number.isSafeInteger(ny))sy=ny;",
    "after": "if(sumX===undefined&&Number.isSafeInteger(y)&&Number.isSafeInteger(ny))sy=ny;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-x-guard",
    "path": "src/affine-fallback.ts",
    "before": "Number.isSafeInteger(x)&&Number.isSafeInteger(nx))sx=nx",
    "after": "Number.isSafeInteger(x)&&Number.isInteger(nx))sx=nx",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-centroid-y-guard",
    "path": "src/affine-fallback.ts",
    "before": "Number.isSafeInteger(y)&&Number.isSafeInteger(ny))sy=ny",
    "after": "Number.isSafeInteger(y)&&Number.isInteger(ny))sy=ny",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-integer-incumbent",
    "path": "src/affine-fallback.ts",
    "before": "best<0?undefined:triangleCoordinate(best)",
    "after": "best<0?undefined:ZERO",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-lattice-incumbent",
    "path": "src/affine-fallback.ts",
    "before": "if(best>0n)best<<=shift;",
    "after": "if(best>0n)best<<=0n;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-lattice-offset",
    "path": "src/affine-fallback.ts",
    "before": "constant<<=shift;",
    "after": "constant<<=0n;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-zero-displacement",
    "path": "src/affine-fallback.ts",
    "before": "if(zeroX&&zeroY)return zeroTriangleRank();",
    "after": "if(zeroX&&zeroY)return undefined;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-axis-x",
    "path": "src/affine-fallback.ts",
    "before": "if(zeroX){const rank=axisTriangleRank(ax);return x=>rank(x);}",
    "after": "if(zeroX){const rank=axisTriangleRank(ax);return (_x,y)=>rank(y);}",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-axis-y",
    "path": "src/affine-fallback.ts",
    "before": "if(zeroY){const rank=axisTriangleRank(ay);return (_x,y)=>rank(y);}",
    "after": "if(zeroY){const rank=axisTriangleRank(ay);return x=>rank(x);}",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-axis-rounded-tie",
    "path": "src/affine-fallback.ts",
    "before": "if(gap<bestGap)return false;",
    "after": "if(gap<=bestGap)return false;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-axis-same-side",
    "path": "src/affine-fallback.ts",
    "before": "if(value>=anchor?value<=best:value>=best)return false;",
    "after": "return false;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-axis-exact-tie",
    "path": "src/affine-fallback.ts",
    "before": "absDyadic(subtract(triangleCoordinate(best),a))).n<=0n",
    "after": "absDyadic(subtract(triangleCoordinate(best),a))).n<0n",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-product-sign",
    "path": "src/affine-fallback.ts",
    "before": "const difference=p-q;",
    "after": "const difference=p+q;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-product-cancelled-offset",
    "path": "src/affine-fallback.ts",
    "before": "cross=difference===0n?constant:",
    "after": "cross=difference===0n?0n:",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-product-alignment",
    "path": "src/affine-fallback.ts",
    "before": "difference<<BigInt(pe-exponent)",
    "after": "difference",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-product-exponent-guard",
    "path": "src/affine-fallback.ts",
    "before": "if(pe===qe&&p!==0n&&q!==0n){",
    "after": "if(p!==0n&&q!==0n){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-product-fusion-disabled",
    "path": "src/affine-fallback.ts",
    "before": "if(pe===qe&&p!==0n&&q!==0n){",
    "after": "if(pe===qe&&p!==0n&&q!==0n&&false){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-single-output",
    "path": "src/sampling.ts",
    "before": "if(start===0&&i===data.length){",
    "after": "if(start===0&&i===data.length&&Number.isNaN(i)){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-output-trim",
    "path": "src/sampling.ts",
    "before": "indices.byteLength===indices.buffer.byteLength?indices:indices.slice()",
    "after": "indices",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-output-start",
    "path": "src/sampling.ts",
    "before": "if(start===0&&i===data.length){",
    "after": "if(i===data.length){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-output-end",
    "path": "src/sampling.ts",
    "before": "if(start===0&&i===data.length){",
    "after": "if(start===0){",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-cached-runs",
    "path": "src/sampling.ts",
    "before": "if(runs!==undefined)return sampleCachedRuns(data,runs,options);",
    "after": "if(runs!==undefined&&Number.isNaN(data.length))return sampleCachedRuns(data,runs,options);",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-cached-gap",
    "path": "src/sampling.ts",
    "before": "if(start>previous)result[out++]=previous;",
    "after": "if(start>previous)result[out++]=start;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-cached-tail",
    "path": "src/sampling.ts",
    "before": "if(previous<length)result[out++]=previous;",
    "after": "if(previous<length)result[out++]=length-1;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-cached-trim",
    "path": "src/sampling.ts",
    "before": "return out===capacity?result:result.slice(0,out);",
    "after": "return result;",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "sampling-cached-empty",
    "path": "src/sampling.ts",
    "before": "return length===0?new Uint32Array(0):Uint32Array.of(0);",
    "after": "return new Uint32Array(0);",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "dense-prefix-clip",
    "path": "src/stream-geometry.ts",
    "before": "count+=Math.min(run.end,cutoff)-run.start;",
    "after": "count+=run.end-run.start;",
    "tests": ["stream-scatter.test.mjs"]
  },
  {
    "id": "dense-tail-clip",
    "path": "src/stream-geometry.ts",
    "before": "count+=run.end-Math.max(run.start,cutoff);",
    "after": "count+=run.end-run.start;",
    "tests": ["stream-scatter.test.mjs"]
  },
  {
    "id": "dense-tail-first",
    "path": "src/stream-geometry.ts",
    "before": "return {count,firstRun};",
    "after": "return {count,firstRun:0};",
    "tests": ["stream-scatter.test.mjs"]
  },
  {
    "id": "dense-boundary-admission",
    "path": "src/stream-geometry.ts",
    "before": "overlap.offset+data.length-overlap.count<=(oldRuns.length+runs.length)/4;",
    "after": "overlap.offset+data.length-overlap.count<0;",
    "tests": ["stream-scatter.test.mjs"]
  },
  {
    "id": "hit-direct-rank",
    "path": "src/hit-storage.ts",
    "before": "if(targets.rowRank!==undefined)return targets.rowRank(row);",
    "after": "if(targets.rowRank!==undefined&&Number.isNaN(row))return targets.rowRank(row);",
    "tests": ["compact-hits.test.mjs"]
  },
  {
    "id": "hit-run-rank-boundary",
    "path": "src/hit-storage.ts",
    "before": "if(runs[mid]!.end<=row)lo=mid+1;else hi=mid;",
    "after": "if(runs[mid]!.start<=row)lo=mid+1;else hi=mid;",
    "tests": ["compact-hits.test.mjs"]
  },
  {
    "id": "hit-run-rank-gap",
    "path": "src/hit-storage.ts",
    "before": "(run?Math.max(0,row-run.start):0)",
    "after": "(run?row-run.start:0)",
    "tests": ["compact-hits.test.mjs"]
  },
  {
    "id": "hit-window-rank-offset",
    "path": "src/hit-storage.ts",
    "before": "range.rowRank!(row)-start",
    "after": "range.rowRank!(row)",
    "tests": ["compact-hits.test.mjs"]
  },
  {"id":"fragmented-contour-admission","path":"src/stream-geometry.ts","before":"const surviving=offset<=count?oldSummary.visibleCount-countColumnarVisibleRange(source,0,offset):countColumnarVisibleRange(data,0,count);","after":"const surviving=0;","tests":["fragmented-stream-geometry.test.mjs"]},
  {"id":"fragmented-contour-ordinal-skip","path":"src/stream-geometry.ts","before":"let skip=oldSummary.visibleCount-surviving,oldMarkIndex=old.markStart,matched=0,failed=false;","after":"let skip=0,oldMarkIndex=old.markStart,matched=0,failed=false;","tests":["fragmented-stream-geometry.test.mjs"]},
  {"id":"fragmented-contour-mark-match","path":"src/stream-geometry.ts","before":"if(failed||matched!==surviving||oldMarkIndex!==old.markEnd)return undefined;","after":"if(failed||matched!==surviving)return undefined;","tests":["fragmented-stream-geometry.test.mjs"]},
  {"id":"committed-grid-cache-destination","path":"src/hit.ts","before":"const destination:HitGridCache=new WeakMap();","after":"const destination:HitGridCache=cache;","tests":["committed-hit-cache.test.mjs"]},
  {"id":"committed-grid-cache-unchanged","path":"src/hit.ts","before":"if(destination!==cache)destination.set(entry.key,cached);","after":"if(destination===cache)destination.set(entry.key,cached);","tests":["committed-hit-cache.test.mjs"]},
  {"id":"committed-grid-cache-after-render","path":"src/engine.ts","before":"        owned.renderer.render(candidate.scene);\n        // Only a successful renderer call may publish the new cache.\n        // Queries made by the renderer still see the committed frame;\n        // any grid they warmed is available to this cache transition.\n        owned.commitCache?.(current!,candidate);","after":"        owned.commitCache?.(current!,candidate);\n        owned.renderer.render(candidate.scene);","tests":["committed-hit-cache.test.mjs"]},
  {"id":"fragmented-hit-start","path":"src/hit-storage.ts","before":"starts[runIndex]=start;length+=count;","after":"starts[runIndex]=start+1;length+=count;","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"fragmented-hit-rank","path":"src/hit-storage.ts","before":"return prefix+(lo<starts.length?Math.max(0,row-starts[lo]!):0);","after":"return prefix+(lo<starts.length?row-starts[lo]!:0);","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"fragmented-hit-cold-mapping","path":"src/scene.ts","before":"hitTesting&&runs===undefined&&!fragmentedContourSource?{hitTesting:true}","after":"hitTesting&&runs===undefined?{hitTesting:true}","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"fragmented-hit-lazy-record","path":"src/hit-storage.ts","before":"starts[runIndex]=start;length+=count;ends[runIndex]=length;","after":"void data.at(start);starts[runIndex]=start;length+=count;ends[runIndex]=length;","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"fragmented-contour-hit-stride","path":"src/hit-storage.ts","before":"k=(i-(this.#ends[run-1]??0))*2*this.verticesPerStep;","after":"k=(i-(this.#ends[run-1]??0))*2;","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"fragmented-contour-hit-admission","path":"src/scene.ts","before":"fragmentedContourSource?fragmentedLineHits","after":"fragmentedContourSource&&Boolean(0)?fragmentedLineHits","tests":["packed-contour-mutation-witness.test.mjs"]},
  {"id":"contour-measure-collect","path":"src/hit.ts","before":"shapes?.add(i,g);","after":"if(Boolean(0))shapes?.add(i,g);","tests":["contour-grid-measurement.test.mjs"]},
  {"id":"contour-measure-admission","path":"src/hit.ts","before":"shapes=captureShapes?ContourShapes.builder(targets.length):undefined;","after":"shapes=captureShapes&&Boolean(0)?ContourShapes.builder(targets.length):undefined;","tests":["contour-grid-measurement.test.mjs"]},
  {"id":"contour-measure-complete","path":"src/hit-contour.ts","before":"return seen===length&&radius!==null?new ContourShapes(length,words,radius):undefined;","after":"return radius!==null?new ContourShapes(length,words,radius):undefined;","tests":["contour-grid-measurement.test.mjs"]},
  {"id":"contour-measure-close","path":"src/hit-contour.ts","before":"open=false;\n        return seen===length","after":"open=true;\n        return seen===length","tests":["contour-grid-measurement.test.mjs"]},
  {"id":"contour-measure-order","path":"src/hit-contour.ts","before":"if(ordinal!==seen||seen>=length)throw","after":"if(seen>=length)throw","tests":["contour-grid-measurement.test.mjs"]},
  {"id":"contour-shape-bit","path":"src/hit-contour.ts","before":"words[word]=words[word]!|bit;","after":"words[word]=words[word]!&~bit;","tests":["fragmented-contour-shapes.test.mjs"]},
  {"id":"contour-shape-shift","path":"src/hit-contour.ts","before":"const low=this.#words[whole+i]??0;","after":"const low=this.#words[i]??0;","tests":["fragmented-contour-shapes.test.mjs"]},
  {"id":"contour-shape-first-boundary","path":"src/hit-contour.ts","before":"if(firstChanged){","after":"if(firstChanged&&Boolean(0)){","tests":["fragmented-contour-shapes.test.mjs"]},
  {"id":"contour-shape-last-boundary","path":"src/hit-contour.ts","before":"if(lastChanged&&(!firstChanged||retained>1)){","after":"if(lastChanged&&(!firstChanged||retained>1)&&Boolean(0)){","tests":["fragmented-contour-shapes.test.mjs"]},
  {"id":"contour-shape-detach","path":"src/hit.ts","before":"if(runs===undefined)return stream.contourShapes?","after":"if(runs===undefined)return stream.contourShapes&&Boolean(0)?","tests":["fragmented-contour-shapes.test.mjs"]},
  {"id":"contour-shape-ordinal","path":"src/hit.ts","before":"'shapes' in prior?0:offset+targets.rowAt(i),removed+i,after","after":"'shapes' in prior?0:offset+targets.rowAt(i),i,after","tests":["fragmented-contour-shapes.test.mjs"]},
  {"id":"stream-tail-singleton","path":"src/hit.ts","before":"if(!edit){edits.set(id,{tail:ordinal});return;}","after":"if(!edit){edits.set(id,{});return;}","tests":["stream-tail-membership.test.mjs"]},
  {"id":"stream-tail-promotion","path":"src/hit.ts","before":"else if(typeof tail==='number')edit.tail=[tail,ordinal];","after":"else if(typeof tail==='number')edit.tail=[ordinal];","tests":["stream-tail-membership.test.mjs"]},
  {"id":"stream-tail-single-copy","path":"src/hit.ts","before":"if(typeof tail==='number')next[out]=tail;","after":"if(typeof tail==='number')next[out]=0;","tests":["stream-tail-membership.test.mjs"]},
  {"id":"stream-tail-spill","path":"src/hit.ts","before":"if(code===1){appendBucketTail(edits,-1,ordinal);return;}","after":"if(code===1){return;}","tests":["stream-tail-membership.test.mjs"]},
  {"id":"stream-tail-coverage","path":"src/hit.ts","before":"for(let y=t;y<=b;y++)for(let x=l;x<=r;x++)appendBucketTail(edits,y*n+x,ordinal);","after":"for(let y=t;y<=b;y++)for(let x=l;x<r;x++)appendBucketTail(edits,y*n+x,ordinal);","tests":["stream-tail-membership.test.mjs"]},
  {"id":"stream-empty-cell-allocation","path":"src/hit.ts","before":"if(length===0&&!boundaries?.length)return undefined;\n  const next=new Uint32Array(length);","after":"if(length===0&&!boundaries?.length){new Uint32Array(0);return undefined;}\n  const next=new Uint32Array(length);","tests":["stream-tail-membership.test.mjs"]},
  {"id":"stream-expiry-bucket-admission","path":"src/hit.ts","before":"if('position' in old||removed>=Math.max(32,old.bins.length)){","after":"if('position' in old||removed>=Math.max(32,old.bins.length)&&Boolean(0)){","tests":["stream-expiry-membership.test.mjs"]},
  {"id":"stream-expiry-prefix-reuse","path":"src/hit.ts","before":"const first=edit.expired??0;","after":"const first=(edit.expired??0)*0;","tests":["stream-expiry-membership.test.mjs"]},
  {"id":"stream-expiry-budget-prefix","path":"src/hit.ts","before":"edit.expired=expired;memberships-=expired;","after":"edit.expired=expired;memberships-=0;","tests":["stream-expiry-membership.test.mjs"]},
  {"id":"stream-expiry-full-bucket","path":"src/hit.ts","before":"bucket[bucket.length-1]!<base?bucket.length:lowerBound(bucket,base);","after":"bucket[bucket.length-1]!<base?bucket.length-1:lowerBound(bucket,base);","tests":["stream-expiry-membership.test.mjs"]},
  {
    "id": "stream-share-cell-table",
    "path": "src/hit.ts",
    "before": "bins=writableBins??old.bins;",
    "after": "bins=writableBins??old.bins.slice();",
    "tests": ["stream-scatter-grid.test.mjs"]
  },
  {
    "id": "stream-share-duplicates",
    "path": "src/hit.ts",
    "before": "if(removed===0&&retained===targets.length&&!firstChanged&&!lastChanged)duplicateRuns=old.duplicates;",
    "after": "if(removed===0&&retained===targets.length&&!firstChanged&&!lastChanged&&Boolean(0))duplicateRuns=old.duplicates;",
    "tests": ["stream-scatter-grid.test.mjs"]
  },
  {
    "id": "stream-cell-edit",
    "path": "src/hit.ts",
    "before": "(writableBins??=old.bins.slice())[id]=bucket;",
    "after": "(writableBins??=old.bins.slice())[id]=previous;",
    "tests": ["stream-scatter-grid.test.mjs"]
  },
  {
    "id": "duplicate-resume-prefix-search",
    "path": "src/hit-runs.ts",
    "before": "let first=firstRunEndingAfter(ranges,lo),last=ranges.length/2;",
    "after": "let first=0,last=ranges.length/2;",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-resume-first-threshold",
    "path": "src/hit-runs.ts",
    "before": "if(Math.min(hi,ranges[first*2+1]!)-Math.max(lo,ranges[first*2]!)<MIN_DUPLICATE_RUN)first++;",
    "after": "if(Math.min(hi,ranges[first*2+1]!)-Math.max(lo,ranges[first*2]!)<=MIN_DUPLICATE_RUN)first++;",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-resume-last-threshold",
    "path": "src/hit-runs.ts",
    "before": "if(first<last&&Math.min(hi,ranges[last*2-1]!)-Math.max(lo,ranges[last*2-2]!)<MIN_DUPLICATE_RUN)last--;",
    "after": "if(first<last&&Math.min(hi,ranges[last*2-1]!)-Math.max(lo,ranges[last*2-2]!)<=MIN_DUPLICATE_RUN)last--;",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-resume-first-clip",
    "path": "src/hit-runs.ts",
    "before": "result[0]=Math.max(lo,result[0]!);",
    "after": "result[0]=result[0]!;",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-resume-last-clip",
    "path": "src/hit-runs.ts",
    "before": "result[result.length-1]=Math.min(hi,result[result.length-1]!);",
    "after": "result[result.length-1]=result[result.length-1]!;",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "grid-incumbent-window-ordinary",
    "path": "src/hit.ts",
    "before": "if(multipleCells&&nearest<tolerance){\n      extent=queryWindowTolerance(nearest);",
    "after": "if(multipleCells&&nearest<tolerance&&Boolean(0)){\n      extent=queryWindowTolerance(nearest);",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-incumbent-window-stream",
    "path": "src/hit.ts",
    "before": "if(nearest<tolerance&&multipleCells){\n      extent=queryWindowTolerance(nearest);",
    "after": "if(nearest<tolerance&&multipleCells&&Boolean(0)){\n      extent=queryWindowTolerance(nearest);",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-incumbent-padding-ordinary",
    "path": "src/hit.ts",
    "before": "if(multipleCells&&nearest<tolerance){\n      extent=queryWindowTolerance(nearest);",
    "after": "if(multipleCells&&nearest<tolerance){\n      extent=nearest;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-incumbent-padding-stream",
    "path": "src/hit.ts",
    "before": "if(nearest<tolerance&&multipleCells){\n      extent=queryWindowTolerance(nearest);",
    "after": "if(nearest<tolerance&&multipleCells){\n      extent=nearest;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-single-cell-stamp",
    "path": "src/hit.ts",
    "before": "const dedupCells=multipleCells&&hasMultiCell;",
    "after": "const dedupCells=multipleCells;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-ordinary-multicell",
    "path": "src/hit.ts",
    "before": "if(l!==r||t!==b)hasMultiCell=true;",
    "after": "if(l!==r||t!==b)hasMultiCell=false;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "grid-packed-multicell",
    "path": "src/hit.ts",
    "before": "if(memberships>1)hasMultiCell=true;",
    "after": "if(memberships>1)hasMultiCell=false;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "stream-single-cell-seen",
    "path": "src/hit.ts",
    "before": "const dedup=mayRepeat&&dedupCells;",
    "after": "const dedup=mayRepeat&&multipleCells;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "stream-tail-multicell",
    "path": "src/hit.ts",
    "before": "if(added>1)hasMultiCell=true;",
    "after": "if(added>1)hasMultiCell=false;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "stream-boundary-multicell",
    "path": "src/hit.ts",
    "before": "if(membershipCount(b)>1)hasMultiCell=true;",
    "after": "if(membershipCount(b)>1)hasMultiCell=false;",
    "tests": ["grid-query-window.test.mjs"]
  },
  {
    "id": "duplicate-skip-single-end",
    "path": "src/hit-runs.ts",
    "before": "ordinal=>ordinal>=start&&ordinal<end?ordinal-start:0",
    "after": "ordinal=>ordinal>=start&&ordinal<=end?ordinal-start:0",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-skip-cursor-end",
    "path": "src/hit-runs.ts",
    "before": "if(ordinal<lo||ordinal>=hi){",
    "after": "if(ordinal<lo||ordinal>hi){",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-skip-gap-reset",
    "path": "src/hit-runs.ts",
    "before": "hi=start??Infinity;from=-1;",
    "after": "hi=start??Infinity;",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "duplicate-skip-cursor-disabled",
    "path": "src/hit-runs.ts",
    "before": "if(ordinal<lo||ordinal>=hi){",
    "after": "if(true){",
    "tests": ["hit-duplicate-runs.test.mjs"]
  },
  {
    "id": "dense-refine-sector-guard",
    "path": "src/hit-dense.ts",
    "before": "if(g.kind==='sector'||!Number.isFinite(g.x)||!Number.isFinite(g.y))return undefined;",
    "after": "if(!Number.isFinite(g.x)||!Number.isFinite(g.y))return undefined;",
    "tests": ["dense-point-cell.test.mjs"]
  },
  {
    "id": "dense-refine-pruning",
    "path": "src/hit-dense.ts",
    "before": "if(gap>=MIN_NORMAL&&Number.isFinite(gap)&&gap>limit)return;",
    "after": "if(gap>=MIN_NORMAL&&Number.isFinite(gap)&&gap<limit)return;",
    "tests": ["dense-point-cell.test.mjs"]
  },
  {
    "id": "dense-refine-ordinal",
    "path": "src/hit-dense.ts",
    "before": "ids[i]=id;xs[i]=g.x;ys[i]=g.y;",
    "after": "ids[i]=i;xs[i]=g.x;ys[i]=g.y;",
    "tests": ["dense-point-cell.test.mjs"]
  },
  {
    "id": "dense-refine-admission",
    "path": "src/hit-dense.ts",
    "before": "if(entry!==1)return;",
    "after": "if(entry!==1||Boolean(1))return;",
    "tests": ["dense-point-cell.test.mjs"]
  },
  {
    "id": "dense-shape-outward",
    "path": "src/hit-dense.ts",
    "before": "return upper?sum+padding:sum-padding;",
    "after": "return sum;",
    "tests": ["dense-shape-cell.test.mjs"]
  },
  {
    "id": "dense-shape-ordinal",
    "path": "src/hit-dense.ts",
    "before": "ids[i]=id;xs[i]=x0;ys[i]=y0;right[i]=x1;bottom[i]=y1;",
    "after": "ids[i]=i;xs[i]=x0;ys[i]=y0;right[i]=x1;bottom[i]=y1;",
    "tests": ["dense-shape-cell.test.mjs"]
  },
  {
    "id": "dense-shape-overlap-admission",
    "path": "src/hit-dense.ts",
    "before": "if(!promisingCell(bucket,start,end,base,targets))return undefined;",
    "after": "if(!promisingCell(bucket,start,end,base,targets)&&Boolean(0))return undefined;",
    "tests": ["dense-shape-cell.test.mjs"]
  },
  {
    "id": "dense-shape-dedup-ordinary",
    "path": "src/hit.ts",
    "before": "const treeDedup=dedup&&!tree.pointOnly;",
    "after": "const treeDedup=false;",
    "tests": ["dense-shape-cell.test.mjs"]
  },
  {
    "id": "dense-shape-dedup-stream",
    "path": "src/hit.ts",
    "before": "const treeRepeat=mayRepeat&&!tree.pointOnly;",
    "after": "const treeRepeat=false;",
    "tests": ["dense-shape-cell.test.mjs"]
  },
  {
    "id": "overlap-scan-admission",
    "path": "src/hit.ts",
    "before": "if(work>=threshold)return true;",
    "after": "if(work>=threshold&&Boolean(0))return true;",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-scan-refined",
    "path": "src/hit.ts",
    "before": "if(id===center||refined?.(id))continue;",
    "after": "if(id===center)continue;",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-scan-center",
    "path": "src/hit.ts",
    "before": "if(id===center||refined?.(id))continue;",
    "after": "if(refined?.(id))continue;",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-scan-lazy-stamp",
    "path": "src/hit.ts",
    "before": "if(dedup&&count>0&&!dedupReady)prepareStamp();",
    "after": "if(dedup&&!dedupReady)prepareStamp();",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-scan-clipping",
    "path": "src/hit.ts",
    "before": "if(outsideBox(g,bounds(g),plot,right,bottom))continue;",
    "after": "if(Boolean(0)&&outsideBox(g,bounds(g),plot,right,bottom))continue;",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-zero-latest-packed",
    "path": "src/hit.ts",
    "before": "probed=Math.max(centerTop,spillTop);",
    "after": "probed=spillTop>=0?spillTop:centerTop;",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-zero-latest-stream",
    "path": "src/hit.ts",
    "before": "probe=Math.max(centerTop,spillTop);",
    "after": "probe=spillTop>=0?spillTop:centerTop;",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-zero-packed",
    "path": "src/hit.ts",
    "before": "if(probeDistance===0)return Object.freeze({...targets.at(probed),distance:0});",
    "after": "if(probeDistance===0&&Boolean(0))return Object.freeze({...targets.at(probed),distance:0});",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-zero-stream",
    "path": "src/hit.ts",
    "before": "if(probeDistance===0)return Object.freeze({...targets.at(probe-base),distance:0});",
    "after": "if(probeDistance===0&&Boolean(0))return Object.freeze({...targets.at(probe-base),distance:0});",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-probe-reuse-packed",
    "path": "src/hit.ts",
    "before": "const d=i===probed?probeDistance:distance(x,y,targets.geometryAt(i));",
    "after": "const d=distance(x,y,targets.geometryAt(i));",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "overlap-probe-reuse-stream",
    "path": "src/hit.ts",
    "before": "const i=ordinal-base,g=ordinal===probe?probedGeometry!:targets.geometryAt(i);",
    "after": "const i=ordinal-base,g=targets.geometryAt(i);",
    "tests": ["grid-overlap-scan.test.mjs"]
  },
  {
    "id": "svg-fixed-arc-radius",
    "path": "src/svg-path.ts",
    "before": "const r=mark.radius,arc=`A${r} ${r} 0 1 1 `;",
    "after": "const r=mark.radius,arc=`A${r} 0 0 1 1 `;",
    "tests": ["svg-path-cache.test.mjs"]
  },
  {
    "id": "svg-variable-arc-radius",
    "path": "src/svg-path.ts",
    "before": "const radius=String(r),arc=`A${radius} ${radius} 0 1 1 `,left=`${a} ${y}`;",
    "after": "const radius=String(r*2),arc=`A${radius} ${radius} 0 1 1 `,left=`${a} ${y}`;",
    "tests": ["svg-path-cache.test.mjs"]
  },
  {
    "id": "svg-disk-chunk-offset",
    "path": "src/svg-path.ts",
    "before": "if(mark.type==='dots'||mark.type==='circles')return serializeDiskRange(mark,start,start+count);",
    "after": "if(mark.type==='dots'||mark.type==='circles')return serializeDiskRange(mark,0,count);",
    "tests": ["svg-path-cache.test.mjs"]
  },
  {
    "id": "canvas-growth-admission",
    "path": "src/canvas.ts",
    "before": "if(proof.expired===0&&proof.retained<diskMarkCount(mark)){",
    "after": "if(proof.expired===0&&proof.retained<diskMarkCount(mark)&&Boolean(0)){",
    "tests": ["retained-renderers.test.mjs"]
  },
  {
    "id": "canvas-growth-clone",
    "path": "src/canvas.ts",
    "before": "const candidate=new Constructor(old.path);",
    "after": "const candidate=new Constructor();",
    "tests": ["retained-renderers.test.mjs"]
  },
  {
    "id": "canvas-growth-tail",
    "path": "src/canvas.ts",
    "before": "traceDisks(candidate,mark,proof.retained);",
    "after": "traceDisks(candidate,mark,0);",
    "tests": ["retained-renderers.test.mjs"]
  },
  {
    "id": "canvas-reset-required",
    "path": "src/canvas.ts",
    "before": "else if(typeof ctx.reset==='function') ctx.reset();",
    "after": "else if(typeof ctx.reset==='function') {}",
    "tests": ["canvas.test.mjs"]
  },
  {
    "id": "canvas-width-reset-required",
    "path": "src/canvas.ts",
    "before": "else canvas.width=width; // reset all state, including existing clipping",
    "after": "else void width; // omit backing reset",
    "tests": ["canvas.test.mjs"]
  },
  {
    "id": "canvas-redundant-clear",
    "path": "src/canvas.ts",
    "before": "    ctx.fillStyle=scene.theme.background;ctx.fillRect(0,0,scene.width,scene.height);",
    "after": "    ctx.clearRect(0,0,scene.width,scene.height);ctx.fillStyle=scene.theme.background;ctx.fillRect(0,0,scene.width,scene.height);",
    "tests": ["canvas.test.mjs"]
  },
  {
    "id": "raster-frame-order",
    "path": "src/canvas-raster.ts",
    "before": "for(const mark of scene.marks)key.push(mark);",
    "after": "for(const mark of [...scene.marks].sort((a,b)=>a.color.localeCompare(b.color)))key.push(mark);",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-frame-token",
    "path": "src/canvas-raster.ts",
    "before": "view.Path2D,target.width,target.height,revision,",
    "after": "view.Path2D,target.width,target.height,0,",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-frame-font-membership",
    "path": "src/canvas-raster.ts",
    "before": "key.push(face,face.status,face.family,face.style,face.weight,face.stretch,\n          face.unicodeRange,face.display,face.featureSettings,face.ascentOverride,face.descentOverride,face.lineGapOverride);",
    "after": "void face;",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-frame-undefined",
    "path": "src/canvas-raster.ts",
    "before": "const token=this.#revision!();",
    "after": "const token=this.#revision!()??0;",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-frame-admission",
    "path": "src/canvas-raster.ts",
    "before": "||!hasRasterSceneReuse(scene)",
    "after": "||(!hasRasterSceneReuse(scene)&&Boolean(0))",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-scene-untrusted",
    "path": "src/scene.ts",
    "before": "if(!key&&marks.length>markStart)rasterReusable=false;",
    "after": "if(!key&&marks.length>markStart&&Boolean(0))rasterReusable=false;",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-scene-standalone",
    "path": "src/scene.ts",
    "before": "let hitCount=0,rasterReusable=cache;",
    "after": "let hitCount=0,rasterReusable=true;",
    "tests": ["canvas-raster-revision.test.mjs"]
  },
  {
    "id": "raster-prefix-opaque",
    "path": "src/canvas-raster-prefix.ts",
    "before": "if(image.data[i]!==255)return undefined;",
    "after": "if(image.data[i]!==255&&Boolean(0))return undefined;",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "raster-prefix-color-space",
    "path": "src/canvas-raster-prefix.ts",
    "before": "!!a&&a.colorSpace==='srgb'&&",
    "after": "!!a&&",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "raster-prefix-tail-scalars",
    "path": "src/canvas-raster-prefix.ts",
    "before": "if(tail>MAX_TAIL_SCALARS||scene.marks.length-end>MAX_TAIL_MARKS)return undefined;",
    "after": "if(scene.marks.length-end>MAX_TAIL_MARKS)return undefined;",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "raster-prefix-tail-marks",
    "path": "src/canvas-raster-prefix.ts",
    "before": "if(tail>MAX_TAIL_SCALARS||scene.marks.length-end>MAX_TAIL_MARKS)return undefined;",
    "after": "if(tail>MAX_TAIL_SCALARS)return undefined;",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "raster-prefix-frame-dependencies",
    "path": "src/canvas-raster-prefix.ts",
    "before": "const key=frame.slice(0,frame.length-scene.marks.length-1);",
    "after": "const key:unknown[]=[];",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "raster-prefix-restore-start",
    "path": "src/canvas.ts",
    "before": "start=prefix.end;prefix.captured=prefix.image;",
    "after": "start=0;prefix.captured=prefix.image;",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "raster-prefix-failed-draw",
    "path": "src/canvas-raster.ts",
    "before": "this.#previous=undefined;this.#prefix=undefined;\n    const token=this.#revision!();",
    "after": "this.#previous=undefined;\n    const token=this.#revision!();",
    "tests": ["canvas-raster-prefix.test.mjs"]
  },
  {
    "id": "ring-columnar-brand",
    "path": "src/data.ts",
    "before": "if(!(#x in source)||(source.#segments?.length??source.#x.length)!==count)return false;",
    "after": "if((source.#segments?.length??source.#x.length)!==count)return false;",
    "tests": ["ring-buffer.test.mjs"]
  },
  {
    "id": "ring-columnar-suffix",
    "path": "src/data.ts",
    "before": "kept=Math.min(count,capacity),from=count-kept;",
    "after": "kept=Math.min(count,capacity),from=0;",
    "tests": ["ring-buffer.test.mjs"]
  },
  {
    "id": "ring-columnar-wrap",
    "path": "src/data.ts",
    "before": "if(parts[1]!==undefined)destination.set(parts[1],0);",
    "after": "if(parts[1]!==undefined&&Boolean(0))destination.set(parts[1],0);",
    "tests": ["ring-buffer.test.mjs"]
  },
  {
    "id": "ring-columnar-missing-size",
    "path": "src/data.ts",
    "before": "target.size.fill(NaN,next,next+first);",
    "after": "target.size.fill(0,next,next+first);",
    "tests": ["ring-buffer.test.mjs"]
  },
  {
    "id": "ring-columnar-direct",
    "path": "src/ring-buffer.ts",
    "before": "data instanceof ColumnarData&&copyColumnarSuffixInto(data,",
    "after": "data instanceof ColumnarData&&Boolean(0)&&copyColumnarSuffixInto(data,",
    "tests": ["ring-buffer.test.mjs"]
  },
  {
    "id": "ring-snapshot-revalidation",
    "path": "src/data.ts",
    "before": "if(!window?.validated)for(let i=0;i<this.#x.length;i++){",
    "after": "if(!window?.validated||Boolean(1))for(let i=0;i<this.#x.length;i++){",
    "tests": ["ring-buffer.test.mjs", "columnar.test.mjs"]
  },
  {
    "id": "ring-snapshot-untrusted-window",
    "path": "src/data.ts",
    "before": "if(!window?.validated)for(let i=0;i<this.#x.length;i++){",
    "after": "if(window===undefined)for(let i=0;i<this.#x.length;i++){",
    "tests": ["ring-buffer.test.mjs", "columnar.test.mjs"]
  },
  {
    "id": "ring-snapshot-public-validation",
    "path": "src/data.ts",
    "before": "if(!window?.validated)for(let i=0;i<this.#x.length;i++){",
    "after": "if(window!==undefined&&!window.validated)for(let i=0;i<this.#x.length;i++){",
    "tests": ["ring-buffer.test.mjs", "columnar.test.mjs"]
  },
  {
    "id": "ring-segment-invalidate-single",
    "path": "src/ring-buffer.ts",
    "before": "this.#invalidateSegments?.(next,1);",
    "after": "void this.#invalidateSegments;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-invalidate-batch",
    "path": "src/ring-buffer.ts",
    "before": "this.#invalidateSegments?.(next,kept);",
    "after": "void this.#invalidateSegments;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-wrap",
    "path": "src/ring-segments.ts",
    "before": "return pos>=source.capacity?pos-source.capacity:pos;",
    "after": "return pos;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-frozen-directory",
    "path": "src/ring-segments.ts",
    "before": "blocks:Object.freeze(blocks)",
    "after": "blocks:Object.freeze(blocks.slice().reverse())",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-suffix",
    "path": "src/ring-segments.ts",
    "before": "let index=source.length-kept,offset=next,remaining=kept;",
    "after": "let index=0,offset=next,remaining=kept;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-visit-gap",
    "path": "src/ring-segments.ts",
    "before": "if(!Number.isNaN(value)&&visit(index,x[i]!,value,size[i]!)===false)return;",
    "after": "if(visit(index,x[i]!,value,size[i]!)===false)return;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-visit-wrap",
    "path": "src/ring-segments.ts",
    "before": "if(!Number.isNaN(value)&&visit(index,x[i]!,value,size[i]!)===false)return;\n    }\n    pos+=count;\n    if(pos===capacity)pos=0;",
    "after": "if(!Number.isNaN(value)&&visit(index,x[i]!,value,size[i]!)===false)return;\n    }\n    pos+=count;\n    if(pos===capacity)pos=1;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-visit-stop",
    "path": "src/ring-segments.ts",
    "before": "if(!Number.isNaN(value)&&visit(index,x[i]!,value,size[i]!)===false)return;",
    "after": "if(!Number.isNaN(value))void visit(index,x[i]!,value,size[i]!);",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-count-missing",
    "path": "src/data.ts",
    "before": "if(yv===null){flush(i);continue;}",
    "after": "if(yv===null){visibleCount++;flush(i);continue;}",
    "tests": ["visible-count.test.mjs"]
  },
  {
    "id": "ring-visible-count-merge",
    "path": "src/ring-summary.ts",
    "before": "visibleCount+=summary.visibleCount;",
    "after": "visibleCount=summary.visibleCount;",
    "tests": ["visible-count.test.mjs"]
  },
  {
    "id": "ring-segment-visit-admission",
    "path": "src/data.ts",
    "before": "if(segments===undefined)return false;\n  if(!Number.isSafeInteger(start)",
    "after": "if(segments===undefined||Boolean(1))return false;\n  if(!Number.isSafeInteger(start)",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-row-point",
    "path": "src/ring-segments.ts",
    "before": "const y=Number.isNaN(rawY)?null:rawY;",
    "after": "const y=Number.isNaN(rawY)?0:rawY;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-all-x-stop",
    "path": "src/ring-segments.ts",
    "before": "if(visit(index,x[i]!)===false)return;",
    "after": "void visit(index,x[i]!);",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-all-x-wrap",
    "path": "src/ring-segments.ts",
    "before": "pos=pos===capacity?0:pos;",
    "after": "pos=pos===capacity?1:pos;",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-step-admission",
    "path": "src/series.ts",
    "before": "count>=64&&data instanceof ColumnarData&&visitSegmentedRows(data,from+1,end",
    "after": "count>=64&&Boolean(0)&&data instanceof ColumnarData&&visitSegmentedRows(data,from+1,end",
    "tests": ["ring-segments.test.mjs"]
  },
  {
    "id": "ring-segment-composed-all-x",
    "path": "src/composed-summary.ts",
    "before": "if(visitSegmentedXRows(data,0,data.length,(_i,x)=>{",
    "after": "if(visitSegmentedXRows(data,1,data.length,(_i,x)=>{",
    "tests": ["ring-segments.test.mjs"]
  },
  {"id":"ring-bubble-block-admission","path":"src/stream-geometry.ts","before":"const segmented=hasSegmentedRows(data);","after":"const segmented=hasSegmentedRows(data)&&Boolean(0);","tests":["segmented-bubble-extension.test.mjs"]},
  {"id":"ring-bubble-block-radius","path":"src/stream-geometry.ts","before":"if(radius>0)visit(i,x,y,radius);","after":"if(size>0)visit(i,x,y,radius);","tests":["segmented-bubble-extension.test.mjs"]},
  {"id":"ring-bubble-block-tail","path":"src/stream-geometry.ts","before":"visitDisks(data,overlap.count,data.length,i=>{add(i);});","after":"visitDisks(data,overlap.count+1,data.length,i=>{add(i);});","tests":["segmented-bubble-extension.test.mjs"]},
  {"id":"ring-hit-index-gap","path":"src/ring-segments.ts","before":"if(!Number.isNaN(y[i]!)&&visit(index)===false)return;","after":"if(visit(index)===false)return;","tests":["segmented-dense-hits.test.mjs"]},
  {"id":"ring-hit-index-wrap","path":"src/ring-segments.ts","before":"pos=pos+n===capacity?0:pos+n;","after":"pos=pos+n===capacity?1:pos+n;","tests":["segmented-dense-hits.test.mjs"]},
  {"id":"ring-hit-index-stop","path":"src/ring-segments.ts","before":"if(!Number.isNaN(y[i]!)&&visit(index)===false)return;","after":"if(!Number.isNaN(y[i]!))void visit(index);","tests":["segmented-dense-hits.test.mjs"]},
  {"id":"ring-hit-mask-admission","path":"src/hit-storage.ts","before":"if(hasSegmentedRows(data)){","after":"if(hasSegmentedRows(data)&&Boolean(0)){","tests":["segmented-dense-hits.test.mjs"]},
  {"id":"ring-hit-run-admission","path":"src/hit-storage.ts","before":"if(!visitSegmentedRowIndices(data,overlap.count,data.length,add)){","after":"if(Boolean(1)||!visitSegmentedRowIndices(data,overlap.count,data.length,add)){","tests":["segmented-dense-hits.test.mjs"]},
  {"id":"ring-mask-tail-bounds","path":"src/row-mask.ts","before":"let prior=retained-1,open=true;","after":"let prior=-1,open=true;","tests":["segmented-bubble-extension.test.mjs"]},
  {"id":"ring-mask-tail-close","path":"src/row-mask.ts","before":"prior=row;add(row);\n  });}finally{open=false;}","after":"prior=row;add(row);\n  });}finally{open=true;}","tests":["segmented-bubble-extension.test.mjs"]},
  {"id":"ring-dense-count-wrap","path":"src/ring-segments.ts","before":"index+=n;pos+=n;\n    if(pos===capacity)pos=0;","after":"index+=n;pos+=n;\n    if(pos===capacity)pos=1;","tests":["segmented-dense-extension.test.mjs"]},
  {"id":"ring-dense-count-admission","path":"src/data.ts","before":"if(segments!==undefined)return countSegmentedVisibleRange(segments,start,end);","after":"if(segments!==undefined&&Boolean(0))return countSegmentedVisibleRange(segments,start,end);","tests":["segmented-dense-extension.test.mjs"]},
  {"id":"ring-dense-prefix-count","path":"src/stream-geometry.ts","before":"retained=total-countColumnarVisibleRange(source,0,overlap.offset);","after":"retained=total;","tests":["segmented-dense-extension.test.mjs"]},
  {"id":"ring-dense-overlap-count","path":"src/stream-geometry.ts","before":"retained=countColumnarVisibleRange(data,0,overlap.count);","after":"retained=overlap.count;","tests":["segmented-dense-extension.test.mjs"]},
  {"id":"ring-dense-project-block","path":"src/stream-geometry.ts","before":"for(let i=Math.max(start,overlap.count);i<end;i++)project(data.xAt(i)!,data.yAt(i)!);\n      }\n    }else if(!visitSegmentedRows(data,overlap.count,data.length,(_i,x,y)=>{project(x,y);})){","after":"for(let i=Math.max(start,overlap.count);i<end;i++)project(data.xAt(i)!,data.yAt(i)!);\n      }\n    }else if(Boolean(1)||!visitSegmentedRows(data,overlap.count,data.length,(_i,x,y)=>{project(x,y);})){","tests":["segmented-dense-extension.test.mjs"]},
  {"id":"ring-segment-run-wrap","path":"src/ring-segments.ts","before":"if(requireAscending)previous=x[i]!;\n    }\n    pos+=count;\n    if(pos===capacity)pos=0;","after":"if(requireAscending)previous=x[i]!;\n    }\n    pos+=count;\n    if(pos===capacity)pos=1;","tests":["segmented-runs.test.mjs"]},
  {"id":"ring-segment-run-admission","path":"src/data.ts","before":"if(segments!==undefined){visitSegmentedRunRanges(segments,requireAscending,visit);return;}","after":"if(segments!==undefined&&Boolean(0)){visitSegmentedRunRanges(segments,requireAscending,visit);return;}","tests":["segmented-runs.test.mjs"]},
  {"id":"ring-segment-run-order","path":"src/ring-segments.ts","before":"else if(requireAscending&&x[i]!<previous)throw","after":"else if(requireAscending&&i>from&&x[i]!<previous)throw","tests":["segmented-runs.test.mjs"]},
  {"id":"ring-segment-run-terminal","path":"src/ring-segments.ts","before":"if(start>=0)visit(start,length,ascending);","after":"if(start>=0&&Boolean(0))visit(start,length,ascending);","tests":["segmented-runs.test.mjs"]},
  {"id":"ring-segment-sampling-runs","path":"src/sampling.ts","before":"if(hasSegmentedRows(data))return sampleFragmentedSegments(data,options);","after":"if(hasSegmentedRows(data)&&Boolean(0))return sampleFragmentedSegments(data,options);","tests":["segmented-runs.test.mjs"]},
  {
    "id": "ring-segment-sampling-minmax",
    "path": "src/sampling.ts",
    "before": "if(segmented!==undefined&&to-from>=MIN_SEGMENTED_SCAN){\n      const extrema=blockMinMax",
    "after": "if(segmented!==undefined&&Boolean(0)&&to-from>=MIN_SEGMENTED_SCAN){\n      const extrema=blockMinMax",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "ring-segment-sampling-extents",
    "path": "src/sampling.ts",
    "before": "if(segmented!==undefined&&end-start>=MIN_SEGMENTED_SCAN){\n    const bounds=blockExtents",
    "after": "if(segmented!==undefined&&Boolean(0)&&end-start>=MIN_SEGMENTED_SCAN){\n    const bounds=blockExtents",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "ring-segment-sampling-centroid",
    "path": "src/sampling.ts",
    "before": "if(segmented!==undefined&&count>=MIN_SEGMENTED_SCAN){\n      const centroid=blockCentroid",
    "after": "if(segmented!==undefined&&Boolean(0)&&count>=MIN_SEGMENTED_SCAN){\n      const centroid=blockCentroid",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "ring-segment-sampling-candidates",
    "path": "src/sampling.ts",
    "before": "if(segmented!==undefined&&to-from>=MIN_SEGMENTED_SCAN){\n      const candidates=blockCandidates",
    "after": "if(segmented!==undefined&&Boolean(0)&&to-from>=MIN_SEGMENTED_SCAN){\n      const candidates=blockCandidates",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-linear-form-anchor",
    "path": "src/affine-fallback.ts",
    "before": "const offset=subtract(multiply(dx,anchorY),multiply(anchorX,dy));",
    "after": "const offset=subtract(multiply(anchorX,dy),multiply(dx,anchorY));",
    "tests": ["sampling.test.mjs"]
  },
  {
    "id": "lttb-line-fast-path",
    "path": "src/sampling.ts",
    "before": "if(minX===maxX||minY===maxY||line!==undefined){",
    "after": "if(minX===maxX||minY===maxY||(line!==undefined&&false)){",
    "tests": [
      "sampling.test.mjs"
    ]
  },
  {
    "id": "lttb-line-all-rows",
    "path": "src/sampling.ts",
    "before": "if(line!==undefined&&!line(x,y))line=undefined;",
    "after": "if(line!==undefined&&!line(x,y)&&i===start)line=undefined;",
    "tests": [
      "sampling.test.mjs"
    ]
  },
  {
    "id": "lttb-line-product-guard",
    "path": "src/sampling.ts",
    "before": "return Number.isSafeInteger(p)&&Number.isSafeInteger(q)&&p===q;",
    "after": "return Number.isInteger(p)&&Number.isInteger(q)&&p===q;",
    "tests": [
      "sampling.test.mjs"
    ]
  },
  {
    "id": "lttb-line-coordinate-guard",
    "path": "src/sampling.ts",
    "before": "if(!Number.isSafeInteger(sx)||!Number.isSafeInteger(sy)||!Number.isSafeInteger(u)||!Number.isSafeInteger(v))return false;",
    "after": "if(!Number.isFinite(sx)||!Number.isFinite(sy)||!Number.isFinite(u)||!Number.isFinite(v))return false;",
    "tests": [
      "sampling.test.mjs"
    ]
  },
  {
    "id": "lttb-line-segmented-all-rows",
    "path": "src/sampling.ts",
    "before": "if(certificate!==undefined&&!certificate(x,y))certificate=undefined;",
    "after": "if(certificate!==undefined&&!certificate(x,y)&&_i===start)certificate=undefined;",
    "tests": [
      "sampling.test.mjs"
    ]
  }

];
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const ids=process.argv.slice(2);
if(ids.includes('--list')){console.log(mutants.map(m=>m.id).join('\n'));process.exit(0);}
if(ids.length===1&&ids[0]==='--validate'){
 const known=new Set();
 for(const mutant of mutants){
  if(known.has(mutant.id))throw Error('Duplicate mutant '+mutant.id);
  known.add(mutant.id);
  if(!mutant.before||mutant.before===mutant.after)throw Error('Invalid mutation '+mutant.id);
  const source=readFileSync(join(root,mutant.path),'utf8');
  if(source.split(mutant.before).length!==2)throw Error('Non-unique source match for '+mutant.id);
  if(!mutant.tests.length||mutant.tests.some(path=>!existsSync(join(root,'tests',path))))throw Error('Missing witness for '+mutant.id);
 }
 console.log('Validated '+known.size+' mutation templates and witnesses');
 process.exit(0);
}
for(const id of ids)if(!mutants.some(m=>m.id===id))throw Error('Unknown mutant '+id);
const selected=ids.length?mutants.filter(m=>ids.includes(m.id)):mutants;
const tsc=process.env.PLOTJS_TSC?resolve(process.env.PLOTJS_TSC):join(root,'node_modules/typescript/bin/tsc');
if(!existsSync(tsc))throw Error('Install dev dependencies (npm install), or provide PLOTJS_TSC');
const temp=mkdtempSync(join(tmpdir(),'plotjs-mutations-'));
const tests=[...new Set(selected.flatMap(m=>m.tests))];
function run(args,timeout){
 const child=spawnSync(process.execPath,args,{cwd:temp,encoding:'utf8',timeout,maxBuffer:16*1024*1024,env:{...process.env,FORCE_COLOR:'0'}});
 return {status:child.status,signal:child.signal,error:child.error,log:(child.stdout??'')+(child.stderr??'')};
}
function compile(){return run([tsc,'-p','tsconfig.json'],120000);}
function test(paths){return runTestEvidence(temp,paths.map(p=>'tests/'+p));}
function passed(r){return !r.error&&!r.signal&&r.status===0;}
const results=[];
try{
 cpSync(join(root,'src'),join(temp,'src'),{recursive:true});
 cpSync(join(root,'tsconfig.json'),join(temp,'tsconfig.json'));
 writeFileSync(join(temp,'package.json'),JSON.stringify({type:'module'}));
 mkdirSync(join(temp,'tests'));
 for(const path of tests)cpSync(join(root,'tests',path),join(temp,'tests',path));
 const baseline=compile();
 if(!passed(baseline))throw Error('Baseline compilation failed\n'+baseline.log);
 const before=requirePassingEvidence(test(tests));
 console.log('Baseline passed: '+before.summary.counts.tests+' real tests in '+before.files.length+' files');
 for(const m of selected){
  const path=join(temp,m.path),source=readFileSync(path,'utf8');
  if(source.split(m.before).length!==2){results.push({id:m.id,outcome:'invalid',reason:'non-unique source match'});continue;}
  writeFileSync(path,source.replace(m.before,m.after));
  try{
   const built=compile();
   if(!passed(built)){results.push({id:m.id,outcome:built.error||built.signal?'infrastructure':'invalid',reason:built.log.slice(-1000)});continue;}
   const r=test(m.tests),status=mutationOutcome(r,before);
   results.push({id:m.id,...status,failures:(r.report?.cases??[]).filter(c=>c.status==='fail').slice(0,8).map(c=>({name:c.name,file:c.file,failureType:c.failureType,message:c.message})),...(r.error?{error:String(r.error)}:{})});
  }finally{writeFileSync(path,source);}
  console.log(JSON.stringify(results.at(-1)));
 }
 const summary={selected:selected.length,killed:results.filter(r=>r.outcome==='killed').length,survived:results.filter(r=>r.outcome==='survived').length,invalid:results.filter(r=>r.outcome==='invalid').length,infrastructure:results.filter(r=>r.outcome==='infrastructure').length};
 console.log(JSON.stringify({summary,results},null,2));
 if(summary.killed!==selected.length)process.exitCode=1;
}finally{rmSync(temp,{recursive:true,force:true});}

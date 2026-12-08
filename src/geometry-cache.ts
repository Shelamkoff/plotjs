import type {SeriesDefinition,SeriesSpec} from './series.js';
import type {ResolvedStyle} from './theme.js';
import type {AxisView} from './viewport.js';
import type {Scene} from './scene.js';
import type {ColumnarData} from './data.js';
import type {HitList} from './hit-storage.js';
import type {StackCache} from './bar-layout.js';

/** Internal: a range in the committed scene, not an additional geometry copy. */
export interface GeometryEntry {
  readonly key:readonly unknown[];
  readonly markStart:number;readonly markEnd:number;
  readonly hitStart:number;readonly hitEnd:number;
  readonly streamSource?:ColumnarData;
  /** Contours may change singleton shape; disks and bars with a proven
   * compatible composition are invariant. */
  readonly streamKind?:'line'|'scatter';
}
export interface CartesianBuild {
  readonly scene:Scene;
  readonly geometry:ReadonlyMap<string,GeometryEntry>;
  readonly hits?:HitList;
  readonly stacks?:StackCache;
  /** Current composed column sources only, for lazy FIFO uniqueness proofs. */
  readonly composedSources?:ReadonlyMap<string,ColumnarData>;
}

/** Snapshot scalar dependencies rather than retaining mutable option objects. */
export function geometryKey(series:SeriesSpec,definition:SeriesDefinition,style:ResolvedStyle,x:AxisView,y:AxisView,horizontal:boolean,hitTesting:boolean,bubbleDomain?:number,composedOffset?:number,stackLineage?:object):readonly unknown[] {
  return [series.data,definition,series.kind,series.baseline,series.step,series.sizeDomainMax,series.viewportCulling,
    series.sampling?.algorithm,series.sampling?.maxPointsPerSegment,
    style.stroke,style.fill,style.lineWidth,style.radius,style.barWidth,
    x.kind,...x.fullDomain,...x.domain,...x.range,
    y.kind,...y.fullDomain,...y.domain,...y.range,horizontal,hitTesting,bubbleDomain,composedOffset,stackLineage];
}
export function sameGeometryKey(a:readonly unknown[],b:readonly unknown[]):boolean {
  return a.length===b.length&&a.every((value,index)=>Object.is(value,b[index]));
}

/** Same geometry dependencies except the immutable data identity at index
 * zero. Stacked members additionally require equal composition lineage:
 * only exact reuse or synchronized FIFO proof can preserve that token. */
export function sameProjectionKey(a:readonly unknown[],b:readonly unknown[]):boolean {
  return a.length===b.length&&a.every((value,index)=>index===0||Object.is(value,b[index]));
}

/** Scene-level identity admission is independent of native path size.
 * Only the trusted cached Cartesian builder records this certificate.
 * The weak key retains neither geometry, source data nor frame history. */
const rasterReusableScenes=new WeakSet<Scene>();
export function recordRasterSceneReuse(scene:Scene):void {rasterReusableScenes.add(scene);}
export function hasRasterSceneReuse(scene:Scene):boolean {return rasterReusableScenes.has(scene);}

import { buildCachedScene } from './scene.js';
import type {CartesianBuild} from './geometry-cache.js';
import type { ChartSpec, Scene } from './scene.js';
import { buildRadialScene } from './radial.js';
import type { RadialChartSpec, RadialScene, RenderScene } from './radial.js';
import { copyMark, createRegistry } from './series.js';
import type { SeriesRegistry } from './series.js';
import { createHitIndex,createCachedHitIndex,advanceHitGridCache,validateQuery,insidePlot } from './hit.js';
import type { HitIndex, HitResult,HitGridCache,HitTarget } from './hit.js';
import type {HitList} from './hit-storage.js';
import { EventHub } from './events.js';
import type { LegendItem, PlotRect } from './scene.js';
import type { Theme } from './theme.js';
import type { CartesianNavigation } from './viewport.js';

/** A trusted synchronous rendering strategy, exclusively owned by an engine.
 * Scene buffers are read-only to the renderer, even after render() returns. */
export interface Renderer<S extends RenderScene=Scene> {
  render(scene: S): void;
  destroy(): void;
}
export interface ChartFrame {
  readonly width:number;readonly height:number;readonly plot:PlotRect;
  readonly coordinateSystem:RenderScene['coordinateSystem'];readonly theme:Theme;
  readonly legend:readonly LegendItem[];readonly hitTesting:boolean;readonly navigation?:CartesianNavigation;
}
export interface ChartEvents {
  readonly update:{readonly type:'update';readonly frame:ChartFrame};
  readonly destroy:{readonly type:'destroy'};
}
/** An observer failed AFTER a successful model transition. Do not retry blindly. */
export class ChartEventError extends AggregateError {
  constructor(readonly eventType:keyof ChartEvents,errors:readonly unknown[]){super(errors,`Chart ${eventType} committed; event listeners failed`);this.name='ChartEventError';}
}
function frameOf(scene:RenderScene):ChartFrame {
  const {width,height,plot,coordinateSystem,theme,legend}=scene;
  return Object.freeze({width,height,plot,coordinateSystem,theme,legend,hitTesting:'hitTargets' in scene,...(scene.coordinateSystem==='cartesian'?{navigation:scene.navigation}:{})});
}
export interface Chart<C=ChartSpec,S extends RenderScene=Scene> {
  /** Detached snapshot; copies all geometry buffers. O(total geometry). */
  getScene(): S;
  getFrame():ChartFrame;
  on<K extends keyof ChartEvents>(type:K,listener:(event:ChartEvents[K])=>void):()=>void;
  hitTest(x:number,y:number,tolerance?:number):HitResult|undefined;
  update(spec: C): void;
  destroy(): void;
}
/** Indexed inspection of the current committed hit targets. No spatial
 * grid, scene clone or full hit-list materialization is required. */
export interface InspectableChart<C=ChartSpec,S extends RenderScene=Scene> extends Chart<C,S> {
  /** Throws when hit testing is disabled or this chart is destroyed. */
  getHitTargetCount():number;
  /** Zero-based paint-order ordinal; invalid/out-of-range index returns undefined.
   * Throws when hit testing is disabled or this chart is destroyed. */
  getHitTargetAt(index:number):HitTarget|undefined;
}
interface EngineBuild<S extends RenderScene> {readonly scene:S;readonly hits?:HitList}
export function createChartEngine(spec: ChartSpec,renderer: Renderer,registry: SeriesRegistry=createRegistry()): InspectableChart {
  let grids:HitGridCache|undefined=new WeakMap();
  return createEngine<ChartSpec,Scene,CartesianBuild>(spec,renderer,(next,previous)=>buildCachedScene(next,registry,previous),
    scene=>Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))}),build=>createCachedHitIndex(build,grids!),()=>{grids=undefined;},
    (previous,next)=>{grids=advanceHitGridCache(previous,next,grids!);});
}
export function createRadialChartEngine(spec:RadialChartSpec,renderer:Renderer<RadialScene>):InspectableChart<RadialChartSpec,RadialScene> {
  return createEngine<RadialChartSpec,RadialScene,{scene:RadialScene}>(spec,renderer,next=>({scene:buildRadialScene(next)}),scene=>Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))}));
}
interface EngineOwner<C,S extends RenderScene,B extends EngineBuild<S>> {
  readonly renderer:Renderer<S>;
  readonly build:(spec:C,previous?:B)=>B;
  readonly snapshot:(scene:S)=>S;
  readonly makeIndex:(build:B)=>HitIndex;
  readonly release:(()=>void)|undefined;
  readonly commitCache:((previous:B,next:B)=>void)|undefined;
}
/** Initialization is deliberately separate from the returned chart closure.
 * The initial spec and factory parameters cannot become retained history. */
function createEngine<C,S extends RenderScene,B extends EngineBuild<S>>(spec:C,renderer:Renderer<S>,build:(spec:C,previous?:B)=>B,snapshot:(scene:S)=>S,makeIndex:(build:B)=>HitIndex=build=>createHitIndex(build.scene),release?:()=>void,commitCache?:(previous:B,next:B)=>void):InspectableChart<C,S> {
  try {
    const initial=build(spec);
    renderer.render(initial.scene);
    return bindEngine<C,S,B>(initial,{renderer,build,snapshot,makeIndex,release,commitCache});
  } catch (error) {
    const cleanupErrors:unknown[]=[];
    try{release?.();}catch(cleanup){cleanupErrors.push(cleanup);}
    try{renderer.destroy();}catch(cleanup){cleanupErrors.push(cleanup);}
    if(cleanupErrors.length)throw new AggregateError([error,...cleanupErrors],'Chart initialization and cleanup failed');
    throw error;
  }
}
function bindEngine<C,S extends RenderScene,B extends EngineBuild<S>>(current:B|undefined,owner:EngineOwner<C,S,B>|undefined):InspectableChart<C,S> {
  let busy=false;
  let frame:ChartFrame|undefined=frameOf(current!.scene);
  const events=new EventHub<ChartEvents>();
  let index:HitIndex|undefined;
  const active=():S=>{if(!current) throw new Error('Chart has been destroyed');return current.scene;};
  return {
    getScene() {
      const scene=active();return owner!.snapshot(scene);
    },
    getFrame(){active();return frame!;},
    getHitTargetCount(){
      const scene=active();
      if(!frame!.hitTesting)throw new Error('Hit testing is disabled');
      return current!.hits?.length??scene.hitTargets!.length;
    },
    getHitTargetAt(i){
      const scene=active();
      if(!frame!.hitTesting)throw new Error('Hit testing is disabled');
      if(!Number.isSafeInteger(i)||i<0)return undefined;
      const hits=current!.hits;
      if(hits)return i<hits.length?hits.at(i):undefined;
      const targets=scene.hitTargets!;return i<targets.length?targets[i]:undefined;
    },
    on(type,listener){active();if(type!=='update'&&type!=='destroy')throw new TypeError('Unknown chart event');return events.on(type,listener);},
    hitTest(x,y,tolerance=6) {
      active();
      // Invalid or outside-plot requests must not trigger potentially
      // large lazy spatial-index allocations. Disabled/destroyed errors
      // keep their original precedence.
      if(!frame!.hitTesting)throw new Error('Hit testing is disabled');
      validateQuery(x,y,tolerance);
      if(!insidePlot(x,y,frame!.plot))return undefined;
      index??=owner!.makeIndex(current!);
      return index.hitTest(x,y,tolerance);
    },
    update(next) {
      if(busy) throw new Error('Chart is busy');
      active();busy=true;
      const owned=owner!;
      try {
        const candidate=owned.build(next,current);
        owned.renderer.render(candidate.scene);
        // Only a successful renderer call may publish the new cache.
        // Queries made by the renderer still see the committed frame;
        // any grid they warmed is available to this cache transition.
        owned.commitCache?.(current!,candidate);
        current=candidate;frame=frameOf(candidate.scene);index=undefined;
        const errors=events.emit('update',Object.freeze({type:'update',frame}));
        if(errors.length)throw new ChartEventError('update',errors);
      } finally {busy=false;}
    },
    destroy() {
      if(busy) throw new Error('Chart is busy');
      if(!current) return;
      const owned=owner!;
      // Detach every engine-owned dependency before invoking any cleanup.
      // A retained destroyed chart must not pin the renderer/target,
      // registry, builders, initial specs, or committed data and caches.
      owner=undefined;current=undefined;frame=undefined;index=undefined;busy=true;
      try {
        const cleanupErrors:unknown[]=[];
        try{owned.release?.();}catch(error){cleanupErrors.push(error);}
        try{owned.renderer.destroy();}catch(error){cleanupErrors.push(error);}
        const errors=events.emit('destroy',Object.freeze({type:'destroy'}));
        if(cleanupErrors.length&&errors.length)throw new AggregateError([...cleanupErrors,...errors],'Chart destroyed; renderer cleanup and listeners failed');
        if(cleanupErrors.length===1)throw cleanupErrors[0];
        if(cleanupErrors.length>1)throw new AggregateError(cleanupErrors,'Chart cleanup failed');
        if(errors.length)throw new ChartEventError('destroy',errors);
      }finally{events.clear();busy=false;}
    }
  };
}

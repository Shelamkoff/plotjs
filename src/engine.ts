import { buildCachedScene } from './scene.js';
import type {CartesianBuild} from './geometry-cache.js';
import type { ChartSpec, Scene } from './scene.js';
import { buildRadialScene } from './radial.js';
import type { RadialChartSpec, RadialScene, RenderScene } from './radial.js';
import { copyMark, createRegistry } from './series.js';
import type { SeriesRegistry } from './series.js';
import { createHitIndex,createCachedHitIndex,carryStreamGrids } from './hit.js';
import type { HitIndex, HitResult,HitGridCache } from './hit.js';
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
export function createChartEngine(spec: ChartSpec,renderer: Renderer,registry: SeriesRegistry=createRegistry()): Chart {
  let grids:HitGridCache|undefined=new WeakMap();
  return createEngine<ChartSpec,Scene,CartesianBuild>(spec,renderer,(next,previous)=>{const candidate=buildCachedScene(next,registry,previous);if(previous)carryStreamGrids(previous,candidate,grids!);return candidate;},scene=>Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))}),build=>createCachedHitIndex(build,grids!),()=>{grids=undefined;});
}
export function createRadialChartEngine(spec:RadialChartSpec,renderer:Renderer<RadialScene>):Chart<RadialChartSpec,RadialScene> {
  return createEngine<RadialChartSpec,RadialScene,{scene:RadialScene}>(spec,renderer,next=>({scene:buildRadialScene(next)}),scene=>Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))}));
}
function createEngine<C,S extends RenderScene,B extends {readonly scene:S}>(spec:C,renderer:Renderer<S>,build:(spec:C,previous?:B)=>B,snapshot:(scene:S)=>S,makeIndex:(build:B)=>HitIndex=build=>createHitIndex(build.scene),release?:()=>void):Chart<C,S> {
  let current:B|undefined;
  let busy=false;
  let frame:ChartFrame|undefined;
  const events=new EventHub<ChartEvents>();
  let index:HitIndex|undefined;
  const active=():S=>{if(!current) throw new Error('Chart has been destroyed');return current.scene;};
  try {
    const initial=build(spec);
    renderer.render(initial.scene);
    current=initial;frame=frameOf(initial.scene);
  } catch (error) {
    try {renderer.destroy();} catch (cleanup) {throw new AggregateError([error,cleanup],'Chart initialization and cleanup failed');}
    throw error;
  }
  return {
    getScene() {
      return snapshot(active());
    },
    getFrame(){active();return frame!;},
    on(type,listener){active();if(type!=='update'&&type!=='destroy')throw new TypeError('Unknown chart event');return events.on(type,listener);},
    hitTest(x,y,tolerance) {
      active();
      index??=makeIndex(current!);
      return index.hitTest(x,y,tolerance);
    },
    update(next) {
      if(busy) throw new Error('Chart is busy');
      active();busy=true;
      try {
        const candidate=build(next,current);
        renderer.render(candidate.scene);
        current=candidate;frame=frameOf(candidate.scene);index=undefined;
        const errors=events.emit('update',Object.freeze({type:'update',frame}));
        if(errors.length)throw new ChartEventError('update',errors);
      } finally {busy=false;}
    },
    destroy() {
      if(busy) throw new Error('Chart is busy');
      if(!current) return;
      current=undefined;frame=undefined;index=undefined;busy=true;
      try {
        // Release weak-cache ownership even if a destroyed chart is kept
        // alive, or renderer/observer cleanup subsequently throws.
        release?.();
        let failed=false,cleanup:unknown;
        try{renderer.destroy();}catch(error){failed=true;cleanup=error;}
        const errors=events.emit('destroy',Object.freeze({type:'destroy'}));
        if(failed&&errors.length)throw new AggregateError([cleanup,...errors],'Chart destroyed; renderer cleanup and listeners failed');
        if(failed)throw cleanup;
        if(errors.length)throw new ChartEventError('destroy',errors);
      }finally{events.clear();busy=false;}
    }
  };
}

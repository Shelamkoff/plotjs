import { buildScene } from './scene.js';
import type { ChartSpec, Scene } from './scene.js';
import { buildRadialScene } from './radial.js';
import type { RadialChartSpec, RadialScene, RenderScene } from './radial.js';
import { copyMark, createRegistry } from './series.js';
import type { SeriesRegistry } from './series.js';
import { createHitIndex } from './hit.js';
import type { HitIndex, HitResult } from './hit.js';

/** A trusted synchronous rendering strategy, exclusively owned by an engine. */
export interface Renderer<S extends RenderScene=Scene> {
  render(scene: S): void;
  destroy(): void;
}
export interface Chart<C=ChartSpec,S extends RenderScene=Scene> {
  /** Detached snapshot; copies all geometry buffers. O(total geometry). */
  getScene(): S;
  hitTest(x:number,y:number,tolerance?:number):HitResult|undefined;
  update(spec: C): void;
  destroy(): void;
}
export function createChartEngine(spec: ChartSpec,renderer: Renderer,registry: SeriesRegistry=createRegistry()): Chart {
  return createEngine(spec,renderer,next=>buildScene(next,registry),scene=>Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))}));
}
export function createRadialChartEngine(spec:RadialChartSpec,renderer:Renderer<RadialScene>):Chart<RadialChartSpec,RadialScene> {
  return createEngine(spec,renderer,buildRadialScene,scene=>Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))}));
}
function createEngine<C,S extends RenderScene>(spec:C,renderer:Renderer<S>,build:(spec:C)=>S,snapshot:(scene:S)=>S):Chart<C,S> {
  let current:S|undefined;
  let busy=false;
  let index:HitIndex|undefined;
  const active=():S=>{if(!current) throw new Error('Chart has been destroyed');return current;};
  try {
    const initial=build(spec);
    renderer.render(initial);
    current=initial;
  } catch (error) {
    try {renderer.destroy();} catch (cleanup) {throw new AggregateError([error,cleanup],'Chart initialization and cleanup failed');}
    throw error;
  }
  return {
    getScene() {
      return snapshot(active());
    },
    hitTest(x,y,tolerance) {
      const scene=active();
      index??=createHitIndex(scene);
      return index.hitTest(x,y,tolerance);
    },
    update(next) {
      if(busy) throw new Error('Chart is busy');
      active();busy=true;
      try {
        const candidate=build(next);
        renderer.render(candidate);
        current=candidate;index=undefined;
      } finally {busy=false;}
    },
    destroy() {
      if(busy) throw new Error('Chart is busy');
      if(!current) return;
      current=undefined;index=undefined;
      renderer.destroy();
    }
  };
}

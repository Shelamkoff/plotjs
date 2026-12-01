import { buildScene } from './scene.js';
import type { ChartSpec, Scene } from './scene.js';
import { copyMark, createRegistry } from './series.js';
import type { SeriesRegistry } from './series.js';

/** A trusted synchronous rendering strategy, exclusively owned by an engine. */
export interface Renderer {
  render(scene: Scene): void;
  destroy(): void;
}
export interface Chart {
  /** Detached snapshot; copies all geometry buffers. O(total geometry). */
  getScene(): Scene;
  update(spec: ChartSpec): void;
  destroy(): void;
}
export function createChartEngine(spec: ChartSpec,renderer: Renderer,registry: SeriesRegistry=createRegistry()): Chart {
  let current: Scene|undefined;
  let busy=false;
  const active=():Scene=>{if(!current) throw new Error('Chart has been destroyed');return current;};
  try {
    const initial=buildScene(spec,registry);
    renderer.render(initial);
    current=initial;
  } catch (error) {
    try {renderer.destroy();} catch (cleanup) {throw new AggregateError([error,cleanup],'Chart initialization and cleanup failed');}
    throw error;
  }
  return {
    getScene() {
      const scene=active();
      return Object.freeze({...scene,marks:Object.freeze(scene.marks.map(copyMark))});
    },
    update(next) {
      if(busy) throw new Error('Chart is busy');
      active();busy=true;
      try {
        const candidate=buildScene(next,registry);
        renderer.render(candidate);
        current=candidate;
      } finally {busy=false;}
    },
    destroy() {
      if(busy) throw new Error('Chart is busy');
      if(!current) return;
      current=undefined;
      renderer.destroy();
    }
  };
}

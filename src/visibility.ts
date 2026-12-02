import type {ChartSpec} from './scene.js';
import type {RadialChartSpec} from './radial.js';
import {nonempty} from './theme.js';

/** Internal: validate selection against all items, including currently hidden ones. */
export function resolveHiddenIds(ids:readonly string[]|undefined,items:readonly {readonly id:string}[]):ReadonlySet<string> {
  const hidden=new Set<string>();
  if(ids===undefined)return hidden;
  if(!Array.isArray(ids))throw new TypeError('Expected hiddenIds array');
  const known=new Set(items.map(item=>item.id));
  for(const id of ids){
    nonempty(id);
    if(!known.has(id))throw new RangeError('Unknown hidden item: '+id);
    if(hidden.has(id))throw new TypeError('Duplicate hidden item: '+id);
    hidden.add(id);
  }
  return hidden;
}

/** Pure controlled configuration update. Does not render or change the viewport. */
export function setItemVisibility(spec:ChartSpec,id:string,visible:boolean):ChartSpec;
export function setItemVisibility(spec:RadialChartSpec,id:string,visible:boolean):RadialChartSpec;
export function setItemVisibility(spec:ChartSpec|RadialChartSpec,id:string,visible:boolean):ChartSpec|RadialChartSpec;
export function setItemVisibility(spec:ChartSpec|RadialChartSpec,id:string,visible:boolean):ChartSpec|RadialChartSpec {
  nonempty(id);
  if(typeof visible!=='boolean')throw new TypeError('Visibility must be boolean');
  const items='series' in spec?spec.series:spec.data;
  if(!items.some(item=>item.id===id))throw new RangeError('Unknown item: '+id);
  const hidden=new Set(resolveHiddenIds(spec.hiddenIds,items));
  if(visible===!hidden.has(id))return spec;
  if(visible)hidden.delete(id);else hidden.add(id);
  return {...spec,hiddenIds:Object.freeze([...hidden])};
}

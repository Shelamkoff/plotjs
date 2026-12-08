// Experimental same-target raster reuse. Not imported by src/ or exported
// by the package. External visual dependencies require a caller revision.
import {renderCanvas} from '../dist/canvas.js';
import {pathReuse} from '../dist/path-transition.js';

export function frameKey(scene,ratio){
 // Only engine-proven immutable path marks. Rectangle, custom, small and
 // radial marks are deliberately ineligible in this prototype.
 if(scene.coordinateSystem!=='cartesian'||scene.marks.some(mark=>!pathReuse(mark)))return undefined;
 const {x,y,width,height}=scene.plot,t=scene.theme;
 const key=[ratio,scene.width,scene.height,scene.orientation,x,y,width,height,
  t.background,t.foreground,t.grid,t.axis,t.font,t.gridWidth,t.axisWidth,t.tickGap];
 // The renderer's conservative culling decision also depends on zoom.
 function view(v){key.push(v.domain[0],v.domain[1],v.fullDomain[0],v.fullDomain[1]);}
 view(scene.navigation.x);
 key.push(scene.navigation.yAxes.length);
 for(const axis of scene.navigation.yAxes)view(axis);
 function ticks(values){
  key.push(values.length);
  for(const v of values){
   const p=v.labelPlacement;
   key.push(v.position,v.displayLabel??v.label,v.labelVisible!==false,p!==undefined);
   if(p)key.push(p.x,p.y,p.rotation);
  }
 }
 ticks(scene.xTicks);ticks(scene.yTicks);key.push(scene.valueAxes.length);
 for(let i=1;i<scene.valueAxes.length;i++){
  const a=scene.valueAxes[i];key.push(a.side,a.position);ticks(a.ticks);
 }
 key.push(scene.marks.length);
 for(const mark of scene.marks)key.push(mark);
 return key;
}
export function equalKey(a,b){
 return a!==undefined&&b!==undefined&&a.length===b.length&&a.every((v,i)=>Object.is(v,b[i]));
}
function resolvedPaint(ctx,paint){
 ctx.fillStyle='#010203';const first=ctx.fillStyle;
 ctx.fillStyle=paint;
 if(ctx.fillStyle===first){
  ctx.fillStyle='#040506';const second=ctx.fillStyle;
  ctx.fillStyle=paint;
  if(ctx.fillStyle===second)throw TypeError('Invalid or unresolved Canvas paint: '+paint);
 }
 return ctx.fillStyle;
}
function resolvedFont(ctx,font){
 ctx.font='10px sans-serif';const first=ctx.font;
 ctx.font=font;
 if(ctx.font===first){
  ctx.font='20px serif';const second=ctx.font;
  ctx.font=font;
  if(ctx.font===second)throw TypeError('Invalid Canvas font: '+font);
 }
 return ctx.font;
}
function environment(target,scene,ctx,revision){
 const doc=target.ownerDocument,view=doc?.defaultView,fonts=doc?.fonts;
 // Unknown external dependencies, or an active font loading cycle,
 // cannot be certified by a visual key.
 if(!view||!fonts||fonts.status!=='loaded'||ctx.isContextLost?.())return undefined;
 const css=view.getComputedStyle(target);
 const key=[doc,ctx,target.width,target.height,revision,
  css.color,css.colorScheme,css.direction,css.font,css.fontSize,css.fontFamily,
  css.fontWeight,css.fontStyle,css.fontStretch,css.fontVariant,css.lineHeight,
  target.closest('[lang]')?.getAttribute('lang')??doc.documentElement.lang];
 ctx.save();
 try{
  const t=scene.theme,paints=new Set([t.background,t.foreground,t.grid,t.axis]);
  for(const mark of scene.marks)paints.add(mark.color);
  for(const paint of paints)key.push(paint,resolvedPaint(ctx,paint));
  key.push(resolvedFont(ctx,t.font));
 }finally{ctx.restore();}
 return key;
}
export function createRasterReuseProbe(target,options){
 if(typeof options?.revision!=='function')throw TypeError('External raster revision callback required');
 return bind(target,options.revision,options.pixelRatio??1,options.draw??renderCanvas,options.enabled!==false);
}
function bind(target,revision,ratio,draw,enabled){
 let previous,fonts=target.ownerDocument?.fonts;
 let draws=0,reuses=0,invalidations=0,dead=false;
 function invalidate(){previous=undefined;invalidations++;}
 function listeners(add){
  const method=add?'addEventListener':'removeEventListener';
  target[method]('contextlost',invalidate);target[method]('contextrestored',invalidate);
  for(const event of ['loading','loadingdone','loadingerror'])fonts?.[method](event,invalidate);
 }
 listeners(true);
 return {
  render(scene){
   if(dead)throw Error('Raster probe destroyed');
   // A failed attempt may have dirtied the target. Never restore the
   // certificate of a previous frame after a throwing renderer.
   const prior=previous;previous=undefined;
   const key=enabled?frameKey(scene,ratio):undefined;
   const ctx=target.getContext('2d');
   if(!ctx)throw Error('Canvas 2D context is unavailable');
   if(target.ownerDocument?.fonts!==fonts){
    listeners(false);fonts=target.ownerDocument?.fonts;listeners(true);
   }
   const generation=invalidations;
   const token=revision();
   if(equalKey(prior?.key,key)){
    const state=environment(target,scene,ctx,token);
    if(generation===invalidations&&equalKey(prior.state,state)){
     previous=prior;reuses++;return;
    }
   }
   draw(target,scene,ratio);draws++;
   if(key&&generation===invalidations){
    const state=environment(target,scene,ctx,token);
    if(state&&generation===invalidations)previous={key,state};
   }
  },
  invalidate,
  get stats(){return {draws,reuses,invalidations};},
  destroy(){
   if(dead)return;dead=true;listeners(false);previous=undefined;fonts=undefined;
   target=undefined;revision=undefined;draw=undefined;
  }
 };
}

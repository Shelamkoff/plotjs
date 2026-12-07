/** The encoded radial angle domain uses the binary64 TAU period.
 * Cardinal endpoints are exact; other directions use the observed
 * reduced-angle sin/cos. Shared by picking and explicit renderer/
 * inspection points, not a substitute for native arc rasterization. */
export const TAU=2*Math.PI;
export type Direction=readonly [number,number];
export function sectorRay(angle:number):Direction {
  const a=angle%TAU;
  if(a===0)return [1,0];
  if(a===Math.PI/2)return [0,1];
  if(a===Math.PI)return [-1,0];
  if(a===3*Math.PI/2)return [0,-1];
  return [Math.cos(a),Math.sin(a)];
}
export function sectorPoint(cx:number,cy:number,radius:number,angle:number):Direction {
  const [u,v]=sectorRay(angle);
  return [cx+radius*u,cy+radius*v];
}

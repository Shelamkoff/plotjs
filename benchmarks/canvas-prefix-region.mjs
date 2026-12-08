// Experimental prefix checkpoint geometry. Not imported by src/.
// These bounds are a diagnostic admission guard, not a certificate of
// cross-engine native raster equivalence.
const MAX_SCALARS=4096,SAFE_EXTENT=2**20,GUARD=4;

/**
 * Device-space union of the old and new bounded independent primitives.
 * undefined = unsupported; null = empty intersection with the backing.
 * The caller still has to restore the complete original composed prefix.
 */
export function dirtyRegion(before,after,width,height,sx,sy){
 if(!Number.isSafeInteger(width)||width<1||width>8192||
    !Number.isSafeInteger(height)||height<1||height>8192||
    !(sx>=2**-20&&sx<=2**20&&sy>=2**-20&&sy<=2**20))return undefined;
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,scalars=0;
 for(const marks of [before,after])for(const mark of marks){
  const c=mark.coordinates,stride=mark.type==='dots'?2:mark.type==='circles'?3:mark.type==='rects'?4:0;
  if(!stride||c.length%stride||scalars+c.length>MAX_SCALARS)return undefined;
  scalars+=c.length;
  for(let i=0;i<c.length;i+=stride){
   const x=c[i],y=c[i+1];
   let l=x,t=y,r,b;
   if(mark.type==='rects'){
    const w=c[i+2],h=c[i+3];
    if(!(w>=0&&h>=0))return undefined;
    r=x+w;b=y+h;
   }else{
    const radius=mark.type==='dots'?mark.radius:c[i+2];
    if(!(radius>0))return undefined;
    l=x-radius;t=y-radius;r=x+radius;b=y+radius;
   }
   if(![l,t,r,b].every(Number.isFinite)||
     l< -SAFE_EXTENT||t< -SAFE_EXTENT||r>SAFE_EXTENT||b>SAFE_EXTENT||
     l*sx< -SAFE_EXTENT||r*sx>SAFE_EXTENT||t*sy< -SAFE_EXTENT||b*sy>SAFE_EXTENT)return undefined;
   left=Math.min(left,l*sx);top=Math.min(top,t*sy);
   right=Math.max(right,r*sx);bottom=Math.max(bottom,b*sy);
  }
 }
 if(left===Infinity)return null;
 const x=Math.max(0,Math.floor(left)-GUARD),y=Math.max(0,Math.floor(top)-GUARD);
 const endX=Math.min(width,Math.ceil(right)+GUARD),endY=Math.min(height,Math.ceil(bottom)+GUARD);
 return endX<=x||endY<=y?null:{x,y,width:endX-x,height:endY-y};
}

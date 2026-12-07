#!/usr/bin/env python3
"""Independent exact Fraction reference for the represented inscribed radius."""
from fractions import Fraction as F
import json
import math
import random
import struct
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
rng = random.Random(0x106A105)
m = float.fromhex("0x0.0000000000001p-1022")

def bits(v):
    return struct.pack(">d", v).hex()

def reference(width, height, left, right, top, bottom):
    w, h = width-left-right, height-top-bottom
    if not (w > 0 and h > 0 and left+w > left and top+h > top):
        return None
    cx, cy = left+w/2, top+h/2
    if not math.isfinite(cx) or not math.isfinite(cy):
        return None
    nominal = min(w,h)/2
    if not nominal > 0:
        return None
    def clearance(origin, span, center):
        far = F(origin)+F(span)
        if math.isfinite(origin+span):
            far = min(far,F(origin+span))
        return min(F(center)-F(origin),far-F(center))
    bound=min(F(nominal),clearance(left,w,cx),clearance(top,h,cy))
    if bound <= 0:
        return None
    radius=float(bound)
    if F(radius)>bound:
        radius=math.nextafter(radius,0)
    if not (radius>0 and cx-radius<cx<cx+radius and cy-radius<cy<cy+radius and math.isfinite(cx+radius) and math.isfinite(cy+radius)):
        return None
    return [bits(cx),bits(cy),bits(radius)]

cases=[]
def add(args,group):
    if all(math.isfinite(x) and x>=0 for x in args) and args[0]>0 and args[1]>0:
        cases.append(dict(args=args,expected=reference(*args),group=group))

for n in range(1,129):
    for k in [n,128,2*n+1]:
        add([n*m,k*m,0.,0.,0.,0.],"subnormal")
        add([k*m,n*m,0.,0.,0.,0.],"subnormal")
for x in [2.**-54,2.**-53,.1,.3,1.,2.**40,2.**53]:
    for w in [.7,1.,2.,3.,5.,8.]:
        add([x+w,16.,x,0.,0.,0.],"rounded-center")
        add([16.,x+w,0.,0.,x,0.],"rounded-center")
for i in range(10000):
    exponent=rng.randrange(-1074,1023)
    scale=math.ldexp(1.,exponent)
    width=scale*rng.uniform(1,1.9)
    height=scale*rng.uniform(1,1.9)
    left=width*(2.**-54 if i%4==0 else rng.random()*.49)
    top=height*(2.**-53 if i%5==0 else rng.random()*.49)
    right=width*rng.random()*.25
    bottom=height*rng.random()*.25
    add([width,height,left,right,top,bottom],"random-insets")
for i in range(2500):
    width=math.ldexp(rng.uniform(1,1.9),rng.randrange(-1074,1023))
    height=math.ldexp(rng.uniform(1,1.9),rng.randrange(-1074,1023))
    add([width,height,0.,0.,0.,0.],"aspect-ratio")

program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildRadialScene} from './dist/index.js';
const cases=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={};
const bits=x=>{buffer.writeDoubleBE(x);return buffer.toString('hex');};
let accepted=0,rejected=0,corrected=0;
for(const {args,expected,group} of cases){
 const [width,height,left,right,top,bottom]=args,config={kind:'pie',width,height,insets:{left,right,top,bottom},hitTesting:true,data:[{id:'a',value:1}]};
 if(expected===null){assert.throws(()=>buildRadialScene(config),RangeError,JSON.stringify(args));rejected++;}
 else{
  const scene=buildRadialScene(config),[cx,cy,,r]=scene.marks[0].coordinates;
  assert.deepEqual([bits(cx),bits(cy),bits(r)],expected,JSON.stringify(args));
  assert.equal(scene.hitTargets[0].geometry.outerRadius,r);
  if(r!==Math.min(scene.plot.width,scene.plot.height)/2)corrected++;
  accepted++;
 }
 groups[group]=(groups[group]??0)+1;
}
console.log('PLOTJS_RADIAL_LAYOUT_ORACLE '+JSON.stringify({cases:cases.length,groups,accepted,rejected,corrected,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(cases,allow_nan=False),text=True,cwd=root,check=True)

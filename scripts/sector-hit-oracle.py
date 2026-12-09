#!/usr/bin/env python3
"""Independent exact determinant and finite-segment distance oracle.

Directions are the observed finite binary64 operands, not an assertion
of correctly rounded transcendental sin/cos. Fraction computes the true
projection parameter and squared distance; verify the final binary64
rounding interval independently.
"""
from fractions import Fraction as F
from decimal import Decimal as D, localcontext
import json
import math
import random
import struct
import subprocess
from pathlib import Path
import sys
root=Path(__file__).resolve().parent.parent
rng=random.Random(0x5EC7093)
MAX=sys.float_info.max
MIN=float.fromhex("0x0.0000000000001p-1022")
INF_BITS=0x7ff0000000000000
def from_bits(i):
    return struct.unpack(">d",i.to_bytes(8,"big"))[0]
def bits(x):
    return int.from_bytes(struct.pack(">d",0.0 if x==0 else x),"big")
def number():
    while True:
        n=from_bits(rng.getrandbits(64))
        if math.isfinite(n):
            return n
def dyadic(i):
    return F(2**1024) if i==INF_BITS else F(from_bits(i))
def rounded_root(squared):
    if squared==0:
        return 0
    with localcontext() as ctx:
        ctx.prec=100
        estimate=float((D(squared.numerator)/D(squared.denominator)).sqrt())
    def at_most(i):
        if i==INF_BITS:
            return True
        midpoint=(dyadic(i)+dyadic(i+1))/2
        cmp=squared-midpoint*midpoint
        return cmp<0 or cmp==0 and i%2==0
    i=bits(estimate)
    if not at_most(i) or i>0 and at_most(i-1):
        lo,hi=0,INF_BITS
        while lo<hi:
            mid=(lo+hi)//2
            if at_most(mid):hi=mid
            else:lo=mid+1
        i=lo
    return max(1,i)
cases=[]
def add(args,group):
    x,y,cx,cy,u,v,inner,outer=map(F,args)
    dx,dy=x-cx,y-cy
    det=u*dy-v*dx
    norm=u*u+v*v
    if norm==0:
        return
    param=(dx*u+dy*v)/norm
    t=max(inner,min(outer,param))
    squared=(dx-t*u)**2+(dy-t*v)**2
    expected=rounded_root(squared)
    location="inner" if param<=inner else "outer" if param>=outer else "interior"
    cases.append(dict(args=args,group=group,side=(det>0)-(det<0),distance=f"{expected:016x}",location=location))
for args in [
    [-(2.**53),1.,0.,0.,-1.,0.,0.,2.**54],
    [1.,MIN,0.,0.,1.,0.,0.,2.],
    [MIN,0.,0.,0.,1.,MIN,0.,2.],
    [MAX/2,1.,-MAX,0.,1.,0.,0.,MAX],
    [MAX,MAX,-MAX,-MAX,1.,0.,0.,MAX],
    [3.,4.,0.,0.,1.,0.,0.,2.],
    [1.,1.,0.,0.,1.,0.,4.,8.],
    [2.**53,2.**53,0.,0.,1.,1.,0.,2.**54],
]:
    add(args,"regression")
for i in range(6000):
    a=rng.uniform(-math.pi,math.pi)
    r0,r1=sorted([abs(number()),abs(number())])
    if r0==r1:continue
    add([number(),number(),number(),number(),math.cos(a),math.sin(a),r0,r1],"finite-bits")
# Cancellation near a supporting ray and segment endpoints.
for i in range(4000):
    a=rng.uniform(-math.pi,math.pi)
    u,v=math.cos(a),math.sin(a)
    r=math.ldexp(rng.uniform(.25,.5),rng.randrange(-1022,1023))
    x,y=r*u,r*v
    x=math.nextafter(x,math.inf if i%2 else -math.inf)
    add([x,y,0.,0.,u,v,r/2,2*r],"near-ray")
for i in range(2000):
    a=rng.uniform(-math.pi,math.pi)
    r0,r1=sorted([rng.randrange(0,2**52)*MIN,rng.randrange(0,2**52)*MIN])
    if r0==r1:continue
    add([*(rng.randrange(-2**52,2**52)*MIN for _ in range(4)),math.cos(a),math.sin(a),r0,r1],"subnormal")
# Sample the cardinal interior fast path at varied exponent scales.
# These samples do not exercise projection beyond either endpoint.
for i in range(4000):
    u,v=[(1.,0.),(-1.,0.),(0.,1.),(0.,-1.)][i%4]
    r=math.ldexp(rng.uniform(.25,.5),rng.randrange(-1022,1023))
    orthogonal=math.ldexp(rng.uniform(-1.,1.),rng.randrange(-1074,1023))
    add([r*u-orthogonal*v,r*v+orthogonal*u,0.,0.,u,v,r/2,2*r],"cardinal")
# Cross the signed longitudinal parameter with both perpendicular sides,
# translated centers, all cardinal directions and the subnormal/normal
# exponent range. Every coordinate is an exact small integer times a
# power of two. Negative parameters must clamp to the inner endpoint,
# not to an absolute distance along the supporting line.
for exponent in [-1074,-1060,-1022,-500,0,500,1016]:
    unit=2.**exponent
    for u,v in [(1,0),(-1,0),(0,1),(0,-1)]:
        for cx,cy in [(0,0),(17,-23),(-19,27)]:
            for longitudinal in [-12,-4,0,1,3,4,5,8,11,12,16,20]:
                for perpendicular in [-5,-1,0,1,5]:
                    x=(cx+u*longitudinal-v*perpendicular)*unit
                    y=(cy+v*longitudinal+u*perpendicular)*unit
                    add([x,y,cx*unit,cy*unit,u,v,4*unit,12*unit],"cardinal-lattice")
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exactRaySide,exactSectorEdgeGap} from './dist/affine-fallback.js';
const cases=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={},locations={},cardinalLocations={},cardinalSides={};
const bits=x=>{buffer.writeDoubleBE(x===0?0:x);return buffer.toString('hex');};
let minimum=0,overflow=0,zero=0;
for(const c of cases){
 assert.equal(exactRaySide(...c.args.slice(0,6)),c.side,JSON.stringify(c));
 const d=exactSectorEdgeGap(...c.args);
 assert.equal(bits(d),c.distance,JSON.stringify({...c,actual:d}));
 groups[c.group]=(groups[c.group]??0)+1;locations[c.location]=(locations[c.location]??0)+1;
 if(c.group==='cardinal-lattice'){
  cardinalLocations[c.location]=(cardinalLocations[c.location]??0)+1;
  cardinalSides[c.side]=(cardinalSides[c.side]??0)+1;
 }
 if(d===Number.MIN_VALUE)minimum++;if(d===Infinity)overflow++;if(d===0)zero++;
}
assert.equal(groups['cardinal-lattice'],5040);
assert.deepEqual(cardinalLocations,{inner:2520,interior:1260,outer:1260});
assert.deepEqual(cardinalSides,{'-1':2016,'0':1008,'1':2016});
console.log('PLOTJS_SECTOR_HIT_ORACLE '+JSON.stringify({cases:cases.length,groups,locations,cardinalLocations,cardinalSides,minimum,overflow,zero,exactSide:true,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(cases,allow_nan=False),text=True,cwd=root,check=True)

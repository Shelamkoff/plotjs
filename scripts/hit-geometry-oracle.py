#!/usr/bin/env python3
"""Independent exact-side and rounded-distance oracle for exceptional hits.

Use Fraction for squared coordinates and Decimal for a rationalized
positive distance estimate. Check exact midpoint inequalities in Fraction
before accepting an IEEE 754 rounding. No host hypot result is an oracle.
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
rng=random.Random(0x917A92)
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
def decimal(f):
    return D(f.numerator)/D(f.denominator)
def rounded_radial(args):
    x,y,cx,cy,r=map(F,args[:5])
    inner=args[5]
    s=(x-cx)**2+(y-cy)**2
    diff=r*r-s if inner else s-r*r
    if diff<=0:
        return 0
    with localcontext() as ctx:
        ctx.prec=100
        estimate=float(decimal(diff)/(decimal(s).sqrt()+decimal(r)))
    def at_most(i):
        if i==INF_BITS:
            return True
        midpoint=(dyadic(i)+dyadic(i+1))/2
        edge=r-midpoint if inner else r+midpoint
        if inner and edge<0:
            return True
        cmp=edge*edge-s if inner else s-edge*edge
        return cmp<0 or cmp==0 and i%2==0
    i=bits(estimate)
    # Decimal estimate usually suffices. Exact independent comparisons
    # handle a tie, overflow threshold or subnormal quantization.
    if not at_most(i) or i>0 and at_most(i-1):
        lo,hi=0,INF_BITS
        while lo<hi:
            mid=(lo+hi)//2
            if at_most(mid):hi=mid
            else:lo=mid+1
        i=lo
    return max(1,i)
def rounded_rect(args):
    p,o,e=map(F,args)
    try:
        return bits(float(max(F(0),p-o-e)))
    except OverflowError:
        return INF_BITS
radial=[]
def add(args,group):
    radial.append(dict(args=args,expected=f"{rounded_radial(args):016x}",group=group))
for inner in [False,True]:
    for args in [[0.,1.,2.**53,0.,2.**53],[0.,MIN,1.,0.,1.],[MIN,MIN,0.,0.,MIN],[MIN,MIN,0.,0.,2*MIN],[MAX,0.,-MAX,0.,MAX],[MAX,MAX,-MAX,-MAX,MAX],[0.,0.,0.,0.,MIN]]:
        add(args+[inner],"regression")
for i in range(6000):
    args=[number() for _ in range(4)]+[abs(number()),bool(i%2)]
    add(args,"finite-bits")
# Tangent distances constructed from representable coordinates; the
# radius may be on either side of the exact norm after binary64 rounding.
for i in range(4000):
    exponent=rng.randrange(-1022,1023)
    x=math.ldexp(rng.uniform(.25,1),exponent)
    y=math.ldexp(rng.uniform(.25,1),exponent-rng.randrange(0,1100))
    r=math.hypot(x,y)
    if i%3==0:
        r=math.nextafter(r,math.inf)
    elif i%3==1:
        r=math.nextafter(r,0.)
    if not math.isfinite(r):
        r=MAX
    add([x,y,0.,0.,r,bool(i%2)],"near-tangent")
for i in range(2000):
    x,y,cx,cy=(rng.randrange(-2**52,2**52)*MIN for _ in range(4))
    r=rng.randrange(0,2**52)*MIN
    add([x,y,cx,cy,r,bool(i%2)],"subnormal")
# Exact scalar reductions, including original subtraction overflow
# and cancellation, are verified independently on both coordinate axes.
for i in range(4000):
    q,c,r=number(),number(),abs(number())
    args=[q,0.,c,0.,r,bool(i%2)] if i%4<2 else [0.,q,0.,c,r,bool(i%2)]
    add(args,"axis-aligned")
rect=[]
for _ in range(8000):
    args=[number(),number(),abs(number())]
    rect.append(dict(args=args,expected=f"{rounded_rect(args):016x}"))
for i in range(1000):
    origin=2.**rng.randrange(-1000,1023)
    extent=math.ulp(origin)*rng.uniform(.5,100)
    position=origin+extent
    if math.isfinite(position):
        args=[position,origin,extent]
        rect.append(dict(args=args,expected=f"{rounded_rect(args):016x}"))
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exactRadialGap,exactRectGap} from './dist/affine-fallback.js';
const {radial,rect}=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={};
function bits(x){buffer.writeDoubleBE(x===0?0:x);return buffer.toString('hex');}
let zero=0,positive=0,overflow=0,minimum=0;
for(const c of radial){
 const actual=exactRadialGap(...c.args);
 assert.equal(bits(actual),c.expected,JSON.stringify({...c,actual}));
 groups[c.group]=(groups[c.group]??0)+1;
 if(actual===0)zero++;else if(actual===Infinity)overflow++;else positive++;
 if(actual===Number.MIN_VALUE)minimum++;
}
for(const c of rect)assert.equal(bits(exactRectGap(...c.args)),c.expected,JSON.stringify(c));
console.log('PLOTJS_HIT_GEOMETRY_ORACLE '+JSON.stringify({radialCases:radial.length,groups,zero,positive,overflow,minimum,rectCases:rect.length,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(dict(radial=radial,rect=rect),allow_nan=False),text=True,cwd=root,check=True)

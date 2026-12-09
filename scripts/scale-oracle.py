#!/usr/bin/env python3
"""Independent exact affine endpoint and integral-time projection oracle."""
from fractions import Fraction
import json
import math
import random
import struct
import subprocess
from pathlib import Path
import sys
root=Path(__file__).resolve().parent.parent
rng=random.Random(0x5CA1E)
MAX=sys.float_info.max
MIN=float.fromhex("0x0.0000000000001p-1022")
LIMIT=8640000000000000
def number():
    while True:
        v=struct.unpack(">d",rng.getrandbits(64).to_bytes(8,"big"))[0]
        if math.isfinite(v):
            return v
def bits(x):
    return struct.pack(">d",x).hex()
def reference(v,a,b,c,d):
    v,a,b,c,d=map(Fraction.from_float,map(float,[v,a,b,c,d]))
    return c+(d-c)*(v-a)/(b-a)
cases=[]
def add(kind,domain,range_,value,group):
    a,b=domain;c,d=range_
    if kind=="invert" or kind=="epoch":
        r=reference(value,c,d,a,b)
    else:
        r=reference(value,a,b,c,d)
    expected=math.floor(r+Fraction(1,2)) if kind=="epoch" else float(r)
    cases.append(dict(kind=kind,domain=domain,range=range_,value=value,expected=bits(expected),group=group))
for _ in range(10000):
    a,v,b=sorted(number() for _ in range(3))
    if not a<v<b:
        continue
    c=-abs(number());d=abs(number())
    if not c<0<d:
        continue
    if rng.random()<.5:
        c,d=d,c
    add("map",[a,b],[c,d],v,"crossing-output")
for _ in range(5000):
    c,v,d=sorted(number() for _ in range(3))
    a=-abs(number());b=abs(number())
    if not c<v<d or not a<0<b:
        continue
    if rng.random()<.5:c,d=d,c
    add("invert",[a,b],[c,d],v,"crossing-inverse")
for _ in range(2000):
    a,v,b=sorted(number() for _ in range(3))
    if not a<v<b:continue
    c=rng.randrange(0,2**30)*MIN;d=c+rng.randrange(1,2**20)*MIN
    if rng.random()<.5:c,d=d,c
    add("map",[a,b],[c,d],v,"subnormal-output")
for _ in range(2000):
    b=2.**rng.randrange(500,1024);v=2.**rng.randrange(-1074,-600)
    add("map",[0,b],[0,b/2],v,"fraction-underflow")
for _ in range(10000):
    a=rng.randrange(-LIMIT,LIMIT);b=rng.randrange(a+1,LIMIT+1)
    if rng.random()<.5:
        a=rng.choice([-LIMIT,LIMIT-100000]);b=a+rng.randrange(1,100000)
    c,v,d=sorted(number() for _ in range(3))
    if not c<v<d:continue
    if rng.random()<.5:c,d=d,c
    add("epoch",[a,b],[c,d],v,"epoch-inverse")
# Explicit subnormal destination lattices cover both zero signs, ties
# and nonzero results below the half-minimum rounding threshold. Inputs
# are strictly interior, so endpoint signed-zero preservation is separate.
for k in [1,2,3,4,5,7,9,16,31,64]:
    for bounds in [[-k*MIN,0.0],[0.0,k*MIN],[-k*MIN,k*MIN]]:
        for reverse in [False,True]:
            for i in range(1,64):
                add("map",[0,64],bounds[::-1] if reverse else bounds,i,"signed-subnormal-map")
                add("invert",bounds,[64,0] if reverse else [0,64],i,"signed-subnormal-inverse")
# Cross every selected binade from a subnormal source interval.
# The exceptional arithmetic contract requires exact rounding here,
# including the unequal spacing on either side of ordinary powers of two.
# Each map/inverse case is explicitly counted; no random exclusions.
for exponent in [-1022,-1021,-1000,-500,-1,0,1,500,1023]:
    boundary=math.ldexp(1.0,exponent)
    lo=hi=boundary
    for _ in range(4):
        lo=math.nextafter(lo,-math.inf)
        hi=math.nextafter(hi,math.inf)
    for bounds in [[lo,hi],[-hi,-lo]]:
        for reverse in [False,True]:
            for i in range(1,64):
                source=[0.0,64*MIN]
                add("map",source,bounds[::-1] if reverse else bounds,i*MIN,"binade-transition-map")
                add("invert",bounds,source[::-1] if reverse else source,i*MIN,"binade-transition-inverse")
ticks=[]
for _ in range(1500):
    a=rng.randrange(-LIMIT,LIMIT);b=min(LIMIT,a+rng.randrange(1,10000))
    if rng.random()<.5:b=rng.randrange(a+1,LIMIT+1)
    n=rng.randrange(2,80)
    expected=[]
    for i in range(n):
        v=math.floor(Fraction(a*(n-1)+(b-a)*i,n-1)+Fraction(1,2))
        if not expected or v>expected[-1]:expected.append(v)
    ticks.append({"domain":[a,b],"count":n,"expected":expected})
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LinearScale,TimeScale} from './dist/index.js';
const {cases,ticks}=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={};
let negativeZeros=0,positiveZeros=0;
const bits=x=>{buffer.writeDoubleBE(x);return buffer.toString('hex');};
for(const c of cases){
 const scale=c.kind==='epoch'?new TimeScale(c.domain,c.range):new LinearScale(c.domain,c.range);
 const value=c.kind==='map'?scale.map(c.value):scale.invert(c.value);
 assert.equal(bits(value),c.expected,JSON.stringify({...c,actual:value}));
 if(Object.is(value,-0))negativeZeros++;else if(value===0)positiveZeros++;
 groups[c.group]=(groups[c.group]??0)+1;
}
assert.ok(negativeZeros>0&&positiveZeros>0,"Both zero signs must be exercised");
assert.equal(groups['binade-transition-map'],2268);
assert.equal(groups['binade-transition-inverse'],2268);
let tickValues=0;
for(const c of ticks){
 const scale=new TimeScale(c.domain,[100,0]);
 assert.deepEqual(scale.ticks(c.count),c.expected,JSON.stringify(c));tickValues+=c.expected.length;
}
console.log('PLOTJS_SCALE_ORACLE '+JSON.stringify({projections:cases.length,groups,tickSets:ticks.length,tickValues,negativeZeros,positiveZeros,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps({"cases":cases,"ticks":ticks},allow_nan=False),text=True,cwd=root,check=True)

#!/usr/bin/env python3
"""Independent rational oracle for exact affine viewport recovery."""
from fractions import Fraction
import json
import math
import random
import struct
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
rng = random.Random(0x7E71B0)
MAX = sys.float_info.max
MIN = float.fromhex("0x0.0000000000001p-1022")

def number():
    while True:
        v = struct.unpack(">d", rng.getrandbits(64).to_bytes(8, "big"))[0]
        if math.isfinite(v):
            return v

def bits(x):
    # Domain contracts do not distinguish signed zero at rounded endpoints.
    return struct.pack(">d", 0.0 if x == 0 else x).hex()

def reference(case):
    full, domain, factor, source, target, time = case
    fa, fb, a, b, f, s, t = map(Fraction.from_float, map(float, [*full, *domain, factor, source, target]))
    width = b-a
    span = width/f
    if span >= fb-fa:
        return list(map(bits, full))
    start = max(fa, min(fb-span, a+width*s-span*t))
    end = start+span
    if time:
        def rounded(v):
            return float(math.floor(v+Fraction(1,2)))
    else:
        rounded = float
    lo, hi = rounded(start), rounded(end)
    return list(map(bits, (lo, hi) if lo<hi else domain))

cases = [
    [[-MAX, MAX],[0.,1.],2.,.5,.5,False],
    [[-MAX, MAX],[MIN,5*MIN],2.,.5,.5,False],
    [[-MAX, MAX],[0.,2.],1.,MAX,MAX,False],
    [[-MAX, MAX],[-1.,1.],MIN,.5,.5,False],
    [[-8640000000000000,8640000000000000],[8639999999999900,8639999999999901],1.,.49,0.,True],
]
while len(cases)<20005:
    a,b,c,d=sorted(number() for _ in range(4))
    if not b<c:
        continue
    f=abs(number())
    if f==0:
        continue
    s,t=(rng.choice([number(),rng.random(),rng.uniform(-10,10)]) for _ in range(2))
    cases.append([[a,d],[b,c],f,s,t,False])
limit=8640000000000000
for _ in range(10000):
    a=rng.randrange(-limit,limit)
    b=min(limit,a+rng.randrange(1,1000000))
    f=rng.choice([.5,1.,2.,rng.uniform(.1,10.)])
    cases.append([[-limit,limit],[a,b],f,rng.uniform(-2,2),rng.uniform(-2,2),True])
records=[{"args":case,"expected":reference(case)} for case in cases]
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exactViewportBounds} from './dist/affine-fallback.js';
const buffer=Buffer.alloc(8);
const bits=v=>{buffer.writeDoubleBE(v===0?0:v);return buffer.toString('hex');};
let n=0,time=0;
for(const {args,expected} of JSON.parse(readFileSync(0,'utf8'))){
 const actual=exactViewportBounds(...args);
 assert.deepEqual(actual.map(bits),expected,JSON.stringify(args));
 if(args[5])time++;n++;
}
console.log('PLOTJS_VIEWPORT_ORACLE '+JSON.stringify({cases:n,time,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(records,allow_nan=False),text=True,cwd=root,check=True)

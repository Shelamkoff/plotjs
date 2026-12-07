#!/usr/bin/env python3
"""Independent Decimal logarithmic navigation endpoint oracle.

Unlike the exact affine oracle, this checks a stated binary64 error
budget, not correct rounding of transcendental functions.
"""
from decimal import Decimal, localcontext
import json
import math
import random
import struct
import subprocess
from pathlib import Path

root=Path(__file__).resolve().parent.parent
rng=random.Random(0x10A85)
MIN=float.fromhex("0x0.0000000000001p-1022")
MAX=float.fromhex("0x1.fffffffffffffp+1023")
MAX_BITS=0x7fefffffffffffff

def from_bits(bits):
    return struct.unpack(">d",bits.to_bytes(8,"big"))[0]

def ref(case):
    full,domain,factor,source,target=case["args"]
    with localcontext() as ctx:
        ctx.prec=112
        fa,fb,a,b,f,s,t=map(Decimal.from_float,map(float,[*full,*domain,factor,source,target]))
        width=(b/a).ln()
        span=width/f
        whole=(fb/fa).ln()
        if span>=whole:
            return full
        lower=(fa/a).ln()
        upper=(fb/a).ln()-span
        start=max(lower,min(upper,width*s-span*t))
        # Use the exact boundary itself when clamped. No extra conversion
        # of a rounded absolute binary64 logarithm is involved.
        lo=fa if start==lower else a*start.exp()
        hi=fb if start==upper else a*(start+span).exp()
        lo,hi=float(lo),float(hi)
        return [lo,hi] if lo<hi else domain

cases=[]
def add(group,kind,full,domain,factor,source,target,ulps):
    case={"group":group,"kind":kind,"args":[full,domain,factor,source,target],"ulps":ulps}
    case["expected"]=ref(case)
    cases.append(case)

# Most narrow spans collapse in the old full-domain arithmetic, or
# lose several digits there. Keep at least several representable values
# in the requested span so the oracle doesn't conflate tie ambiguity.
for _ in range(6000):
    ai=rng.randrange(0x0010000000000000,MAX_BITS-2**22)
    a=from_bits(ai)
    b=from_bits(ai+rng.randrange(256,2**20))
    kind=rng.choice(["zoom","pan","pinch"])
    if kind=="zoom":
        f=rng.choice([.125,.5,2.,4.,8.,16.])
        s=t=rng.random()
    elif kind=="pan":
        f=1.;s=rng.uniform(-3,3);t=0.
    else:
        f=rng.choice([.25,.5,2.,4.,8.])
        s=rng.uniform(-.25,1.25);t=rng.uniform(-.25,1.25)
    add("local-normal",kind,[MIN,MAX],[a,b],f,s,t,4)

for _ in range(1000):
    ai=rng.randrange(2**36,2**52-2**20)
    a,b=from_bits(ai),from_bits(ai+rng.randrange(256,2**16))
    add("subnormal","zoom",[MIN,MAX],[a,b],rng.choice([.5,2.,4.,8.]),.5,.5,4)

# Very narrow requested span from a much wider visible interval.
# Transcendental error grows with large relative shifts; the tolerance
# here is 4096 ULPs (roughly <= 9.1e-13 relative for normals).
for _ in range(1000):
    x=rng.uniform(-280,250);y=min(300,x+rng.uniform(1,50))
    a,b=10.**x,10.**y
    f=2.**rng.randrange(31,40)
    s=rng.random()
    add("large-zoom","zoom",[MIN,MAX],[a,b],f,s,s,4096)

# Translate a narrow normal interval by many orders of magnitude while
# keeping the result far from quantized subnormal boundaries.
for _ in range(1000):
    a=10.**rng.uniform(-100,100)
    ai=int.from_bytes(struct.pack(">d",a),"big")
    b=from_bits(ai+rng.randrange(2**15,2**20))
    shift=rng.uniform(-200,200)
    delta=shift/math.log1p((b-a)/a)
    add("large-pan","pan",[MIN,MAX],[a,b],1.,delta,0.,4096)

program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {zoomViewport,panViewport,solveViewportPinch} from './dist/index.js';
const cases=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={};
function bits(x){buffer.writeDoubleBE(x);return buffer.readBigUInt64BE();}
function distance(a,b){const x=bits(a),y=bits(b);return Number(x>y?x-y:y-x);}
for(const c of cases){
 const [fullDomain,domain,factor,source,target]=c.args;
 const axis={kind:'log',fullDomain,domain,range:[0,1]};
 const actual=c.kind==='zoom'?zoomViewport(axis,factor,source):c.kind==='pan'?panViewport(axis,source):
  solveViewportPinch(axis,factor,{sourcePosition:source,targetPosition:target,nextRange:axis.range,previewRange:()=>axis.range}).viewport;
 assert.ok(actual[0]>=fullDomain[0]&&actual[1]<=fullDomain[1]&&actual[0]<actual[1],JSON.stringify({c,actual}));
 const group=groups[c.group]??={cases:0,maxUlps:0,maxRelative:0,maxRelativeLogSpanError:0};
 for(let i=0;i<2;i++){
  const ulps=distance(actual[i],c.expected[i]);
  assert.ok(ulps<=c.ulps,JSON.stringify({c,actual,ulps}));
  group.maxUlps=Math.max(group.maxUlps,ulps);
  group.maxRelative=Math.max(group.maxRelative,Math.abs((actual[i]-c.expected[i])/c.expected[i]));
 }
 const span=pair=>Math.log1p((pair[1]-pair[0])/pair[0]);
 const expectedSpan=span(c.expected),actualSpan=span(actual);
 // Endpoint tolerance alone could miss loss of a tiny window. Bound
 // relative width error independently, allowing binary64 endpoint
 // quantization (two endpoint rounding errors).
 const ulp=pair=>Math.max(Number.MIN_VALUE,2**Math.max(-1074,Math.floor(Math.log2(pair[1]))-52));
 const quantization=4*ulp(c.expected)/c.expected[0]/expectedSpan;
 const error=Math.abs(actualSpan-expectedSpan)/expectedSpan;
 assert.ok(error<=Math.max(1e-8,quantization),JSON.stringify({c,actual,error,quantization}));
 group.maxRelativeLogSpanError=Math.max(group.maxRelativeLogSpanError,error);group.cases++;
}
console.log('PLOTJS_LOG_VIEWPORT_ORACLE '+JSON.stringify({cases:cases.length,groups}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(cases,allow_nan=False),text=True,cwd=root,check=True)

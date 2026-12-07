#!/usr/bin/env python3
"""Independent Decimal exterior log projection and Fraction residual oracle."""
from decimal import Decimal as D, localcontext
from fractions import Fraction
import json
import math
import random
import struct
import subprocess
from pathlib import Path
root=Path(__file__).resolve().parent.parent
rng=random.Random(0x10A91)
MIN=float.fromhex("0x0.0000000000001p-1022")
MAX=float.fromhex("0x1.fffffffffffffp+1023")
MAX_BITS=0x7fefffffffffffff
def from_bits(x):
    return struct.unpack(">d",x.to_bytes(8,"big"))[0]
def number():
    while True:
        v=from_bits(rng.getrandbits(64))
        if math.isfinite(v):
            return v
def bits(x):
    return struct.pack(">d",0.0 if x==0 else x).hex()
cases=[]
def add(group,full,domain,range_,value):
    with localcontext() as ctx:
        ctx.prec=112
        a,b,c,d,v=map(D.from_float,map(float,[*domain,*range_,value]))
        w=(b/a).ln()
        result=c+(d-c)*(v/a).ln()/w if v<a else d+(d-c)*(v/b).ln()/w
        expected=float(result)
        # Exclude ambiguous near-overflow thresholds: transcendental
        # input approximation is not a correctly rounded guarantee.
        if abs(abs(result)-D.from_float(MAX))<D.from_float(MAX)*D("1e-12"):
            return
        cases.append(dict(group=group,full=full,domain=domain,range=range_,value=value,
                          expected=expected if math.isfinite(expected) else None))
for i in range(3000):
    ai=rng.randrange(1,0x3ff0000000000000)
    bi=rng.randrange(0x4000000000000000,MAX_BITS-64)
    vi=bi+rng.randrange(1,65)
    a,b,v=map(from_bits,[ai,bi,vi])
    add("upper-tail",[a,v],[a,b],[1 if i%2==0 else -1,0],v)
for i in range(2000):
    ai=rng.randrange(65,0x3ff0000000000000)
    bi=rng.randrange(0x4000000000000000,MAX_BITS+1)
    vi=ai-rng.randrange(1,65)
    a,b,v=map(from_bits,[ai,bi,vi])
    add("lower-tail",[v,b],[a,b],[0,1 if i%2==0 else -1],v)
for i in range(3000):
    a,b,c=map(from_bits,sorted(rng.sample(range(1,MAX_BITS+1),3)))
    domain,value=([a,b],c) if i%2==0 else ([b,c],a)
    range_=rng.choice([[16,468],[468,16],[-100,100],[100,-100],[0,MAX],[MAX,0],[MIN,2*MIN],[2*MIN,MIN]])
    add("mixed-exterior",[a,c],domain,range_,value)
residuals=[]
def add_residual(origin,oldspan,newspan,position,oldrange,newrange,target):
    o,s,w,x,pa,pb,qa,qb,t=map(Fraction.from_float,map(float,[origin,oldspan,newspan,position,*oldrange,*newrange,target]))
    r=abs(qa+(qb-qa)*(o+s*(x-pa)/(pb-pa))/w-t)
    try:
        expected=float(r)
    except OverflowError:
        expected=math.inf
    residuals.append(dict(args=[origin,oldspan,newspan,position,oldrange,newrange,target],expected=bits(expected)))
# Exact residual arithmetic on finite observed logarithmic operands.
# Extreme exterior positions and both orientations stress the rational
# algebra independently from any approximation in Math.log/Math.log1p.
for _ in range(8000):
    a,b,c,d,x,t=(number() for _ in range(6))
    if a==b or c==d:
        continue
    s=math.copysign(2.**rng.randrange(-52,11),b-a)
    w=math.copysign(2.**rng.randrange(-52,11),d-c)
    add_residual(rng.uniform(-1455,1455),s,w,x,[a,b],[c,d],t)
for _ in range(2000):
    a,b,x=(number() for _ in range(3))
    if a==b:
        continue
    s=math.copysign(rng.uniform(.00001,1455),b-a)
    add_residual(0.,s,s,x,[a,b],[a,b],x)
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectionScale,resolveAxisView,UnrepresentableProjectionError} from './dist/viewport.js';
import {exactLogAnchorResidual} from './dist/affine-fallback.js';
const {cases,residuals}=JSON.parse(readFileSync(0,'utf8')),groups={},buf=Buffer.alloc(8);
function bits(x){buf.writeDoubleBE(x===0?0:x);return buf.toString('hex');}
function dist(a,b){if(b<a)return -dist(b,a);const r=(b-a)/a;return Number.isFinite(r)?Math.log1p(r):Math.log(b)-Math.log(a);}
for(const c of cases){
 const {scale,view}=resolveAxisView('log',c.full,c.range,c.domain),p=projectionScale(scale,view);
 const g=groups[c.group]??={cases:0,overflow:0,maxRelativeOrScaledError:0,priorLost:0,currentLost:0};
 g.cases++;
 if(c.expected===null){
  assert.throws(()=>p.map(c.value),UnrepresentableProjectionError,JSON.stringify(c));g.overflow++;continue;
 }
 const actual=p.map(c.value),[a,b]=c.domain,[r,s]=c.range,old=r+(s-r)*(dist(a,c.value)/dist(a,b));
 assert.ok(Number.isFinite(actual),JSON.stringify({c,actual}));
 const tail=c.group!=='mixed-exterior';
 const denom=tail?Math.abs(c.expected):Math.max(Math.abs(c.expected),Math.abs(r),Math.abs(s),Number.MIN_VALUE);
 const error=Math.abs(actual/denom-c.expected/denom);
 if(tail)assert.ok(error<=3e-13,JSON.stringify({c,actual,error}));
 else assert.ok(Math.abs(actual-c.expected)<=Math.max(2*Number.MIN_VALUE,denom*3e-13),JSON.stringify({c,actual,error}));
 g.maxRelativeOrScaledError=Math.max(g.maxRelativeOrScaledError,error);
 if(c.expected!==0&&old===0)g.priorLost++;
 if(c.expected!==0&&actual===0)g.currentLost++;
}
for(const {args,expected} of residuals){
 const actual=exactLogAnchorResidual(...args);
 assert.equal(bits(actual),expected,JSON.stringify({args,actual,expected}));
}
console.log('PLOTJS_LOG_EXTRAPOLATION_ORACLE '+JSON.stringify({projections:cases.length,groups,residualCases:residuals.length,residualBitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps({"cases":cases,"residuals":residuals},allow_nan=False),text=True,cwd=root,check=True)

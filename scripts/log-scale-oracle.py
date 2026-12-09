#!/usr/bin/env python3
"""Independent Decimal logarithmic projection/inverse and geometric ticks.

Check observed error budgets, not universal correctly rounded log/exp.
Compare the same inputs with the captured alpha.89 formulas as evidence.
"""
from decimal import Decimal as D, localcontext
import json
import random
import math
import struct
import subprocess
from pathlib import Path
root=Path(__file__).resolve().parent.parent
rng=random.Random(0x10A90)
MIN=float.fromhex("0x0.0000000000001p-1022")
MAX=float.fromhex("0x1.fffffffffffffp+1023")
MAX_BITS=0x7fefffffffffffff
def from_bits(x):
    return struct.unpack(">d",x.to_bytes(8,"big"))[0]
def bits(x):
    return int.from_bytes(struct.pack(">d",x),"big")
def inverse(a,b,t,u):
    w=(b/a).ln()
    return a*(w*t).exp() if t<=D(".5") else b*(-w*u).exp()
cases=[]
def add(group,kind,domain,range_,value,budget):
    with localcontext() as ctx:
        ctx.prec=112
        a,b,c,d,v=map(D.from_float,map(float,[*domain,*range_,value]))
        if kind=="invert":
            t=(v-c)/(d-c);u=(v-d)/(c-d)
            expected=inverse(a,b,t,u)
        else:
            w=(b/a).ln();t=(v/a).ln()/w;u=(b/v).ln()/w
            expected=c+(d-c)*t if t<=D(".5") else d+(c-d)*u
        cases.append(dict(group=group,kind=kind,domain=domain,range=range_,value=value,expected=float(expected),budget=budget))
for i in range(4000):
    a,b=sorted(from_bits(rng.randrange(1,MAX_BITS+1)) for _ in range(2))
    if a==b:continue
    add("wide-inverse","invert",[a,b],[0,1] if i%2==0 else [1,0],rng.random(),2048)
for i in range(2000):
    a,b=sorted(from_bits(rng.randrange(1,MAX_BITS+1)) for _ in range(2))
    if a==b:continue
    add("upper-inverse","invert",[a,b],[1,0],2.**-rng.randrange(40,71),2)
for i in range(2000):
    ai=rng.randrange(1,2**52-2**30);bi=ai+rng.randrange(1,2**30)
    add("subnormal-inverse","invert",[from_bits(ai),from_bits(bi)],[0,1],rng.random(),1)
for i in range(2000):
    ai=rng.randrange(1,MAX_BITS-2**20);bi=ai+rng.randrange(64,2**20)
    add("narrow-inverse","invert",[from_bits(ai),from_bits(bi)],[0,1],rng.random(),1)
for i in range(2000):
    ai=rng.randrange(1,0x3ff0000000000000);bi=rng.randrange(0x4000000000000000,MAX_BITS+1)
    x=from_bits(bi-rng.randrange(1,64))
    add("upper-map","map",[from_bits(ai),from_bits(bi)],[1,0],x,16)
# Ordinary signed or positive physical ranges have a bounded absolute
# normalized error; exclude near-zero relative cancellation from ULP claims.
for i in range(2000):
    ai,vi,bi=sorted(rng.sample(range(1,MAX_BITS+1),3))
    add("wide-map","map",[from_bits(ai),from_bits(bi)],[16,468] if i%2==0 else [468,16],from_bits(vi),2048)
ticks=[]
with localcontext() as ctx:
    ctx.prec=112
    for _ in range(600):
        ai=rng.randrange(1,MAX_BITS-2**20);bi=min(MAX_BITS,ai+rng.randrange(2**19,2**30))
        if rng.random()<.5:
            bi=rng.randrange(ai+2**19,MAX_BITS+1)
        a,b=from_bits(ai),from_bits(bi)
        n=rng.randrange(2,65)
        da,db=map(D.from_float,[a,b])
        values=[]
        for i in range(n):
            t=D(i)/D(n-1);u=D(n-1-i)/D(n-1)
            v=float(inverse(da,db,t,u))
            if not values or v>values[-1]:values.append(v)
        ticks.append(dict(domain=[a,b],count=n,expected=values))
# Explicit subnormal geometric lattices, including dense subdivisions
# that collapse to the same representable value. The selected fixtures
# are separated from half-ULP ties; require the entire rounded sequence.
with localcontext() as ctx:
    ctx.prec=112
    for ai,bi,n in [(1,16,9),(1,64,17),(3,20,17),(7,8,1000),(7,11,33),(15,17,1000)]:
        a,b=from_bits(ai),from_bits(bi)
        da,db=map(D.from_float,[a,b])
        values=[]
        for i in range(n):
            t=D(i)/D(n-1);u=D(n-1-i)/D(n-1)
            v=float(inverse(da,db,t,u))
            if not values or v>values[-1]:values.append(v)
        ticks.append(dict(domain=[a,b],count=n,expected=values,budget=0,lattice=True))
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {LinearScale,LogScale} from './dist/index.js';
const {cases,ticks}=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={};
function bits(x){buffer.writeDoubleBE(x);return buffer.readBigUInt64BE();}
function ulps(a,b){const x=bits(a),y=bits(b);return Number(x>y?x-y:y-x);}
function distance(a,b){const r=(b-a)/a;return Number.isFinite(r)?Math.log1p(r):Math.log(b)-Math.log(a);}
function prior(c){
 const [a,b]=c.domain,unit=new LinearScale([0,1],c.range),span=distance(a,b);
 if(c.kind==='map')return unit.map(c.value===a?0:c.value===b?1:Math.min(1,Math.max(0,distance(a,c.value)/span)));
 const t=unit.invert(c.value);if(t===0)return a;if(t===1)return b;
 const delta=span*t,first=Math.min(delta,700),second=Math.min(delta-first,700);
 return Math.max(a,Math.min(b,(a+a*Math.expm1(first))*Math.exp(second)*Math.exp(delta-first-second)));
}
for(const c of cases){
 const scale=new LogScale(c.domain,c.range),actual=scale[c.kind](c.value),old=prior(c),err=ulps(actual,c.expected),oldErr=ulps(old,c.expected);
 assert.ok(Number.isFinite(actual),JSON.stringify({c,actual}));
 assert.ok(err<=c.budget,JSON.stringify({c,actual,old,err,oldErr}));
 const group=groups[c.group]??={cases:0,maxUlps:0,priorMaxUlps:0,maxRelative:0,priorMaxRelative:0,improved:0,worsened:0,priorZero:0,currentZero:0};
 group.cases++;group.maxUlps=Math.max(group.maxUlps,err);group.priorMaxUlps=Math.max(group.priorMaxUlps,oldErr);
 group.maxRelative=Math.max(group.maxRelative,Math.abs((actual-c.expected)/c.expected));group.priorMaxRelative=Math.max(group.priorMaxRelative,Math.abs((old-c.expected)/c.expected));
 if(err<oldErr)group.improved++;if(err>oldErr)group.worsened++;
 if(old===0&&c.expected>0)group.priorZero++;if(actual===0&&c.expected>0)group.currentZero++;
}
let tickValues=0,tickMaxUlps=0,tickRuns=0,latticeRuns=0;
for(const c of ticks)for(const range of c.lattice?[[0,100],[100,0],[-Number.MAX_VALUE,Number.MAX_VALUE],[Number.MIN_VALUE,2*Number.MIN_VALUE]]:[[100,0]]){
 const actual=new LogScale(c.domain,range).ticks(c.count);
 assert.equal(actual.length,c.expected.length,JSON.stringify({c,range}));
 assert.equal(actual[0],c.domain[0]);assert.equal(actual.at(-1),c.domain[1]);
 for(let i=0;i<actual.length;i++){
  const err=ulps(actual[i],c.expected[i]);assert.ok(err<=(c.budget??2048),JSON.stringify({c,range,i,actual:actual[i],err}));
  assert.ok(i===0||actual[i]>actual[i-1]);
  tickMaxUlps=Math.max(tickMaxUlps,err);tickValues++;
 }
 tickRuns++;if(c.lattice)latticeRuns++;
}
assert.equal(latticeRuns,24);
console.log('PLOTJS_LOG_SCALE_ORACLE '+JSON.stringify({cases:cases.length,groups,tickSets:ticks.length,tickRuns,latticeRuns,tickValues,tickMaxUlps}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps({"cases":cases,"ticks":ticks},allow_nan=False),text=True,cwd=root,check=True)

#!/usr/bin/env python3
"""Independent exact LTTB selector using Fraction, including gaps and ties."""
from fractions import Fraction as F
import json
import math
import random
import struct
import subprocess
from pathlib import Path

root=Path(__file__).resolve().parent.parent
rng=random.Random(0x111110)
M=float.fromhex("0x1.fffffffffffffp+1023")
m=float.fromhex("0x0.0000000000001p-1022")

def segment(rows,start,end,budget):
    if end-start<=budget:
        return list(range(start,end))
    p=[(F(x),F(y)) for x,y in rows[start:end]]
    n=len(p)
    buckets=budget-2
    def bound(b):
        return 1+b*(n-2)//buckets
    result=[0]
    for b in range(buckets):
        lo,hi=bound(b),bound(b+1)
        finish=n if b==buckets-1 else bound(b+2)
        ax,ay=p[result[-1]]
        sx=sum((x-ax for x,y in p[hi:finish]),F(0))
        sy=sum((y-ay for x,y in p[hi:finish]),F(0))
        def area(i):
            x,y=p[i]
            return abs((x-ax)*sy-(y-ay)*sx)
        result.append(max(range(lo,hi),key=area))
    return [start+i for i in [*result,n-1]]

def reference(rows,budget):
    result=[]
    i=0
    while i<len(rows):
        start=i
        missing=rows[i][1] is None
        while i<len(rows) and (rows[i][1] is None)==missing:
            i+=1
        result.extend([start] if missing else segment(rows,start,i,budget))
    return result

def finite():
    while True:
        n=struct.unpack(">d",rng.getrandbits(64).to_bytes(8,"big"))[0]
        if math.isfinite(n):
            return n

cases=[]
def add(rows,budget,group):
    cases.append(dict(rows=rows,budget=budget,expected=reference(rows,budget),group=group))
for value in [m,1.,2.**-50,2.**-1000]:
    add([(0.,-M),(1.,0.),(1.,value),(2.,M)],3,"collapsed-normalization")
    add([(-M,0.),(0.,0.),(value,0.),(M,1.)],3,"collapsed-normalization")
for _ in range(1200):
    n=rng.randrange(5,65)
    rows=[(finite(),None if rng.random()<.1 else finite()) for i in range(n)]
    add(rows,rng.randrange(3,n), "finite-bits")
for _ in range(600):
    n=rng.randrange(5,81)
    rows=[(rng.randrange(-100,101),rng.randrange(-100,101)) for i in range(n)]
    add(rows,rng.randrange(3,n), "integer-ties")
for _ in range(400):
    n=rng.randrange(5,81)
    k=rng.randrange(-17,18)
    o=rng.randrange(-20,21)
    rows=[(i,k*i+o) for i in range(n)]
    if rng.random()<.5:
        j=rng.randrange(1,n-1)
        x,y=rows[j]
        rows[j]=(x,math.nextafter(y,math.inf))
    add(rows,rng.randrange(3,n),"collinear-neighbors")
for _ in range(300):
    n=rng.randrange(5,45)
    e=rng.randrange(-1070,1000)
    scale=math.ldexp(1.,e)
    rows=[(scale*rng.uniform(-1,1),scale*rng.uniform(-1,1)) for i in range(n)]
    add(rows,rng.randrange(3,n),"matched-exponents")
# Additional independent Fraction cases with long buckets spanning the
# physical block and circular wrap; shorter cases alone cannot exercise
# direct segmented traversal. Include gaps and extreme/constant axes.
for kind in ["integer","collinear","wide-exponents","constant-x","gaps"]:
    n=2051
    rows=[]
    for i in range(n):
        if kind=="integer":
            row=(i-1025,(i*17)%137-68)
        elif kind=="collinear":
            row=(i-1025,3*(i-1025)+7)
        elif kind=="wide-exponents":
            row=(finite(),finite())
        elif kind=="constant-x":
            row=(0.,(i*19)%37-18)
        else:
            row=(i,None if i%701<3 else (i*29)%97-48)
        rows.append(row)
    for budget in [3,7,19]:
        add(rows,budget,"wrapped-"+kind)
# Preserve earlier random fixtures. Independent exact and perturbed
# dyadic lines, including a late outlier across physical ring wrap.
cert_rng=random.Random(0x113112)
for i in range(240):
    n=cert_rng.randrange(5,65)
    sx=math.ldexp(1.,-cert_rng.randrange(0,35))
    sy=math.ldexp(cert_rng.choice([-1.,1.]),-cert_rng.randrange(0,35))
    ax,ay=cert_rng.randrange(-32,33),cert_rng.randrange(-32,33)
    rows=[(ax+sx*j,ay+sy*j) for j in range(n)]
    if i%2==0:
        j=cert_rng.randrange(1,n-1)
        x,y=rows[j]
        rows[j]=(x,math.nextafter(y,math.inf))
    add(rows,cert_rng.randrange(3,n),"certificate-grid")
K=2.**27
add([(0.,0.),(0.,0.),(K,K-1),(K+1,K)],3,"certificate-cancellation")
add([(0.,0.),(0.,0.),(1.5,1.),(6755399441055746.,4503599627370497.)],3,"certificate-cancellation")
add([(-2.,-2.),(-2.,-2.),(m,0.),(2.,2.)],3,"certificate-off-lattice")
for n in [2050,2051]:
    for perturb in [False,True]:
        rows=[(i-1024,.125*i+.5) for i in range(n)]
        if perturb:
            x,y=rows[-2]
            rows[-2]=(x,y+2.**-30)
        for budget in [3,7,19]:
            add(rows,budget,"wrapped-certificate")
program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sampleIndices,ColumnarData,RingBuffer} from './dist/index.js';
const cases=JSON.parse(readFileSync(0,'utf8')),groups={};
let rows=0,picks=0,storageChecks=0,wrappedChecks=0;
for(const c of cases){
 const data=c.rows.map(([x,y])=>({x,y})),options={algorithm:'lttb',maxPointsPerSegment:c.budget};
 const columns=new ColumnarData({x:Float64Array.from(data,p=>p.x),y:Float64Array.from(data,p=>p.y??NaN)});
 assert.deepEqual([...sampleIndices(data,options)],c.expected,JSON.stringify(c));
 assert.deepEqual([...sampleIndices(columns,options)],c.expected,JSON.stringify(c));
 for(const snapshotStorage of ['contiguous','segmented']){
  const ring=new RingBuffer(data.length,{snapshotStorage});
  // Advance the physical write position before publishing the exact
  // independent fixture. Check snapshot order before testing sampling.
  const shift=Math.min(1009,data.length-1);
  ring.appendMany(data.slice(0,shift));
  ring.appendMany(columns);
  const snapshot=ring.snapshot();
  assert.deepEqual([...snapshot],data,'wrapped snapshot fixture');
  assert.deepEqual([...sampleIndices(snapshot,options)],c.expected,c.group+' '+snapshotStorage+' '+JSON.stringify(c));
  storageChecks++;
  if(c.group.startsWith('wrapped-'))wrappedChecks++;
 }
 rows+=data.length;picks+=c.expected.length;groups[c.group]=(groups[c.group]??0)+1;
}
console.log('PLOTJS_LTTB_ORACLE '+JSON.stringify({cases:cases.length,rows,picks,groups,storageChecks,wrappedChecks,exactSelection:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(cases,allow_nan=False),text=True,cwd=root,check=True)

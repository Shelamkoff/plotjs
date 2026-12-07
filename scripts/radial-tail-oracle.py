#!/usr/bin/env python3
"""Independent exact raw-weight/absolute-angle tail reference."""
from fractions import Fraction as F
import json
import math
import random
import struct
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
rng = random.Random(0x107106)
tau = 2*math.pi

def bits(x):
    return struct.pack(">d", x).hex()

def reference(values, origin, hidden):
    weights=[F(0) if i in hidden else F(v) for i,v in enumerate(values)]
    total=sum(weights,F(0))
    prefix=F(0)
    planned=boundary=origin
    closing=origin+tau
    expected=[]
    for weight in weights:
        prefix+=weight
        target=float(F(origin)+F(tau)*prefix/total) if total else origin
        sweep=0.
        if weight and target>planned and target>boundary:
            if boundary==origin and target==closing:
                sweep=tau
            else:
                sweep=min(tau,target-boundary)
                if (sweep==tau and boundary!=origin) or boundary+sweep>target:
                    sweep=math.nextafter(sweep,0)
                if not boundary+sweep>boundary:
                    sweep=0.
        expected.append([bits(boundary),bits(sweep)])
        boundary+=sweep
        planned=target
    return expected

cases=[]
def add(values,origin,hidden,group):
    # The first visible dominant weight must enter the documented exact
    # tail range (or be the last positive row). Avoid testing unrelated
    # ordinary compensated boundaries with an exact-all-weights contract.
    visible=[v for i,v in enumerate(values) if i not in hidden and v>0]
    if visible and sum(map(F,visible[1:]),F(0))>F(visible[0])*F(2.**-42):
        return
    cases.append(dict(values=values,origin=origin,hidden=hidden,group=group,expected=reference(values,origin,set(hidden))))

for origin in [0.,.1,1.,1.5,2.,3.,4.,5.,6.,math.nextafter(tau,0)]:
    for e in range(-65,-42):
        add([1.,2.**e],origin,[],"two-weights")
        add([1.,0.,2.**e,2.**e,0.],origin,[2],"hidden-zero")
for i in range(2500):
    exponent=rng.randrange(-1074,1023)
    scale=math.ldexp(rng.uniform(1,1.9),exponent)
    values=[scale]+[math.ldexp(scale,-rng.randrange(48,85)) for _ in range(rng.randrange(2,32))]
    if i%3==0:
        values.insert(0,0.)
    hidden=[j for j in range(len(values)) if j>0 and values[j]!=scale and rng.random()<.2]
    add(values,rng.random()*tau,hidden,"scaled-tail")
for i in range(240):
    origin=rng.random()*tau
    add([1.]+[2.**-58]*64+[0.],origin,[j for j in range(1,65) if rng.random()<.1],"accumulated-tail")

program=r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildRadialScene} from './dist/index.js';
const cases=JSON.parse(readFileSync(0,'utf8')),buffer=Buffer.alloc(8),groups={};
const bits=x=>{buffer.writeDoubleBE(x);return buffer.toString('hex');};
let slices=0,drawable=0;
for(const c of cases){
 const scene=buildRadialScene({kind:'pie',width:400,height:400,startAngle:c.origin,hitTesting:true,data:c.values.map((value,i)=>({id:String(i),value})),hiddenIds:c.hidden.map(String)});
 assert.deepEqual(scene.slices.map(s=>[bits(s.startAngle),bits(s.sweep)]),c.expected,JSON.stringify(c));
 assert.equal(scene.marks.length,scene.hitTargets.length);
 assert.equal(scene.marks.length,scene.slices.filter(s=>s.sweep>0).length);
 slices+=scene.slices.length;drawable+=scene.marks.length;groups[c.group]=(groups[c.group]??0)+1;
}
console.log('PLOTJS_RADIAL_TAIL_ORACLE '+JSON.stringify({cases:cases.length,slices,drawable,groups,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(cases,allow_nan=False),text=True,cwd=root,check=True)

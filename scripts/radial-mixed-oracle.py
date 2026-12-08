#!/usr/bin/env python3
"""Independent exact raw-weight/absolute-angle reference for mixed skewed scenes."""
from fractions import Fraction as F
import json
import math
import random
import struct
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
rng = random.Random(0x109108)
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

m=float.fromhex("0x0.0000000000001p-1022")
cases=[]
def add(values,origin,hidden,group):
    visible=[F(v) for i,v in enumerate(values) if i not in hidden and v>0]
    if not visible or min(visible)>sum(visible,F(0))*F(2.**-41):
        return
    cases.append(dict(values=values,origin=origin,hidden=hidden,group=group,expected=reference(values,origin,set(hidden))))

for origin in [0.,.37,1.,1.5,math.pi,4.,6.]:
    for a in [1.,2.,3.,7.,9.,13.,16.,31.]:
        for c in [1.,2.,3.,4.,9.,13.,17.,31.]:
            for e in range(-57,-47):
                add([a,2.**e,c],origin,[],"intermediate-lattice")
for i in range(2500):
    exponent=rng.randrange(-980,981)
    scale=math.ldexp(1.,exponent)
    values=[scale*rng.uniform(1,1.9),math.ldexp(scale,-rng.randrange(45,76)),0.]
    values.extend(scale*rng.uniform(.25,1.9) if j%3==0 else math.ldexp(scale,-rng.randrange(44,100)) for j in range(rng.randrange(3,24)))
    values.append(scale)
    hidden=[j for j in range(2,len(values)-1) if rng.random()<.2]
    add(values,rng.random()*tau,hidden,"mixed-exponents")
for i in range(400):
    values=[1.,m,2.**-54,2.,m,2.**-60,4.]
    add(values,[0.,m,rng.random()*tau][i%3],[j for j in range(1,6) if rng.random()<.2],"subnormal-intermediate")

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
console.log('PLOTJS_RADIAL_MIXED_ORACLE '+JSON.stringify({cases:cases.length,slices,drawable,groups,bitwiseExact:true}));
"""
subprocess.run(["node","--input-type=module","-e",program],input=json.dumps(cases,allow_nan=False),text=True,cwd=root,check=True)

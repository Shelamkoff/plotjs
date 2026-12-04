#!/usr/bin/env python3
"""Independent exact rational oracle for the rare binary64 affine fallback."""
from fractions import Fraction
import json
import math
import random
import struct
import sys
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
rng = random.Random(0xA661FE)
MAX = sys.float_info.max
MIN = float.fromhex("0x0.0000000000001p-1022")

def number():
    while True:
        value = struct.unpack(">d", rng.getrandbits(64).to_bytes(8, "big"))[0]
        if math.isfinite(value):
            return value

def bits(x):
    return struct.pack(">d", x).hex()

def reference(values):
    value, a, b, c, d = map(Fraction.from_float, values)
    exact = c + (d-c)*(value-a)/(b-a)
    try:
        result = float(exact)
    except OverflowError:
        result = -math.inf if exact < 0 else math.inf
    return bits(result)

cases = [
    [1.5, 0., 1., MAX, 0.],
    [2., 0., 1., MAX, 0.],
    [1., 0., MIN, 0., MIN],
    [-1., 0., MIN, 0., MIN],
    [1., 0., 2., 0., MIN],
    [-1., 0., 2., 0., MIN],
    [3., 0., 2., 0., MIN],
    [1., 0., 3., 0., 1.],
]
# Random independent finite binary64 operands, plus intentionally matched
# extreme spans that make an overflowing intermediate cancel exactly.
while len(cases) < 20008:
    v, a, b, c, d = (number() for _ in range(5))
    if a == b or c == d:
        continue
    a, b = sorted((a, b))
    cases.append([v, a, b, c, d])
for _ in range(5000):
    a, b = sorted((number(), number()))
    if a == b:
        continue
    v = number()
    cases.append([v, a, b, a, b])
    cases.append([v, a, b, -a, -b])
records = [{"args": case, "expected": reference(case)} for case in cases]
program = r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {exactAffine} from './dist/affine-fallback.js';
const records=JSON.parse(readFileSync(0,'utf8'));
const buffer=Buffer.alloc(8);
let finite=0,overflow=0,subnormal=0;
for(const {args,expected} of records){
 const actual=exactAffine(...args);
 buffer.writeDoubleBE(actual);
 assert.equal(buffer.toString('hex'),expected,JSON.stringify(args));
 if(Number.isFinite(actual)){finite++;if(actual!==0&&Math.abs(actual)<2**-1022)subnormal++;}
 else overflow++;
}
console.log(JSON.stringify({cases:records.length,finite,overflow,subnormal,bitwiseExact:true}));
"""
subprocess.run(
    ["node", "--input-type=module", "-e", program],
    input=json.dumps(records, allow_nan=False),
    text=True, cwd=root, check=True,
)

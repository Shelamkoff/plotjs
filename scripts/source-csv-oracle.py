import csv, sys, struct
from pathlib import Path
root = Path(sys.argv[1])
values = [-0.0, float.fromhex('0x0.0000000000001p-1022'), -float.fromhex('0x0.0000000000001p-1022'), sys.float_info.max, -sys.float_info.max, 1e-250, -1e-200, 1/3, 0.0, 1.25, 2**53-1]
def bits(x): return struct.pack('>d', x)
def same(actual, expected):
    assert bits(float(actual)) == bits(expected), (actual, expected)
with (root/'large.csv').open(encoding='utf-8', newline='') as f:
    rows = csv.reader(f, strict=True)
    assert next(rows) == ['series_id','series_label','visible','source_index','x','y','size']
    for i in range(1000000):
        row = next(rows)
        assert len(row) == 7 and row[:4] == ["' =SUM(1,2)", 'quote"\r\nα', 'true', str(i)]
        same(row[4], values[i % len(values)])
        if i % 17 == 0: assert row[5] == ''
        else: same(row[5], values[(i*3+1) % len(values)])
        if i % 11 == 0: assert row[6] == ''
        else: same(row[6], i % 37)
    assert next(rows) == ["'@tail", "'@tail", 'false', '0', '42', '', '']
    assert next(rows, None) is None
for protected in [True, False]:
    with (root/('radial-protected.csv' if protected else 'radial-raw.csv')).open(encoding='utf-8', newline='') as f:
        rows=csv.reader(f, strict=True)
        assert next(rows)==['datum_id','datum_label','visible','source_index','value']
        prefix="'" if protected else ""
        a,b,c=list(rows)
        assert a[:4]==[prefix+'=1',prefix+'\ttext','true','0']
        assert b[:4]==['b','comma,"\nline','false','1']
        assert c[:4]==['c',prefix+'＠A1','true','2']
        same(a[4],-0.0);same(b[4],values[1]);same(c[4],sys.float_info.max)
print('PLOTJS_CSV_ORACLE {"cartesianRows":1000001,"radialRows":6,"binary64Exact":true,"strictParser":true}')

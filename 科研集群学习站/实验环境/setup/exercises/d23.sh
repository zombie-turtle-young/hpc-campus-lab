#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d23"
cd "$HOME/hpc-labs/d23"
cat > header.json <<'JSON'
{
  "image": [[2,0,0,-126],[0,2,0,0],[0,0,2,0],[0,0,0,1]],
  "mask":  [[2,0,0,-130],[0,2,0,0],[0,0,2,0],[0,0,0,1]],
  "voxel": [63,0,0,1],
  "tr_seconds": 2,
  "discarded": 3,
  "stimulus_seconds": [4,10]
}
JSON
python3 -m json.tool header.json
sha256sum header.json > input.sha256
)
(
set -eu
cd "$HOME/hpc-labs/d23"
cat > spatial.py <<'PY'
import json, csv
with open('header.json') as f:
    h = json.load(f)
def position(m):
    assert len(m) == 4 and all(len(r) == 4 for r in m)
    return [sum(c*v for c,v in zip(row, h['voxel'])) for row in m]
a, b = position(h['image']), position(h['mask'])
t0 = h['tr_seconds'] * h['discarded']
print('image_x', a[0], 'mask_x', b[0], 'delta_mm', b[0]-a[0], 'first_s', t0)
with open('events.tsv','w',newline='') as f:
    out = csv.writer(f, delimiter='\t', lineterminator='\n')
    out.writerow(['onset','duration','trial_type'])
    for t in h['stimulus_seconds']:
        out.writerow([t-t0, 0, 'pulse'])
PY
python3 spatial.py > spatial.log
cat spatial.log events.tsv
)
(
set -eu
cd "$HOME/hpc-labs/d23"
grep -Fx 'image_x 0 mask_x -4 delta_mm -4 first_s 6' spatial.log
python3 - <<'PY'
import csv
with open('events.tsv') as f:
    rows = list(csv.DictReader(f, delimiter='\t'))
assert [float(r['onset']) for r in rows] == [-2,4]
assert all(r['trial_type']=='pulse' for r in rows)
print('events_ok',len(rows))
PY
sha256sum -c input.sha256
echo "PASS d23"
)

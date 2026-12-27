#!/bin/bash
set -e
(
set -eu
mkdir -p "$HOME/hpc-labs/d24"
cd "$HOME/hpc-labs/d24"
mkdir -p B3 R42
cat > B3/eeg.json <<'JSON'
{"SamplingFrequency":500,"EEGReference":"Cz","first_samp":1000}
JSON
printf 'name\ttype\tunits\nPz\tEEG\tuV\n' > B3/channels.tsv
printf 'sample\tevent\n1625\ttrigger\n' > B3/markers.tsv
printf 'run=R42\ndataset=DS9-v2\nbatch=B3\ntarget_hz=250\n' > R42/run.txt
sha256sum B3/eeg.json B3/channels.tsv B3/markers.tsv > R42/source.sha256
cat R42/run.txt B3/eeg.json B3/channels.tsv B3/markers.tsv
)
(
set -eu
cd "$HOME/hpc-labs/d24"
cat > timing.py <<'PY'
import csv, json
from pathlib import Path
h = json.loads(Path('B3/eeg.json').read_text())
cfg = dict(line.split('=',1) for line in Path('R42/run.txt').read_text().splitlines())
with open('B3/markers.tsv') as f:
    marker = next(csv.DictReader(f, delimiter='\t'))
t = (int(marker['sample']) - h['first_samp']) / h['SamplingFrequency']
rate = int(cfg['target_hz'])
raw = t * rate
rounded = round(raw)
error_ms = abs(raw - rounded) * 1000 / rate
print('onset_s\toffset_exact\toffset_round_even\terror_ms')
print(t,raw,rounded,error_ms,sep='\t')
PY
python3 timing.py > R42/events.tsv
cat R42/events.tsv
)
(
set -eu
cd "$HOME/hpc-labs/d24"
sha256sum -c R42/source.sha256
python3 - <<'PY'
from pathlib import Path
line = Path('R42/events.tsv').read_text().splitlines()[1]
assert list(map(float,line.split('\t'))) == [1.25,312.5,312,2]
print('timing verified')
PY
sha256sum timing.py R42/run.txt R42/source.sha256 R42/events.tsv > R42/run.sha256
sha256sum -c R42/run.sha256
echo "PASS d24"
)

#!/bin/bash
set -e
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d19"
cd "$HOME/hpc-labs/d19"
python3 -c 'import sqlite3; print(sqlite3.sqlite_version)'
cat > seed.sql <<'SQL'
CREATE TABLE usage(cluster TEXT, seg TEXT, project TEXT, resource TEXT,
                   qty INTEGER, seconds INTEGER, PRIMARY KEY(cluster,seg));
CREATE TABLE rate(resource TEXT NOT NULL, cents INTEGER NOT NULL);
INSERT INTO usage VALUES
('A','101','alpha','Acard',2,5400),
('B','101','alpha','CPU',8,7200),
('B','102','beta','Bcard',1,1800),
('A','105','beta','unknown',1,3600);
INSERT INTO rate VALUES ('Acard',400), ('CPU',10), ('Bcard',600);
SQL
wc -l seed.sql
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d19"
cd "$HOME/hpc-labs/d19"
cat > check.sql <<'SQL'
SELECT u.cluster,u.seg,u.project,COUNT(*) AS joined_rows,
       COUNT(r.cents) AS matched_rates,
       CASE WHEN COUNT(r.cents)=1
            THEN u.qty*u.seconds*MAX(r.cents)
            ELSE NULL END AS cents_seconds
FROM usage AS u
LEFT JOIN rate AS r ON u.resource=r.resource
GROUP BY u.cluster,u.seg,u.project,u.qty,u.seconds
ORDER BY u.cluster,u.seg;
SQL
cat check.sql
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d19"
cd "$HOME/hpc-labs/d19"
cat > audit.py <<'PY'
from pathlib import Path
from fractions import Fraction
import os, sqlite3
print('job',os.environ['SLURM_JOB_ID'])
db = sqlite3.connect(':memory:')
db.executescript(Path('seed.sql').read_text())
query = Path('check.sql').read_text()
for stage in ('BASE','DUP'):
    if stage == 'DUP':
        db.execute("INSERT INTO rate VALUES ('CPU',12)")
    totals = {'alpha':Fraction(0), 'beta':Fraction(0)}
    rows = list(db.execute(query))
    assert len(rows) == 4
    for cluster,seg,project,joined,matched,value in rows:
        print(stage,cluster,seg,project,joined,matched,value)
        if matched == 1:
            totals[project] += Fraction(value,3600)
        else:
            assert value is None
    assert totals['alpha'] == (1360 if stage=='BASE' else 1200)
    assert totals['beta'] == 300
    print(stage,'cents',totals['alpha'],totals['beta'])
PY
srun -n 1 -t 00:02:00 python3 audit.py </dev/null > audit.txt
cat audit.txt
)
(
set -euo pipefail
umask 077
mkdir -p "$HOME/hpc-labs/d19"
cd "$HOME/hpc-labs/d19"
grep -Ex 'job [0-9]+' audit.txt
grep -Fx 'BASE A 105 beta 1 0 None' audit.txt
grep -Fx 'DUP B 101 alpha 2 2 None' audit.txt
grep -Fx 'BASE cents 1360 300' audit.txt
grep -Fx 'DUP cents 1200 300' audit.txt
printf '%s\n' 'PASS d19'
)

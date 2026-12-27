"""Offline billing tests with real hpc-bill rules, deterministic source feeds and a temporary sample DB."""
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

LAB = Path(__file__).resolve().parents[1] / '科研集群学习站' / '实验环境'
spec = importlib.util.spec_from_file_location('test_billing', LAB / 'platform' / 'billing.py')
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
b.CPU_ENGINE = LAB / 'setup' / 'hpc-bill'
b.CPU_RATES = LAB / 'setup' / 'rates.json'
MONTH = '2026-11'
STAMP = int(datetime(2026,11,11,16,tzinfo=timezone.utc).timestamp())
HEADER = ('id,created_utc,project,user,source,job_id,model,status,input_tokens,output_tokens,'
          'tokens,backend_seconds,amount_micros,amount_cny\n')


def job(i, user='brain03', name='science', state='COMPLETED'):
    return (f'hpc-lab|{user[:-2]}|{user}|{i}|{i}|2026-10-31T23:59:59|2026-11-01T00:00:00|'
            f'2026-11-01T00:01:00|60|2|{state}|0:0|00:00:00|cpu=2,gres/gpu=1,gres/gpu:lab=1|{name}')


class Billing(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        b.USAGE = Path(tmp.name)
        self.jobs = [job(11), job(12), job(13, 'signal09')]
        self.events = {MONTH: ['1,2026-11-01T00:00:05Z,brain,brain03,slurm,12,m,ok,10,4,14,1,44,0.000044']}
        self.now = STAMP
        self.used = 128
        self.enterContext(patch.object(b, '_run', self.feed))
        self.enterContext(patch.object(b, '_members', return_value=[]))
        self.enterContext(patch.object(b.time, 'time', lambda: STAMP))

    def feed(self, command, *args):
        if command.endswith('sacct'):
            return '\n'.join(self.jobs)
        if command.endswith('lab-ai'):
            return HEADER+'\n'.join(self.events.get(args[1], []))
        if command.endswith('lab-storage'):
            return json.dumps(dict(timestamp=self.now, quota={
                'brain':dict(id=301,used=self.used,limit=134217728),
                'signal':dict(id=302,used=16384,limit=100663296),
                'signal-test':dict(id=392,used=777,limit=999)}))
        self.fail(command)

    def test_sum_and_roles(self):
        self.assertFalse(b._storage_path().exists())
        admin = b.report(MONTH)
        self.assertFalse(b._storage_path().exists())
        self.assertEqual(admin['totals']['total_cny'], '0.960044000')
        self.assertEqual(admin['totals']['tokens'], 14)
        leader = b.report(MONTH,'brain')
        self.assertEqual(len(leader['rows']), 2)
        self.assertNotIn('signal', json.dumps(leader))
        self.assertNotIn('signal', b.csv_text(leader))
        own = b.report(MONTH, user='brain03')
        self.assertEqual(len(own['rows']), 1)
        self.assertEqual(own['totals']['gpu_seconds'], 120)
        self.assertEqual(own['totals']['billed_gpu_seconds'], 60)
        self.assertEqual(own['totals']['total_cny'], '0.420044000')
        for x in (admin,leader,own):
            lines = list(csv.reader(io.StringIO(b.csv_text(x))))
            self.assertEqual(len(set(map(len, lines))), 1)
            self.assertEqual(lines[-1][-1], x['totals']['total_cny'])

    def test_reject_bad_queries(self):
        for args in [('bad',), (MONTH,'all'),(MONTH,'brain','signal03'),
                     (MONTH,None,'brain00'),(MONTH,None,''),(MONTH,'brain','brain10')]:
            with self.assertRaises(ValueError):
                b.report(*args)

    def test_exceptions_and_names(self):
        self.jobs.extend([job(11),job(14,name='portal-ai-x'),job(15,name='webui'),
                          job(16,name='lab-ai'),job(17,state='FAILED')])
        d = b.report(MONTH,'brain')
        self.assertEqual(d['totals']['ai_jobs'], 4)
        self.assertEqual(d['totals']['billed_cpu_seconds'], 120)
        self.assertEqual(d['totals']['total_cny'], '0.420044000')
        self.assertIn('人工复核', str(d['notes']))

    def test_cross_month(self):
        self.jobs = [job(12).replace('23:59:59','23:59:30').replace('11-01T00:00:00','10-31T23:59:30')
                     .replace('00:01:00','00:00:30')]
        self.events = {'2026-10':['1,2026-10-31T23:59:35Z,brain,brain03,slurm,12,m,ok,10,4,14,1,44,0.000044']}
        current = b.report(MONTH,'brain')['totals']
        prior = b.report('2026-10','brain')['totals']
        self.assertEqual((current['gpu_seconds'],prior['gpu_seconds']), (30,30))
        self.assertEqual(current['total_cny'], '0.000000000')
        self.assertEqual(prior['total_cny'], '0.000044000')

    def test_non_success_fee(self):
        self.events[MONTH][0] = self.events[MONTH][0].replace('ok','QUOTA')
        with self.assertRaises(ValueError):
            b.report(MONTH)

    def test_snapshot(self):
        self.now -= 5
        with ThreadPoolExecutor(max_workers=5) as pool:
            changed = sum(x['changed'] for x in pool.map(lambda _: b.snapshot(), range(12)))
        self.assertEqual(changed, 2)
        self.now = STAMP
        self.used = 32768
        b.snapshot()
        self.now -= 1
        self.used = 100
        self.assertEqual(b.snapshot()['changed'], 0)
        s = b.report(MONTH,'brain')['rows'][-1]
        self.assertEqual((s['storage_days'],s['storage_used_bytes'],s['storage_quota_bytes']),
                         (1,32768,134217728))
        self.assertEqual(s['storage_cny'],'0.000000916')
        self.assertEqual(b.report('2026-10')['totals']['storage_byte_days'], 0)
        self.now -= 30
        with self.assertRaises(ValueError):
            b.snapshot()


if __name__=='__main__':
    unittest.main(verbosity=2)

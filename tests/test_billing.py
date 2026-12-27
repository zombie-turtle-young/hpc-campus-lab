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
            f'2026-11-01T00:01:00|60|2|{state}|0:0|00:00:00|cpu=2,gres/gpu=1,gres/gpu:lab=1|c01|{name}')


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

    def test_timeout_metered_once_with_scoped_review(self):
        self.jobs = [job(12,state='TIMEOUT'),job(731,'brain04',state='TIMEOUT'),
                     job(943,'signal01',state='TIMEOUT')]
        self.events[MONTH].extend([
            '2,2026-11-01T00:00:07Z,brain,brain03,slurm,12,m,ok,2,1,3,1,10,0.000010',
            '924,2026-11-01T00:00:08Z,brain,brain04,slurm,731,m,ok,1,1,2,1,8,0.000008',
            '826,2026-11-01T00:00:09Z,signal,signal01,webui,943,m,ok,4,1,5,1,14,0.000014'])
        own = b.report(MONTH, user='brain03')
        totals = own['totals']
        self.assertEqual((totals['jobs'],totals['ai_jobs'],totals['ai_requests'],totals['tokens']), (0,0,2,17))
        self.assertEqual((totals['billed_cpu_seconds'],totals['billed_gpu_seconds']), (0,0))
        self.assertEqual(totals['total_cny'], '0.000054000')
        self.assertEqual(list(csv.reader(io.StringIO(b.csv_text(own))))[-1][-1], '0.000054000')
        notes = [s for s in own['notes'] if s.startswith('REVIEW ')]
        self.assertEqual(len(notes), 2)
        self.assertIn('明细 #1 作业 12 TIMEOUT 0:0', notes[0])
        self.assertIn('0.000044000 元', notes[0])
        self.assertIn('未确认实际收费', notes[0])
        self.assertNotIn('未关联当月', str(own['notes']))
        for hidden in ('brain04','作业 731','明细 #924','signal01','作业 943','明细 #826'):
            self.assertNotIn(hidden, json.dumps(own,ensure_ascii=False))
        other = b.report(MONTH, user='brain09')
        self.assertNotIn('REVIEW', str(other))
        leader = b.report(MONTH, 'brain')
        self.assertIn('明细 #924 作业 731', str(leader['notes']))
        self.assertNotIn('signal01', str(leader))
        self.assertEqual(leader['totals']['total_cny'], '0.000062000')
        admin = b.report(MONTH)
        self.assertIn('明细 #826 作业 943', str(admin['notes']))
        self.assertEqual(admin['totals']['total_cny'], '0.000076000')

    def test_timeout_does_not_claim_match_for_wrong_or_ambiguous_allocation(self):
        base = job(12, state='TIMEOUT')
        for rows in ([base.replace('c01','c02')], [base.replace('gres/gpu=1','gres/gpu=2')],
                     [base.replace('gpu:lab=1','gpu:lab=2')], [base.replace('0:0|00:', '1:0|00:')],
                     [base.replace('TIMEOUT','FAILED')], [base.replace('brain03','brain04')],
                     [base,base.replace('|12|12|','|12|13|')]):
            with self.subTest(rows=rows):
                self.jobs = rows
                d = b.report(MONTH, user='brain03')
                self.assertNotIn('REVIEW', str(d['notes']))
                self.assertIn('未关联当月', str(d['notes']))
                self.assertEqual(d['totals']['total_cny'], '0.000044000')

    def test_timeout_invalid_meter_still_rejected(self):
        self.jobs = [job(12, state='TIMEOUT')]
        row = self.events[MONTH][0]
        for bad in [row.replace('44,0.000044','45,0.000045'), row.replace('slurm,12','slurm,'),
                    row.replace('slurm','unknown'), row.replace(',ok,',',QUOTA,'),
                    row.replace('brain03','signal03')]:
            self.events[MONTH] = [bad]
            with self.subTest(row=bad), self.assertRaises(ValueError):
                b.report(MONTH)

    def mixed_reviews(self):
        """Two requests on job 12, a clean request on job 14, and two other owners."""
        self.jobs.extend([job(14),job(731,'brain04'),job(943,'signal01')])
        self.events[MONTH].extend([
            '2,2026-11-01T00:00:07Z,brain,brain03,slurm,12,m,ok,2,1,3,1,10,0.000010',
            '3,2026-11-01T00:00:08Z,brain,brain03,slurm,14,m,ok,4,1,5,1,14,0.000014',
            '4,2026-11-01T00:00:09Z,brain,brain04,slurm,731,m,ok,1,1,2,1,8,0.000008',
            '5,2026-11-01T00:00:10Z,signal,signal01,webui,943,m,ok,4,2,6,1,20,0.000020'])
        baseline = b.report(MONTH)
        self.jobs = [line.replace('COMPLETED','TIMEOUT') if line.split('|')[3] in ('12','731','943')
                     else line for line in self.jobs]
        return baseline

    def test_review_columns_do_not_increase_charges(self):
        before = self.mixed_reviews()
        after = b.report(MONTH)
        def rows(d):
            return d['rows'] + d['groups'] + [d['totals']]
        for clean, reviewed in zip(rows(before),rows(after),strict=True):
            self.assertEqual((clean['review_requests'],clean['review_cny']), (0,'0.000000000'))
            for field in ('total_cny','cpu_cny','gpu_cny','storage_cny','ai_cny',
                          'billed_cpu_seconds','billed_gpu_seconds','tokens','ai_requests'):
                self.assertEqual(clean[field],reviewed[field],field)
            if reviewed['kind']=='storage' or reviewed['user']=='signal09':
                self.assertEqual((reviewed['review_requests'],reviewed['review_cny']), (0,'0.000000000'))
        self.assertEqual(after['totals']['total_cny'], '0.960096000')
        self.assertEqual(after['totals']['ai_cny'], '0.000096000')
        self.assertEqual(after['totals']['review_requests'], 4)
        self.assertEqual(after['totals']['review_cny'], '0.000082000')
        self.assertEqual([(r['group'],r['review_requests'],r['review_cny']) for r in after['groups']],
                         [('brain',3,'0.000062000'),('signal',1,'0.000020000')])

    def test_review_csv_member_leader_admin_isolation(self):
        self.mixed_reviews()
        def export(**scope):
            report = b.report(MONTH,**scope)
            lines = list(csv.reader(io.StringIO(b.csv_text(report))))
            self.assertTrue(all(len(row)==26 for row in lines))
            self.assertEqual(lines[0][-4:], ['AI（元）','待复核 AI 请求数','待复核 AI（元，已计入试算）','合计（元）'])
            self.assertEqual(lines[-1][-1],report['totals']['total_cny'])
            for row in lines[1:]:
                self.assertRegex(row[-2],r'^\d+\.\d{9}$')
            return lines[1:]
        own = export(user='brain03')
        self.assertEqual([r[1] for r in own], ['成员','总计'])
        for row in own:
            self.assertEqual(row[-4:], ['0.000068000','2','0.000054000','0.420068000'])
        self.assertNotIn('brain04',str(own))
        self.assertNotIn('signal',str(own))
        leader = export(group='brain')
        self.assertNotIn('signal',str(leader))
        self.assertEqual(leader[-2][1], '项目小计')
        self.assertEqual(leader[-2][-3:], ['3','0.000062000','0.420076000'])
        self.assertEqual(leader[-1][-3:], leader[-2][-3:])
        admin = export()
        self.assertEqual(admin[-1][-3:], ['4','0.000082000','0.960096000'])
        for row in admin:
            if row[1]=='项目存储' or row[3]=='signal09':
                self.assertEqual(row[-3:-1], ['0','0.000000000'])
            if row[1]=='项目小计' and row[2]=='signal':
                self.assertEqual(row[-3:], ['1','0.000020000','0.540020000'])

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

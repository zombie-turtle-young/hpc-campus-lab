"""Exercise the actual Python audit with in-memory gateway and Slurm snapshots."""
import contextlib
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch


AUDIT = (Path(__file__).resolve().parents[1] / '科研集群学习站' / '实验环境' /
         'setup' / 'ai' / 'lab-ai-audit')
BODY = AUDIT.read_text(encoding='utf-8').split("<<'PY'\n",1)[1].rsplit('\nPY',1)[0]
CODE = compile(BODY, str(AUDIT), 'exec')
MONTH = '2026-11'
DETAIL = """id,created_utc,project,user,source,job_id,model,status,input_tokens,output_tokens,tokens,backend_seconds,amount_micros,amount_cny
1,2026-11-01T00:00:05Z,brain,brain03,slurm,12,m,ok,10,4,14,1,44,0.000044
2,2026-11-01T00:00:06Z,brain,brain03,slurm,12,m,ok,2,1,3,1,10,0.000010
3,2026-11-01T00:00:07Z,signal,signal01,webui,13,m,ok,4,1,5,1,14,0.000014
4,2026-11-01T00:00:08Z,signal,signal01,webui,,m,QUOTA,0,0,0,0,0,0.000000
"""
BILL = """month,project,user,requests,input_tokens,output_tokens,tokens,backend_seconds,amount_micros,amount_cny
2026-11,brain,brain03,2,12,5,17,2,54,0.000054
2026-11,signal,signal01,1,4,1,5,1,14,0.000014
"""
ALLOCATION = '12|brain03|brain|TIMEOUT|c01|cpu=2,gres/gpu=1,gres/gpu:lab=1|0:0|hpc-lab'
OTHER = '13|signal01|signal|COMPLETED|c01|cpu=1,gres/gpu=1|0:0|hpc-lab'


class Audit(unittest.TestCase):
    def audit(self, allocation=ALLOCATION, *, detail=DETAIL, bill=BILL, other=OTHER, users=None):
        if users is None:
            users = {'brain03':{'project':'brain'}, 'signal01':{'project':'signal'}}

        def read(args, **kwargs):
            if args == ('lab-ai','detail',MONTH):
                return detail
            if args == ('lab-ai','bill',MONTH):
                return bill
            if args == ('lab-ai','json'):
                return json.dumps({'users':users})
            if args[0]=='sacct':
                self.assertIn('-nPX', args)
                self.assertIn('--local', args)
                self.assertIn('-D', args)
                ids = args[args.index('-j')+1].split(',')
                return '\n'.join(s for s in [allocation,other] if s and s.split('|',1)[0] in ids)
            self.fail('Unexpected external call')

        output = io.StringIO()
        with patch.object(sys,'argv',['lab-ai-audit',MONTH]), \
                patch('subprocess.check_output',side_effect=read), \
                patch('time.sleep',return_value=None), contextlib.redirect_stdout(output):
            try:
                exec(CODE,{'__name__':'__main__'})
            except SystemExit as e:
                if isinstance(e.code, int):
                    return e.code, output.getvalue()
                return 1, output.getvalue()+str(e.code)
        return 0, output.getvalue()

    def assert_failure(self, *args, **kwargs):
        code, output = self.audit(*args, **kwargs)
        self.assertEqual(code, 1)
        self.assertIn('FAIL 对账未通过', output)
        self.assertNotIn('PASS ai-crosscheck', output)
        self.assertNotIn('REVIEW ai-crosscheck', output)
        self.assertNotIn('REVIEW|', output)

    def test_timeout_reports_requests_and_unique_jobs_without_pass(self):
        code, output = self.audit()
        self.assertEqual(code, 3)
        self.assertNotIn('PASS', output)
        self.assertIn('REVIEW|1|2026-11-01T00:00:05Z|slurm|12|brain03|brain|c01|gres/gpu=1|TIMEOUT|0:0|10|4|0.000044', output)
        self.assertIn('REVIEW|2|', output)
        self.assertIn('REQUEST|3|', output)
        self.assertNotIn('REVIEW|4|', output)
        self.assertIn('REVIEW ai-crosscheck 2026-11', output)
        self.assertIn('AI 费用合计 0.000068', output)
        self.assertIn('正常完成 1 个主作业，TIMEOUT 0:0 1 个主作业，待复核 2 笔 0.000054', output)
        self.assertIn('保留原账', output)
        self.assertIn('人工复核交付', output)
        self.assertIn('未确认实际收费', output)

    def test_all_jobs_timed_out_never_pass(self):
        code, output = self.audit(other=OTHER.replace('COMPLETED','TIMEOUT'))
        self.assertEqual(code, 3)
        self.assertNotIn('PASS', output)
        self.assertNotIn('REQUEST|', output)
        self.assertEqual(output.count('REVIEW|'), 3)
        self.assertIn('正常完成 0 个主作业，TIMEOUT 0:0 2 个主作业，待复核 3 笔 0.000068', output)

    def test_clean_month_keeps_success_receipt(self):
        code, output = self.audit(ALLOCATION.replace('TIMEOUT','COMPLETED'))
        self.assertEqual(code, 0)
        self.assertIn('PASS ai-crosscheck 2026-11', output)
        self.assertIn('匹配 2 个 Slurm 主作业', output)
        self.assertEqual(output.count('REQUEST|'), 3)
        self.assertNotIn('REVIEW', output)

    def test_other_states_codes_and_hardware_never_become_review(self):
        for before, after in [('TIMEOUT','FAILED'), ('TIMEOUT','CANCELLED'), ('TIMEOUT','RUNNING'),
                              ('0:0','0:9'), ('0:0','1:0'), ('brain03','brain04'), ('|brain|','|signal|'),
                              ('hpc-lab','other'), ('c01','c02'), ('gres/gpu=1','gres/gpu=2'),
                              ('gres/gpu=1,',''), ('gpu:lab=1','gpu:lab=2'),
                              ('gres/gpu=1','gres/gpu=1,gres/gpu=1')]:
            with self.subTest(replacement=after):
                self.assert_failure(ALLOCATION.replace(before, after))
        self.assert_failure(ALLOCATION.replace('TIMEOUT','COMPLETED').replace('0:0','1:0'))
        self.assert_failure(ALLOCATION+'\n'+ALLOCATION)
        self.assert_failure('',other='')

    def test_gateway_or_monthly_mismatch_outranks_review(self):
        self.assert_failure(bill=BILL.replace('54,0.000054','55,0.000055'))
        self.assert_failure(detail=DETAIL.replace('44,0.000044','45,0.000045'))
        self.assert_failure(detail=DETAIL.replace('QUOTA,0,0,0,0,0,0.000000','QUOTA,1,0,1,0,2,0.000002'))
        self.assert_failure(detail=DETAIL.replace('slurm,12','slurm,'))
        self.assert_failure(detail=DETAIL.replace('slurm,12','fake,12'))
        self.assert_failure(detail=DETAIL.replace(',QUOTA,',',running,'))
        self.assert_failure(bill='\n'.join(BILL.splitlines()[:2]),users={'brain03':{'project':'brain'}})


if __name__=='__main__':
    unittest.main(verbosity=2)

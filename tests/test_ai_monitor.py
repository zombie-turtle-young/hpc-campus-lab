"""Local regression tests for AI probes. These fixtures never query the live services."""
from pathlib import Path
import json, io, contextlib, importlib.util, tempfile, time, unittest
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
base = root/'科研集群学习站/实验环境/setup/monitor'
def load(name):
    spec = importlib.util.spec_from_file_location(name, base/(name+'.py'))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
exp, cli=load('exporter'), load('cli')

def sample():
    now=int(time.time())
    row=dict(input_tokens=100,output_tokens=40,tokens=140,requests=1,quota=20000,enabled_users=2,
             denied=0,errors=0,backend_seconds=2.75,amount_micros=440,private='omit-this-field')
    return dict(timestamp=now,model='qwen2.5:3b',services=dict(ollama=1,webui=1,gateway=1),
                prompt='omit-this-field',gpu=dict(name='GPU',total_mib=6144,used_mib=3251,
                util_pct=81,temp_c=62,power_w=77.5),loaded=dict(size=2147483648,size_vram=1073741824),
                meter=dict(timestamp=now,month='2026-12',busy=0,groups={'brain':row,'signal':dict(row,quota=12000)},
                           users={'brain01':'omit-this-field'}))

def metrics(data):
    return exp.metrics(dict(timestamp=time.time(),collectors={'ai':1},ai=data,nodes=[],counts={},jobs=[],host={},today={},notifications={}))

class TestAI(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)
        self.file=self.folder/'snapshot.json'
        self.enabled=self.folder/'enabled'
        for name, value in [('AI_FILE',self.file),('AI_ENABLED',self.enabled)]:
            patcher=patch.object(exp,name,value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.data=sample()

    def run_probe(self):
        self.file.write_text(json.dumps(self.data),encoding='utf8')
        data=exp.ai()
        val=metrics(data)
        self.assertNotIn('omit-this-field',json.dumps(data)+val)
        self.assertNotIn('brain01',json.dumps(data)+val)
        return data,val

    def check_cli(self,data):
        with contextlib.redirect_stdout(io.StringIO()) as f:
            warnings=cli.show_ai({'ai':data})
        return warnings,f.getvalue()

    def test_realtime(self):
        data,raw=self.run_probe()
        warnings,out=self.check_cli(data)
        self.assertFalse(warnings)
        self.assertIn('模型显存 1024.0 MiB',out)
        for line in ['hpc_ai_month_amount_cny{account="brain"} 0.00044',
                     'hpc_ai_month_quota{account="signal"} 12000',
                     'hpc_ai_gpu_memory_total_bytes{gpu="0"} 6442450944',
                     'hpc_ai_gpu_utilization_percent{gpu="0"} 81',
                     'hpc_ai_model_vram_bytes 1073741824',
                     'hpc_ai_meter_up 1','hpc_ai_probe_drill 0']:
            self.assertIn(line+'\n',raw)

    def test_optional_sensors_and_model_release(self):
        self.data['gpu']['temp_c']=None
        self.data['gpu']['power_w']='[N/A]'
        self.data['loaded']=None
        data,raw=self.run_probe()
        self.assertNotIn('hpc_ai_gpu_temperature_celsius',raw)
        self.assertNotIn('hpc_ai_gpu_power_watts',raw)
        self.assertIn('hpc_ai_model_loaded 0\n',raw)
        self.assertIn('hpc_ai_model_vram_bytes 0\n',raw)
        self.assertIn('未驻留',self.check_cli(data)[1])

    def test_failure_is_not_zero_usage(self):
        self.data['gpu']=None
        self.data['services']['ollama']=False
        self.data['meter']['timestamp']-=35
        data,raw=self.run_probe()
        self.assertEqual(data['meter'],None)
        self.assertIn('hpc_ai_gpu_up{gpu="0"} 0\n',raw)
        self.assertIn('hpc_ai_meter_up 0\n',raw)
        for metric in ('hpc_ai_gpu_memory_', 'hpc_ai_month_', 'hpc_ai_model_loaded'):
            self.assertNotIn(metric,raw)
        warnings,out=self.check_cli(data)
        self.assertEqual(len(warnings),3)
        self.assertIn('状态未知',out)

    def test_reject_malformed_meter(self):
        for v in ('0\nother_metric 1',True,-17,float('nan')):
            self.data['meter']['groups']['brain']['quota']=v
            data,raw=self.run_probe()
            self.assertIsNone(data['meter'])
            self.assertNotIn('other_metric',raw)
            self.assertIn('hpc_ai_meter_up 0',raw)

    def test_disabled_enabled_stale_and_removal(self):
        s=exp.Sampler()
        self.addCleanup(s.pool.shutdown)
        s.sources={}
        s.poll()
        self.assertNotIn('ai',s.snapshot)
        self.assertIsNone(cli.show_ai(s.snapshot))
        self.enabled.touch()
        self.run_probe()
        s.poll()
        self.assertEqual(s.snapshot['collectors']['ai'],1)
        self.data['timestamp']-=35
        self.file.write_text(json.dumps(self.data),encoding='utf8')
        s.poll()
        self.assertIsNone(s.snapshot['ai'])
        self.assertEqual(s.snapshot['collectors']['ai'],0)
        self.enabled.unlink()
        s.poll()
        self.assertNotIn('ai',s.snapshot)
        self.assertNotIn('ai',s.snapshot['errors'])

    def test_threshold_and_drill(self):
        self.data['meter']['groups']['brain']['quota']=150
        self.data['drill']=1
        self.data['gpu']['used_mib']=6000
        data,raw=self.run_probe()
        self.assertIn('hpc_ai_probe_drill 1\n',raw)
        warnings,out=self.check_cli(data)
        self.assertEqual(len(warnings),3)
        self.assertIn('当月已用至少 85%',out)

    def test_events(self):
        start=exp.iso(time.time()-20)
        for subject,rule in [('drill','HpcAiProbeDrill'),('brain','HpcAiQuotaHigh')]:
            labels=dict(alertname=rule,account='brain' if subject=='brain' else '')
            events=exp.parse_events(dict(alerts=[dict(labels=labels,status=state,startsAt=start,
                    fingerprint='sample1234') for state in ('firing','resolved')]))
            self.assertEqual(events[0]['account'],labels['account'])
            for target in ('firing','resolved'):
                def fetch(port,url):
                    if port==19100:return events[:1] if target=='firing' else events
                    return [dict(labels=labels,fingerprint='sample1234')] if target=='firing' else []
                with patch.object(cli,'fetch',fetch),contextlib.redirect_stdout(io.StringIO()) as f:
                    self.assertEqual(cli.cli(['ai-wait',subject,target,str(int(time.time())-1)]),0)
                self.assertIn('PASS ai-wait '+subject+' '+target,f.getvalue())
if __name__=='__main__':
    unittest.main()

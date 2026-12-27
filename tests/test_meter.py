"""Isolated gateway tests with a deterministic Ollama stub. No live credentials or cluster."""
from unittest.mock import patch
from contextlib import redirect_stdout
import csv, http.client, io, json, os, pathlib, runpy, tempfile, threading, unittest
HERE=pathlib.Path(__file__).resolve().parents[1]
api=runpy.run_path(str(HERE/'科研集群学习站/实验环境/setup/ai/meter.py'))
Meter,Fail,API=api['Meter'],api['Fail'],api['API']
config=Meter.infer.__globals__
MODEL='test-model:local'
SECRET=os.urandom(16).hex()
TEXT="test-input-not-stored"
OUTPUT='test-answer-not-stored'
def backend(payload,emit):
    assert payload['model']==MODEL and payload['messages'][-1]['role']=='user'
    assert 1<=payload['options']['num_predict']<=256
    if emit:emit(OUTPUT)
    return OUTPUT,dict(prompt_eval_count=8,eval_count=4,total_duration=250_000_000,done=True)

def rows(data):return list(csv.DictReader(io.StringIO(data)))

class MeterTests(unittest.TestCase):
    def setUp(self):
        testdir=tempfile.TemporaryDirectory()
        self.addCleanup(testdir.cleanup)
        self.folder=pathlib.Path(testdir.name)
        self.enterContext(patch.object(Meter, 'sync_members', lambda self: None))
        config['belongs']=lambda who:who in api['USERS']
        config['slurm']=lambda who,job,licenses,pid:job=='3080' and licenses=='ollama:1' and pid==333
        config['reserve_web']=lambda who:(None,'3081')
        config['REPORT']=self.folder/'meter.json'
        self.ledger=Meter(self.folder,MODEL,backend)
        self.month=api['now']()[:7]
    def runcli(self,*args,who='trainee',job='3080'):
        return self.ledger.command(who,333,dict(args=list(args),job=job,licenses='ollama:1'))
    def ask(self,**kwargs):return self.runcli('ask',TEXT,'--max-tokens','16',who='brain01',**kwargs)
    def test_access(self):
        for who,args in [('trainee',['ask',TEXT]),('brain01',['pause','brain02']),
                         ('brain01',['bill',self.month,'signal']),('signal02',['quota','brain']),
                         ('root',['json']),('brain02',['history'])]:
            with self.assertRaisesRegex(Fail,'FORBIDDEN'):self.runcli(*args,who=who)
        with self.assertRaisesRegex(Fail,'SLURM_REQUIRED'):self.ask(job='666')
        self.enterContext(patch.object(Meter, 'sync_members', lambda self: None))
        config['belongs']=lambda u:False
        with self.assertRaisesRegex(Fail,'FORBIDDEN'):self.ask()
        self.assertEqual(self.ledger.snapshot()['groups']['brain']['tokens'],0)
    def test_quota_audit(self):
        self.runcli('pause','brain01')
        with self.assertRaisesRegex(Fail,'DISABLED'):self.ask()
        self.runcli('resume','brain01')
        self.assertIn('PASS ai-ask',self.ask())
        self.runcli('set-quota','brain','12')
        with self.assertRaisesRegex(Fail,'QUOTA'):self.ask()
        with self.assertRaisesRegex(Fail,'RANGE'):self.runcli('set-quota','brain','11')
        x=self.ledger.snapshot()['groups']['brain']
        self.assertEqual([x[k] for k in ('tokens','denied','requests','errors','amount_micros')],[12,2,1,0,40])
        self.assertEqual(len(self.runcli('history').splitlines()),4)
        self.ledger=Meter(self.folder,MODEL,backend)
        self.assertIn('quota 12 remaining 0',self.runcli('quota','brain'))
        self.runcli('set-quota','brain','20000')
        self.ledger.publish()
        s=json.loads(config['REPORT'].read_bytes())
        self.assertNotIn('users',s)
        self.assertEqual(s['groups']['brain']['quota'],20000)
    def test_bills(self):
        self.ask()
        self.runcli('ask',TEXT,who='brain02')
        bill=rows(self.runcli('bill',self.month))
        self.assertEqual(sum(int(r['amount_micros']) for r in bill),80)
        mine=rows(self.runcli('bill',self.month,who='brain01'))
        self.assertEqual(len(mine),1)
        self.assertEqual(mine[0]['amount_cny'],'0.000040')
        self.assertEqual(mine[0]['backend_seconds'],'0.25')
        detail=rows(self.runcli('detail',self.month,'brain'))
        self.assertEqual(len(detail),2)
        self.assertTrue(all(x['status']=='ok' and x['job_id']=='3080' for x in detail))
        self.assertEqual(rows(self.runcli('detail','1999-01')),[])
        saved=self.ledger.file.read_bytes()
        self.assertNotIn(TEXT.encode(),saved)
        self.assertNotIn(OUTPUT.encode(),saved)
    def test_error_does_not_charge(self):
        self.ledger.backend=lambda p,e:('no evidence',{'done':True})
        log=io.StringIO()
        with redirect_stdout(log),self.assertRaisesRegex(Fail,'UPSTREAM'):self.ask()
        self.assertIn('AI upstream failure',log.getvalue())
        self.assertNotIn(TEXT,log.getvalue())
        self.assertNotIn('no evidence',log.getvalue())
        state=self.ledger.snapshot()
        self.assertFalse(state['busy'])
        self.assertEqual(state['groups']['brain']['errors'],1)
        self.assertEqual(state['groups']['brain']['amount_micros'],0)
    def test_admission(self):
        pending,release=threading.Event(),threading.Event()
        def held(payload,emit):
            pending.set()
            release.wait(5)
            return backend(payload,emit)
        self.ledger.backend=held
        t=threading.Thread(target=self.ask)
        t.start()
        try:
            self.assertTrue(pending.wait(3))
            self.assertEqual(self.ledger.snapshot()['busy'],1)
            with self.assertRaisesRegex(Fail,'BUSY'):self.runcli('ask',TEXT,who='signal02')
            with self.assertRaisesRegex(Fail,'BUSY'):self.runcli('pause','brain01')
        finally:
            release.set()
            t.join(10)
        self.assertFalse(self.ledger.snapshot()['busy'])
    def start_web(self):
        service=API(self.ledger,SECRET.encode(),port=0)
        t=threading.Thread(target=service.serve_forever,daemon=True)
        t.start()
        self.addCleanup(service.server_close)
        self.addCleanup(service.shutdown)
        self.port=service.server_port
    def web(self,path='/v1/chat/completions',email='signal01@hpc.lab',key=SECRET,**kw):
        c=http.client.HTTPConnection('127.0.0.1',self.port,timeout=4)
        data=dict(messages=[dict(role='user',content=TEXT)],user='brain02',model=MODEL)
        data.update(kw)
        headers={'Content-Type':'application/json','Authorization':'Bearer '+key}
        if email:headers['X-OpenWebUI-User-Email']=email
        body=json.dumps(data).encode()
        try:
            if path.endswith('/models'):c.request('GET',path,headers=headers)
            else:c.request('POST',path,body,headers)
            r=c.getresponse()
            return r.status,r.read().decode()
        finally:c.close()
    def test_web(self):
        self.start_web()
        self.assertEqual(self.web(key='incorrect')[0],401)
        self.assertEqual(self.web(email=None)[0],403)
        self.assertEqual(self.web(email='admin@hpc.lab')[0],403)
        self.assertEqual(self.web(email='brain01@other.lab')[0],403)
        self.assertEqual(self.web(model='not-installed')[0],403)
        self.assertEqual(self.web('/api/chat')[0],404)
        self.assertEqual(self.web('/v1/models')[0],200)
        code,response=self.web()
        self.assertEqual(code,200)
        self.assertEqual(json.loads(response)['usage']['total_tokens'],12)
        code,stream=self.web(stream=True,stream_options={'include_usage':True})
        self.assertEqual(code,200)
        self.assertIn('data: [DONE]',stream)
        self.assertIn('"total_tokens":12',stream)
        self.runcli('pause','signal01')
        self.assertEqual(self.web(stream=True)[0],403)
        self.runcli('resume','signal01')
        self.runcli('set-quota','signal','24')
        self.assertEqual(self.web()[0],429)
        state=self.ledger.snapshot()['groups']
        self.assertEqual(state['signal']['tokens'],24)
        self.assertEqual(state['signal']['denied'],2)
        self.assertEqual(state['brain']['tokens'],0)

if __name__=='__main__':unittest.main(verbosity=2)

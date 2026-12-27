"""Run from Windows or Linux. Uses only temporary databases and local test files."""
from pathlib import Path
import hashlib, importlib.util, os, sqlite3, tempfile, unittest
target=Path(__file__).resolve().parents[1]/'科研集群学习站'/'实验环境/setup/storage/catalog.py'
spec=importlib.util.spec_from_file_location("labcatalog",target)
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
PATH="raw/demo.txt"
P='brain'
USER='brain01'
ROW={'path':PATH,'sha256':hashlib.sha256(b'abc').hexdigest(),'size':3,'result':'OK'}
ADD=['add',PATH,'--title','教学原始数据','--note','合成样本']
class Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        mod.BASE=Path(self.tmp.name)/'catalog'
        for project in mod.PROJECTS:
            (mod.BASE/project).mkdir(parents=True)
            self.assertTrue(mod.database(project,{'op':'init'}))
    def call(self,args,x=ROW,user=USER):
        return mod.database(P,mod.parse(args),user,[x])
    def test_invalid(self):
        for path in ['/shared/brain/raw/demo.txt','raw/x/../../../signal/file','raw//file','raw','raw/.hidden',
                    'raw/dir/./file','signal/file','release/ ','derived/..','raw/x\ny','raw/x\\y','raw/\u202ey']:
            with self.assertRaises(ValueError):mod.parse(['verify',path])
        with self.assertRaises(ValueError):mod.parse(['add','raw/file'])
        with self.assertRaises(ValueError):mod.parse(['update','raw/file'])
        with self.assertRaises(ValueError):mod.parse(['show','raw/a','extra'])
        self.assertEqual(mod.parse(['add','derived/样本 文件.txt','--title','记录'])['path'],'derived/样本 文件.txt')
    def test_entries_and_versions(self):
        self.assertEqual(self.call(ADD)['rows'][0]['version'],1)
        self.assertEqual(self.call(ADD)['rows'][0]['result'],'UNCHANGED')
        self.assertEqual(self.call(['update',PATH,'--title','已复核'],user='brain02')['rows'][0]['version'],2)
        self.assertEqual(self.call(['update',PATH,'--title','已复核'])['rows'][0]['result'],'UNCHANGED')
        self.assertEqual(self.call(ADD)['rows'][0]['title'],'已复核')
        details=self.call(['show',PATH])['rows'][0]
        self.assertEqual((details['registered_by'],details['actor']),('brain01','brain02'))
        self.assertEqual(self.call(['list'])['rows'],[details])
        hist=self.call(['history',PATH])['rows']
        self.assertEqual([x['version'] for x in hist if x['type']=='version'],[1,2])
        self.assertEqual(mod.database("signal",{'op':'list'},'signal01')['rows'],[])
        self.assertEqual(len(mod.database("brain",{'op':'paths'})),1)
    def test_integrity(self):
        self.assertFalse(self.call(['verify'])['ok'])
        self.assertFalse(self.call(['update',PATH,'--note','缺失'])['ok'])
        self.assertTrue(self.call(ADD)['ok'])
        self.assertTrue(self.call(['verify'],user='brain02')['ok'])
        changed=dict(ROW,sha256='3'*64)
        for bad,code in [(changed,'CHANGED'),({'path':PATH,'result':'MISSING'},'MISSING'),({'path':PATH,'result':'DENIED'},'DENIED')]:
            for args in (ADD,['update',PATH,'--note','wrong'],['verify',PATH]):
                r=self.call(args,bad)
                self.assertFalse(r['ok'])
                self.assertEqual(r['rows'][0]['result'],code)
        self.assertTrue(self.call(['verify',PATH])['ok'])
    def test_health_and_snapshot(self):
        self.call(ADD)
        audit=self.call(['history'])['rows']
        for observed,key in [([ROW],'ok'),([dict(ROW,size=4)],'changed'),([dict(ROW,result='MISSING')],'missing'),([],'errors')]:
            r=mod.database(P,{'op':'health'},observed=observed)
            self.assertEqual((r['registered'],r[key]),(1,1))
        self.assertEqual(audit,self.call(['history'])['rows'])
        db=mod.BASE/P/'catalog.sqlite3'
        import contextlib
        with contextlib.closing(sqlite3.connect(db)) as a, contextlib.closing(sqlite3.connect(':memory:')) as b:
            a.backup(b)
            self.assertEqual(b.execute('PRAGMA quick_check').fetchone()[0],'ok')
            self.assertEqual(b.execute('SELECT path,sha256 FROM entries').fetchone(),(PATH,ROW['sha256']))
    @unittest.skipUnless(os.name=='posix','Linux descriptor API')
    def test_linux_files(self):
        mod.SHARE=Path(self.tmp.name)/'shared'
        for rel,content in mod.examples(P).items():
            p=mod.SHARE/P/rel
            p.parent.mkdir(exist_ok=True,parents=True)
            self.assertEqual(mod.examine(P,rel,content)['result'],'CREATED')
            self.assertEqual(mod.examine(P,rel,content)['result'],'UNCHANGED')
            self.assertEqual(mod.examine(P,rel,b'other')['result'],'EXISTS_DIFFERENT')
            self.assertEqual(p.read_bytes(),content)
        root=mod.SHARE/P/'raw'
        (root/'bad').symlink_to(root/'demo.txt')
        self.assertEqual(mod.examine(P,'raw/bad')['result'],'UNSAFE')
        os.mkfifo(root/'pipe')
        self.assertEqual(mod.examine(P,'raw/pipe')['result'],'UNSAFE')
        os.link(root/'demo.txt',root/'link')
        self.assertEqual(mod.examine(P,'raw/link')['result'],'UNSAFE')
if __name__=='__main__':
    unittest.main(verbosity=2)

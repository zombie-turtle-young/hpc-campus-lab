"""Portable backup tests. Fakes only stand in for absent Linux users, XFS and flock."""
import base64
import contextlib
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch


source = Path(__file__).resolve().parents[1] / '科研集群学习站/实验环境/setup/storage/backup.py'
spec = importlib.util.spec_from_file_location('backup_test_target', source)
b = importlib.util.module_from_spec(spec)
with contextlib.ExitStack() as stack:
    if os.name == 'nt':
        stack.enter_context(patch.dict(sys.modules, {m: SimpleNamespace() for m in ('fcntl','grp','pwd')}))
        for flag in ('O_NOFOLLOW','O_CLOEXEC','O_DIRECTORY','O_NONBLOCK'):
            stack.enter_context(patch.object(os, flag, 0, create=True))
    spec.loader.exec_module(b)


class TestBackup(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.vault = self.root / 'backups'
        self.brain = self.vault / 'brain'
        self.brain.mkdir(parents=True)
        self.catalog = self.root / 'catalog'
        (self.catalog / 'brain').mkdir(parents=True)
        self.db = self.catalog / 'brain/catalog.sqlite3'
        with contextlib.closing(sqlite3.connect(self.db)) as db:
            db.execute('CREATE TABLE entries (name TEXT)')
            db.execute("INSERT INTO entries VALUES ('scan')")
            db.commit()
        self.data = b'hpc-lab' * 220000
        self.sig = hashlib.sha256(self.data).hexdigest()
        self.man = dict(path='raw/demo.txt', size=len(self.data), sha256=self.sig, mode=0o660,
                        uid=1001, gid=2001, acl='', mtime_ns=50000)
        self.names = {1001:'brain01',1002:'brain02',1003:'signal01',1004:'signal02'}
        self.enterContext(patch.multiple(b, VAULT=self.vault, CATALOG=self.catalog,
                           STATE=self.vault/'status.json', LOG=self.vault/'audit.jsonl'))
        self.enterContext(patch.object(b, 'ids', lambda g:(2001, self.names)))
        self.enterContext(patch.object(b.pwd, 'getpwnam',
                           lambda name: SimpleNamespace(pw_uid=0 if name=='hpccatalog' else 1001,
                                                        pw_gid=1001), create=True))
        self.enterContext(patch.object(b, 'locked', lambda path: contextlib.nullcontext(None)))
        self.enterContext(patch.object(b, 'source_root', lambda g: contextlib.nullcontext(None)))
        self.enterContext(patch.object(b, 'sync_dir', lambda p: None))
        self.enterContext(patch.object(b, 'footprint', lambda p: sum(f.stat().st_size for f in p.rglob('*') if f.is_file())))
        self.enterContext(patch.object(b, 'inventory', self.collect))
        # Production backups must belong to root. Map just this test's private
        # temporary tree to uid 0, preserving inode, nlink, mode, size and times.
        if hasattr(os, 'getuid') and os.getuid():
            lstat, fstat = Path.lstat, os.fstat

            def owned(path, st):
                if st.st_uid == os.getuid() and path.is_relative_to(self.root):
                    fields = {key: getattr(st, key) for key in dir(st) if key.startswith('st_')}
                    fields['st_uid'] = 0
                    return SimpleNamespace(**fields)
                return st

            def fixture_fstat(fd):
                return owned(Path(f'/proc/self/fd/{fd}').resolve(), fstat(fd))

            self.enterContext(patch.object(Path, 'lstat', lambda p: owned(p, lstat(p))))
            self.enterContext(patch.object(os, 'fstat', fixture_fstat))

    def collect(self, root, group, stage=None):
        if stage:
            (stage/'payload/000000').write_bytes(self.data)
        return {'raw/demo.txt':(1,2)}, [self.man], len(self.data)

    def test_cli(self):
        self.assertEqual(b.parse(['status','--json']),('status',None,['--json']))
        good = ['restore','brain',b.version_id(),'raw/一致性练习.txt']
        self.assertEqual(b.parse(good)[0],'restore')
        for bad in ['../raw/f','/raw/f','raw//file','raw/./f','raw/a/../b',
                    'raw/file\n','raw/','raw','raw/hello\\outside','repo/locked']:
            self.assertRaises(ValueError,b.parse,good[:-1]+[bad])
        for bad in [['tick','now'],['verify','brain','..'],['run','other'],
                    ['restore','signal','-','release/a']]:
            self.assertRaises(ValueError,b.parse,bad)

    def test_identity_and_revocation(self):
        b.check_member('brain',1003,2001,0o660)
        self.assertRaises(ValueError,b.check_member,'brain',1001,2002,0o660)
        self.assertRaises(ValueError,b.check_member,'brain',0,2001,0o660)
        self.assertRaises(ValueError,b.check_member,'brain',1001,2001,0o4660)
        with patch.object(os, 'getgrouplist', lambda a,g:[1001,2001], create=True):
            b.check_restore_owner('brain',self.man)
        with patch.object(os, 'getgrouplist', lambda a,g:[1001], create=True):
            self.assertRaises(ValueError,b.check_restore_owner,'brain',self.man)

    def test_catalog_and_tamper(self):
        meta, _ = b.create('brain','manual')
        v = meta['version']
        folder = self.brain / v
        self.assertTrue(meta['catalog'])
        with contextlib.closing(sqlite3.connect(self.db)) as db:
            db.execute("UPDATE entries SET name='now'")
            db.commit()
        with contextlib.closing(sqlite3.connect(folder/'catalog.sqlite3')) as db:
            self.assertEqual(db.execute('SELECT * FROM entries').fetchall(),[('scan',)])
        b.verify(folder, 'brain', v)
        for name in ['manifest.json','manifest.sha256','catalog.sqlite3','payload/000000']:
            p = folder / name
            saved = p.read_bytes()
            p.write_bytes(bytes([saved[0]^1])+saved[1:])
            self.assertRaises(ValueError,b.verify,folder,'brain',v)
            p.write_bytes(saved)
            b.verify(folder,'brain',v)
        self.assertRaises(ValueError,b.verify,folder,'signal',v)

    def test_hardlink_rejected(self):
        meta, _ = b.create('brain','manual')
        v = meta['version']
        folder = self.brain / v
        link = folder/'payload/000001'
        try:
            os.link(folder/'payload/000000',link)
        except PermissionError:
            if os.name == 'nt':
                self.skipTest('Hard links unavailable in Windows sandbox')
            raise
        self.assertFalse(b.regular(link.stat()))
        self.assertRaises(ValueError,b.verify,folder,'brain',v)

    def test_stream(self):
        src,dst=self.root/'src.bin',self.root/'copy.bin'
        src.write_bytes(self.data)
        with src.open('rb') as a, dst.open('xb') as out:
            tag = b.digest(a.fileno(),len(self.data),out.fileno())
        self.assertEqual(self.sig,tag)
        self.assertEqual(src.read_bytes(), dst.read_bytes())
        for delta in (-1,1):
            with src.open('rb') as a:
                self.assertRaises(ValueError,b.digest,a.fileno(),len(self.data)+delta)

    def test_retention_and_tick(self):
        with patch.object(b,'RETAIN',{'manual':2,'auto':2}):
            b.create('brain','auto')
            for _ in range(4):
                b.create('brain','manual')
            self.assertEqual([m['kind'] for m in b.versions('brain')],['manual','manual','auto'])
            state=b.status()
            b.execute('tick','brain',[],state)
            self.assertEqual(len(b.versions('brain')),4)
            b.execute('tick','brain',[],state)
            self.assertEqual(len(b.versions('brain')),4)
            self.assertEqual(b.status()['groups']['brain'],state['groups']['brain'])
            with patch.object(b,'PER_GROUP',4*b.MIB):
                b.create('brain','manual')
            self.assertEqual(sorted(m['kind'] for m in b.versions('brain')),['auto','manual'])

    def test_change_during_copy(self):
        meta, _=b.create('brain','manual')
        before=self.collect(None,None)
        with patch.object(b,'inventory',side_effect=[before,({},[],0)]):
            self.assertRaises(ValueError,b.create,'brain','manual')
        self.assertEqual([f.name for f in self.brain.iterdir()],[meta['version']])


if __name__=='__main__':
    unittest.main()

"""Offline bootstrap tests. Fake WebUI responses, private temp state, no Linux services."""
from contextlib import redirect_stdout
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import secrets
import stat
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import zipfile

AI = Path(__file__).resolve().parents[1] / '科研集群学习站/实验环境/setup/ai'
spec = importlib.util.spec_from_file_location('ai_bootstrap', AI / 'supervisor.py')
svc = importlib.util.module_from_spec(spec)
with patch.dict(sys.modules, {'pwd':SimpleNamespace()} if os.name == 'nt' else {}):
    spec.loader.exec_module(svc)


class Accounts(unittest.TestCase):
    def setUp(self):
        self.home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.multiple(svc, ETC=self.home, LIB=AI, request=self.request))
        self.logins = {n:secrets.token_urlsafe(17) for n in ('admin', *svc.MEMBERS)}
        self.credentials = self.home / 'accounts.json'
        self.credentials.write_text(json.dumps(self.logins))
        self.credentials.chmod(0o600)
        self.ready = self.home / 'accounts.ready'
        self.people = {'admin':self.row('admin')}
        self.added = []
        self.writes = 0
        self.grants = []
        self.block = None
        self.log = self.enterContext(redirect_stdout(io.StringIO()))
        if os.name == 'nt':
            # Windows has neither Unix permissions nor directory fsync. Simulate only
            # these metadata operations; file replacement and data writes remain real.
            lstat = Path.lstat
            def private_stat(path):
                st = lstat(path)
                mode = (stat.S_IFDIR | 0o700) if stat.S_ISDIR(st.st_mode) else st.st_mode
                return SimpleNamespace(st_uid=0,st_mode=mode)
            class FileOps:
                O_CLOEXEC=O_NOFOLLOW=O_NONBLOCK=0
                O_DIRECTORY = 1 << 30
                def __getattr__(self,name): return getattr(os,name)
                def geteuid(self): return 0
                def fchmod(self,fd,mode): pass
                def fstat(self,fd):
                    st=os.fstat(fd)
                    return SimpleNamespace(st_uid=0,st_mode=stat.S_IFREG | 0o600,
                                           st_nlink=st.st_nlink, st_size=st.st_size)
                def open(self,path,flags):
                    if flags & self.O_DIRECTORY:
                        return os.open(path / 'directory-sync',os.O_RDWR | os.O_CREAT)
                    return os.open(path,flags | os.O_BINARY)
            self.enterContext(patch.object(Path,'lstat',private_stat))
            self.enterContext(patch.object(svc,'os',FileOps()))

    def row(self, name):
        return dict(id='id-'+name,email=name+'@hpc.lab',role='admin' if name=='admin' else 'user',
                    archived_at=None)

    def request(self,port,path,payload=None,token=None,timeout=5):
        self.assertEqual(port,18745)
        if self.block == path:
            raise RuntimeError(self.logins['admin'])
        if path == '/api/v1/auths/signin':
            name = payload['email'].split('@')[0]
            self.assertIn(name,self.people)
            self.assertEqual(payload['password'],self.logins[name])
            return {'token':'session-'+name}
        self.assertEqual(token,'session-admin')
        if path.startswith('/api/v1/users/?'):
            users = list(self.people.values())
            page = int(path.split('page=')[1])
            return dict(users=users[2*(page-1):2*page],total=len(users))
        if path == '/api/v1/auths/add':
            name = payload['name']
            self.assertNotIn(name,self.people)
            self.added.append(name)
            self.people[name] = self.row(name)
            return {}
        if path == '/api/v1/models/all':
            return [dict(user_id='id-admin',id=svc.MODEL,base_model_id=None,
                         is_active=True,access_grants=self.grants)] if self.grants else []
        if path == '/api/v1/models/model/access/update':
            self.writes+=1
            self.grants=payload['access_grants']
            return {}
        self.fail('Unexpected WebUI endpoint')

    def test_first_install_then_idempotent(self):
        self.assertTrue(svc.setup_web())
        self.assertEqual(self.added,list(svc.MEMBERS))
        self.assertEqual(self.writes,1)
        self.assertEqual(len(self.grants),4)
        self.assertEqual({g['permission'] for g in self.grants},{'read'})
        self.assertEqual(self.ready.read_bytes(),b'OK\n')
        if os.name == 'posix':
            self.assertEqual(stat.S_IMODE(self.ready.stat().st_mode),0o600)
        with patch.object(svc,'request',side_effect=AssertionError('unneeded request')):
            self.assertTrue(svc.setup_web())

    def test_recover_missing_only_and_preserve_credentials(self):
        self.people['brain01']=self.row('brain01')
        self.ready.write_bytes(b'O')
        self.ready.chmod(0o600)
        original = self.credentials.read_bytes()
        self.assertTrue(svc.setup_web())
        self.assertEqual(self.added,['brain02','signal01','signal02'])
        self.assertEqual(self.credentials.read_bytes(),original)

    def test_no_changes_on_failed_login_or_incomplete_directory(self):
        for path in ('/api/v1/auths/signin','/api/v1/users/?page=1'):
            self.block=path
            self.assertFalse(svc.setup_web())
        self.block=None
        self.people['brain02']=dict(self.row('brain02'),archived_at=1)
        self.assertFalse(svc.setup_web())
        self.assertEqual(self.added,[])
        self.assertFalse(self.ready.exists())
        self.assertNotIn(self.logins['admin'],self.log.getvalue())

    def test_preserve_preexisting_grants(self):
        self.people.update({n:self.row(n) for n in svc.MEMBERS})
        self.grants=[dict(principal_id='other',principal_type='user',permission='read')]
        self.assertFalse(svc.setup_web())
        self.assertEqual(self.writes,0)
        self.assertFalse(self.ready.exists())

    def test_interruption_before_marker_does_not_duplicate_users(self):
        with patch.object(svc.os,'replace',side_effect=OSError('interrupted')):
            self.assertFalse(svc.setup_web())
        self.assertFalse(self.ready.exists())
        self.assertEqual(list(self.home.glob('.accounts-ready-*')),[])
        self.assertTrue(svc.setup_web())
        self.assertEqual(self.added,list(svc.MEMBERS))
        self.assertEqual(self.writes,1)

    def test_marker_is_not_trusted_when_public_or_unknown(self):
        self.ready.write_bytes(b'foreign\n')
        self.ready.chmod(0o600)
        self.assertFalse(svc.setup_web())
        self.ready.write_bytes(b'OK\n')
        altered=SimpleNamespace(st_mode=stat.S_IFREG|0o644, st_nlink=1, st_uid=0, st_size=3)
        with patch.object(svc.os, 'fstat', return_value=altered):
            self.assertFalse(svc.setup_web())
        self.assertEqual(self.added,[])


class UvWheel(unittest.TestCase):
    def setUp(self):
        script=(AI/'web-install.sh').read_text(encoding='utf8')
        code=script.split("python3 -I - <<'PY'\n",1)[1].split('\nPY\n',1)[0]
        self.api={'__name__':'test_uv'}
        exec(compile(code,'web-install.sh','exec'),self.api)

    def test_fixed_wheel_and_binary_digest(self):
        self.assertEqual(self.api['WHEEL_SHA'],'db600d1278ae358b79cad74f956e1e147a9d234303dbf67c2749bb9f0446bb66')
        self.assertEqual(self.api['BINARY_SHA'],'e930174cfb1365088be3adfe0c11fc34bf7416696210a38d696fc028c9b0d001')
        self.assertEqual(self.api['MEMBER'],'uv-0.14.0.data/scripts/uv')
        self.assertTrue(self.api['URL'].startswith('https://files.pythonhosted.org/'))
        self.assertRaises(ValueError,self.api['unpack'],b'incomplete')

    def test_only_expected_member_with_verified_contents(self):
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,'w') as archive:
            archive.writestr(self.api['MEMBER'],b'synthetic')
            archive.writestr('unrelated/uv',b'wrong')
        raw=buf.getvalue()
        self.api.update(WHEEL_BYTES=len(raw), WHEEL_SHA=hashlib.sha256(raw).hexdigest(),
                        BINARY_BYTES=9,BINARY_SHA=hashlib.sha256(b'synthetic').hexdigest())
        self.assertEqual(self.api['unpack'](raw),b'synthetic')
        self.api['BINARY_SHA']=hashlib.sha256(b'other').hexdigest()
        self.assertRaises(ValueError,self.api['unpack'],raw)

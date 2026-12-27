"""Loopback portal tests with a disposable database and an isolated worker."""
import http.client
import importlib.util
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch

TARGET = Path(__file__).resolve().parents[1] / '科研集群学习站/实验环境/platform/server.py'
SPEC = importlib.util.spec_from_file_location('test_portal_app', TARGET)
app = importlib.util.module_from_spec(SPEC)
with patch.dict(sys.modules, {'pwd': SimpleNamespace()} if os.name == 'nt' else {}):
    SPEC.loader.exec_module(app)


class Portal(unittest.TestCase):
    def setUp(self):
        state = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.multiple(app, STATE=state, PASS=state / 'bootstrap.json', BAD={}))
        self.worker = self.enterContext(patch.object(app, 'worker', return_value='OK'))
        app.bootstrap()
        self.initial = json.loads(app.PASS.read_text())
        self.sessions = {}
        srv = app.ThreadingHTTPServer(('127.0.0.1', 0), app.Handler)
        self.addCleanup(srv.server_close)
        self.port = srv.server_port
        host = f'127.0.0.1:{self.port}'
        self.enterContext(patch.multiple(app, LOCAL=host, ORIGIN='http://' + host))
        threading.Thread(target=srv.serve_forever, kwargs={'poll_interval': .02}, daemon=True).start()
        self.addCleanup(srv.shutdown)

    def api(self, op, user='', data=None, expected=200, csrf=True):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            headers = {'Content-Type': 'application/json', 'X-Portal': '1', 'Origin': app.ORIGIN}
            if user:
                cookie, token = self.sessions[user]
                headers['Cookie'] = cookie
                if csrf:
                    headers['X-CSRF'] = token
            conn.request('GET' if data is None else 'POST', '/api/' + op,
                         None if data is None else json.dumps(data), headers)
            r = conn.getresponse()
            payload = r.read()
            self.assertEqual(r.status, expected, op)
            if r.headers.get_content_type() == 'text/csv':
                self.assertIn('attachment', r.headers['Content-Disposition'])
                self.assertTrue(payload.startswith(b'\xef\xbb\xbf'))
                return payload.decode('utf-8-sig')
            obj = json.loads(payload)
            if op == 'login' and r.status == 200:
                self.assertIn('HttpOnly', r.headers['Set-Cookie'])
                self.assertIn('SameSite=Strict', r.headers['Set-Cookie'])
                self.sessions[data['name']] = r.headers['Set-Cookie'].split(';')[0], obj['csrf']
            if op in ('login','logout') and r.status == 200:
                cookie = r.headers['Set-Cookie']
                self.assertTrue(cookie.startswith(f'hpc_portal_{self.port}='))
                self.assertIn('; Path=/api; HttpOnly; SameSite=Strict;', cookie)
                if op == 'logout':
                    self.assertIn('Max-Age=0', cookie)
            return obj
        finally:
            conn.close()

    def login(self, *names):
        for name in names:
            self.api('login', data=dict(name=name, password=self.initial[name]))

    def test_port_cookie(self):
        self.login('admin', 'brain02')
        member, csrf = self.sessions['brain02']
        secret = self.sessions['admin'][0].split('=', 1)[1]
        alternate = 28746 if self.port != 28746 else 18746
        other = f'portal={secret}; hpc_portal_{alternate}={secret}'
        self.sessions['brain02'] = (other, csrf)
        self.api('me', 'brain02', expected=401)
        for value in (other + '; ' + member, member + '; ' + other):
            self.sessions['brain02'] = (value, csrf)
            self.assertEqual(self.api('me','brain02')['user']['name'], 'brain02')
        self.api('logout', 'brain02', {})
        self.api('me', 'brain02', expected=401)
        self.assertEqual(self.api('me','admin')['user']['name'], 'admin')

    def test_sessions_and_visibility(self):
        self.api('me', expected=401)
        self.login('admin', 'brain01', 'brain02')
        for user, count in [('admin', 5), ('brain01', 2), ('brain02', 1)]:
            users = self.api('users', user)['items']
            self.assertEqual(len(users), count)
            self.assertTrue(all('pw' not in row for row in users))
            if user != 'admin':
                self.assertEqual({row['group'] for row in users}, {'brain'})
        self.api('logout', 'brain02', {}, 403, csrf=False)
        self.api('me', 'brain02')
        self.api('member', 'brain01', dict(name='brain02', action='disable'), 403)
        self.worker.assert_not_called()
        self.api('member', 'admin', dict(name='brain02', action='disable'))
        self.worker.assert_called_once_with('policy', 'brain02', 'disable', True)
        self.api('me', 'brain02', expected=401)

    def test_account_two_approvals_then_accelerator(self):
        self.login('admin', 'brain01', 'signal01')
        name = 'demo_researcher'
        self.initial[name] = secrets.token_urlsafe(20)
        data = dict(name=name, password=self.initial[name], group='brain', reason='teaching')
        result = self.api('register', data=data)
        vote = dict(id=result['id'], approve=True, comment='reviewed')
        self.api('register', data=data, expected=409)
        self.api('review', 'admin', vote, 403)
        self.api('review', 'signal01', vote, 403)
        self.api('review', 'brain01', vote)
        self.api('login', data=data, expected=401)
        self.worker.assert_not_called()
        self.api('review', 'admin', vote)
        self.worker.assert_called_once_with('enroll', 'brain03')
        self.api('review', 'admin', vote, 403)
        self.login(name)
        self.assertFalse(self.api('me', name)['user']['accelerator'])
        self.api('submit', name, dict(kind='gpu'), 403)
        req = self.api('request', name, dict(type='accelerator', reason='teaching'))
        vote['id'] = req['id']
        self.api('review', 'brain01', vote)
        self.api('review', 'admin', vote)
        self.worker.assert_called_with('policy', 'brain03', 'grant', True)
        self.assertTrue(self.api('me', name)['user']['accelerator'])
        with app.db() as db:
            self.assertEqual(db.execute("select count(*) from requests where pw!=''").fetchone()[0], 0)

    def test_group_quota_boundaries_and_decision(self):
        self.login('admin', 'brain01', 'brain02')
        req = dict(type='quota', resource='storage', value=120, reason='teaching')
        self.api('request', 'brain02', req, 403)
        self.api('request', 'brain01', dict(req, value=129), 400)
        self.api('quota', 'admin', dict(req, group='signal'), 400)
        rid = self.api('request', 'brain01', req)['id']
        self.api('request', 'brain01', req, 409)
        vote = dict(id=rid, approve=True, comment='verified')
        self.api('review', 'brain01', vote, 403)
        self.worker.assert_not_called()
        self.api('review', 'admin', vote)
        self.worker.assert_called_once_with('set_quota', 'brain', 'storage', 120)

    def test_submission_storage_and_export_scope(self):
        self.login('admin', 'brain01', 'brain02')
        self.api('submit', 'brain02', dict(kind='cpu', user='brain01'), 403)
        self.api('submit', 'brain02', dict(kind='cpu', cpus=True), 400)
        self.api('storage', 'brain01', dict(action='backup', group='signal'), 403)
        self.api('storage', 'brain02', dict(action='restore'), 403)
        self.api('export?group=signal', 'brain01', expected=403)
        self.worker.assert_not_called()
        for user, group, target in [('admin', None, None), ('brain01', 'brain', None),
                                    ('brain02', 'brain', 'brain02')]:
            self.api('export?month=2026-01', user)
            self.worker.assert_called_with('csv', '2026-01', group, target)
        self.worker.reset_mock()
        status = dict(gpu=True, services=dict(ollama=True, gateway=True),
                      groups={'brain': dict(cpu=1, gpu=1, tokens=12, used_tokens=12)})
        self.worker.side_effect = [status, status, status, '421']
        self.api('submit', 'brain02', dict(kind='ai', prompt='temporary'), 409)
        self.api('submit', 'brain02', dict(kind='cpu', cpus=2), 400)
        self.assertEqual(self.api('submit', 'brain02', dict(kind='cpu'))['id'], '421')
        self.worker.assert_called_with('submit', 'brain02', 'cpu', 1, 10, '')

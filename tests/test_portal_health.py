"""Invoke the portal handler directly, without a socket, guest, worker or real account."""
from email.message import Message
import importlib.util
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

TARGET = Path(__file__).resolve().parents[1] / '科研集群学习站/实验环境/platform/server.py'
SPEC = importlib.util.spec_from_file_location('portal_health_handler', TARGET)
app = importlib.util.module_from_spec(SPEC)
with patch.dict(sys.modules, {'pwd':SimpleNamespace()}):
    SPEC.loader.exec_module(app)


class PublicHealth(unittest.TestCase):
    def request(self, path):
        handler = object.__new__(app.Handler)
        handler.command = 'GET'
        handler.path = path
        handler.headers = Message()
        handler.headers['Host'] = app.LOCAL
        handler.server = SimpleNamespace(launch_id='ad'*16)
        handler.send = lambda data:data
        return handler

    def test_health_is_public_and_contains_only_the_per_launch_id(self):
        handler = self.request('/api/health')
        with patch.object(app, 'db', side_effect=AssertionError('health must not load account data')):
            self.assertEqual(handler.route(), {'ok':True, 'launch_id':'ad'*16})
            handler.server.launch_id = 'cc'*16
            self.assertEqual(handler.route(), {'ok':True, 'launch_id':'cc'*16})

    def test_public_id_cannot_replace_the_session_cookie(self):
        handler = self.request('/api/me')
        handler.headers['Cookie'] = 'hpc_portal_'+app.LOCAL.rsplit(':',1)[1]+'='+handler.server.launch_id
        db = MagicMock()
        db.__enter__.return_value.execute.return_value.fetchone.return_value = None
        with patch.object(app, 'db', return_value=db), self.assertRaises(app.Fault) as exc:
            handler.route()
        self.assertEqual(exc.exception.code,401)


if __name__=='__main__':
    unittest.main(verbosity=2)

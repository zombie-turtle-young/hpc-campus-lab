"""Protocol and snapshot regression tests with scheduler command fixtures."""
from pathlib import Path
import http.client
import importlib.util
import json
import os
import secrets
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('exp', root/'科研集群学习站/实验环境/setup/monitor/exporter.py')
exp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(exp)


def sample(*args):
    now = exp.iso(time.time())
    return {
        '/usr/bin/sinfo': [
            'c01|mixed|1/1/0/2|1024|none', 'c02|drained|0/0/2/2|1024|Teaching drill'],
        '/usr/bin/squeue': [
            '1001|brain01|brain|RUNNING|1|00:12|c01|None',
            '1002|brain02|brain|PENDING|2|00:00||AssocGrpCpuLimit',
            '1003_2|trainee|training|RUNNING|1|00:03|c01|None'],
        '/usr/bin/sacct': [
            'hpc-lab|45|999|COMPLETED|'+now, 'hpc-lab|45|999|COMPLETED|'+now,
            'hpc-lab|45|999.batch|COMPLETED|'+now, 'hpc-lab|46|1000|FAILED|'+now,
            'hpc-lab|47|1001|RUNNING|Unknown', 'hpc-lab|41|997|COMPLETED|2020-01-01T23:00:00']
        }[args[0]]


def fixture():
    sampler = exp.Sampler()
    sampler.sources['host'] = lambda: dict(cpu_percent=23.11, disk_percent=12.22)
    sampler.sources['storage'] = lambda: dict(nfs_up=1, errors=[], groups={},
                                             quota={'brain': dict(used=4096, limit=8192)})
    with patch.object(exp, 'slurm', sample), patch.object(exp, 'AI_ENABLED', SimpleNamespace(is_file=lambda: False)):
        sampler.poll()
    return sampler


def alert(status):
    return dict(version='4', alerts=[dict(status=status, labels=dict(alertname='HpcNodeUnavailable',
                 node='c02', severity='warning'), annotations=dict(summary='c02 暂不可调度'),
                 startsAt='2026-12-20T00:01:00Z', endsAt='2026-12-20T00:01:20Z',
                 fingerprint='7e9a14a08d009d40')])


class TestSnapshot(unittest.TestCase):
    def test_queries(self):
        s = fixture()
        self.addCleanup(s.pool.shutdown)
        data = s.snapshot
        self.assertEqual(data['errors'], {})
        self.assertEqual(data['collectors'], dict(squeue=1, sinfo=1, host=1, sacct=1, storage=1))
        self.assertEqual(data['nodes'][0]['available'], 1)
        self.assertEqual(data['nodes'][1]['available'], 0)
        self.assertEqual(data['today'], dict(COMPLETED=1, FAILED=1, OTHER=0))
        self.assertEqual(data['counts'], dict(RUNNING=2, PENDING=1, OTHER=0))
        self.assertEqual(data['jobs'][1]['reason'], 'AssocGrpCpuLimit')
        m = exp.metrics(dict(data, notifications=dict(firing=1, resolved=2)))
        self.assertIn('hpc_node_state{node="c02",state="DRAINED"} 1\n', m)
        self.assertIn('hpc_webhook_notifications_total{status="resolved"} 2\n', m)
        self.assertIn('hpc_host_cpu_percent 23.11\n', m)
        self.assertIn('hpc_storage_nfs_up 1\n', m)
        self.assertIn('hpc_storage_quota_used_bytes{project="brain"} 4096\n', m)
        self.assertIn('hpc_job_cpus{job_id="1002",user="brain02",account="brain",state="PENDING",nodelist="-",reason="AssocGrpCpuLimit"} 2\n', m)
        self.assertEqual(exp.escaped('test"\\\n'), 'test\\"\\\\\\n')

    def test_drop_stale_samples(self):
        s = fixture()
        self.addCleanup(s.pool.shutdown)
        s.sources['storage'] = Mock(side_effect=ValueError('storage unavailable'))
        with patch.object(exp, 'slurm', side_effect=RuntimeError('slurm unavailable')), \
                patch.object(exp, 'AI_ENABLED', SimpleNamespace(is_file=lambda: False)):
            s.next_accounting = 0
            s.poll()
        data = s.snapshot
        self.assertEqual(data['collectors'], dict(squeue=0, sinfo=0, sacct=0, host=1, storage=0))
        self.assertIsNone(data['storage'])
        self.assertFalse(data['today'])
        self.assertFalse(data['counts'])
        self.assertFalse(data['nodes'])

    def test_distribution(self):
        self.assertEqual(exp.percent(5,20), 25)
        self.assertEqual(exp.percent(-1,20), 0)
        self.assertEqual(exp.percent(100,20), 100)
        for invalid in ([], {}, {'alerts':[1]}, {'alerts':[dict(status='firing')]},
                        {'alerts':[dict(status='unknown', labels=dict(alertname='x'))]}):
            self.assertRaises(ValueError, exp.parse_events, invalid)


class TestServer(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.base = Path(self.folder.name)
        srv = exp.ThreadingHTTPServer(('127.0.0.1', 0), exp.Handler)
        self.addCleanup(srv.server_close)
        srv.authorization = ('Bearer '+secrets.token_urlsafe(25)).encode()
        self.auth = srv.authorization.decode()
        self.port = srv.server_address[1]
        srv.notifications = exp.Notifications(self.base)
        self.sampler = srv.sampler = fixture()
        self.addCleanup(srv.sampler.pool.shutdown)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.shutdown)

    def request(self, path, obj=None, token=None, expected=200):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            headers = {'Content-Type':'application/json'}
            if token:
                headers['Authorization'] = token
            c.request('POST' if obj is not None else 'GET', path,
                      json.dumps(obj) if obj is not None else None, headers)
            r = c.getresponse()
            self.assertEqual(r.status, expected)
            return r.read().decode()
        finally:
            c.close()

    def test_end_to_end(self):
        self.assertEqual(self.request('/healthz'), 'ok\n')
        self.assertEqual(json.loads(self.request('/events')), [])
        self.request('/alerts', alert('firing'), expected=403)
        self.request('/alerts', alert('firing'), token='Bearer invalid', expected=403)
        self.request('/alerts', {'alerts':[]}, token=self.auth, expected=400)
        self.request('/alerts', alert('firing'), self.auth)
        self.request('/alerts', alert('resolved'), self.auth)
        snap = json.loads(self.request('/snapshot'))
        self.assertEqual(snap['notifications'], dict(firing=1, resolved=1))
        self.assertIn('hpc_collector_up{collector="sinfo"} 1', self.request('/metrics'))
        events = json.loads(self.request('/events'))
        self.assertEqual([x['status'] for x in events], ['firing','resolved'])
        self.assertEqual(events, exp.Notifications(self.base).read()[1])
        self.assertNotIn(self.auth, (self.base/'alerts.jsonl').read_text(encoding='utf-8'))
        self.sampler.snapshot['timestamp'] = 0
        self.request('/healthz', expected=503)


if __name__ == '__main__':
    unittest.main()

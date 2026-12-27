"""Regression cases for the source-only release check."""
from contextlib import redirect_stderr, redirect_stdout
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest

TARGET = Path(__file__).resolve().parents[1] / 'tools' / 'verify.py'
SPEC = importlib.util.spec_from_file_location('release_check', TARGET)
check = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(check)


class Verify(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()

    def put(self, rel, body=''):
        file = self.root / rel
        file.parent.mkdir(exist_ok=True, parents=True)
        file.write_text(body, encoding='utf-8')

    def scan(self, status):
        result = io.StringIO()
        with redirect_stdout(result), redirect_stderr(result):
            self.assertEqual(check.verify(self.root), status)
        return result.getvalue()

    def test_only_source_database_template_without_password(self):
        self.put(check.DBD_TEMPLATE, 'StorageHost=localhost\nStorageUser=slurm\n')
        self.scan(0)
        self.put(check.DBD_TEMPLATE, '  storagePASS = $placeholder\n')
        self.assertIn('StoragePass', self.scan(1))
        self.put(check.DBD_TEMPLATE)
        self.put('copy/slurmdbd.conf', 'StorageUser=slurm\n')
        self.assertIn('private artifact', self.scan(1))

    def test_reject_runtime_state_and_archives(self):
        for rel in ('HPC-Lab/cache/sample', 'state.db', 'state.sqlite3-wal', 'export.csv',
                    'model.gguf', 'backups/snapshot', 'monitor-packages/download',
                    '.env.local', 'ubuntu-base.tar.gz', 'munge.key', 'bootstrap.json'):
            self.put(rel)
        self.assertEqual(self.scan(1).count('private artifact'), 11)

    def test_leaks_are_reported_without_repeating_their_values(self):
        secret = 'ghp_' + 'X' * 36
        absolute = 'D' + ':\\workspace\\local'
        body = '\n'.join([
            secret, absolute, '/mnt/' + 'c/Users/test', '/Users' + '/local/repo',
            '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----',
            'https://' + 'example:placeholder' + '@invalid.example/',
            'api_key' + ' = "placeholder"',
            'export DB_PASSWORD' + '=placeholder',
        ])
        self.put('source.md', body)
        result = self.scan(1)
        self.assertNotIn(secret, result)
        self.assertNotIn(absolute, result)
        self.assertEqual(result.count('source.md:'), 8)

    def test_parse_python_json_local_links_and_no_execution(self):
        self.put('scripts/demo', '#!/usr/bin/python3 -I\nraise RuntimeError()\n')
        self.put('docs/笔记.html', '<a href="../index.html">Home</a>')
        self.put('index.html', '<a href="./docs/%E7%AC%94%E8%AE%B0.html#item">Read</a>')
        self.scan(0)
        self.put('index.html', '<img src="../private.png">')
        self.put('malformed.json', '{')
        self.put('scripts/demo', '#!/usr/bin/python3 -I\ndef')
        result = self.scan(1)
        self.assertIn('out-of-tree', result)
        self.assertIn('JSONDecodeError', result)
        self.assertIn('SyntaxError', result)

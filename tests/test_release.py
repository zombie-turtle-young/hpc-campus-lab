"""Offline release tests. All artifacts are tiny synthetic files in a temporary tree."""
import hashlib
import importlib.util
import io
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

target = Path(__file__).resolve().parents[1] / 'tools/build-release.py'
spec = importlib.util.spec_from_file_location('release_builder', target)
release = importlib.util.module_from_spec(spec)
with patch.object(sys, 'path', [str(target.parent), *sys.path]):
    spec.loader.exec_module(release)


class Release(unittest.TestCase):
    version = 'v0.1.0'
    commit = 'a' * 40

    def setUp(self):
        self.temp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.repo = self.temp / 'repo'
        self.repo.mkdir()
        self.cache = self.temp / 'cache'
        (self.cache / 'runtime').mkdir(parents=True)
        self.inputs = {'runtime/node.exe': b'not executable', 'runtime/LICENSE': b'notice\n',
                       'node-runtime.json': b'{\n  "component": "Node.js"\n}\n'}
        pins = {}
        for name, data in self.inputs.items():
            pins[name] = (len(data), hashlib.sha256(data).hexdigest())
            (self.cache / name).write_bytes(data)
        self.enterContext(patch.object(release, 'PINNED', pins))
        self.files = dict.fromkeys(release.REQUIRED, b'source\n')
        self.files['科研集群学习站/启动.cmd'] = 'echo 测试\n'.encode()
        self.files['tools/fixture.sh'] = b'#!/bin/bash\r\ntrue\r\n'

    def fake_git(self, *args):
        command = args[1]
        if command == 'rev-parse':
            return self.commit.encode()
        if command == 'ls-tree':
            rows = []
            for name, blob in self.files.items():
                data = b'blob ' + str(len(blob)).encode() + b'\0' + blob
                digest = hashlib.sha1(data).hexdigest()
                rows.append(f'100644 blob {digest}  {len(blob)}\t{name}\0'.encode())
            return b''.join(rows)
        self.assertEqual(command, 'archive')
        output = io.BytesIO()
        with tarfile.open(fileobj=output, mode='w') as archive:
            for name, data in self.files.items():
                item = tarfile.TarInfo(name)
                item.size = len(data)
                archive.addfile(item, io.BytesIO(data))
        return output.getvalue()

    def build(self, name='out'):
        with patch.object(release, 'git', self.fake_git):
            return release.build(self.repo, 'HEAD', self.cache, self.temp / name, self.version)

    def test_reproducible_and_source_only(self):
        (self.repo / 'private.db').write_bytes(b'must never be packaged')
        (self.cache / 'unrelated.txt').write_text('unrelated')
        first = self.build()
        second = self.build('second')
        self.assertEqual(first, second)
        self.assertEqual(first, release.verify_release(self.temp / 'out', self.version))
        self.assertEqual(first['archive'], 'HPC-Campus-Lab-v0.1.0-windows-x64.zip')
        with zipfile.ZipFile(self.temp / 'out' / first['archive']) as archive:
            self.assertEqual(len(archive.namelist()), len(self.files) + 4)
            self.assertTrue(all(p.startswith('HPC-Campus-Lab/') for p in archive.namelist()))
            self.assertEqual(archive.read('HPC-Campus-Lab/Install.cmd'), b'source\r\n')
            self.assertEqual(archive.read('HPC-Campus-Lab/科研集群学习站/启动.cmd'), 'echo 测试\r\n'.encode())
            self.assertEqual(archive.read('HPC-Campus-Lab/tools/fixture.sh'), b'#!/bin/bash\ntrue\n')

    def test_no_overwrite_and_checksum(self):
        folder = self.temp / 'out'
        first = self.build()
        archive = folder / first['archive']
        with self.assertRaisesRegex(ValueError, 'overwrite'):
            self.build()
        self.assertEqual(first['sha256'], release.file_hash(archive))
        with archive.open('ab') as stream:
            stream.write(b'unexpected suffix')
        with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
            release.verify_release(folder, self.version)

    def test_recomputed_outer_checksum_does_not_hide_unlisted_bytes(self):
        folder = self.temp / 'out'
        archive = folder / self.build()['archive']
        original = archive.read_bytes()
        for raw in (b'prefix' + original, original + b'suffix'):
            archive.write_bytes(raw)
            digest = hashlib.sha256(raw).hexdigest()
            (folder / release.SUMS).write_bytes(f'{digest}  {archive.name}\n'.encode())
            with self.assertRaisesRegex(ValueError, 'ZIP layout'):
                release.verify_release(folder, self.version)

    def test_strict_source_paths(self):
        for name in ['.git/config', '../notes.md', 'docs/../a.md', 'docs/NUL.txt', 'docs/x:stream',
                     'docs/test. ', 'docs/hidden\\payload', 'docs//missing', '/absolute.md']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                release.safe_path(name)
        for names in [['docs/a.md', 'Docs/A.md'], ['tools', 'tools/a.py']]:
            with self.assertRaises(ValueError):
                release.check_names(names)
        for name in ['tests/backup.sql', 'docs/data.csv', 'docs/model.gguf', 'tools/exe.exe',
                     'HPC-Lab/log.md', 'tools/monitor-packages/demo.txt', 'node_modules/demo.js']:
            with self.subTest(name=name), self.assertRaises(ValueError):
                release.source_bytes(name, b'text')
        for version in ['../../a', 'x', '1.2.3/hidden']:
            with self.assertRaises(ValueError):
                release.filename(version)

    def test_reject_edited_runtime_and_missing_installer(self):
        for name, data in self.inputs.items():
            path = self.cache / name
            path.write_bytes(data.replace(b'Node.js', b'Node.xx') if name.endswith('json') else b'!' + data[1:])
            with self.subTest(name=name), self.assertRaises(ValueError):
                release.runtime(self.cache)
            path.write_bytes(data)
        self.files.pop('Install.cmd')
        with self.assertRaisesRegex(ValueError, 'Incomplete'):
            self.build()

    def test_internal_digest_and_commit_must_match(self):
        with patch.object(release, 'git', self.fake_git):
            expected = release.sources(self.repo, 'HEAD')
        data = {**expected[1], **self.inputs}
        archive = self.temp / 'synthetic.zip'
        release.pack(archive, self.commit, self.version, data)
        with self.assertRaisesRegex(ValueError, 'manifest mismatch'):
            release.inspect_zip(archive, self.version, ('b' * 40, expected[1]))
        with self.assertRaisesRegex(ValueError, 'Differs from Git'):
            release.inspect_zip(archive, self.version, (self.commit, {**expected[1], 'LICENSE': b'edited'}))
        edited = self.temp / 'edited.zip'
        data['runtime/node.exe'] = b'!' + data['runtime/node.exe'][1:]
        release.pack(edited, self.commit, self.version, data)
        with self.assertRaisesRegex(ValueError, 'checksum mismatch'):
            release.inspect_zip(edited, self.version)

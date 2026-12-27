#!/usr/bin/env python3
"""Build or verify a local Windows release. Python 3.11+, no network or installer."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import unicodedata
import zipfile

# Import only the source policy, never execute anything from a candidate archive.
if __package__:
    from . import verify as policy
else:
    import verify as policy

REPO = Path(__file__).resolve().parents[1]
ROOT = 'HPC-Campus-Lab'
TARGET = 'windows-x64'
MANIFEST = 'RELEASE-MANIFEST.json'
NODE_META = 'node-runtime.json'
SUMS = 'SHA256SUMS.txt'
STAMP = (1980, 1, 1, 0, 0, 0)
MAX_SRC = 2 * 1024**2
MAX_TOTAL = 125 * 1024**2
MAX_FILES = 1200
REQUIRED = {'Install.cmd', 'tools/one-click.cjs', 'tools/prepare-deps.cjs',
            '科研集群学习站/index.html', 'README.md', 'LICENSE'}
# Hash of the normalized, complete source / Authenticode report plus official binaries.
PINNED = {
    'runtime/node.exe': (91081032, '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'),
    'runtime/LICENSE': (160555, '64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6'),
    NODE_META: (1358, '140edea9ca9f7c303615a324f537c61401a42de9b2600f35e529eb65dca7c965'),
}
SOURCE_EXTS = {'.cmd', '.cjs', '.js', '.json', '.svg', '.css', '.html', '.py', '.ps1',
               '.sh', '.conf', '.ini', '.yaml', '.yml', '.md'}
UNIX_TOOLS = {'hpc-bill', 'hpc-project', 'hpc-export', 'lab-ai-audit', 'lab-gpu', 'check-slurm'}


def require(value, message):
    if not value:
        raise ValueError(message)


def safe_path(name: str) -> str:
    """Use identical Windows-safe names even when checking on a Linux runner."""
    parts = name.split('/')
    require(0 < len(name) <= 220 and name == unicodedata.normalize('NFC', name),
            'Bad archive path length or normalization')
    for part in parts:
        require(part and not part.endswith((' ', '.')) and part.casefold() != '.git'
                and not re.search(r'[\x00-\x1f\x7f\\:*?"<>|]', part)
                and not re.fullmatch(r'(?i)(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?', part),
                'Unsafe path in archive')
    return name.casefold()


def check_names(names):
    seen = set()
    for name in names:
        key = safe_path(name)
        require(key not in seen, f'Duplicate or case collision: {name}')
        seen.add(key)
    for key in seen:
        require(not any(p.as_posix() in seen for p in PurePosixPath(key).parents),
                'Conflicting file and directory names')


def canonical_json(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + '\n').encode()


def record(data: bytes):
    return {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


def source_bytes(name: str, raw: bytes) -> bytes:
    path = PurePosixPath(name)
    suffix = path.suffix.lower()
    if len(path.parts) == 1:
        require(name in {'.gitattributes', '.gitignore', 'LICENSE', 'Install.cmd'} or suffix == '.md',
                f'Unsupported root file: {name}')
    else:
        require(path.parts[0] in ('.github', 'tools', 'tests', 'docs', '科研集群学习站')
                and not any(policy.forbidden(PurePosixPath(d), True) for d in path.parts[:-1]),
                f'Not a source path: {name}')
        require(name == policy.DBD_TEMPLATE or not policy.forbidden(path), f'Private artifact: {name}')
        if suffix == '.png' and name.startswith('docs/'):
            require(raw.startswith(b'\x89PNG\r\n\x1a\n') and raw.endswith(b'IEND\xaeB\x60\x82'),
                    f'Invalid PNG: {name}')
            return raw
        require(suffix in SOURCE_EXTS or path.name in UNIX_TOOLS, f'Unsupported file: {name}')
    text = raw.decode('utf-8-sig')
    require('\0' not in text and not next(policy.leaks(text), None), f'Binary or sensitive content: {name}')
    if name == policy.DBD_TEMPLATE:
        require(not re.search(r'(?i)\bStoragePass\s*=', text), 'StoragePass in database template')
    lines = raw.replace(b'\r\n', b'\n')
    require(b'\r' not in lines, f'Stray carriage return: {name}')
    return lines.replace(b'\n', b'\r\n') if suffix == '.cmd' else lines


def git(repo, *args):
    env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    env.update(GIT_NO_LAZY_FETCH='1', GIT_NO_REPLACE_OBJECTS='1', GIT_TERMINAL_PROMPT='0')
    return subprocess.run(['git', '-c', 'protocol.allow=never', *args], cwd=repo,
                          env=env, check=True, capture_output=True, timeout=60).stdout


def sources(repo, ref):
    require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._/-]{0,179}', ref) and '..' not in ref,
            'Use a local branch name, tag or commit ID')
    commit = git(repo, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').decode().strip()
    table = {}
    for row in git(repo, 'ls-tree', '-rlz', '--full-tree', commit).split(b'\0'):
        if not row:
            continue
        info, name = row.split(b'\t', 1)
        mode, kind, oid, size = info.split()
        require(kind == b'blob' and mode in (b'100644', b'100755') and int(size) <= MAX_SRC,
                'Git tree contains a link, submodule or oversized source file')
        table[name.decode()] = (oid, int(size))
    require(len(table) <= MAX_FILES - 4 and sum(x[1] for x in table.values()) <= 24 * 1024**2,
            'Source tree exceeds the release budget')
    require(REQUIRED <= table.keys(), 'Incomplete committed release tree (check Install.cmd and one-click.cjs)')
    check_names(list(table) + list(PINNED) + [MANIFEST])
    snapshot = git(repo, 'archive', '--format=tar', commit)
    files = {}
    with tarfile.open(fileobj=io.BytesIO(snapshot), mode='r:') as archive:
        for item in archive:
            if item.isdir():
                continue
            name = item.name
            require(item.isfile() and not item.issparse() and item.size <= MAX_SRC * 2
                    and name in table and name not in files, 'Unexpected Git archive entry')
            raw = archive.extractfile(item).read()
            contents = source_bytes(name, raw)
            # Archive attributes may convert CMD line endings. No content substitution is allowed.
            oid, size = table[name]
            algo = 'sha256' if len(oid) == 64 else 'sha1'
            header = b'blob ' + str(size).encode() + b'\0'
            require(any(len(blob) == size and hashlib.new(algo, header + blob).hexdigest().encode() == oid
                        for blob in (raw, contents.replace(b'\r\n', b'\n'))),
                    f'Archive differs from committed blob: {name}')
            files[name] = contents
    require(files.keys() == table.keys(), 'Git archive omitted tracked files')
    return commit, files


def regular(path, directory=False):
    info = path.lstat()
    require(not getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            and (stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode)),
            f'Expected an ordinary path: {path}')
    return info.st_size


def runtime(node_dir):
    regular(node_dir, True)
    regular(node_dir / 'runtime', True)
    result = {}
    for name, (size, digest) in PINNED.items():
        path = node_dir / name
        actual_size = regular(path)
        if name == NODE_META:
            require(actual_size <= 65536, 'Oversized Node metadata')
            data = (json.dumps(json.loads(path.read_bytes()), indent=2, ensure_ascii=False) + '\n').encode()
            require(len(data) == size and hashlib.sha256(data).hexdigest() == digest,
                    'Node source metadata differs from verified release')
            result[name] = data
        else:
            require(actual_size == size and file_hash(path) == digest, f'Bad pinned runtime file: {name}')
            result[name] = path
    return result


def file_hash(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def release_manifest(commit, version, records):
    require(isinstance(commit, str) and re.fullmatch(r'[a-f0-9]{40}(?:[a-f0-9]{24})?', commit),
            'Invalid release commit')
    return canonical_json(dict(schema=1, commit=commit, version=version, platform=TARGET,
                               node='v24.24.0', files=records))


def pack(path, commit, version, files):
    records = {name: record(content) for name, content in files.items() if name not in PINNED}
    records.update({name: dict(bytes=size, sha256=digest) for name, (size, digest) in PINNED.items()})
    payload = {**files, MANIFEST: release_manifest(commit, version, records)}
    check_names(payload)
    with zipfile.ZipFile(path, 'x', compression=zipfile.ZIP_DEFLATED, allowZip64=False) as archive:
        for name in sorted(payload):
            entry = zipfile.ZipInfo(ROOT + '/' + name, date_time=STAMP)
            entry.create_system = 3
            entry.external_attr = (stat.S_IFREG | (0o755 if name == 'runtime/node.exe' else 0o644)) << 16
            entry.compress_type = zipfile.ZIP_DEFLATED
            data = payload[name]
            with archive.open(entry, 'w') as target:
                if isinstance(data, bytes):
                    target.write(data)
                else:
                    with data.open('rb') as stream:
                        shutil.copyfileobj(stream, target, 1024 * 1024)


def check_layout(path, entries, size):
    # zipfile accepts self-extracting prefixes and arbitrary trailing data.
    # Our seekable, non-ZIP64 writer never emits either, nor any descriptors,
    # comments or extra fields. Verify the local file area, central directory
    # and end-of-directory record account for the complete archive.
    offset = directory_size = 0
    for item in entries:
        flags = 0 if item.filename.isascii() else 0x800
        require(item.header_offset == offset and item.flag_bits == flags,
                'Unexpected ZIP layout or filename encoding')
        name_size = len(item.filename.encode('utf-8'))
        offset += 30 + name_size + item.compress_size
        directory_size += 46 + name_size
    end = struct.pack('<4s4H2IH', b'PK\x05\x06', 0, 0, len(entries), len(entries),
                      directory_size, offset, 0)
    require(size == offset + directory_size + len(end), 'Unexpected ZIP layout or extra bytes')
    with path.open('rb') as stream:
        stream.seek(-len(end), os.SEEK_END)
        require(stream.read() == end, 'Unexpected ZIP end record')


def inspect_zip(path, version, expected=None):
    size = regular(path)
    require(size <= MAX_TOTAL, 'ZIP exceeds the release size limit')
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        require(not archive.comment and len(entries) <= MAX_FILES
                and sum(x.file_size for x in entries) <= MAX_TOTAL, 'Invalid release size or comment')
        check_layout(path, entries, size)
        names = []
        for item in entries:
            require(item.filename.startswith(ROOT + '/') and item.orig_filename == item.filename
                    and item.compress_type == zipfile.ZIP_DEFLATED and not item.flag_bits & 1
                    and stat.S_ISREG(item.external_attr >> 16) and item.date_time == STAMP
                    and not item.extra and not item.comment, 'Unexpected ZIP member or metadata')
            names.append(item.filename[len(ROOT) + 1:])
        check_names(names)
        required = REQUIRED | set(PINNED) | {MANIFEST}
        require(required.issubset(names) and names == sorted(names), 'Missing or unordered release entries')
        if expected:
            require(set(names) == set(expected[1]) | set(PINNED) | {MANIFEST},
                    'ZIP differs from Git file list')
        records = {}
        for name, item in zip(names, entries):
            if name in PINNED:
                size, digest = PINNED[name]
                require(item.file_size == size, f'Wrong size: {name}')
                with archive.open(item) as stream:
                    require(hashlib.file_digest(stream, 'sha256').hexdigest() == digest,
                            f'Runtime checksum mismatch: {name}')
                records[name] = dict(bytes=size, sha256=digest)
                continue
            require(item.file_size <= MAX_SRC * 2, f'Source too large: {name}')
            data = archive.read(item)
            if name == MANIFEST:
                manifest = data
                continue
            require(data == source_bytes(name, data), f'Line endings mismatch: {name}')
            if expected:
                require(expected[1][name] == data, f'Differs from Git: {name}')
            records[name] = record(data)
        obj = json.loads(manifest)
        require(isinstance(obj, dict), 'Malformed manifest')
        commit = expected[0] if expected else obj.get('commit')
        require(manifest == release_manifest(commit, version, records), 'Release manifest mismatch')
        return commit, len(entries)


def filename(version):
    require(re.fullmatch(r'v?[0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5}(?:-[a-zA-Z0-9.-]{1,32})?', version),
            'Version must resemble v0.1.0')
    return f'{ROOT}-v{version.removeprefix("v")}-{TARGET}.zip'


def verify_release(folder, version, expected=None):
    archive = folder / filename(version)
    regular(folder, True)
    require(regular(folder / SUMS) <= 256 and regular(archive) <= MAX_TOTAL, 'Oversized release')
    digest = file_hash(archive)
    require((folder / SUMS).read_bytes() == f'{digest}  {archive.name}\n'.encode(),
            'SHA256SUMS.txt does not match the release archive')
    commit, count = inspect_zip(archive, version, expected)
    return dict(archive=archive.name, sha256=digest, commit=commit, files=count)


def build(repo, ref, node_dir, output, version):
    archive_name = filename(version)
    require(not output.resolve().is_relative_to(repo.resolve()), 'Use an output directory outside the repository')
    require(not node_dir.resolve().is_relative_to(repo.resolve()), 'Keep the Node cache outside the repository')
    output.mkdir(parents=True, exist_ok=True)
    regular(output, True)
    for name in (archive_name, SUMS):
        require(not os.path.lexists(output / name), f'Refusing to overwrite {name}')
    commit, src = sources(repo, ref)
    files = {**src, **runtime(node_dir)}
    with tempfile.TemporaryDirectory(prefix='.release-', dir=output) as tmp:
        staged = Path(tmp)
        archive = staged / archive_name
        pack(archive, commit, version, files)
        (staged / SUMS).write_bytes(f'{file_hash(archive)}  {archive.name}\n'.encode())
        verify_release(staged, version, (commit, src))
        for name in (archive_name, SUMS):
            with (staged / name).open('rb') as source, (output / name).open('xb') as target:
                shutil.copyfileobj(source, target, 1024 * 1024)
    return verify_release(output, version, (commit, src))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--version', default='v0.1.0')
    parser.add_argument('--ref', help='Local commit, tag or branch. Build defaults to HEAD.')
    parser.add_argument('--node-dir', type=Path, help='Cache created with prepare-node.ps1')
    parser.add_argument('--output-dir', type=Path, required=True)
    parser.add_argument('--verify', action='store_true',
                        help='Check archive and checksums without extraction. Add --ref for a Git comparison.')
    args = parser.parse_args()
    try:
        filename(args.version)
        version = 'v' + args.version.removeprefix('v')
        if args.verify:
            expected = sources(REPO, args.ref) if args.ref else None
            report = verify_release(args.output_dir, version, expected)
        else:
            if not args.node_dir:
                parser.error('--node-dir is required to build')
            report = build(REPO, args.ref or 'HEAD', args.node_dir, args.output_dir, version)
        print(json.dumps(report, indent=2))
    except (OSError, ValueError, subprocess.SubprocessError, tarfile.TarError,
            zipfile.BadZipFile, RuntimeError) as exc:
        sys.exit(f'Release check failed: {exc}')


if __name__ == '__main__':
    main()

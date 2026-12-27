#!/usr/bin/env python3
"""Offline source tree checks for a clean checkout. Python 3.11+, Bash, Node 20+."""
from __future__ import annotations

from collections import Counter
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[1]
DBD_TEMPLATE = '科研集群学习站/实验环境/setup/slurmdbd.conf'
# Deliberately inspect untracked and ignored files too. Use on a fresh checkout.
PRIVATE_DIRS = {
    'hpc-lab', 'ai-cache', 'monitor-packages', 'node_modules', 'instance',
    'backups', 'secrets', '.aws', '.ssh', '.venv', '.codex', '__pycache__',
    '账单', '统一账单', '巡检记录', 'ai账单', '离线书库',
}
PRIVATE_NAMES = {
    'bootstrap.json', 'credentials.json', 'accounts.json', 'webui.db', '.env',
    'id_rsa', 'id_ed25519', '.npmrc', '.netrc', 'known_hosts', 'authorized_keys',
    'munge.key', 'slurmdbd.conf', 'my.cnf', 'kubeconfig', 'thumbs.db', '.ds_store',
}
PRIVATE_SUFFIXES = {
    '.zip', '.tar', '.tgz', '.gz', '.xz', '.zst', '.bz2', '.7z', '.rar', '.bak',
    '.token', '.deb', '.whl', '.part', '.dump', '.p8', '.ppk', '.keystore',
    '.db', '.sql', '.sqlite', '.sqlite3', '.log', '.csv', '.tsv', '.jsonl', '.pyc',
    '.pem', '.key', '.p12', '.pfx', '.kdbx', '.vhd', '.vhdx', '.img', '.iso',
    '.exe', '.dll', '.bin', '.gguf', '.safetensors', '.pt', '.dcm', '.nii',
}
PATTERNS = {
    'local absolute path': re.compile(
        r'(?i)(?<![a-z0-9\\])(?:[a-z]:(?!\\[ntr](?:\s|\\n))[\\/]+(?!windows[\\/])|'
        r'/mnt/[a-z]/|/Users/)[\w.-]'),
    'private key': re.compile(r'-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----'),
    'access token': re.compile(
        r'\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{30,}|'
        r'(?:AKIA|ASIA)[A-Z0-9]{16}|sk-[a-zA-Z0-9_-]{28,}|hf_[a-zA-Z0-9]{28,})\b'),
    'embedded URL credentials': re.compile(
        r'(?i)\b(?:https?|mysql|mariadb|postgres(?:ql)?|ssh)://[^\s/:@]+:[^\s/@]+@'),
    'hardcoded secret': re.compile(
        r"""(?i)(?<![\w-])['"]?(?:[a-z0-9]+_)*(?:password|passwd|access_token|api_key|"""
        r"""secret|secret_key|storagepass)['"]?\s*[:=]\s*['"][^'"\s$<>{}]{6,}['"]"""),
    'plaintext password or token': re.compile(
        r'(?im)^[ \t]*(?:export[ \t]+)?(?:[a-z0-9]+_)*(?:password|passwd|access_token|'
        r'api_key|secret|secret_key|storagepass)[ \t]*[:=][ \t]*[a-z0-9_+!./=-]{6,}[ \t]*$'),
}


def forbidden(path: Path, directory: bool = False) -> bool:
    name = path.name.casefold()
    if directory:
        return name in PRIVATE_DIRS or name.startswith('.hpc-download-')
    return (name in PRIVATE_NAMES or name.startswith('.env.') or
            ('credentials' in name and name.endswith('.json')) or
            path.suffix.lower() in PRIVATE_SUFFIXES or name.endswith(('-wal', '-shm', '-journal')))


def leaks(source: str):
    for label, pattern in PATTERNS.items():
        for hit in pattern.finditer(source):
            yield source.count('\n', 0, hit.start()) + 1, label


class LocalLinks(HTMLParser):
    def __init__(self, root: Path, page: Path):
        super().__init__()
        self.root = root
        self.page = page
        self.broken = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key not in ('href', 'src') or not value:
                continue
            url = urlsplit(value)
            if url.scheme or url.netloc or not url.path or url.path == '/guide':
                continue
            target = (self.page.parent / unquote(url.path)).resolve()
            if not target.is_relative_to(self.root) or not target.is_file():
                self.broken.append(self.getpos()[0])


def paths(root: Path):
    for folder, dirs, files in os.walk(root, onerror=fail_walk):
        directory = Path(folder)
        for name in sorted(dirs + files):
            path = directory / name
            if directory == root and name == '.git':
                if name in dirs:
                    dirs.remove(name)
                continue
            info = path.lstat()
            link = (stat.S_ISLNK(info.st_mode) or
                    getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)
            is_dir = name in dirs
            special = not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode))
            template = not is_dir and path.relative_to(root).as_posix() == DBD_TEMPLATE
            if link or special or (not template and forbidden(path, is_dir)):
                if is_dir:
                    dirs.remove(name)
                yield path, 'link, special file or private artifact'
            elif not is_dir:
                yield path, None


def fail_walk(error):
    raise error


def verify(root: Path = ROOT) -> int:
    root = root.resolve()
    counts = Counter()
    errors = []
    for path, reason in paths(root):
        rel = path.relative_to(root).as_posix()
        if reason:
            errors.append(f'{rel} - {reason}')
            continue
        if path.stat().st_size > 2 * 1024 * 1024:
            errors.append(f'{rel} - exceeds 2 MiB source limit')
            continue
        raw = path.read_bytes()
        counts['files'] += 1
        if path.suffix.lower() == '.png' and rel.startswith('docs/'):
            if not raw.startswith(b'\x89PNG\r\n\x1a\n') or not raw.endswith(b'IEND\xaeB\x60\x82'):
                errors.append(f'{rel} - invalid screenshot')
            continue
        try:
            source = raw.decode('utf-8-sig')
            if '\0' in source:
                raise ValueError('binary')
        except ValueError:
            errors.append(f'{rel} - binary or non-UTF-8 source')
            continue
        for line, reason in leaks(source):
            errors.append(f'{rel}:{line} - {reason}')
        if rel == DBD_TEMPLATE and re.search(r'(?i)\bStoragePass\s*=', source):
            errors.append(f'{rel} - database template must not contain StoragePass')
        ext = path.suffix.lower()
        header = source.partition('\n')[0]
        shebang = header if header.startswith('#!') else ''
        try:
            if ext == '.py' or 'python' in shebang:
                counts['python'] += 1
                compile(source, rel, 'exec')
            elif ext == '.json':
                counts['json'] += 1
                json.loads(source)
            elif ext == '.html':
                counts['html'] += 1
                links = LocalLinks(root, path)
                links.feed(source)
                links.close()
                for line in links.broken:
                    errors.append(f'{rel}:{line} - missing or out-of-tree HTML target')
            elif ext in ('.js', '.cjs', '.sh') or 'bash' in shebang:
                shell = ext == '.sh' or 'bash' in shebang
                command = ['bash', '--noprofile', '--norc', '-n'] if shell else ['node', '--check']
                counts[command[0]] += 1
                if shell and b'\r' in raw:
                    errors.append(f'{rel} - use LF for Linux shell scripts')
                env = os.environ.copy()
                for name in ('BASH_ENV', 'ENV', 'NODE_OPTIONS'):
                    env.pop(name, None)
                result = subprocess.run(command, input=source.encode(), capture_output=True,
                                        env=env, timeout=20, check=False)
                if result.returncode:
                    errors.append(f'{rel} - {command[0]} syntax check failed')
        except (SyntaxError, ValueError, subprocess.TimeoutExpired) as exc:
            errors.append(f'{rel}:{getattr(exc, "lineno", 0)} - {type(exc).__name__}')
    print(' '.join(f'{k}={v}' for k, v in sorted(counts.items())))
    for error in errors:
        print(error, file=sys.stderr)
    if not counts['files']:
        print('Empty checkout', file=sys.stderr)
        return 1
    return int(bool(errors))


if __name__ == '__main__':
    for tool in ('bash', 'node'):
        if not shutil.which(tool):
            sys.exit(f'Missing {tool} on PATH')
    sys.exit(verify())

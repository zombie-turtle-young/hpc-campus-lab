#!/usr/bin/python3 -I
"""Read-only HPC-Lab telemetry and authenticated, loopback-only AM notifications.

Run as the teaching coordinator, never root. HTTP requests read cached values.
Only the scheduler thread calls the Slurm CLIs. No submitted command, job name,
job path or job environment is exposed. This is a small single-user WSL lab.
"""
import datetime as dt
import hmac
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


HOST, PORT = '127.0.0.1', 19100
TOKEN_FILE = Path('/etc/hpc-monitor/hook.token')
SLURM_ENV = dict(TZ='UTC', LC_ALL='C.UTF-8', PATH='/usr/bin:/bin',
                 SLURM_TIME_FORMAT='%Y-%m-%dT%H:%M:%S')
NODE_NAMES = {'c01', 'c02'}
NODE_OK = {'IDLE', 'MIXED', 'ALLOCATED', 'COMPLETING', 'RESERVED'}
FIELDS = ('job_id', 'user', 'account', 'state', 'nodelist', 'reason')
NODES_FORMAT = '%N|%T|%C|%m|%E'
JOBS_FORMAT = '%i|%u|%a|%T|%C|%M|%N|%r'


def iso(epoch):
    return dt.datetime.fromtimestamp(epoch, dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def clean(text, size=160):
    return ' '.join(str(text).replace('\x00', '').split())[:size]


def slurm(*args):
    r = subprocess.run(args, stdin=subprocess.DEVNULL, env=SLURM_ENV, cwd='/',
                       capture_output=True, encoding='utf-8', errors='replace', timeout=3.5)
    if r.returncode or 'error:' in r.stderr.lower():
        raise RuntimeError(clean(r.stderr) or f'{args[0]} exit {r.returncode}')
    return r.stdout.splitlines()


def nodes():
    result = {}
    for row in slurm('/usr/bin/sinfo', '-Nhe', '-p', 'lab', '-o', NODES_FORMAT):
        name, state, cpus, memory, reason = (s.strip() for s in row.split('|', 4))
        if name not in NODE_NAMES or name in result:
            raise ValueError('Unexpected node in partition lab')
        state = state.upper()
        allocated, idle, other, total = map(int, cpus.split('/'))
        if allocated + idle + other != total or total < 1:
            raise ValueError('Unexpected sinfo CPU counters')
        result[name] = dict(node=name, state=state, available=int(state in NODE_OK),
                            total=total, allocated=allocated, idle=idle, other=other,
                            memory_mib=int(memory), reason=clean(reason))
    if result.keys() != NODE_NAMES:
        raise ValueError('Expected both c01 and c02 in partition lab')
    return [result[n] for n in sorted(result)]


def queue():
    jobs = []
    counts = dict(RUNNING=0, PENDING=0, OTHER=0)
    for row in slurm('/usr/bin/squeue', '-ahr', '-p', 'lab', '-o', JOBS_FORMAT):
        jid, user, account, state, cpus, elapsed, nodelist, reason = (
            clean(s) for s in row.split('|', 7))
        state = state.upper()
        counts[state if state in counts else 'OTHER'] += 1
        jobs.append(dict(job_id=jid, user=user, account=account, state=state, cpus=int(cpus),
                         elapsed=elapsed, nodelist=nodelist or '-', reason=reason or 'None'))
    return dict(jobs=jobs, counts=counts)


def today():
    # Count top-level allocations by actual end date, not submission date.
    day = iso(time.time())[:10]
    rows = slurm('/usr/bin/sacct', '-a', '-X', '-D', '-n', '-P', '--local',
                 '-S', day+'T00:00:00', '-E', 'now',
                 '--format=Cluster,DBIndex,JobIDRaw,State,End')
    counts = dict(COMPLETED=0, FAILED=0, OTHER=0)
    seen = set()
    for row in rows:
        cluster, index, jid, state, end = (s.strip() for s in row.split('|'))
        if '.' in jid or not end.startswith(day+'T') or (cluster, index) in seen:
            continue
        seen.add((cluster, index))
        counts[state if state in counts else 'OTHER'] += 1
    return counts


def ticks():
    with open('/proc/stat', encoding='ascii') as f:
        fields = list(map(int, f.readline().split()[1:9]))
    # Guest times are already included in user and nice. Treat iowait as nonbusy.
    return sum(fields), fields[3] + fields[4]


def percent(used, total):
    return round(min(100, max(0, 100 * used / total)), 2)


class Host:
    def __init__(self):
        self.last = None

    def __call__(self):
        if self.last is None:
            self.last = ticks()
            time.sleep(0.2)
        old, idle_old = self.last
        now, idle = self.last = ticks()
        with open('/proc/meminfo', encoding='ascii') as f:
            mem = {line.split(':')[0]: int(line.split()[1]) * 1024 for line in f
                   if line.startswith(('MemTotal:', 'MemAvailable:'))}
        memory, available = mem['MemTotal'], mem['MemAvailable']
        disk = shutil.disk_usage('/')
        return dict(cpu_percent=percent((now-old)-(idle-idle_old), now-old),
                    memory_percent=percent(memory-available, memory),
                    disk_percent=percent(disk.used, disk.used+disk.free),
                    load1=round(os.getloadavg()[0], 2),
                    memory_total_bytes=memory, memory_available_bytes=available,
                    disk_total_bytes=disk.total, disk_free_bytes=disk.free)


def storage():
    with open('/run/hpc-lab/storage-status.json',encoding='utf-8') as f:
        data=json.load(f)
    if abs(time.time()-data['timestamp'])>25:
        raise ValueError('Storage supervisor stale')
    return data


AI_ENABLED = Path('/etc/hpc-ai/enabled')
AI_FILE = Path('/run/hpc-ai-status.json')
AI_GROUPS = ('brain', 'signal')
AI_SERVICES = ('ollama', 'webui', 'gateway')
AI_USAGE = ('input_tokens', 'output_tokens', 'tokens', 'quota', 'requests', 'denied',
            'errors', 'amount_micros', 'enabled_users', 'backend_seconds')


def ai_num(value, maximum=2**63-1, integer=False):
    if (type(value) not in (int, float) or not 0 <= value <= maximum
            or not math.isfinite(value) or (integer and value != int(value))):
        raise ValueError('Invalid AI counter')
    return int(value) if integer else value


def ai_flag(value):
    if type(value) is bool:
        return int(value)
    return ai_num(value, 1, True)


def ai_meter(value, now):
    stamp = ai_num(value['timestamp'])
    if abs(now-stamp) > 30 or not re.fullmatch(r'\d{4}-(?:0[1-9]|1[0-2])', value['month']):
        raise ValueError('AI meter unavailable')
    result = dict(timestamp=stamp, month=value['month'], busy=ai_flag(value['busy']), groups={})
    for account in AI_GROUPS:
        source = value['groups'][account]
        result['groups'][account] = {
            key:ai_num(source[key], integer=(key!='backend_seconds')) for key in AI_USAGE}
    return result


def ai():
    # Read only the atomic, public status document. Never call a model, access
    # individual usage records or forward arbitrary JSON fields into telemetry.
    with AI_FILE.open('rb') as f:
        raw = f.read(65537)
    if len(raw)>65536:
        raise ValueError('AI status too large')
    data = json.loads(raw)
    now = time.time()
    stamp = ai_num(data['timestamp'])
    if abs(now-stamp)>30:
        raise ValueError('AI supervisor stale')
    model = data['model']
    if not re.fullmatch(r'[A-Za-z0-9_+.:/-]{1,128}', model):
        raise ValueError('Unexpected AI model name')
    result = dict(timestamp=stamp, model=model, drill=ai_flag(data.get('drill', 0)),
                  services={s:ai_flag(data['services'][s]) for s in AI_SERVICES},
                  gpu=None, loaded=None, meter=None)
    if isinstance(data.get('loaded'), dict):
        loaded = data['loaded']
        result['loaded'] = dict(size=ai_num(loaded['size']),size_vram=ai_num(loaded['size_vram']))
    try:
        g = data['gpu']
        gpu = dict(name=clean(g['name'], 96), total_mib=ai_num(g['total_mib']),
                   used_mib=ai_num(g['used_mib']))
        if gpu['total_mib'] <= 0 or gpu['used_mib'] > gpu['total_mib']:
            raise ValueError('Inconsistent GPU memory')
        for k,max_val in (('util_pct',100),('temp_c',200),('power_w',5000)):
            try:
                gpu[k] = ai_num(g.get(k),max_val)
            except ValueError:
                gpu[k] = None
        result['gpu'] = gpu
    except (AttributeError,TypeError,KeyError,ValueError):
        pass
    try:
        meter = ai_meter(data['meter'], now)
        result['meter'] = dict(meter, model=model)
    except (AttributeError,TypeError,KeyError,ValueError):
        pass
    return result


class Sampler:
    def __init__(self):
        self.pool = ThreadPoolExecutor(max_workers=6)
        self.sources = dict(sinfo=nodes, squeue=queue, host=Host(), sacct=today, storage=storage)
        self.values = {}
        self.errors = {}
        self.next_accounting = 0
        self.snapshot = {}

    def poll(self):
        start = time.monotonic()
        try:
            enabled = AI_ENABLED.is_file()
        except OSError:
            # A marker permission error must not stop host or Slurm telemetry.
            enabled = True
        if enabled:
            self.sources['ai'] = ai
        else:
            self.sources.pop('ai', None)
            self.values.pop('ai', None)
            self.errors.pop('ai', None)
        work = {key: self.pool.submit(fn) for key, fn in self.sources.items()
                if key != 'sacct' or start >= self.next_accounting}
        if 'sacct' in work:
            self.next_accounting = start + 10
        for key, task in work.items():
            try:
                self.values[key] = task.result()
                self.errors.pop(key, None)
            except Exception as e:
                self.errors[key] = clean(e) or type(e).__name__
                # Never expose last-known values as current telemetry.
                self.values.pop(key, None)
        stamp = int(time.time())
        self.snapshot = dict(collected_utc=iso(stamp), timestamp=stamp,
                             collectors={key: int(key in self.values) for key in self.sources},
                             errors=dict(self.errors), nodes=self.values.get('sinfo', []),
                             storage=self.values.get('storage'),
                             host=self.values.get('host', {}), today=self.values.get('sacct', {}),
                             **self.values.get('squeue', dict(jobs=[], counts={})))
        if 'ai' in self.sources:
            self.snapshot['ai'] = self.values.get('ai')

    def repeat(self):
        while True:
            start = time.monotonic()
            self.poll()
            time.sleep(max(0.4, 2 - (time.monotonic() - start)))


def parse_events(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get('alerts'), list):
        raise ValueError('Missing alerts')
    alerts = payload['alerts']
    if not 1 <= len(alerts) <= 100:
        raise ValueError('Invalid alert count')
    stamp = iso(time.time())
    result = []
    for a in alerts:
        if not isinstance(a, dict) or a.get('status') not in ('firing', 'resolved'):
            raise ValueError('Unknown status')
        labels, annotations = a.get('labels'), a.get('annotations', {})
        if (not isinstance(labels, dict) or not labels.get('alertname')
                or not isinstance(annotations, dict)):
            raise ValueError('Missing alert name')
        result.append(dict(received_utc=stamp, status=a['status'],
                           alertname=clean(labels['alertname']), node=clean(labels.get('node', '')),
                           collector=clean(labels.get('collector', '')),
                           project=clean(labels.get('project', '')),
                           account=clean(labels.get('account', ''),32),
                           service=clean(labels.get('service', ''),32),
                           gpu=clean(labels.get('gpu', ''),16),
                           severity=clean(labels.get('severity', '')),
                           summary=clean(annotations.get('summary', ''), 300),
                           startsAt=clean(a.get('startsAt', ''), 50),
                           endsAt=clean(a.get('endsAt', ''), 50),
                           fingerprint=clean(a.get('fingerprint', ''), 64)))
    return result


class Notifications:
    def __init__(self, folder):
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.log = folder / 'alerts.jsonl'
        self.previous = folder / 'alerts.jsonl.1'
        self.lock = threading.Lock()
        self.recent = deque(maxlen=80)
        self.counts = dict(firing=0, resolved=0)
        self.log.touch(mode=0o600, exist_ok=True)
        for path in (self.previous, self.log):
            if path.is_file():
                with path.open('rb') as f:
                    f.seek(max(0, os.fstat(f.fileno()).st_size-262144))
                    for line in f:
                        try:
                            obj = json.loads(line)
                            if isinstance(obj, dict) and obj.get('status') in ('firing', 'resolved'):
                                self.recent.append(obj)
                        except (UnicodeError, ValueError):
                            continue

    def add(self, alerts):
        data = ''.join(json.dumps(a, ensure_ascii=False)+'\n' for a in alerts).encode('utf-8')
        with self.lock:
            if self.log.exists() and self.log.stat().st_size + len(data) > 2 * 1024 * 1024:
                self.log.replace(self.previous)
            with self.log.open('ab') as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            for item in alerts:
                self.counts[item['status']] += 1
                self.recent.append(item)

    def read(self):
        with self.lock:
            return dict(self.counts), list(self.recent)


def escaped(value):
    return str(value).replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n')


def ai_metrics(snap, family):
    family('hpc_ai_enabled', 'AI teaching environment enabled.', [(int('ai' in snap['collectors']), {})])
    data=snap.get('ai')
    if not data:
        return
    def single(suffix, help_text, value, **labels):
        family('hpc_ai_'+suffix, help_text, [(value,labels)])
    single('timestamp_seconds','Time of the last valid AI probe.',data['timestamp'])
    single('model_info','Configured model in the lab.',1,model=data['model'])
    family('hpc_ai_service_up','Service last health probe succeeded.',
           [(data['services'][s],dict(service=s)) for s in AI_SERVICES])
    single('probe_drill','Local alert exercise. No device faults injected.',data['drill'])
    loaded=data.get('loaded')
    if data['services']['ollama']:
        single('model_loaded','Configured model present in Ollama memory.',int(loaded is not None))
        single('model_size_bytes','Resident model size reported by Ollama.',loaded['size'] if loaded else 0)
        single('model_vram_bytes','Resident model VRAM reported by Ollama.',loaded['size_vram'] if loaded else 0)
    g=data.get('gpu')
    single('gpu_up','Host GPU telemetry available.',int(g is not None),gpu='0')
    if g:
        single('gpu_info','GPU observed on the shared host.',1,gpu='0',name=g['name'])
        for k in ('used','total'):
            single('gpu_memory_'+k+'_bytes','Shared device memory '+k+'.',
                   int(g[k+'_mib']*1048576),gpu='0')
        for k,suffix in (('util_pct','utilization_percent'),('temp_c','temperature_celsius'),
                         ('power_w','power_watts')):
            if g.get(k) is not None:
                single('gpu_'+suffix,'Shared device '+suffix.replace('_',' ')+'.',g[k],gpu='0')
    meter=data.get('meter')
    single('meter_up','Fresh validated project usage available.',int(meter is not None))
    if not meter:
        return
    single('busy','Inference slot in use at last meter update.',meter['busy'])
    single('meter_timestamp_seconds','Last validated billing update.',meter['timestamp'])
    # These gauges can reset each month. Never treat them as lifetime counters.
    for k in AI_USAGE:
        family('hpc_ai_month_'+k,'Project usage, current billing month, '+k.replace('_',' ')+'.',
               [(meter['groups'][a][k],dict(account=a)) for a in AI_GROUPS])
    family('hpc_ai_month_amount_cny','Teaching charges in CNY. The billing database is authoritative.',
           [(meter['groups'][a]['amount_micros']/1000000,dict(account=a)) for a in AI_GROUPS])


def metrics(snap):
    lines = []

    def family(name, description, samples, kind='gauge'):
        lines.extend([f'# HELP {name} {description}', f'# TYPE {name} {kind}'])
        for value, labels in samples:
            fields = ','.join(f'{k}="{escaped(v)}"' for k,v in labels.items())
            lines.append(name + ('{'+fields+'}' if fields else '') + f' {value}')

    family('hpc_snapshot_timestamp_seconds', 'Last telemetry cycle, Unix seconds.',
           [(snap['timestamp'], {})])
    family('hpc_collector_up', 'Last source collection succeeded.',
           [(ok, dict(collector=k)) for k,ok in snap['collectors'].items()])
    family('hpc_node_state', 'Current detailed Slurm node state.',
           [(1, dict(node=n['node'], state=n['state'])) for n in snap['nodes']])
    for field, suffix, help_text in [
        ('available', 'available', 'Node is in a normal service state, including fully allocated.'),
        ('total', 'cpus_total', 'CPUs configured in Slurm.'),
        ('allocated', 'cpus_allocated', 'CPUs currently allocated by Slurm.'),
        ('idle', 'cpus_idle', 'CPUs currently idle per Slurm.'),
        ('other', 'cpus_other', 'CPUs in all other Slurm states.'),
        ('memory_mib', 'memory_mib', 'Configured Slurm memory in MiB, shared WSL host.')]:
        family('hpc_node_'+suffix, help_text,
               [(n[field], dict(node=n['node'])) for n in snap['nodes']])
    family('hpc_jobs', 'Currently visible jobs by queue state.',
           [(v, dict(state=s)) for s,v in snap['counts'].items()])
    family('hpc_job_cpus', 'Slurm queue CPUs per active job, requested if pending.',
           [(j['cpus'], {k:j[k] for k in FIELDS}) for j in snap['jobs']])
    family('hpc_jobs_today', 'Allocations ending today in UTC per sacct.',
           [(v, dict(state=s)) for s,v in snap['today'].items()])
    for key, value in snap['host'].items():
        family('hpc_host_'+key, 'Shared WSL host '+key.replace('_',' ')+'.', [(value,{})])
    family('hpc_webhook_notifications_total', 'Individual alert events received since startup.',
           [(n, dict(status=s)) for s,n in snap['notifications'].items()], 'counter')
    st=snap.get('storage') or {}
    if st:
        family('hpc_storage_nfs_up','NFS mount, RPC port and statfs check.', [(st['nfs_up'],{})])
        family('hpc_storage_probe_errors','Number of failed storage checks.',[(len(st['errors']),{})])
        for key in ('used','limit'):
            family('hpc_storage_quota_'+key+'_bytes','XFS project bytes '+key+'.',
                   [(q[key],dict(project=g)) for g,q in st['quota'].items()])
        for key,fn in (
            ('catalog_records',lambda d:d.get('registered')),
            ('integrity_errors',lambda d:sum(d[k] for k in ('changed','missing','errors')) if 'registered' in d else None),
            ('last_backup_seconds',lambda d:d.get('last_success_epoch') or 0),
            ('last_auto_seconds',lambda d:d.get('last_auto_epoch') or 0),
            ('backup_ok',lambda d:int(d.get('last_result')=='ok')),
            ('backup_versions',lambda d:d.get('versions') or 0)):
            family('hpc_storage_'+key,'Research storage '+key.replace('_',' ')+'.',
                   [(fn(d),dict(project=g)) for g,d in st['groups'].items() if fn(d) is not None])
    ai_metrics(snap,family)
    return '\n'.join(lines)+'\n'


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass  # Avoid printing headers or one log entry per scrape.

    def setup(self):
        super().setup()
        self.connection.settimeout(4)

    def reply(self, code, content, mime='application/json'):
        if not isinstance(content, str):
            content = json.dumps(content, ensure_ascii=False)
        body = content.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', mime+'; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        counts, events = self.server.notifications.read()
        snap = dict(self.server.sampler.snapshot, notifications=counts)
        if self.path == '/healthz':
            fresh = time.time()-snap['timestamp'] < 15
            return self.reply(200 if fresh else 503, 'ok\n' if fresh else 'stale\n', 'text/plain')
        if self.path == '/metrics':
            return self.reply(200, metrics(snap), 'text/plain; version=0.0.4')
        if self.path == '/snapshot':
            return self.reply(200, snap)
        if self.path == '/events':
            return self.reply(200, events)
        self.reply(404, {})

    def do_POST(self):
        if self.path != '/alerts':
            return self.reply(404, {})
        auth = self.headers.get('Authorization', '').encode('latin-1')
        if not hmac.compare_digest(auth, self.server.authorization):
            return self.reply(403, {})
        if self.headers.get_content_type() != 'application/json' or 'Transfer-Encoding' in self.headers:
            return self.reply(415, {})
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 1 <= size <= 131072:
                return self.reply(413, {})
            alerts = parse_events(json.loads(self.rfile.read(size)))
            self.server.notifications.add(alerts)
        except (ValueError, RecursionError, UnicodeError):
            return self.reply(400, {})
        except OSError:
            return self.reply(503, {})
        self.reply(200, {'accepted': len(alerts)})


def main():
    import pwd
    if pwd.getpwuid(os.getuid()).pw_name != 'trainee':
        raise SystemExit('Run exporter as the HPC-Lab teaching coordinator.')
    os.umask(0o077)
    token = TOKEN_FILE.read_bytes().strip()
    if len(token) < 16 or len(token) > 512 or not all(32 < c < 127 for c in token):
        raise SystemExit('Invalid local webhook credential')
    with ThreadingHTTPServer((HOST, PORT), Handler) as server:
        server.authorization = b'Bearer '+token
        server.notifications = Notifications(Path.home() / 'hpc-labs/monitor')
        server.sampler = Sampler()
        server.sampler.poll()
        threading.Thread(target=server.sampler.repeat, daemon=True).start()
        print('HPC_MONITOR_READY', flush=True)
        server.serve_forever()


if __name__ == '__main__':
    main()

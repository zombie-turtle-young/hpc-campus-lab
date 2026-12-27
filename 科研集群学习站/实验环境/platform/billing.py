"""HPC-Lab 教学试算服务。report 的筛选参数必须由服务端已认证身份确定。

成员传 group 和 user，组负责人仅传 group，管理员可以不传。报告不写入数据，
snapshot 只写自己的逐日 XFS 留样库，不调用提交、变更配额或扣款接口。
"""
import csv
import io
import json
import re
import runpy
import sqlite3
import subprocess
import time
from collections import Counter
from contextlib import closing
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from functools import lru_cache
from pathlib import Path

USAGE = Path('/var/lib/hpc-portal/usage')
CPU_ENGINE = Path('/usr/local/bin/hpc-bill')
CPU_RATES = Path('/etc/hpc-lab/rates.json')
PROJECTS = {'brain': 301, 'signal': 302}
MEMBER = re.compile(r'(brain|signal)0[1-9]')
GPU_RATE = Decimal('18')
STORAGE_RATE = Decimal('0.03')
GIB = 1 << 30
FMT = '%Y-%m-%dT%H:%M:%S'
ENV = dict(PATH='/usr/local/bin:/usr/bin:/bin', TZ='UTC', LANG='C.UTF-8',
           LC_ALL='C.UTF-8', SLURM_TIME_FORMAT=FMT)
COUNTS = ('jobs', 'cpu_seconds', 'gpu_seconds', 'billed_cpu_seconds',
          'billed_gpu_seconds', 'ai_jobs', 'ai_requests', 'input_tokens',
          'output_tokens', 'tokens', 'storage_byte_days', 'review_requests')
AMOUNTS = ('cpu_cny', 'gpu_cny', 'storage_cny', 'ai_cny')
# 复核金额是 AI 费用的子集，仅供展示和汇总，不作为第五项费用相加。
MONEY_FIELDS = (*AMOUNTS, 'review_cny')


def _check(ok, message):
    if not ok:
        raise ValueError(message)


def _stamp(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).strftime(FMT) + 'Z'


def _money(value):
    # 16 KiB 的一天费用小于 1 微元，保留九位方便逐行复核。
    return format(Decimal(value).quantize(Decimal('0.000000001'), rounding=ROUND_HALF_UP), 'f')


def _run(*cmd):
    try:
        out = subprocess.run(cmd, text=True, encoding='utf-8', capture_output=True,
                             env=ENV, stdin=subprocess.DEVNULL, timeout=25, check=True)
    except (OSError, subprocess.SubprocessError) as exc:
        raise RuntimeError(Path(cmd[0]).name + ' 采集失败，暂不能生成完整账单') from exc
    if 'error:' in out.stderr.lower():
        raise RuntimeError(Path(cmd[0]).name + ' 采集异常，请检查本地服务')
    return out.stdout


@lru_cache(maxsize=1)
def _engine():
    # 仅复用 hpc-bill 的纯函数，不运行其 CLI 或覆盖既有月报。
    return runpy.run_path(str(CPU_ENGINE))


def _storage_path():
    return USAGE / 'xfs-daily.sqlite3'


def snapshot():
    """留存每组每天最后一次有效采样。并发、重复、乱序调用不会叠加用量。"""
    live = json.loads(_run('/usr/local/bin/lab-storage', 'json'))
    stamp = live['timestamp']
    _check(type(stamp) is int and -3 <= time.time()-stamp <= 25, 'XFS 采集时间失效')
    utc = _stamp(stamp)
    samples = []
    for group, project_id in PROJECTS.items():
        q = live['quota'][group]
        used, limit = q['used'], q['limit']
        _check(q['id'] == project_id and type(used) is int and 0 <= used < 2**63
               and type(limit) is int and 0 < limit < 2**63, 'XFS 项目或用量无效')
        samples.append((group, utc[:10], stamp, used, limit))
    _check(USAGE.is_dir() and not USAGE.is_symlink() and not _storage_path().is_symlink(),
           '留样目录不可用')
    with closing(sqlite3.connect(_storage_path(), timeout=8)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('''CREATE TABLE IF NOT EXISTS samples(
            project TEXT NOT NULL, day TEXT NOT NULL, epoch INTEGER NOT NULL,
            used INTEGER NOT NULL, hard_limit INTEGER NOT NULL, PRIMARY KEY(project,day))''')
        db.executemany('''INSERT INTO samples VALUES(?,?,?,?,?)
            ON CONFLICT(project,day) DO UPDATE SET epoch=excluded.epoch,
            used=excluded.used, hard_limit=excluded.hard_limit
            WHERE excluded.epoch > samples.epoch''', samples)
        changed = db.total_changes
    return dict(sample_utc=utc, changed=changed)


def _daily(month, groups):
    rows = {g: [] for g in groups}
    path = _storage_path()
    if not path.exists():
        return rows
    _check(not path.is_symlink(), '留样文件路径异常')
    with closing(sqlite3.connect(path.as_uri()+'?mode=ro', uri=True, timeout=8)) as db:
        db.execute('BEGIN')
        # 第一笔留样可能已创建空文件但还未提交表结构。
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='samples' AND type='table'").fetchone():
            return rows
        for g in groups:
            rows[g] = db.execute('''SELECT epoch,used,hard_limit FROM samples
                WHERE project=? AND day BETWEEN ? AND ? ORDER BY day''',
                (g, month+'-01', month+'-31')).fetchall()
    return rows


def _scope(group, user):
    _check(group is None or (isinstance(group, str) and group in PROJECTS), '未知课题组')
    if user is not None:
        match = MEMBER.fullmatch(user) if isinstance(user, str) else None
        _check(match and (group is None or match[1] == group), '成员与课题组不符')
        group = match[1]
    return (group,) if group is not None else tuple(PROJECTS)


def _members(groups, user):
    if user:
        return [(groups[0], user)]
    import pwd
    names = {p.pw_name for p in pwd.getpwall()}
    return [(g, u) for g in groups for u in sorted(names)
            if MEMBER.fullmatch(u) and u.startswith(g)]


def _slurm(engine, month, groups, user, version, rates):
    lo, hi = engine['window'](month)
    fields = engine['FIELDS'] + ['AllocTRES', 'NodeList', 'JobName']
    text = _run('/usr/bin/sacct', '-X', '-D', '--local', '-nP', '-S', lo.strftime(FMT),
                '-E', hi.strftime(FMT), '-A', ','.join(groups),
                *(['-u', user] if user else ['-a']), '--format='+','.join(fields))
    rows = []
    for num, line in enumerate(text.splitlines(), 1):
        if not line:
            continue
        values = line.split('|', len(fields)-1)  # 作业名称可以包含分隔符
        _check(len(values) == len(fields), 'sacct 返回的列数不完整')
        row = dict(zip(fields, values))
        if row['Account'] not in groups or (user and row['User'] != user):
            continue
        _check(row['Cluster']=='hpc-lab', '发现非本地集群的作业')
        rows.append((num, row))
    # 限定顶层有效分配、按 DBIndex 去重、排除暂停和失败、裁切跨月区间。
    settled = engine['settle'](month, rows, version, rates)
    by_index = {r['DBIndex']: r for _, r in rows}
    return settled, by_index


def _gpu_count(tres):
    gpu = {}
    for part in tres.split(','):
        k, _, v = part.partition('=')
        if k == 'gres/gpu' or k.startswith('gres/gpu:'):
            _check(k not in gpu and re.fullmatch('[0-9]+', v), 'AllocTRES 显卡数量异常')
            gpu[k] = int(v)
    # Slurm 可以同时报告总卡数与分型号卡数。
    return gpu.get('gres/gpu', sum(gpu.values()))


def _timeout_keys(settled, raw):
    """仅识别本次授权查询内可唯一定位的 c01 单卡超时主作业。"""
    counts = Counter((r['Account'], r['User'], r['JobIDRaw']) for r in raw.values())
    keys = set()
    for item in settled['exceptions']:
        if (item['reason'], item['state'], item['exit_code']) != ('UNSUCCESSFUL', 'TIMEOUT', '0:0'):
            continue
        key = item['account'], item['user'], item['job_id']
        row = raw[item['db_index']]
        if counts[key] != 1 or row['NodeList'] != 'c01':
            continue
        tres = row['AllocTRES']
        typed = [p for p in tres.split(',') if p.startswith('gres/gpu:')]
        if ('gres/gpu=1' in tres.split(',') and _gpu_count(tres)==1 and
                (not typed or _gpu_count(','.join(typed))==1)):
            keys.add(key)
    return keys


def _ai_details(month, groups, user):
    for group in groups:
        raw = _run('/usr/local/bin/lab-ai', 'detail', month, group)
        lines = csv.DictReader(io.StringIO(raw))
        _check(lines.fieldnames and 'amount_micros' in lines.fieldnames, 'AI 明细不可用')
        seen = set()
        for event in lines:
            if event['project'] != group or (user and event['user'] != user):
                continue
            _check(event['id'] not in seen and event['created_utc'].startswith(month+'-'),
                   'AI 明细重复或账期不符')
            seen.add(event['id'])
            yield event


def _empty(group, user, kind='member'):
    return dict(group=group, user=user, kind=kind, **dict.fromkeys(COUNTS, 0),
                **dict.fromkeys(MONEY_FIELDS, Decimal(0)))


def _finish(row):
    for k in MONEY_FIELDS:
        row[k] = _money(row[k])
    row['total_cny'] = _money(sum(Decimal(row[k]) for k in AMOUNTS))
    row['storage_gib_days'] = row['storage_byte_days']/GIB
    return row


def _sum(rows, group, user):
    out = _empty(group, user, 'subtotal')
    for row in rows:
        for k in COUNTS:
            out[k] += row[k]
        for k in MONEY_FIELDS:
            out[k] += Decimal(row[k])
    return _finish(out)


def _request_key(event):
    return event['project'], event['user'], event['job_id']


def report(month, group=None, user=None):
    """按已授权范围生成 JSON 兼容数据。个人报告不含公共存储、同组用量或其他组费率。"""
    groups = _scope(group, user)
    _check(isinstance(month,str), '请提供 UTC 年月')
    engine = _engine()
    lo, hi = engine['window'](month)
    version, rates = engine['rates_from'](CPU_RATES.read_bytes())
    _check(all(g in rates for g in groups), '缺少课题组 CPU 费率')
    settled, raw = _slurm(engine, month, groups, user, version, rates)
    members = {key: _empty(*key) for key in _members(groups, user)}

    def member(g, u):
        match = MEMBER.fullmatch(u)
        _check(g in groups and match and match[1]==g and (not user or user == u),
               '账单包含未登记的成员，请核对账户关联')
        return members.setdefault((g,u), _empty(g,u))

    notes = [
        'UTC 教学试算。CPU 和 GPU 按本月有效分配秒计，不按负载百分比计。金额逐成员保留九位小数后相加。',
        'AI 按网关请求月份的成功明细计费。有关联作业号或名为 webui、lab-ai、以 portal-ai 开头的作业，保留分配秒数，免重复收取核时、卡时。'
    ]
    ai_jobs, ok_jobs = set(), set()
    timeouts = _timeout_keys(settled, raw)
    review = []
    nonbillable = 0
    for event in _ai_details(month, groups, user):
        key = _request_key(event)
        if key[2]:
            ai_jobs.add(key)
        amount, inp, out, tokens = (int(event[k]) for k in
            ('amount_micros', 'input_tokens', 'output_tokens', 'tokens'))
        if event['status'] != 'ok':
            _check(amount == inp == out == tokens == Decimal(event['amount_cny']) == 0,
                   'AI 非成功请求存在扣费，请复核')
            nonbillable += 1
            continue
        _check(event['source'] in ('slurm','webui') and re.fullmatch('[1-9][0-9]*',key[2])
               and re.fullmatch('[1-9][0-9]*',event['id']), 'AI 成功明细缺少有效来源或关联编号')
        _check(amount == 2*inp+6*out and min(inp,out) >= 0 and tokens == inp+out > 0
               and Decimal(event['amount_cny'])*1_000_000 == amount, 'AI 计量明细无效')
        row = member(*key[:2])
        row['ai_requests'] += 1
        row['input_tokens'] += inp
        row['output_tokens'] += out
        row['tokens'] += tokens
        fee = Decimal(amount)/1_000_000
        row['ai_cny'] += fee
        if key in timeouts:
            # 只使用已通过成员和账期筛选的明细。一个作业可对应多笔请求。
            row['review_requests'] += 1
            row['review_cny'] += fee
            review.append((event['id'], key, amount))
        else:
            ok_jobs.add(key)

    # 同一作业跨月时，相邻月份的 AI 记录只用于识别，费用仍归请求发生月。
    other_months = {r[k][:7] for r in settled['jobs'] for k in ('start_utc','end_utc')
                    if r[k][:7] != month}
    for adjacent in sorted(other_months):
        ai_jobs.update(_request_key(e) for e in _ai_details(adjacent, groups, user) if e['job_id'])

    unverified = 0
    for job in settled['jobs']:
        g, u, jid = job['account'], job['user'], job['job_id']
        row = member(g, u)
        source = raw[job['db_index']]
        gpu_seconds = _gpu_count(source['AllocTRES']) * job['seconds']
        row['jobs'] += 1
        row['cpu_seconds'] += job['cpu_seconds']
        row['gpu_seconds'] += gpu_seconds
        key = g, u, jid
        name = source['JobName']
        if key in ai_jobs or name in ('webui','lab-ai') or name.startswith('portal-ai'):
            row['ai_jobs'] += 1
            ok_jobs.discard(key)
            if key not in ai_jobs:
                unverified += 1
            continue
        row['billed_cpu_seconds'] += job['cpu_seconds']
        row['billed_gpu_seconds'] += gpu_seconds

    rows = []
    for key, row in sorted(members.items()):
        row['cpu_cny'] = row['billed_cpu_seconds'] * rates[key[0]] / 3600
        row['gpu_cny'] = row['billed_gpu_seconds'] * GPU_RATE / 3600
        rows.append(_finish(row))
    if settled['exceptions']:
        counts = Counter(item['explanation'] for item in settled['exceptions'])
        notes.append('Slurm 未计核时、卡时的记录。' + '，'.join(f'{k} {n} 条' for k,n in counts.items()))
    for event_id, (g, u, jid), amount in review:
        notes.append(f'REVIEW {g}/{u} 明细 #{event_id} 作业 {jid} TIMEOUT 0:0。'
                     f'网关用量已计入 AI 教学试算 {_money(Decimal(amount)/1_000_000)} 元，'
                     '不另计核时、卡时。保留原账，交付待人工复核，未确认实际收费。')
    if nonbillable:
        notes.append(f'AI 非成功请求 {nonbillable} 笔，均为零费用。')
    if unverified:
        notes.append(f'{unverified} 个作业仅按名称标记 AI，未关联用量明细，计算费用暂缓，需人工复核。')
    if ok_jobs:
        notes.append(f'{len(ok_jobs)} 项 AI 用量未关联当月有效分配，已按网关实际入账，请复核跨月或作业终态。')

    if user is None:
        notes.append('存储按项目 XFS 实占字节计，每个 UTC 日采用最后一次有效留样，当日费用随采样更新。未采样日不计费，硬限额仅供对照。')
        for g, samples in _daily(month, groups).items():
            storage = _empty(g, '项目存储', 'storage')
            storage['storage_days'] = len(samples)
            storage['storage_byte_days'] = sum(s[1] for s in samples)
            storage['storage_cny'] = storage['storage_byte_days'] * STORAGE_RATE / GIB
            if samples:
                last, used, limit = samples[-1]
                storage.update(storage_sample_utc=_stamp(last), storage_used_bytes=used,
                               storage_quota_bytes=limit)
                notes.append(f'{g} 已留样 {len(samples)} 天，最近一次为 {_stamp(last)}。')
            else:
                notes.append(f'{g} 本月暂无存储留样，费用暂缺。')
            rows.append(_finish(storage))
    subtotals = [_sum([r for r in rows if r['group']==g], g, user or '项目合计') for g in groups]
    totals = _sum(rows, group or (groups[0] if len(groups)==1 else '全部'), user or '合计')
    return dict(month=month, rows=rows, groups=subtotals, totals=totals, notes=notes,
        generated_utc=_stamp(time.time()), start_utc=_stamp(lo.timestamp()), end_utc=_stamp(hi.timestamp()),
        rates=dict(cpu_version=version, cpu_cny_per_hour={g: str(rates[g]) for g in groups},
                   gpu_cny_per_hour=str(GPU_RATE), storage_cny_per_gib_day=str(STORAGE_RATE),
                   ai='lab-ai 成功明细的实际微元金额'))


def csv_text(report):
    """仅导出已授权报告。行类型区分计费明细和小计，合计不再纳入求和。"""
    output = io.StringIO(newline='')
    writer = csv.writer(output, lineterminator='\r\n')
    fields = ('group','user','jobs','cpu_seconds','gpu_seconds','billed_cpu_seconds',
              'billed_gpu_seconds','ai_jobs','ai_requests','input_tokens','output_tokens','tokens',
              'storage_days','storage_sample_utc','storage_used_bytes','storage_quota_bytes',
              'storage_gib_days', *AMOUNTS,'review_requests','review_cny','total_cny')
    writer.writerow(['账期（UTC）','行类型','项目','用户','有效作业数','分配核秒','分配卡秒',
                     '计费核秒','计费卡秒','AI 作业数','成功请求数','输入 token','输出 token','总 token',
                     '留样天数','最近采集（UTC）','最近实占字节','硬限额字节','实占 GiB·日',
                     'CPU（元）','GPU（元）','存储（元）','AI（元）',
                     '待复核 AI 请求数','待复核 AI（元，已计入试算）','合计（元）'])
    def add(kind, row):
        writer.writerow([report['month'], kind, *(row.get(k, '') for k in fields)])
    for row in report['rows']:
        add('成员' if row['kind']=='member' else '项目存储', row)
    if any(r['kind']=='storage' for r in report['rows']):
        for row in report['groups']:
            add('项目小计', row)
    add('总计', report['totals'])
    return output.getvalue()

#!/usr/bin/python3 -I
"""Monitor, report and observe only the local Slurm training network."""
import sys, json, time, os, datetime as dt, pathlib, subprocess as sp, http.client
from concurrent.futures import ThreadPoolExecutor
home=pathlib.Path.home()/'hpc-labs'/'monitor'
def iso():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
def fetch(port,uri):
    conn=http.client.HTTPConnection('127.0.0.1',port,timeout=3)
    try:
        conn.request('GET',uri,headers={'Host':'127.0.0.1:18742'} if port==13000 else {})
        r=conn.getresponse()
        raw=r.read(2000000)
        if r.status!=200:raise ValueError('HTTP '+str(r.status))
        return json.loads(raw)
    finally:conn.close()
def report():
    paths={'snapshot':(19100,'/snapshot'),'events':(19100,'/events'),
           'alerts':(19090,'/api/v1/alerts'),'manager':(19093,'/api/v2/alerts'),
           'grafana':(13000,'/grafana/api/health'),'targets':(19090,'/api/v1/targets?state=active')}
    info=dict(errors={},checked_utc=iso())
    with ThreadPoolExecutor(max_workers=6) as pool:
        tasks={key:pool.submit(fetch,*args) for key,args in paths.items()}
        for key,future in tasks.items():
            try:
                v=future.result()
                if key=='alerts':v=v['data']['alerts']
                if key=='targets':v=[dict(job=t['labels'].get('job'),health=t['health'],error=t.get('lastError')) for t in v['data']['activeTargets']]
                info[key]=v
            except Exception as e:
                info['errors'][key]=str(e)[:140];info[key]=None
    info['services']={'exporter':info['snapshot'] is not None,'prometheus':info['alerts'] is not None,
                      'alertmanager':info['manager'] is not None,'grafana':(info.pop('grafana') or {}).get('database')=='ok'}
    return info
def scope(labels):
    return ' '.join(x for x in [labels.get('node'),labels.get('collector'),
                   'account='+labels['account'] if labels.get('account') else None,
                   'service='+labels['service'] if labels.get('service') else None,
                   'gpu='+labels['gpu'] if labels.get('gpu') else None,
                   'project='+labels['project'] if labels.get('project') else None] if x) or '-'
def storage_check(s):
    data=s.get('storage')
    if not data and 'storage' not in s and 'storage' not in (s.get('collectors') or {}):
        return None
    if not isinstance(data,dict) or not data:
        return ['存储采集缺失，请检查 lab-storage status']
    warnings=list(data.get('errors') or [])
    if time.time()-(data.get('timestamp') or 0)>25:
        warnings.append('存储快照超过 25 秒，请核查存储服务')
    if data.get('nfs_up')!=1:
        warnings.append('NFS 异常，请核查 /shared 挂载和 2049 端口')
    for project in ('brain','signal','brain-test','signal-test'):
        q=(data.get('quota') or {}).get(project) or {}
        if not q.get('limit') or q.get('used') is None:
            warnings.append(project+' 配额缺测')
        elif q['used']>=q['limit']*.85:
            warnings.append(project+' 配额已用 %.1f%%，请检查余量和文件归属'%(100*q['used']/q['limit']))
    for project in ('brain','signal'):
        g=(data.get('groups') or {}).get(project) or {}
        if g.get('registered') is None or g.get('ok') is None:
            warnings.append(project+' 编目核验缺测')
        elif g['registered']!=g['ok'] or any(g.get(k) for k in ('missing','changed','errors')):
            warnings.append(project+' 存在完整性异常，请核查 lab-as '+project+'01 lab-catalog verify')
        if g.get('last_result')!='ok':
            warnings.append(project+' 最近备份未成功，请核查 lab-backup status')
        if time.time()-(g.get('last_auto_epoch') or 0)>420:
            warnings.append(project+' 自动备份尚未成功或距今超过 420 秒')
    return warnings
def print_storage(s,warnings):
    if warnings is None:return
    d=s.get('storage') or {}
    print('NFS /shared', {1:'UP',0:'DOWN'}.get(d.get('nfs_up'),'UNKNOWN'), '采样时间戳',d.get('timestamp','-'))
    for p,q in (d.get('quota') or {}).items():
        if q.get('limit') and q.get('used') is not None:
            print('XFS project='+p,'已用/上限 %.2f/%.2f MiB'%(q['used']/1048576,q['limit']/1048576))
    for p,g in (d.get('groups') or {}).items():
        print('project='+p,'登记',g.get('registered','-'),'通过',g.get('ok','-'),'缺失',g.get('missing','-'),
              '变化',g.get('changed','-'),'错误',g.get('errors','-'),'备份',g.get('last_result','-'),
              '版本',g.get('versions','-'),'最近成功 UTC',g.get('latest_utc') or g.get('last_success_utc') or '-',
              '最近自动 UTC',g.get('last_auto_utc') or '-')
    for note in warnings:print('WARN storage',note)
def show_ai(s):
    if 'ai' not in s and 'ai' not in (s.get('collectors') or {}):
        return None
    d=s.get('ai') or {}
    warnings=[]
    if not d:
        note='采集缺失，请检查 AI 探针状态和采样时间'
        print('WARN AI',note)
        return [note]
    if abs(time.time()-d['timestamp'])>30:
        warnings.append('探针已超过 30 秒未更新')
    services=d['services']
    print('AI',d['model'],' '.join(k+('=UP' if v else '=DOWN') for k,v in services.items()))
    for name,ok in services.items():
        if not ok:warnings.append(name+' 不可用，请核查服务启动与监听状态')
    if d.get('drill'):warnings.append('当前正在进行 AI 告警演练')
    gpu=d.get('gpu')
    if gpu:
        def measured(key,unit):
            return str(gpu[key])+unit if gpu.get(key) is not None else '缺测'
        print('GPU',gpu['name'],'整卡显存 %s/%s MiB'%(gpu['used_mib'],gpu['total_mib']),
              '利用率',measured('util_pct','%'),'温度',measured('temp_c','℃'),'功率',measured('power_w','W'))
        if gpu['used_mib']>=gpu['total_mib']*.9:
            warnings.append('整卡显存占用达到 90%，核对各程序占用和作业并发')
    else:
        warnings.append('未收到 GPU 遥测，无法据此判断推理方式')
    loaded=d.get('loaded')
    if not services['ollama']:print('模型驻留状态未知')
    elif loaded:
        print('Ollama 驻留模型 %.1f MiB，其中模型显存 %.1f MiB'%(loaded['size']/1048576,loaded['size_vram']/1048576))
    else:print('模型当前未驻留')
    meter=d.get('meter')
    if not meter:
        warnings.append('计量数据缺失或过期，核对账本后再出账')
    else:
        if abs(time.time()-meter['timestamp'])>30:
            warnings.append('计量数据已超过 30 秒未更新')
        print('AI 账期',meter['month'],'推理槽位','忙' if meter['busy'] else '空闲')
        for account,g in meter['groups'].items():
            print('account='+account,'启用成员',g['enabled_users'],'调用成功',g['requests'],
                  '输入',g['input_tokens'],'输出',g['output_tokens'],
                  'token %d/%d'%(g['tokens'],g['quota']),'拒绝',g['denied'],'错误',g['errors'],
                  '教学金额 %.6f 元'%(g['amount_micros']/1000000))
            if g['quota']>0 and g['tokens']>=g['quota']*.85:
                warnings.append(account+' 当月已用至少 85% 的 AI 额度')
    for note in warnings:print('WARN AI',note)
    return warnings
def timeline(events):
    for e in events or []:
        print(e['received_utc'],e['status'].upper(),e['alertname'],scope(e),e['startsAt'],e['fingerprint'],e.get('summary',''))
def wait(target):
    end=time.monotonic()+65
    while time.monotonic()<end:
        try:
            ev=[e for e in fetch(19100,'/events') if e['alertname']=='HpcNodeUnavailable' and e['node']=='c02']
            active=[a for a in fetch(19093,'/api/v2/alerts') if a['labels'].get('alertname')=='HpcNodeUnavailable' and a['labels'].get('node')=='c02']
            match=ev and ev[-1]['status']==target
            if target=='firing':
                marker=json.loads(pathlib.Path('/var/lib/hpc-lab/monitor-drill.json').read_text())
                match=match and active and dt.datetime.fromisoformat(ev[-1]['received_utc']).timestamp()>=int(marker['began'])
            else:
                match=match and not active and any(x['status']=='firing' and x['startsAt']==ev[-1]['startsAt'] and x['fingerprint']==ev[-1]['fingerprint'] for x in ev)
            if match:
                timeline([ev[-1]]);print('PASS '+target);return 0
        except (OSError,ValueError,KeyError,http.client.HTTPException):pass
        time.sleep(1)
    print('未等到对应通知。用 lab-monitor alerts 和 lab-monitor history 检查通知链路。',file=sys.stderr)
    return 1
def ai_wait(account,target,since):
    name='HpcAiProbeDrill' if account=='drill' else 'HpcAiQuotaHigh'
    def matches(labels):
        return labels.get('alertname')==name and (account=='drill' or labels.get('account')==account)
    end=time.monotonic()+65
    while time.monotonic()<end:
        try:
            history=[e for e in fetch(19100,'/events')
                     if matches(e)
                     and dt.datetime.fromisoformat(e['received_utc']).timestamp()>=since]
            active=[a for a in fetch(19093,'/api/v2/alerts')
                    if matches(a['labels'])]
            if history and history[-1]['status']==target:
                last=history[-1]
                if target=='firing':
                    match=any(a.get('fingerprint')==last['fingerprint'] for a in active)
                else:
                    match=not active and any(e['status']=='firing' and e['fingerprint']==last['fingerprint']
                         and e['startsAt']==last['startsAt'] for e in history[:-1])
                if match:
                    timeline([last]);print('PASS ai-wait',account,target);return 0
        except (OSError,ValueError,KeyError,http.client.HTTPException):pass
        time.sleep(1)
    print('未等到对应的 AI 通知。复核演练状态、课题组、限额、lab-monitor alerts 和 lab-monitor history。',file=sys.stderr)
    return 1
def cli(args):
    if (len(args) in (3,4) and args[0]=='ai-wait' and args[1] in ('drill','brain','signal')
        and args[2] in ('firing','resolved')
        and (len(args)==3 or (args[3].isascii() and args[3].isdigit() and len(args[3])<=10))):
        return ai_wait(args[1],args[2],int(args[3]) if len(args)==4 else 0)
    if len(args)==2 and args[0]=='wait' and args[1] in ('firing','resolved'):return wait(args[1])
    if len(args)!=1 or args[0] not in ['status','inspect','alerts','history','drain','restore','json']:
        sys.exit('lab-monitor status | inspect | alerts | history | json | drain | restore | wait firing | wait resolved | ai-wait drill|brain|signal firing|resolved [UNIX_SECONDS]')
    op=args[0]
    if op in ('drain','restore'):
        return sp.call(['/usr/local/bin/lab-admin','monitor',op])
    r=report();s=r.get('snapshot') or {}
    if op=='json':print(json.dumps(r,ensure_ascii=False));return
    if op=='history':
        if r['events'] is None:sys.exit('无法读取本地收件箱。')
        timeline(r['events'])
        if not r['events']:print('暂无本地通知')
        return
    print(r['checked_utc'],'HPC-Lab · control')
    for k,e in r['errors'].items(): print('WARN',k,e)
    if op=='alerts':
        for name,key in [('Prometheus','alerts'),('Alertmanager','manager')]:
            print(name,'unreachable' if r[key] is None else len(r[key]))
            for a in r[key] or []:
                lab=a['labels'];print(lab['alertname'],scope(lab),a.get('state') or a.get('status',{}).get('state'),a['annotations'].get('summary',''))
        return int(r['alerts'] is None or r['manager'] is None)
    for k,ok in r['services'].items():print(k,'UP' if ok else 'DOWN')
    ok=all(r['services'].values()) and not r['errors']
    for x in r['targets'] or []:print('target',x['job'],x['health'],x['error'] or '')
    warnings=storage_check(s)
    print_storage(s,warnings)
    ai_warnings=show_ai(s)
    if op=='status':
        print('PASS monitor-services' if ok else 'WARN monitor-services');return int(not ok)
    if warnings is not None:
        r['storage_warnings']=warnings
        ok=ok and not warnings
    if ai_warnings is not None:
        r['ai_warnings']=ai_warnings
        ok=ok and not ai_warnings
    print('采集时间',s.get('collected_utc','unknown'),'UTC')
    print('采集器',s.get('collectors'),s.get('errors'))
    ok=ok and time.time()-s.get('timestamp',0)<15 and len(s.get('nodes',[]))==2 and all((s.get('collectors') or {}).values())
    ok=ok and bool(r['targets']) and all(t['health']=='up' for t in r['targets'])
    for n in s.get('nodes',[]):
        print(n['node'],n['state'],'CPU',str(n['allocated'])+'/'+str(n['total']),'reason',n['reason'])
        ok=ok and bool(n['available'])
    print('队列',s.get('counts'),'今日已结束',s.get('today'),'UTC')
    print('共享 WSL',s.get('host'))
    print('规则告警',[(a['labels']['alertname'],scope(a['labels']),a['state']) for a in r['alerts'] or []])
    ok=ok and not r['alerts'] and not r['manager']
    for cmd in [['scontrol','ping'],['lab-admin','status']]:
        try:
            out=sp.check_output(cmd,timeout=15,text=True)
            ok=ok and ('is UP' in out) and ('PASS accounting-services' in out if cmd[0]=='lab-admin' else True)
            r[cmd[0]]=out.splitlines()
            print(cmd[0],out.splitlines()[-1])
        except (OSError,sp.SubprocessError):ok=False;print('WARN',cmd)
    r['inspection']='PASS' if ok else 'WARN'
    home.mkdir(exist_ok=True,parents=True)
    dest=home/dt.datetime.now(dt.timezone.utc).strftime('inspection-%Y%m%dT%H%M%S.%fZ.json')
    dest.write_text(json.dumps(r,indent=2,ensure_ascii=False)+'\n')
    print(dest);print(r['inspection'],'inspection');return int(not ok)
if __name__=='__main__':
    if os.geteuid()==0 or os.environ.get('USER')!='trainee':sys.exit('请用实训入口以 trainee 执行。')
    sys.exit(cli(sys.argv[1:]))

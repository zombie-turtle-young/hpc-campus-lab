#!/usr/bin/python3 -I
import json,os,sys,socket
try:
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(195)
        s.connect('/run/hpc-lab/teaching.sock')
        line=json.dumps([os.path.basename(sys.argv[0])]+sys.argv[1:]).encode()+b'\n'
        if len(line)>65535:raise ValueError('命令过长')
        s.sendall(line)
        rc,out,err=json.loads(s.makefile('rb').readline())
        sys.stdout.write(out);sys.stderr.write(err)
        sys.exit(rc if rc>=0 else 128-rc)
except (ValueError,OSError) as e:
    print('该命令仅供实验管理员 trainee 在实训入口使用。请检查服务状态。',e,file=sys.stderr)
    sys.exit(1)

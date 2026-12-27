#!/usr/bin/python3 -I
"""Raw local byte bridges. Ollama is confined to its own network namespace.
Open WebUI is forwarded to localhost only after account setup is complete."""
import socket, socketserver, threading, sys, os, pwd, signal, subprocess as sp, time
from pathlib import Path
U='/run/hpc-ai-private/ollama.sock'
class Pipe(socketserver.BaseRequestHandler):
    def handle(self):
        def pump(src,dst):
            try:
                while buf:=src.recv(65536):dst.sendall(buf)
            except OSError:pass
            try:dst.shutdown(socket.SHUT_WR)
            except OSError:pass
        try:
            with socket.create_connection(('127.0.0.1',self.server.upstream),timeout=5) as target:
                target.settimeout(300)
                self.request.settimeout(300)
                t=threading.Thread(target=pump,args=(self.request,target),daemon=True)
                t.start();pump(target,self.request);t.join(2)
        except OSError:pass
class Forward(socketserver.ThreadingTCPServer):
    allow_reuse_address=True
    daemon_threads=True
    request_queue_size=96
    upstream=18745
class Unix(socketserver.ThreadingUnixStreamServer):
    daemon_threads=True
    upstream=11434
def drop(name):
    p=pwd.getpwnam(name)
    os.setgroups([])
    os.setgid(p.pw_gid)
    os.setuid(p.pw_uid)
def proxy():
    assert os.uname().nodename=='control' and not os.path.samefile('/proc/1/ns/net','/proc/self/ns/net')
    with open('/proc/self/ns/net','rb',buffering=0) as old, open('/proc/1/ns/net','rb',buffering=0) as host:
        os.setns(host.fileno(),os.CLONE_NEWNET)
        bridge=Forward(('127.0.0.1',18744),Pipe)
        os.setns(old.fileno(),os.CLONE_NEWNET)
    drop('nobody')
    print('UI_FORWARD_READY',flush=True)
    with bridge:bridge.serve_forever()
def engine():
    assert os.uname().nodename=='control' and not os.path.samefile('/proc/1/ns/net','/proc/self/ns/net')
    sp.run(['ip','link','set','lo','up'],check=True)
    drop('hpcllm')
    os.chdir(os.environ['HOME'])
    os.umask(0o077)
    Path(U).unlink(missing_ok=True)
    with Unix(U,Pipe) as bridge:
        os.chmod(U,0o660)
        server=sp.Popen(['/opt/hpc-ai/dist/bin/ollama','serve'])
        def stop(*_):raise SystemExit()
        signal.signal(signal.SIGTERM,stop)
        try:
            bridge.timeout=1
            while server.poll() is None:bridge.handle_request()
        finally:
            if server.poll() is None:
                server.terminate()
                try:server.wait(6)
                except sp.TimeoutExpired:server.kill()
if sys.argv[1:] == ['proxy']:proxy()
elif sys.argv[1:] == ['engine']:engine()

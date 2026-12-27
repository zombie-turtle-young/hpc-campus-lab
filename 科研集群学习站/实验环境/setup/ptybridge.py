"""One shell as trainee. Use stdin for framed input and stdout for the raw PTY."""
import os, sys, fcntl, termios, struct, pty, selectors, signal, json, base64
if os.getuid()==0 or os.environ.get("USER")!="trainee":
    sys.exit("Expected a non-root trainee shell")
pid,master=pty.fork()
if not pid:
    os.execv("/bin/bash",["bash","--noprofile","--norc","-i"])
def resize(cols,rows):
    cols=min(300,max(35,int(cols)))
    rows=min(110,max(8,int(rows)))
    fcntl.ioctl(master,termios.TIOCSWINSZ,struct.pack("HHHH",rows,cols,0,0))
resize(90,22)
sel=selectors.DefaultSelector()
sel.register(0,selectors.EVENT_READ)
sel.register(master,selectors.EVENT_READ)
buf=b""
try:
    while True:
        for ev,_ in sel.select():
            chunk=os.read(ev.fd,16384)
            if not chunk:sys.exit()
            if ev.fd==master:
                sys.stdout.buffer.write(chunk)
                sys.stdout.buffer.flush()
            else:
                buf+=chunk
                while b'\n' in buf:
                    raw,buf=buf.split(b'\n',1)
                    data=json.loads(raw)
                    if "resize" in data:
                        resize(*data["resize"])
                    elif "input" in data:
                        blob=base64.b64decode(data["input"],validate=True)
                        while blob:
                            sent=os.write(master,blob)
                            blob=blob[sent:]
except (OSError,EOFError,BrokenPipeError,ValueError):
    pass
finally:
    os.close(master)
    try: os.kill(pid,signal.SIGHUP)
    except ProcessLookupError: pass

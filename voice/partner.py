"""Only the lightweight mailbox watcher runs outside a bot pairing."""
import json,os,signal,socket,subprocess,time
from pathlib import Path
BOX=Path(__file__).resolve().parent.parent/'compat/pfx/drive_c/users/steamuser/AppData/Local/Core-Launcher/DuoVoice/state.txt'
def session(path=BOX):
 try:
  stat=path.stat()
  t=time.time()
  if not 0<=t-stat.st_mtime<1.2:return None
  fields=path.read_text('ascii').split()
  if not 0<=t-int(fields[0])<3:return None
  version,key,*data=fields[9].split(':')
  if version=='v2' and len(data)==9 and int(key)>0 and int(fields[4])>0:
   list(map(int,data))
   return key
 except (OSError,ValueError,IndexError):pass

def idle():
 try:
  with socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM) as sock:
   sock.setblocking(False)
   sock.sendto(json.dumps(['status','Mic off · Waiting for bot teammate']).encode(),os.environ['XDG_RUNTIME_DIR']+'/fn-duo-log.sock')
 except (KeyError,OSError):pass

def main():
 while True:
  key=session()
  if not key:
   idle()
   time.sleep(.25)
   continue
  proc=subprocess.Popen(['python3','-u','duo.py'],start_new_session=True,env=dict(os.environ,DUO_SESSION=key))
  try:
   while proc.poll() is None and session()==key:time.sleep(.1)
  finally:
   try:os.killpg(proc.pid,signal.SIGTERM)
   except ProcessLookupError:pass
   idle()
   time.sleep(.2)
   try:os.killpg(proc.pid,signal.SIGKILL)
   except ProcessLookupError:pass
   proc.wait()
if __name__=='__main__':main()

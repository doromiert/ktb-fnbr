import graphics
from parallel import download,saved,clear,pieces
import os,json,threading,subprocess,hashlib,shutil,time,secrets,re
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
os.chdir(Path(__file__).resolve().parent)
root=Path.cwd()
items={x['id']:x for x in json.load(open('catalog.json'))}
jobs={}
lock=threading.Lock()
port=18741
origin=f'http://127.0.0.1:{port}'
token=secrets.token_hex(24)
def paths(k):
 return root/'builds'/('CL-'+k),root/'cache'/(k+'.7z'),root/'cache'/(k+'.work')
def valid(d):
 return (d/'Engine').is_dir() and (d/'FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe').is_file()
def size(p):
 try:return p.stat().st_size
 except FileNotFoundError:return 0
def run(k,action,j):
 d,a,w=paths(k); r=items[k]
 def check():
  if j['stop']: raise InterruptedError()
 def process(cmd):
  with subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE) as p:
   # 7-Zip rewrites one line. Never block cancellation waiting for a newline.
   os.set_blocking(p.stdout.fileno(),False)
   tail=b''
   while p.poll() is None:
    chunk=tail+(p.stdout.read(65536) or b'')
    for match in re.finditer(rb'(?:^|[\s\x08])(\d{1,3})%',chunk):
     j['percent']=min(100,int(match[1]))
    tail=chunk[-4:].rsplit(b'%',1)[-1]
    if j['stop'] or shutil.disk_usage(root).free<2**31:
     p.kill();p.wait();check();raise Exception('Low disk space')
    time.sleep(.15)
   check()
   if p.returncode:raise Exception(f"{j['phase']} failed ({p.returncode}). Retry or clear partial files.")
 try:
  if action=='delete':
   j.update(phase='Deleting')
   if d.exists():
    if not (d/'.chapter1-managed').is_file():raise Exception('Unmanaged directory')
    shutil.rmtree(d)
   clear(a);a.unlink(missing_ok=True)
   return
  if d.exists():raise Exception('Folder already exists')
  # A few later builds expand to over three times the size of the archive.
  expanded=r.get('expanded',2*r['size'])
  if shutil.disk_usage(root).free<r['size']+expanded+256*1024**2-size(a):raise Exception('Free up space for download and extraction.')
  a.parent.mkdir(exist_ok=True)
  if size(a)<r['size'] or pieces(a).exists():
   j.update(phase='Downloading')
   download(a,r,j)
  j.update(phase='Verifying')
  h=hashlib.sha1()
  with a.open('rb') as f:
   while block:=f.read(2**20):
    check();h.update(block);j['done']+=len(block)
  if size(a)!=r['size'] or h.hexdigest()!=r['sha1']:
   a.unlink();raise Exception('Checksum mismatch. Removed bad archive.')
  j.update(phase='Extracting')
  if w.exists():shutil.rmtree(w)
  w.mkdir()
  mounts=[]
  for directory in ('/nix','/usr','/lib','/lib64','/bin'):
   if Path(directory).is_dir():mounts.extend(['--ro-bind',directory,directory])
  fmt='zip' if r.get('url','').lower().endswith('.zip') else '7z'
  process(['bwrap','--die-with-parent','--unshare-all',*mounts,'--dev','/dev','--proc','/proc','--ro-bind',str(a),'/input.7z','--bind',str(w),'/out','--chdir','/out',str(Path(shutil.which('7zz') or '/usr/bin/7zz').resolve()),'x','-t'+fmt,'-y','-mmt=4','-bsp1','-bso0','/input.7z'])
  found=[]
  for base,dirs,files in os.walk(w):
   check()
   if any((Path(base)/n).is_symlink() for n in dirs+files):raise Exception('Unexpected symbolic link')
   if 'FortniteGame' in dirs and valid(Path(base)):found.append(Path(base))
  if len(found)!=1:raise Exception('Unexpected game folder layout')
  check();(found[0]/'.chapter1-managed').write_text(k);found[0].rename(d);a.unlink()
 except InterruptedError:pass
 except Exception as e:j['error']=str(e)
 finally:
  if w.exists():shutil.rmtree(w,ignore_errors=True)
  j['phase']=''
class Handler(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def reply(self,obj,code=200):
  html=isinstance(obj,bytes);data=obj if html else json.dumps(obj).encode()
  self.send_response(code);self.send_header('Content-Type','text/html; charset=utf-8' if html else 'application/json');self.send_header('Cache-Control','no-store');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def do_GET(self):
  if self.headers.get('Host')!=origin[7:]:return self.send_error(403)
  if self.path=='/':return self.reply(Path('index.html').read_bytes().replace(b'__GRAPHICS_PANEL__',Path('graphics.html').read_bytes()).replace(b'__GRAPHICS__',json.dumps(graphics.read()).encode()).replace(b'__TOKEN__',token.encode()).replace(b'__CATALOG__',json.dumps(list(items.values())).encode()))
  if self.path!='/state':return self.send_error(404)
  state={}
  for k in items:
   d,a,w=paths(k)
   state[k]=dict(jobs.get(k,{}),installed=valid(d),partial=saved(a))
  self.reply(dict(free=shutil.disk_usage(root).free,state=state))
 def do_POST(self):
  if self.headers.get('Origin')!=origin or self.headers.get('X-Token')!=token:return self.send_error(403)
  if self.path=='/graphics':
   try:
    length=int(self.headers.get('Content-Length',0))
    if not 0<length<=512:return self.send_error(400)
    graphics.save(json.loads(self.rfile.read(length)))
   except (ValueError,TypeError):return self.send_error(400)
   except OSError:return self.send_error(500)
   return self.reply({})
  _,action,k=self.path.split('/') if self.path.count('/')==2 else ('','','')
  if k not in items or action not in ['download','delete','cancel']:return self.send_error(400)
  with lock:
   if action=='cancel':
    if k in jobs:jobs[k]['stop']=True
   elif any(j['phase'] for j in jobs.values()):return self.reply({'error':'Finish the current task first.'},409)
   else:
    j=jobs[k]=dict(phase='Starting',done=0,stop=False)
    threading.Thread(target=run,args=(k,action,j),daemon=True).start()
  self.reply({})
if __name__=='__main__':
 (root/'builds').mkdir(exist_ok=True)
 ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()

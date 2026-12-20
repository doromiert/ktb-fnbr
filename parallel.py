import concurrent.futures,json,os,shutil,subprocess,time
from pathlib import Path
def pieces(a):return a.with_suffix('.parts')
def saved(a):
 try:
  p=pieces(a)
  if (p/'plan').exists():
   plan=json.loads((p/'plan').read_text())
   return plan[0]+sum(f.stat().st_size for f in p.glob('*.part'))
  return a.stat().st_size
 except FileNotFoundError:return 0
def clear(a):
 if pieces(a).exists():shutil.rmtree(pieces(a))
def download(a,r,j):
 p=pieces(a);p.mkdir(exist_ok=True);meta=p/'plan'
 if not meta.exists():
  start=a.stat().st_size if a.exists() else 0
  n=min(8,max(1,(r['size']-start)//(16*1024**2)))
  tmp=p/'new';tmp.write_text(json.dumps([start+(r['size']-start)*i//n for i in range(n+1)]));tmp.replace(meta)
 plan=json.loads(meta.read_text())
 if plan[-1]!=r['size'] or (a.stat().st_size if a.exists() else 0)<plan[0]:raise ValueError('Partial data changed. Clear the transfer and retry.')
 abort=False
 def part(i):
  f=p/f'{i}.part';end=plan[i+1]
  for attempt in range(5):
   if abort or j['stop']:return
   offset=plan[i]+(f.stat().st_size if f.exists() else 0)
   if offset==end:return
   if offset>end:raise ValueError('Invalid segment length')
   with f.open('ab') as out,subprocess.Popen(['curl','-q','--proto','=https','-fsSL','--connect-timeout','15','--speed-limit','4096','--speed-time','30','--max-filesize',str(end-offset),'-r',f'{offset}-{end-1}',r['url']],stdout=out) as proc:
    while proc.poll() is None:
     if j['stop'] or abort:
      proc.terminate();proc.wait();return
     time.sleep(.15)
   if f.stat().st_size==end-plan[i]:return
   time.sleep(attempt+1)
  raise IOError('Segment failed. Resume to retry.')
 j['connections']=len(plan)-1
 with concurrent.futures.ThreadPoolExecutor(8) as pool:
  try:
   for task in concurrent.futures.as_completed([pool.submit(part,i) for i in range(len(plan)-1)]):task.result()
  finally:abort=True
 if j['stop']:raise InterruptedError
 j.update(phase='Joining',connections=0)
 with a.open('r+b' if a.exists() else 'wb') as out:
  out.seek(plan[0]);out.truncate()
  for i in range(len(plan)-1):
   with (p/f'{i}.part').open('rb') as f:
    while block:=f.read(2**20):
     if j['stop']:raise InterruptedError
     out.write(block)
  out.flush();os.fsync(out.fileno())
 if a.stat().st_size!=r['size']:raise IOError('Incomplete transfer')
 clear(a)

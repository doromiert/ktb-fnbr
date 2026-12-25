import concurrent.futures,json,os,re,shutil,subprocess,tempfile,threading,time
from pathlib import Path
from urllib.parse import urlsplit
def pieces(a):return a.with_suffix('.parts')
def saved(a):
 try:
  p=pieces(a)
  if (p/'plan').exists():
   plan=json.loads((p/'plan').read_text())
   start=plan[0][0] if isinstance(plan[0],list) else plan[0]
   return start+sum(f.stat().st_size for f in p.glob('*.part'))
  return a.stat().st_size
 except FileNotFoundError:return 0
def clear(a):
 if pieces(a).exists():shutil.rmtree(pieces(a))

def plan_parts(a,size,connections):
 # Keep each segment's file number stable when splitting unfinished ranges.
 # Prior versions stored just the boundaries, with implicit file numbers.
 p=pieces(a);p.mkdir(exist_ok=True);meta=p/'plan'
 start=a.stat().st_size if a.exists() else 0
 if meta.exists():
  plan=json.loads(meta.read_text())
  if not isinstance(plan[0],list):
   plan=[[left,right,i] for i,(left,right) in enumerate(zip(plan,plan[1:]))]
 else:
  plan=[[start,size,0]]
 if not plan or plan[0][0]>start or plan[-1][1]!=size or sorted(x[2] for x in plan)!=list(range(len(plan))):
  raise ValueError('Partial data changed. Clear the transfer and retry.')
 pending=[]
 previous=plan[0][0]
 for left,right,i in plan:
  f=p/f'{i}.part'
  offset=left+(f.stat().st_size if f.exists() else 0)
  if left!=previous or not left<=offset<=right:raise ValueError('Invalid segment length')
  previous=right
  pending.append((left,offset,right,i))
 remaining=sum(right-offset for _,offset,right,_ in pending)
 workers=min(connections,max(1,(remaining+2**20-1)//2**20))
 span=max(1,(remaining+workers-1)//workers)
 result=[];index=len(plan)
 for left,offset,right,i in pending:
  end=min(offset+span,right)
  result.append([left,end,i])
  while end<right:
   result.append([end,min(end+span,right),index])
   end+=span;index+=1
 tmp=p/'new';tmp.write_text(json.dumps(result));tmp.replace(meta)
 return result,workers

def download(a,r,j):
 connections=j.get('requested_connections',8)
 if type(connections) is not int or connections<1:raise ValueError('Invalid connection count')
 p=pieces(a)
 plan,workers=plan_parts(a,r['size'],connections)
 abort=threading.Event()
 progress=threading.Lock()
 routes=list(r.get('routes') or [r['url']])
 j['source']=urlsplit(routes[0]).hostname
 j['connections']=0
 def part(segment):
  with progress:j['connections']+=1
  try:fetch_part(segment)
  except Exception:
   abort.set()
   raise
  finally:
   with progress:j['connections']-=1
 def fetch_part(segment):
  left,end,i=segment
  f=p/f'{i}.part'
  tried=set()
  for attempt in range(5):
   if abort.is_set() or j['stop']:return
   offset=left+(f.stat().st_size if f.exists() else 0)
   if offset==end:return
   if offset>end:raise ValueError('Invalid segment length')
   with progress:
    url=next(u for u in routes if u not in tried)
    tried.add(url)
   flags='-fsSL' if url==r['url'] else '-fsS'
   backup=r.get('backup',{})
   wrapped=backup.get('url')==url and backup.get('offset')
   base=backup['offset'] if wrapped else 0
   total=backup['size'] if wrapped else r['size']
   span=f'{offset+base}-{end+base-1}'
   with tempfile.NamedTemporaryFile(dir=p,prefix='headers-') as headers,f.open('ab') as out:
    cmd=['curl','-q','--proto','=https',flags,'--connect-timeout','15','--speed-limit','4096',
         '--speed-time','30','--max-filesize',str(end-offset),'--dump-header',headers.name,'-r',span,url]
    with subprocess.Popen(cmd,stdout=out) as proc:
     while proc.poll() is None:
      if j['stop'] or abort.is_set():
       proc.terminate();proc.wait();break
      time.sleep(.15)
    # Keep interrupted bytes only when the server really served this range.
    # A bad redirect or ignored offset must not contaminate the next mirror.
    response=headers.read(128*1024).decode('latin1').replace('\r','').rstrip().split('\n\n')[-1]
    valid=re.match(r'^HTTP/\S+\s+206\b',response) and re.search(
     rf'^content-range:\s*bytes {span}/{total}\s*$',response,re.I|re.M)
    if not valid or out.tell()>end-left:out.truncate(offset-left)
   if j['stop'] or abort.is_set():return
   if f.stat().st_size==end-left:return
   with progress:
    if routes[0]==url:
     routes.append(routes.pop(0))
     j['source']=urlsplit(routes[0]).hostname
   if len(tried)<len(routes):continue
   tried.clear()
   if attempt<4 and abort.wait(attempt+1):return
  raise IOError('Segment failed. Resume to retry.')
 with concurrent.futures.ThreadPoolExecutor(workers) as pool:
  try:
   tasks=[]
   for segment in plan:
    if j['stop']:raise InterruptedError
    if abort.is_set():break
    tasks.append(pool.submit(part,segment))
    if len(tasks)>8 and len(tasks)<=workers:time.sleep(.015)
   for task in concurrent.futures.as_completed(tasks):task.result()
  finally:abort.set()
 if j['stop']:raise InterruptedError
 j.update(phase='Joining',connections=0)
 with a.open('r+b' if a.exists() else 'wb') as out:
  out.seek(plan[0][0]);out.truncate()
  for left,right,i in plan:
   if left==right:continue
   with (p/f'{i}.part').open('rb') as f:
    while block:=f.read(2**20):
     if j['stop']:raise InterruptedError
     out.write(block)
  out.flush();os.fsync(out.fileno())
 if a.stat().st_size!=r['size']:raise IOError('Incomplete transfer')
 clear(a)

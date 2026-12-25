import shutil,threading
from http.client import HTTPConnection
from contextlib import closing
from unittest.mock import patch
import manager as m,tempfile,hashlib,subprocess
from pathlib import Path
with tempfile.TemporaryDirectory(dir='/tmp') as tmp:
 m.root=Path(tmp);(m.root/'cache').mkdir();(m.root/'builds').mkdir()
 k='3724489';d,a,w=m.paths(k);fixture=m.root/'test';fixture.mkdir()
 (fixture/'Engine').mkdir()
 exe=fixture/'FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe'
 exe.parent.mkdir(parents=True);exe.write_bytes(b'fixture')
 subprocess.run([str(Path(shutil.which('7zz') or '/usr/bin/7zz').resolve()),'a',str(a),'Engine','FortniteGame'],cwd=fixture,check=True,stdout=subprocess.DEVNULL)
 m.items[k].update(size=a.stat().st_size,sha1=hashlib.sha1(a.read_bytes()).hexdigest())
 j=dict(stop=False,done=0)
 with patch.object(m,'scan_tree') as scan:
  m.run(k,'download',j);print(j);assert m.valid(d) and not a.exists()
  scan.assert_called_once()
 m.run(k,'delete',j);assert not d.exists()
 d.mkdir();m.run(k,'delete',j);assert d.exists() and 'Unmanaged' in j['error']
 # A web download must have a usable scanner before testing any mirror.
 for auto in (False,True):
  def offline(script,args,j):
   assert script=='malware.cjs' and args==['--check']
   j['error']='No scanner'
  with patch.object(m,'run_helper',side_effect=offline),patch.object(m,'download',side_effect=AssertionError('unexpected network request')):
   job=dict(stop=False,done=0,test_sources=auto)
   m.run('4019403','download',job)
   assert job['error']=='No scanner'

 # Exercise the actual browser endpoint with a private catalog and fake job.
 with m.ThreadingHTTPServer(('127.0.0.1',0),m.Handler) as server:
  m.origin='http://127.0.0.1:'+str(server.server_port)
  thread=threading.Thread(target=server.serve_forever,daemon=True)
  thread.start()
  sent=threading.Event()
  def submit(k,action,job):
   assert action=='download'
   job['phase']=''
   sent.set()
  def request(host,cl='4019403'):
   with closing(HTTPConnection('127.0.0.1',server.server_port,timeout=3)) as client:
    client.request('POST','/download/'+cl,headers={'Origin':m.origin,'X-Token':m.token,'X-Download-Source':host})
    with client.getresponse() as response:
     response.read()
     return response.status
  try:
   with patch.object(m,'run',side_effect=submit):
    assert request('example.invalid')==400 and not m.jobs
    assert request('builds.rebootfn.org','61568780')==400 and not m.jobs
    for cl,host in [('4019403','builds.rebootfn.org'),('61568780','fastly-download.epicgames.com'),('3700114','auto')]:
     sent.clear()
     assert request(host,cl)==200 and sent.wait(3)
     assert m.jobs[cl]['choice']==host and m.jobs[cl]['test_sources']==(host=='auto')
  finally:
   server.shutdown()
   thread.join()
 print('PASS')

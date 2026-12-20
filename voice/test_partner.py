import os,time,tempfile
from pathlib import Path
import partner
with tempfile.TemporaryDirectory() as d:
 p=Path(d)/'state.txt'
 assert not partner.session(p)
 t=int(time.time())
 for bad in ['','garbage',f'{t} auto auto 0 100 0 1 4 0',f'{t} auto auto 0 0 0 1 4 0 v2:42:1:2:3:4:5:6:7:0:0']:
  p.write_text(bad)
  assert not partner.session(p)
 p.write_text(f'{t} auto auto 0 100 0 1 4 0 v2:42:1:2:3:4:5:6:7:0:0')
 assert partner.session(p)=='42'
 os.utime(p,(t-2,t-2))
 assert not partner.session(p)
print('Partner lease tests passed')

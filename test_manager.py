import shutil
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
 m.run(k,'download',j);print(j);assert m.valid(d) and not a.exists()
 m.run(k,'delete',j);assert not d.exists()
 d.mkdir();m.run(k,'delete',j);assert d.exists() and 'Unmanaged' in j['error']
 print('PASS')

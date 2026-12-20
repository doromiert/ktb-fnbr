import soundcheck as sc
import numpy as np,sys,wave,time
from pathlib import Path
def convert(a,rate):
 return np.interp(np.arange(0,len(a),rate/16000),np.arange(len(a)),a).astype('<i2').tobytes()
def samples():
 for p in sorted(Path(sys.argv[1]).glob('*.wav')):
  with wave.open(str(p)) as w:
   yield p.stem,convert(np.frombuffer(w.readframes(w.getnframes()),'<i2'),w.getframerate())
 for p in sorted(Path('replies').glob('*.raw')):
  yield p.stem,convert(np.fromfile(p,'<i2'),22050)
if __name__=='__main__':
 for name,pcm in samples():
  t=time.monotonic()
  hits=sc.events(pcm)
  print(name,round((time.monotonic()-t)*1000),[(a.name,round(a.prob,3)) for a in hits[:3]],flush=True)

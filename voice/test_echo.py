import numpy as np,time
from echo_filter import clean
rng=np.random.default_rng(42)
def pcm(x):return np.rint(x).clip(-32768,32767).astype('<i2').tobytes()
for n in [16000,128000]:
 x=rng.normal(0,3500,n)
 voice=rng.normal(0,1150,n)
 assert clean(pcm(voice),pcm(x))==pcm(voice)
 assert clean(pcm(voice),b'')==pcm(voice)
 assert clean(pcm(voice),bytes(2*n))==pcm(voice)
 for lag in [-300,1930,6100]:
  echo=sum(np.roll(x,lag+t)*a for t,a in [(0,.68),(34,.23),(120,-.15)])
  if lag>=0:echo[:lag+120]=0
  else:echo[lag:]=0
  start=time.monotonic()
  result=np.frombuffer(clean(pcm(voice+echo),pcm(x)),dtype='<i2')
  db=20*np.log10(np.sqrt(np.sum(echo**2))/np.sqrt(np.sum((result-voice)**2)))
  print(n,lag,round(db,1),'dB',round((time.monotonic()-start)*1000),'ms')
  assert db>12

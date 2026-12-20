from gate import Gate,FRAME
import numpy as np
rng=np.random.default_rng(42)
def pcm(x):return np.rint(x).astype('<i2').tobytes()
def drive(g,m,r):
 outputs=[]
 for i in range(0,len(m),1600):
  a=g.feed(pcm(m[i:i+1600]),pcm(r[i:i+1600]))
  if a:outputs.append((i//1600,a))
 return outputs
x=rng.normal(0,1800,1600*50)
y=rng.normal(0,45,len(x))
z=x*0
assert not drive(Gate(),y,z)
echo=np.roll(x,2400)*.5
echo[:2400]=0
assert not drive(Gate(),echo+y,x)
v=z.copy()
v[16000:28800]=rng.normal(0,900,12800)
v[48000:55360]=rng.normal(0,800,7360)
res=drive(Gate(),v+echo+y,x)
print([(k,len(a)//32) for k,a in res])
assert len(res)==2 and res[0][0]==23
assert not drive(Gate(3500),v,z)
click=z.copy()
click[50:100]=18000
assert not drive(Gate(),click,z)
assert len(drive(Gate(),np.tile(x,2),np.tile(z,2)))==1
print('Gate OK')

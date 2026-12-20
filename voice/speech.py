import numpy as np
from functools import lru_cache
import sherpa_onnx as sh
import re
@lru_cache(maxsize=1)
def engine():
 d='kokoro-int8-multi-lang-v1_0/'
 voice=sh.OfflineTtsKokoroModelConfig(model=d+'model.int8.onnx',voices=d+'voices.bin',tokens=d+'tokens.txt',data_dir=d+'espeak-ng-data',lexicon=d+'lexicon-us-en.txt',lang='en-us')
 return sh.OfflineTts(sh.OfflineTtsConfig(model=sh.OfflineTtsModelConfig(kokoro=voice,num_threads=3,provider='cpu')))
@lru_cache(maxsize=32)
def synth(text,sid=16):
 text=re.sub(r'\bHP\b','health',text,flags=re.I)
 result=engine().generate(text,sid=sid,speed=1.09)
 assert result.sample_rate==24000
 pcm=np.asarray(result.samples)
 assert pcm.size>0
 return np.rint(master(pcm)*32767).astype('<i2').tobytes()

def master(pcm):
 # Normalize speech over active 20 ms frames, ignoring pauses and padding.
 frames=pcm[:len(pcm)//480*480].reshape(-1,480)
 power=np.mean(frames**2,axis=1)
 active=power[power>power.max(initial=0)*.005]
 if not active.size:return np.clip(pcm,-.92,.92)
 gain=min(4.,.20/np.sqrt(active.mean()))
 x=pcm*gain
 # Soft limit peaks, leaving normal syllables untouched.
 return np.where(np.abs(x)<=.65,x,np.sign(x)*(.65+.27*np.tanh((np.abs(x)-.65)/.27)))

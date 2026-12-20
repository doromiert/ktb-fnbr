import numpy as np
from speech import synth
import soundcheck
for text in ['Go!', 'No.', 'Wait.', 'Stop!', 'Follow me.', 'Where should we land?']:
 a=np.frombuffer(synth(text),'<i2')
 pcm=np.pad(np.interp(np.arange(0,len(a),1.5),np.arange(len(a)),a).astype('<i2'),(6400,3200)).tobytes()
 print(text,soundcheck.is_speech(pcm),flush=True)
 assert soundcheck.is_speech(pcm)

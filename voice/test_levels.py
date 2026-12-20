import numpy as np
import speech
def level(x):
 frames=x[:len(x)//480*480].reshape(-1,480)
 power=np.mean(frames**2,axis=1)
 return 10*np.log10(power[power>np.max(power)*.005].mean())
for line in ["Heading outside.", "On my way.", "Yeah, we're in.", "I've got two guns and no shields."]:
 raw=np.array(speech.engine().generate(line,sid=16,speed=1.09).samples)
 old=raw*22500/32768
 new=speech.master(raw) if hasattr(speech,'master') else old
 print(line, 'old, new, gain, peak dB', *(round(t,1) for t in (level(old),level(new),level(new)-level(old),20*np.log10(np.max(np.abs(new))))),flush=True)
 assert np.max(np.abs(new))<1

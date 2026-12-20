from measure_sound import samples
import soundcheck,duo
import numpy as np
seen=passed=0
for name,pcm in samples():
 keep=soundcheck.is_speech(pcm)
 if name[0].isdigit():
  seen+=1
  if keep: print('passed to Whisper',name,repr(duo.transcribe(pcm)))
 else:
  assert keep,name
  passed+=1
print(seen,'environmental recordings;',passed,'synthetic speech retained')
for line in ['[laughter]','(laughing)','Ha ha ha!','Hahaha','Coughing.','[applause]','*chuckles*']:
 assert not duo.spoken_words(line),line
for line in ['Go!','No.','Hi','Hold on','[laughs] follow me','Ha ha, go outside!','Wait.']:
 assert duo.spoken_words(line),line

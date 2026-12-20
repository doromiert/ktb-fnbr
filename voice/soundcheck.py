"""Local speech versus non-speech screening before transcription."""
from functools import lru_cache
import numpy as np
import sherpa_onnx as sh

@lru_cache(maxsize=1)
def tagger():
 d='sherpa-onnx-ced-tiny-audio-tagging-2024-04-19/'
 model=sh.AudioTaggingModelConfig(ced=d+'model.onnx',num_threads=2)
 return sh.AudioTagging(sh.AudioTaggingConfig(model=model,labels=d+'class_labels_indices.csv',top_k=12))
def events(pcm):
 audio=np.frombuffer(pcm,dtype='<i2').astype('float32')/32768
 if len(audio)<16000:audio=np.pad(audio,(0,16000-len(audio)))
 engine=tagger()
 stream=engine.create_stream()
 stream.accept_waveform(16000,audio)
 return engine.compute(stream)

SPEECH={'Speech','Male speech, man speaking','Female speech, woman speaking','Conversation','Child speech, kid speaking','Speech synthesizer','Whispering','Narration, monologue'}
NOISE={'Burping, eructation','Chatter','Laughter','Baby laughter','Giggle','Snicker','Belly laugh','Chuckle, chortle','Cough','Throat clearing','Sneeze','Clapping','Applause','Sigh','Breathing','Snort'}
def is_speech(pcm):
 if len(pcm)<6400:return False
 hits=events(pcm)
 voice=max((x.prob for x in hits if x.name in SPEECH),default=0.)
 noise=max((x.prob for x in hits if x.name in NOISE),default=0.)
 # Short single words have less evidence than full sentences.
 floor=.12 if len(pcm)<51200 else .18
 if voice<floor or noise>=voice:return False
 if noise<.22:return True
 # A laugh can get a high speech score too. Keep mixed turns if a window
 # contains clear spoken words separate from the laugh.
 if len(pcm)<40000:return False
 for i in range(0,len(pcm)-15999,24000):
  part=events(pcm[i:i+32000])
  if any(x.prob>.56 and x.name in SPEECH for x in part) and not any(x.prob>.12 and x.name in NOISE for x in part):return True
 return False

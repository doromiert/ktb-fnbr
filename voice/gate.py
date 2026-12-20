"""16 kHz mono. Input windows are 100 ms. All buffers are bounded."""
from collections import deque
import array, math
from echo_filter import clean

FRAME=3200
class Gate:
 def __init__(self,threshold=240):
  self.threshold=threshold
  self.noise=30.
  self.pre=deque([(bytes(FRAME),bytes(FRAME))]*12,maxlen=13)
  self.frames=[]
  self.hot=0
  self.quiet=0
  self.length=0
 def feed(self,mic,ref):
  self.pre.append((mic,ref))
  def filtered(pairs):
   return clean(b''.join(x for x,_ in pairs),b''.join(y for _,y in pairs))
  tail=filtered(self.pre)[-FRAME:]
  pcm=array.array('h',tail)
  levels=[math.sqrt(sum(v*v for v in pcm[i:i+320])/320) for i in range(0,1600,320)]
  limit=max(self.threshold,3*self.noise)
  loud=sum(v>=limit for v in levels)
  if not self.frames:
   if loud<2:
    self.noise=.94*self.noise+.06*min(sorted(levels)[2],self.threshold*1.5)
   self.hot=self.hot+loud if loud else 0
   if self.hot<3:return None
   self.frames=list(self.pre)
   self.length=1
   self.voiced=loud
  else:
   self.frames.append((mic,ref))
   self.length+=1
   self.voiced+=loud
  self.quiet=self.quiet+1 if max(levels)<limit*.58 else 0
  if self.quiet<6 and self.length<80:return None
  # Refit over the whole turn, keeping 400ms before speech and 200ms after.
  result=None
  if self.voiced>=7:
   turn=filtered(self.frames)[-(self.length+4)*FRAME:]
   result=turn[:-4*FRAME] if self.quiet>=6 else turn
  saved=self.pre
  self.__init__(self.threshold)
  self.pre=saved
  return result

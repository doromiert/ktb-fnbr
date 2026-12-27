"""Private Duos teammate. Mic PCM and transcripts stay in memory."""
import array, io, json, math, os, re, signal, subprocess as sp, socket, sys, tempfile, time, wave
import threading, contextlib, select
from pathlib import Path

BASE=Path(__file__).resolve().parent
os.chdir(BASE)
os.umask(0o077)
BOX=BASE.parent/'compat/pfx/drive_c/users/steamuser/AppData/Local/Core-Launcher/DuoVoice'
VERBS=('follow','hold','loot','marker','auto','outside')
HISTORY=[]
LAST_TURN=0
STATUSES=('air', 'air_follow', 'air_marker', 'on_landing', 'outside', 'leaving', 'no_exit', 'following', 'holding', 'looting', 'marker', 'auto', 'busy', 'no_marker', 'no_loot', 'offline', 'check', 'none', 'timeout', 'quiet', 'mic', 'ready')
def run(cmd,**kw):
 return sp.run(cmd,stdout=sp.PIPE,stderr=sp.DEVNULL,check=True,timeout=kw.pop('timeout',10),**kw).stdout
import luna, soundcheck, tactics
VERBS+=tactics.EXTRA
STATUSES+=tactics.RESULTS
def emit(sender,text):
 try:
  with socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM) as channel:
   channel.setblocking(False)
   channel.sendto(json.dumps([sender,text]).encode(),os.path.join(os.environ['XDG_RUNTIME_DIR'],'fn-duo-log.sock'))
 except (KeyError,OSError):pass

def round_info(log):
 warm='Battle Royale bots: the match is in Warmup'
 if warm not in log:return None
 prior,match=log.rsplit(warm,1)
 if 'the match is in Setup' in match or 'the match is in EndGame' in match:return None
 key=prior.splitlines()[-1][:14]
 partner=re.search(r"Battle Royale bots: (.+?) joins a player's team,",match)
 if not partner:
  return (key,'unfilled','') if '1 players without fill' in match else None
 name=partner[1]
 phase='bus' if 'the match is in Aircraft' in match else 'warmup'
 if 'jumps after its player teammate' in match or 'the match is in SafeZones' in match:phase='dropping'
 if '0 skydiving, ' in match.split('the match is in SafeZones')[-1] and 'the match is in SafeZones' in match:phase='playing'
 if 'Removing from alive players list' in match and 'Player [' in match:phase='out'
 return key,phase,name

def current_round():
 # Desktop launches identify the exact build, including Remix. The legacy
 # Core launcher chooses a build after this service has already started.
 build=os.environ.get('KTB_BUILD','')
 if build and not re.fullmatch(r'[0-9]+',build):return None
 logs=(BASE.parent/'builds').glob(f'CL-{build or "*"}/FortniteGame/Binaries/Win64/Server_log_*.txt')
 try:
  started=int(os.environ.get('DUO_SESSION','0'))
  for path in sorted(logs,key=lambda p:p.stat().st_mtime,reverse=True)[:4]:
   if path.stat().st_mtime<started:break
   with path.open('rb') as f:
    f.seek(max(0,path.stat().st_size-2000000))
    log=f.read().decode(errors='replace')
   if 'Battle Royale bots:' in log:return round_info(log)
 except (OSError,ValueError):pass

def link_phase():
 info=current_round()
 return info[1] if info else 'unknown'

def announce_rounds(stop):
 last=None
 while not stop.is_set():
  info=current_round()
  if info and info[0]!=last:
   last=info[0]
   HISTORY.clear()
   emit('Voice',f'New match · Teammate: {info[2]}' if info[2] else 'New match · No teammate assigned')
  stop.wait(2)

def in_match():
 # Local session registration exists independently of the bot's pawn.
 try:
  raw=run(['curl','-q','--noproxy','*','--max-time','0.25','-fsS','http://127.0.0.1:5595/core/api/sessions'],timeout=.35)
  return any(x['gameMode']=='FORTATHENA' and int(x['currentPlayers'])>0 for x in json.loads(raw))
 except (ValueError,TypeError,KeyError,OSError,sp.SubprocessError):return None

def plain(text):
 text=re.sub(r'\*[^*]*\*|\[[^]]*\]|\([^)]*\)','',text)
 text=re.sub(r'^(?:teammate|assistant|bot|me|player|reply|you):\s*','',text.strip(),flags=re.I)
 text=text.split('*')[0].strip(' "\n')
 return text[:180].strip()

ORDER_LOCK=threading.Lock()
VOICE_ACTIVE=threading.Event()
LAST_REQUEST=0.
def dispatch(reply,before,background=False):
 with ORDER_LOCK:
  current=read_state()
  if background and (VOICE_ACTIVE.is_set() or time.monotonic()-LAST_REQUEST<25 or not current or current.get('ack')!=before.get('ack') or current.get('airborne') or current['verb']!='auto' or current['fight'] or current['escaping_storm']):return 'superseded'
  problem=tactics.validate(reply,before,current)
  if problem:return problem
  if reply['action'] in tactics.EXTRA:return issue(reply['action'],arguments=tactics.arguments(reply))
  return issue(reply['action'])

def strategic_loop(stop,focused):
 session=None
 calls=0
 next_call=0.
 previous=None
 while not stop.wait(1):
  try:
   if not focused.is_set() or VOICE_ACTIVE.is_set():continue
   state=read_state()
   if not state or 'session' not in state:continue
   now=time.monotonic()
   if session!=state['session']:
    session=state['session']
    calls,previous,next_call=0,None,now+3
   if calls>=12 or now<next_call or now-LAST_REQUEST<25:continue
   reason=tactics.priority(state)
   if not reason:continue
   next_call=now+35
   calls+=1
   context=dict(state,controls=True,in_match=True,phase='landed',autonomous=True,reason=reason,previous=previous)
   decision=luna.decide('Assess the current observation.',context,HISTORY.copy() if now-LAST_TURN<180 else [])
   if stop.is_set() or not focused.is_set() or decision['action'] not in tactics.AUTONOMOUS:continue
   result=dispatch(decision,state,True)
   previous={'action':decision['action'],'result':result}
   if result not in ('superseded','offline'):
    emit('Tactics',f"{plain(decision['speech'])}  ·  {result.replace('_',' ')}")
  except Exception as e:
   print('Planner error',type(e).__name__,flush=True)
   next_call=time.monotonic()+60

def respond(phrase,enabled=lambda:True):
 global LAST_TURN
 if time.monotonic()-LAST_TURN>180:HISTORY.clear()
 st=read_state()
 active=True if st else in_match()
 phase=('gliding' if st.get('airborne') or st['status'] in ('air','air_marker','air_follow','on_landing') else 'landed') if st else link_phase() if active else 'unknown'
 context={'in_match':active,'phase':phase,'controls':bool(st)}
 if st:context.update({k:v for k,v in st.items() if k!='ack'})
 history=HISTORY.copy()
 reply=luna.decide(phrase,context,history)
 if not enabled():return None
 action=reply['action']
 if action=='ignore':return None
 if action!='chat':
  result=dispatch(reply,st) if st else 'offline'
  emit('status',result.replace('_',' ').capitalize())
  if result in ('no_path','unavailable','excluded','no_item','offline','no_marker','no_exit','no_loot','busy','timeout','on_landing','outside'):
   context.update(controls=False,controller_result=result,requested_action=action)
   reply=luna.decide(phrase,context,history)
 if reply['action']=='ignore':return None
 speech=plain(reply['speech'])
 if not speech:raise ValueError('empty model response')
 HISTORY.extend([{'role':'user','content':phrase[:320]},{'role':'assistant','content':speech}])
 del HISTORY[:-8]
 LAST_TURN=time.monotonic()
 return speech
def spoken_words(text):
 # Strip sound annotations without losing the words in a mixed turn.
 text=re.sub(r'(?i)[\[(*](?:laugh\w*|chuckl\w*|giggl\w*|cough\w*|sneez\w*|music|applause|noise|silence|inaudible|breath\w*|sigh\w*)[\])*]', ' ',text).strip()
 words=' '.join(re.findall('[a-z]+',text.lower()))
 if not words or re.fullmatch(r'(?:(?:ha|he|hi|ho|hah|huh|hehe|haha|ah|eh) *){2,}',words) and words!='hi hi':return ''
 if re.fullmatch(r'(?:laugh(?:s|ter|ing)?|chuckl(?:e|es|ing)|giggl(?:e|es|ing)|cough(?:s|ing)?|sneez(?:e|es|ing)|music|silence|applause|inaudible|blank audio|thanks for watching|background noise|sighs?)',words):return ''
 return text

def transcribe(pcm):
 if len(pcm)<6400 or max(map(abs,array.array('h',pcm)),default=0)<145:return ''
 if not soundcheck.is_speech(pcm):
  print('Voice rejected by non-speech filter',flush=True)
  return ''
 with os.fdopen(os.memfd_create('duo',os.MFD_CLOEXEC),'w+b') as out:
  with wave.open(out,'wb') as w:
   w.setparams((1,2,16000,0,'NONE',''));w.writeframes(pcm+b'\0'*6400)
  out.seek(0)
  raw=run(['whisper/bin/whisper-cli','-m','ggml-base.en.bin','-t','4','-ng','-nt','-np','-nf','-bs','1','-bo','1','-sns','-f',f'/proc/self/fd/{out.fileno()}'],pass_fds=(out.fileno(),))
 text=spoken_words(raw.decode(errors='replace').strip())
 # A multi-second clip reduced to a lone pronoun is a common false trigger.
 if len(pcm)>80000 and re.fullmatch(r'(?i)you[.!?]*',text):return ''
 return text
def read_state(folder=BOX):
 try:
  epoch,verb,status,ack,hp,shield,guns,dist,fight,*parts=(folder/'state.txt').read_text('ascii').split()
  if not 0<=time.time()-int(epoch)<3 or verb not in VERBS or status not in STATUSES:return None
  return tactics.extend(dict(verb=verb,status=status,ack=int(ack),hp=int(hp),shield=int(shield),guns=int(guns),dist=int(dist),fight=int(fight)),parts)
 except (ValueError,OSError,IndexError):return None
def issue(verb,folder=BOX,arguments=""):
 if verb not in VERBS:raise ValueError('unknown action')
 state=read_state(folder)
 if not state:return 'offline'
 stamp=int(time.time())
 if stamp<=state['ack']:
  time.sleep(1.02-time.time()%1)
  stamp=int(time.time())
 tmp=folder/'order.next'
 tmp.write_text(f'{stamp} {verb}{arguments}\n','ascii')
 tmp.replace(folder/'order.txt')
 for _ in range(24):
  time.sleep(.1)
  result=read_state(folder)
  if result and result['ack']==stamp and result['verb']==verb:return result['status']
 return 'timeout'
from speech import synth
def play(pcm,rate=24000):
 run(['pw-cat','-p','--raw','--channels=1','--format=s16','--rate='+str(rate),'-'],input=pcm,timeout=16)
def say(text):
 play(synth(text))

def listen(enabled,threshold):
 from gate import Gate,FRAME
 gate=Gate(threshold)
 peak=0
 checked=time.monotonic()
 cmd=['pw-cat','-r','--raw','--rate=16000','--channels=1','--format=s16','--latency=20ms']
 def start(extra):
  return sp.Popen(cmd+extra+['-'],stdout=sp.PIPE,stderr=sp.DEVNULL)
 mic=start([])
 streams=[mic]
 data,ref=bytearray(),bytearray()
 try:
  with contextlib.suppress(OSError):
   streams.append(start(['-P','{ stream.capture.sink = true }']))
  inputs={p.stdout:buf for p,buf in zip(streams,[data,ref])}
  while enabled():
   for stream in select.select(list(inputs),[],[],.06)[0]:
    block=os.read(stream.fileno(),4096)
    if not block:
     if stream==mic.stdout:raise OSError('microphone closed')
     del inputs[stream]
     continue
    inputs[stream].extend(block)
   if len(ref)>FRAME*3:del ref[:-FRAME*2]
   while len(data)>=FRAME and (len(ref)>=FRAME or len(data)>=2*FRAME or len(inputs)==1):
    peak=max(peak,max(map(abs,array.array("h",data[:FRAME]))))
    if time.monotonic()-checked>10:
     if peak<100:print("Mic signal nearly silent",peak,flush=True);emit("status","Mic signal very low")
     peak=0
     checked=time.monotonic()
    speech=gate.feed(bytes(data[:FRAME]),bytes(ref[:FRAME]).ljust(FRAME,b'\0'))
    del data[:FRAME]
    del ref[:FRAME]
    if speech:return speech
 finally:
  for p in streams:p.terminate()
  for p in streams:
   try:p.wait(timeout=.35)
   except sp.TimeoutExpired:p.kill();p.wait()
   p.stdout.close()

def main():
 import partner
 key=os.environ.get("DUO_SESSION")
 if not key or partner.session()!=key:return
 global LAST_REQUEST
 from Xlib import display,error
 d=display.Display()
 BOX.mkdir(parents=True,exist_ok=True)
 running=threading.Event()
 focus=threading.Event()
 def stop(*args):running.set()
 signal.signal(signal.SIGTERM,stop)
 signal.signal(signal.SIGINT,stop)
 def enabled():
  if running.is_set() or partner.session()!=key:return False
  try:
   active=(d.get_input_focus().focus.get_wm_name() or '').strip()=='Fortnite'
   if active:focus.set()
   else:focus.clear()
   return active
  except (error.BadWindow,AttributeError):
   focus.clear()
   return False
 def threshold():
  try:return max(40,min(8000,int(Path('threshold').read_text().strip())))
  except (ValueError,OSError):return 240
 threading.Thread(target=strategic_loop,args=(running,focus),daemon=True).start()
 print('GPT-6 Luna hands-free Duo voice ready. Fortnite focus required. Threshold',threshold(),flush=True)
 while not running.is_set():
  if not enabled():
   emit('status','Paused · Focus Fortnite')
   running.wait(.2)
   continue
  try:
   emit('status','Listening · GPT-6 Luna')
   pcm=listen(enabled,threshold())
   if not pcm or not enabled():continue
   VOICE_ACTIVE.set()
   print('Voice activity detected',flush=True)
   emit('status','Transcribing…')
   phrase=transcribe(pcm)
   if not enabled() or not re.search('[a-zA-Z]',phrase):continue
   LAST_REQUEST=time.monotonic()
   print('Speech recognized, requesting Luna',flush=True)
   emit('You',phrase)
   emit('status','GPT-6 Luna is thinking…')
   answer=respond(phrase,enabled)
   if not answer:
    print('Turn ignored or link lost',flush=True)
    continue
   emit('Teammate',answer)
   if enabled():
    say(answer)
    print('Voice reply played',flush=True)
   running.wait(.45)
  except error.ConnectionClosedError:raise
  except Exception as e:
   emit('status','Voice unavailable · Retrying')
   print('Voice error',type(e).__name__,flush=True)
   running.wait(1)
  finally:VOICE_ACTIVE.clear()

if __name__=='__main__':main()

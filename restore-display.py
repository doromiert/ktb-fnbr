import graphics
from pathlib import Path
import json,re
p=Path('compat/pfx/drive_c/users/steamuser/AppData/Local/Core-Launcher/settings.json')
if p.exists():
 s=json.loads(p.read_bytes())
 changed=False
 for b in s['Builds']:
  args=b.get('ClientArguments','')
  if b.get('Changelist') in (3724489,3807424) and ' -fullscreen -ResX=3840 -ResY=2160 -ForceRes' in args:
   args=b['ClientArguments']=args.replace(' -fullscreen -ResX=3840 -ResY=2160 -ForceRes','')
   changed=True
  temp=' -windowed -ResX=2560 -ResY=1440 -WinX=160 -WinY=120 -NoSplash -NoLoadingScreen'
  if b.get('Changelist') in (3724489,3807424) and temp in args:
   b['ClientArguments']=args.replace(temp,' -NoSplash -NoLoadingScreen').strip()
   changed=True
  if b.get('Changelist') in (3724489,3807424) and '-enablehighdpi' not in b['ClientArguments'].lower():
   b['ClientArguments']=b['ClientArguments'].strip()+' -enablehighdpi'
   changed=True
 if changed:
  tmp=p.with_suffix('.display-tmp');tmp.write_text(json.dumps(s,indent=2));tmp.chmod(0o600);tmp.replace(p)

 # UE 4.16 exclusive fullscreen produced a 14,002px-tall Xwayland window here.
 ini=p.parent.parent/'FortniteGame/Saved/Config/WindowsClient/GameUserSettings.ini'
 if ini.exists():
  before=ini.read_bytes()
  after=re.sub(rb'(?m)^((?:LastConfirmed|Preferred)?FullscreenMode)=0(?=\r?$)',rb'\g<1>=1',before)
  if graphics.PROFILE.exists():
   _,_,w,h=graphics.sizes(graphics.read())
   for axis,value in ((b'X',str(w).encode()),(b'Y',str(h).encode())):
    after=re.sub(rb'(?m)^((?:LastUserConfirmed)?ResolutionSize'+axis+rb')=\d+(?=\r?$)',rb'\g<1>='+value,after)
  if before!=after:
   tmp=ini.with_suffix('.display-tmp');tmp.write_bytes(after);tmp.replace(ini)

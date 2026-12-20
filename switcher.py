from Xlib import X, XK, Xatom, display, error
import sys,time
d=display.Display()
root=d.screen().root
focus=d.intern_atom('GAMESCOPE_FOCUSED_WINDOW')
candidates=d.intern_atom('GAMESCOPE_FOCUSABLE_WINDOWS')
def values(key):
 prop=root.get_full_property(key,Xatom.CARDINAL)
 return list(prop.value) if prop else []
def windows():
 found={}
 for w in root.query_tree().children:
  try:
   wid=w.id
   name=(w.get_wm_name() or '').strip()
   if name in ('Core Launcher','Fortnite'):found[name]=wid
  except error.BadWindow:pass
 return found
def toggle():
 ids=windows()
 active=values(focus)
 if 'Fortnite' not in ids:return
 game=d.create_resource_object('window',ids['Fortnite'])
 if game.get_attributes().map_state!=X.IsViewable or active==[ids.get('Core Launcher')]:
  game.map()
  game.configure(stack_mode=X.Above)
 elif 'Core Launcher' in ids:
  game.unmap()
  d.create_resource_object('window',ids['Core Launcher']).map()
 d.flush()
if not values(focus) and not root.get_full_property(d.intern_atom('GAMESCOPE_FOCUSABLE_APPS'),Xatom.CARDINAL):
 if not any(w.get_wm_name()=='steamcompmgr' for w in root.query_tree().children):sys.exit('No Gamescope session')
if '--status' in sys.argv:
 print(windows(),values(focus));sys.exit()

tab=d.keysym_to_keycode(XK.XK_Tab)
for extra in (0,X.LockMask,X.Mod2Mask,X.LockMask|X.Mod2Mask):
 root.grab_key(tab,X.ControlMask|extra,False,X.GrabModeAsync,X.GrabModeAsync)
d.sync()
print('Ctrl+Tab ready on Gamescope',d.get_display_name())
if '--test' in sys.argv:root.change_attributes(event_mask=X.KeyPressMask);d.sync()
last=0
while True:
 ev=d.next_event()
 if ev.type==X.KeyPress and ev.detail==tab:
  if time.monotonic()-last>.35:
   try:toggle()
   except error.BadWindow:pass
  last=time.monotonic()

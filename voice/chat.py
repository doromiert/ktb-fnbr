import os,time,socket,json,gi
gi.require_version('Gtk','4.0')
gi.require_version('Adw','1')
gi.require_version('GdkX11','4.0')
from gi.repository import Adw,Gtk,GLib,GdkX11
from Xlib import display
address=os.path.join(os.environ['XDG_RUNTIME_DIR'],'fn-duo-log.sock')
if os.path.exists(address):os.unlink(address)
sock=socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM)
sock.bind(address)
os.chmod(address,0o600)
sock.setblocking(False)
app=Adw.Application()
def activate(app):
 win=Adw.ApplicationWindow(application=app,title='Duo Chat',default_width=560,default_height=720)
 view=Adw.ToolbarView()
 header=Adw.HeaderBar()
 title=Adw.WindowTitle(title='Duo Chat',subtitle='Live transcript')
 header.set_title_widget(title)
 view.add_top_bar(header)
 stack=Gtk.Stack()
 blank=Adw.StatusPage(icon_name='audio-input-microphone-symbolic',title='Waiting for speech',description='Your words and your teammate’s replies will appear here.')
 stack.add_named(blank,'empty')
 scroll=Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER)
 box=Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=22,margin_top=24,margin_bottom=24,margin_start=24,margin_end=24)
 scroll.set_child(box)
 stack.add_named(scroll,'messages')
 view.set_content(stack)
 win.set_content(view)
 def received():
  for i in range(12):
   try:sender,text=json.loads(sock.recv(8192))
   except BlockingIOError:break
   except (ValueError,TypeError):continue
   if sender=='status':
    title.set_subtitle(text)
    continue
   row=Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=5)
   top=Gtk.Box(spacing=10)
   name=Gtk.Label(label=sender,xalign=0,hexpand=True,css_classes=['heading']+(['accent'] if sender=='You' else []))
   top.append(name)
   top.append(Gtk.Label(label=time.strftime('%H:%M'),css_classes=['caption','dim-label']))
   row.append(top)
   row.append(Gtk.Label(label=text,wrap=True,wrap_mode=2,xalign=0,selectable=True,css_classes=['title-3']))
   adj=scroll.get_vadjustment()
   follow=adj.get_value()+adj.get_page_size()>=adj.get_upper()-32
   box.append(row)
   if len(list(box))>120:box.remove(box.get_first_child())
   stack.set_visible_child_name('messages')
   if follow:GLib.timeout_add(45,lambda:adj.set_value(adj.get_upper()) or False)
  return True
 GLib.timeout_add(65,received)
 win.present()
 def place():
  d=display.Display()
  m=max(d.screen().root.xrandr_get_monitors(True).monitors,key=lambda m:m.x)
  w=d.create_resource_object('window',win.get_surface().get_xid())
  g=w.get_geometry()
  w.configure(x=m.x+(m.width_in_pixels-g.width)//2,y=m.y+(m.height_in_pixels-g.height)//2)
  d.sync()
  g=d.screen().root.translate_coords(w,0,0)
  print('Duo Chat position',g.x,g.y,'right monitor starts',m.x,flush=True)
  d.close()
  return False
 GLib.timeout_add(130,place)
app.connect('activate',activate)
try:app.run([])
finally:sock.close();os.unlink(address)

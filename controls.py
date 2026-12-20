import os,json,secrets,urllib.request as http,urllib.error
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
os.chdir(Path(__file__).resolve().parent)
origin='http://127.0.0.1:18742'
token=secrets.token_hex(24)
catalog=json.load(open('catalog.json'))
def api(path,payload=None):
 req=http.Request('http://127.0.0.1:5595/admin/api/'+path,data=None if payload is None else json.dumps(payload).encode(),headers={'Content-Type':'application/json','Origin':'http://127.0.0.1:5595'})
 with http.urlopen(req,timeout=45) as f:return json.load(f)
def schedules():
 return [{k:e.get(k) for k in ('id','name','builds','ranges','nowConfirm','modes','soon','now')} for e in api('events/overview')['schedules'] if (e.get('now') or e.get('soon')) and any(1<=n<=10 for n in e['seasons'])]
def accounts():
 return [{'id':a['id'],'name':a['displayName']} for a in api('accounts') if not a['displayName'].lower().startswith(('coreserver','dedicatedserver'))]
class Panel(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def send(self,data,code=200,html=False):
  if not isinstance(data,bytes):data=json.dumps(data).encode()
  self.send_response(code);self.send_header('Content-Type','text/html; charset=utf-8' if html else 'application/json');self.send_header('Cache-Control','no-store');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def do_GET(self):
  if self.headers.get('Host')!=origin[7:]:return self.send_error(403)
  try:
   if self.path=='/':return self.send(Path('controls.html').read_bytes().replace(b'__TOKEN__',token.encode()).replace(b'__CATALOG__',json.dumps(catalog).encode()),html=True)
   if self.path=='/info':return self.send(dict(events=schedules(),accounts=accounts()))
   if self.path[1:] in [r['id'] for r in catalog]:return self.send(Path('loot',self.path[1:]+'.json').read_bytes())
   return self.send_error(404)
  except Exception:return self.send({'error':'Core is unavailable. Reopen the manager or check the local admin panel.'},503)
 def do_POST(self):
  if self.headers.get('Origin')!=origin or self.headers.get('X-Token')!=token:return self.send_error(403)
  try:
   _,action,key=self.path.split('/')
   if action in ('grant-all','remove-granted') and key in [a['id'] for a in accounts()]:
    result=api(f'accounts/{key}/locker/{action}',{})
    return self.send(dict(message='Locker updated. Return to the lobby or sign in again to refresh it.'))
   if action in ('now','soon','off','dates') and any(e['id']==key and (e.get(action) or action in e['modes']) for e in schedules()):
    api('events/schedule',dict(event=key,mode=action))
    return self.send(dict(message='Schedule saved. Only matching builds can show the event.'))
   return self.send({'error':'Refresh the list and try again.'},400)
  except urllib.error.HTTPError as e:return self.send({'error':json.load(e).get('errorMessage','Core refused the request.')},400)
  except Exception:return self.send({'error':'Core is unavailable. Check your backend.'},503)
if __name__=='__main__':ThreadingHTTPServer(('127.0.0.1',18742),Panel).serve_forever()

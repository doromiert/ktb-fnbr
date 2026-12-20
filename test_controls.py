import controls as c,subprocess,tempfile,time,threading,urllib.request as u,json
with tempfile.TemporaryDirectory(dir='/tmp') as tmp:
 proc=subprocess.Popen(['node','src/main.js','--data',tmp,'--port','18595','--qos-ping-port','0','--vivox-sip-port','0'],cwd='Core-Backend',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 try:
  orig=u.urlopen
  def route(req,*a,**kw):
   if isinstance(req,u.Request) and req.full_url.startswith('http://127.0.0.1:5595/'):
    req.full_url=req.full_url.replace(':5595/',':18595/')
    req.add_header('Origin','http://127.0.0.1:18595')
   return orig(req,*a,**kw)
  u.urlopen=route
  for i in range(50):
   try:c.accounts();break
   except:time.sleep(.1)
  subprocess.run(['node','--input-type=module','-e',"import {userLogin} from './tests/helpers.js';await userLogin(18595,'fixture')"],cwd='Core-Backend',check=True)
  a=c.accounts();assert a[0]['name']=='fixture',a
  server=c.ThreadingHTTPServer(('127.0.0.1',0),c.Panel)
  threading.Thread(target=server.serve_forever,daemon=True).start()
  for path in ['now/rocket','off/rocket','grant-all/'+a[0]['id'],'remove-granted/'+a[0]['id']]:
   req=u.Request('http://127.0.0.1:'+str(server.server_port)+'/'+path,data=b'',headers={'Origin':c.origin,'X-Token':c.token})
   print(json.load(orig(req)))
  server.shutdown()
 finally:proc.terminate();proc.wait()

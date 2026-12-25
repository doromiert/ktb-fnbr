from pathlib import Path as P
import subprocess as sp,re,concurrent.futures,sys,os
import shutil
cc=shutil.which("clang")
ld=shutil.which("lld-link")
if not cc or not ld:sys.exit("Install clang and lld-link first")
targets={():('Server','Core.dll'),('--client',):('Client','KtbRemix.dll'),
         ('--chapter-client',):('Client','CoreClient.dll'),('--chapter-redirect',):('Redirect','CoreRedirect.dll')}
if tuple(sys.argv[1:]) not in targets:sys.exit('Choose --client, --chapter-client, --chapter-redirect, or omit for the server.')
project,result=targets[tuple(sys.argv[1:])]
project_dir=P('src',project)
xml=(project_dir/(project+'.vcxproj')).read_text().replace('\\','/')
def tags(t):return re.findall('<'+t+'>(.*?)</'+t+'>',xml)[-1].split(';')[:-1]
inc=[x.replace('$(ProjectDir)',project_dir.as_posix()+'/') for x in tags('AdditionalIncludeDirectories')]
common=[cc,'--target=x86_64-pc-windows-msvc','-fms-compatibility-version=19.44','-fms-runtime-lib=static','-O2','-w','-ffunction-sections','-fdata-sections','-fno-strict-aliasing','-fno-delete-null-pointer-checks','-DUNICODE','-D_UNICODE']+['-I'+x for x in inc+['sdk/crt/include']+['sdk/sdk/include/'+s for s in ['ucrt','shared','um','winrt']]]+['-D'+x for x in tags('PreprocessorDefinitions')]
cpp=common+['-std=c++23','-fexceptions','-fcxx-exceptions','-fdelayed-template-parsing']
P('obj').mkdir(exist_ok=True)
def run(args,log):
 with open(log,'w') as f:return sp.call(args,stdout=f,stderr=f)
pch=P('obj/base.pch')
if not pch.exists():
 if run(cpp+['-x','c++-header','src/Core/Public/pch.h','-o',str(pch)],'pch.log'):sys.exit(1)
files=[(project_dir/x).resolve() for x in re.findall('<ClCompile Include="([^"]+)"',xml) if not x.endswith('pch.cpp')]
def build(pair):
 i,x=pair
 o=P('obj',str(i)+'-'+x.stem+'.obj')
 if o.exists() and o.stat().st_mtime>max(x.stat().st_mtime,pch.stat().st_mtime):return str(o)
 flags=cpp+['-include-pch',str(pch)] if x.suffix=='.cpp' else common
 if x.name in ('FortCreativeMoveTool.cpp','trampoline.c'):
  flags=(cpp if x.suffix=='.cpp' else common).copy()
  flags.insert(1,'-I'+sp.check_output([cc,'-print-resource-dir'],text=True).strip()+'/include')
  flags.insert(1,'-nostdinc')
 if run(flags+['-c',str(x),'-o',str(o)],str(o)+'.log'):
  print('FAILED',x.name,flush=True);return ''
 return str(o)
with concurrent.futures.ThreadPoolExecutor(int(os.environ.get("KTB_JOBS","4"))) as pool:objs=list(pool.map(build,enumerate(files)))
if all(objs):sys.exit(run([ld,'/dll','/opt:ref','/opt:icf','/out:'+result]+['/libpath:sdk/'+x+'/x86_64' for x in ['crt/lib','sdk/lib/um','sdk/lib/ucrt']]+objs+'kernel32.lib user32.lib advapi32.lib shell32.lib ole32.lib oleaut32.lib uuid.lib ws2_32.lib winhttp.lib bcrypt.lib dbghelp.lib psapi.lib'.split(),'link.log'))
sys.exit(1)

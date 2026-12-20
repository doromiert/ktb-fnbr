"""Reproduce the bot source tree in a dedicated checkout. Requires Python and Git."""
from pathlib import Path
import subprocess as sp
root=Path(__file__).resolve().parent
src=root/'bot-build'/'src'
patch=root/'patches'/'corev2.patch'
base='1996ab25ba461037b0a60b6e1662cabf23d92394'
def git(*args):
    sp.run(['git','-C',str(src),*args],check=True)
if not src.exists():
    print('Fetching CoreV2 for the bot patch…',flush=True)
    src.mkdir()
    git('init','-q')
    git('remote','add','origin','https://github.com/PongooDev/CoreV2.git')
    git('fetch','--depth=1','origin',base)
    git('checkout','--detach',base)
if sp.check_output(['git','-C',str(src),'rev-parse','HEAD'],text=True).strip()!=base:
    raise SystemExit('Wrong CoreV2 revision. Move bot-build/src aside and retry.')
git('submodule','update','--init','--recursive')
if sp.run(['git','-C',str(src),'apply','--reverse','--check',str(patch)],stderr=sp.DEVNULL).returncode==0:
    print('KTB patch already applied.')
else:
    git('apply','--check',str(patch))
    git('apply',str(patch))
    print('Ready to build bot-build/src/Core.sln')

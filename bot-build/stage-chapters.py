#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Publish pinned KTB components into a new directory. No Core settings or game files."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess as sp
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BACKEND = 'd725f85ec1bdd1cfc8dab109410135208aeda41d'
FILES = ('host/KtbHost.exe', 'server/Core.dll', 'client/CoreClient.dll', 'redirect/CoreRedirect.dll')


def pin(path, label):
    return re.search(rf"^{label}\s*=\s*'?([a-f0-9]{{40}})'?$", (ROOT/path).read_text(), re.M)[1]


def git(folder, *args):
    return sp.check_output(['git', '--no-replace-objects', '-C', folder, *args], text=True).strip()


def backend(folder, work):
    source = os.environ.get('KTB_BACKEND_SRC')
    if not source:
        source = work/'upstream'
        sp.run(['git', 'init', '-q', '--bare', source], check=True)
        git(source, 'fetch', '--depth=1', '--no-tags', 'https://github.com/PongooDev/Core-Backend.git', BACKEND)
    archive = work/'backend.tar'
    git(source, '-c', 'core.autocrlf=false', 'archive', '--format=tar', '--output', archive, BACKEND,
        'LICENSE', 'package.json', 'package-lock.json', 'src', 'gamedata',
        ':(exclude)src/services/content/playlist-images', ':(exclude)src/services/content/season-news',
        ':(exclude)src/tournaments/images')
    with tarfile.open(archive) as tar:
        tar.extractall(folder, filter='data')
    # The backend enumerates optional tile folders on startup. Keep the
    # directories in the ZIP even though no news or event artwork is shipped.
    for name in ('services/content/playlist-images', 'services/content/season-news', 'tournaments/images/epic'):
        directory = folder/'src'/name
        directory.mkdir(parents=True, exist_ok=True)
        (directory/'.keep').touch()
    showdown = folder/'src/tournaments/showdown.js'
    js = showdown.read_text()
    guard = 'if (!slot && !epic) return res.status(404).end();'
    if js.count(guard) != 1:
        raise ValueError('Unexpected tournament artwork handler')
    showdown.write_text(js.replace(guard, guard + '''
  // KTB ships the server without event artwork.
  if (!fs.existsSync(epic ? epicSeasonImagePath(name) : path.join(imageDir, slot.file))) return res.status(404).end();'''))
    # An offline builder may supply a preinstalled checkout with the same lock.
    # Do not publish a symlink back to anyone's working copy.
    deps = os.environ.get('KTB_BACKEND_DEPS')
    if deps:
        dep = Path(deps).resolve()
        if (dep/'package-lock.json').read_bytes() != (folder/'package-lock.json').read_bytes():
            raise ValueError('Backend dependency lock mismatch')
        shutil.copytree(dep/'node_modules', folder/'node_modules', ignore=shutil.ignore_patterns('.bin'))
    else:
        sp.run(['npm', 'ci', '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev'], cwd=folder, check=True)
    sp.run(['node', '-e', """const lock=require('./package-lock.json');
if(+process.versions.node.split('.')[0]<22)throw Error('Use Node 22 or newer');
for(const n of Object.keys(require('./package.json').dependencies)){
 const dir='node_modules/'+n;
 if(require('./'+dir+'/package.json').version!==lock.packages[dir].version)throw Error('Dependency mismatch '+n);
 require.resolve(n);
}"""], cwd=folder, check=True)


def publish(work, out):
    if out.is_symlink() or out.exists():
        raise FileExistsError(f'Choose a new destination. Keeping {out}')
    core = pin('prepare-bots.py', 'base')
    launcher = pin('desktop/build-host.sh', 'commit')
    src = work/'server/src'
    policy = ROOT/'bot-build/policy/KtbBotPolicy.h'
    if any(git(work/role/'src', 'rev-parse', 'HEAD') != core for role in ['server', 'stock']):
        raise ValueError('Core source revision mismatch')
    if git(work/'stock/src', 'status', '--porcelain'):
        raise ValueError('Stock client and redirect must come from an unmodified checkout')
    git(src, 'apply', '--check', '--reverse', ROOT/'patches/corev2.patch')
    if (src/'FortniteGame/Source/FortniteGame/Private/Athena/AI'/policy.name).read_bytes() != policy.read_bytes():
        raise ValueError('Server was prepared with a different bot policy')
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent, prefix='.chapter-build-') as temp:
        temp = Path(temp)
        staged = temp/'runtime'
        staged.mkdir()
        hashes = {}
        for rel in FILES:
            file = work/rel
            data = file.read_bytes()
            if data[:2] != b'MZ' or data[struct.unpack_from('<I', data, 60)[0]:][:6] != b'PE\x00\x00\x64\x86':
                raise ValueError(f'Expected a Win64 binary: {file.name}')
            if file.name == 'Core.dll' and 'KTB_ADVANCED_BOTS_CL'.encode('utf-16le') not in data:
                raise ValueError(f'{file.name} lacks chapter bot selection')
            shutil.copyfile(file, staged/file.name)
            hashes[file.name] = hashlib.sha256(data).hexdigest()
        if (work/'host/host-build').read_text().split() != [launcher, hashes['KtbHost.exe'], 'KtbHost.exe']:
            raise ValueError('Host and pinned launcher build do not match')
        shutil.copyfile(work/'host/LICENSE', staged/'LICENSE')
        notices = [src/'LICENSE', src/'ThirdParty/MinHook/LICENSE.txt', src/'ThirdParty/Memcury/LICENSE']
        (staged/'Core.NOTICES.txt').write_text('\n\n'.join(f'{path.relative_to(src)}\n{path.read_text(encoding="utf-8-sig")}' for path in notices))
        backend(staged/'backend', temp)
        supported = [b['id'] for b in json.loads((ROOT/'catalog.json').read_text()) if b.get('runtime') == 'core']
        manifest = dict(version=1, builds=supported, core=core, launcher=launcher, backend=BACKEND,
                        policy=hashlib.sha256(policy.read_bytes()).hexdigest(), sha256=hashes)
        (staged/'runtime.json').write_text(json.dumps(manifest, indent=2)+'\n')
        if out.exists() or out.is_symlink():
            raise FileExistsError(out)
        staged.rename(out)
    print(f'Published {out}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--built', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    publish(args.built.resolve(), args.out.absolute())

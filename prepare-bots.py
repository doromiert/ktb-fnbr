"""Prepare the pinned CoreV2 source without touching a running KTB installation."""
from argparse import ArgumentParser
from pathlib import Path
import shutil
import subprocess as sp

root = Path(__file__).resolve().parent
patch = root/'patches/corev2.patch'
base = 'ca099f9f5dd3925057f490f380702a4f72d21da2'
hook = '8af6b4acae5a9388fd742b56fa79ece89d96f823'
parser = ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, default=root/'bot-build/src', help='dedicated source checkout')
parser.add_argument('--source', type=Path, help='existing CoreV2 git repository to fetch the pin from')
parser.add_argument('--minhook', type=Path, help='existing MinHook repository for offline builds')
profiles = parser.add_mutually_exclusive_group()
profiles.add_argument('--classic', action='store_true', help='build the KTB Season 1–10 server paired with Remix')
profiles.add_argument('--stock', action='store_true', help='clean matching tree for the stock client and redirect')
args = parser.parse_args()
src = args.out.resolve()
if args.classic:
    base = '1996ab25ba461037b0a60b6e1662cabf23d92394'
    patch = root/'patches/corev2-classic.patch'


def git(directory, *cmd, check=True, **kwargs):
    return sp.run(['git', '--no-replace-objects', '-C', directory, *cmd], check=check, **kwargs)


def checkout(directory, origin, revision):
    if not directory.exists() or not any(directory.iterdir()):
        directory.mkdir(parents=True, exist_ok=True)
        git(directory, 'init', '-q')
        git(directory, 'remote', 'add', 'origin', str(origin))
        git(directory, 'fetch', '--depth=1', '--no-tags', 'origin', revision)
        git(directory, 'checkout', '--quiet', '--detach', revision)
    current = git(directory, 'rev-parse', 'HEAD', capture_output=True, text=True).stdout.strip()
    if current != revision:
        raise SystemExit(f'Existing checkout at {directory} uses {current}. Choose a fresh --out directory.')


checkout(src, args.source.resolve() if args.source else 'https://github.com/PongooDev/CoreV2.git', base)
submodule = 'ThirdParty/MinHook'
if git(src, 'rev-parse', f'HEAD:{submodule}', capture_output=True, text=True).stdout.strip() != hook:
    raise SystemExit('Unexpected MinHook revision in this CoreV2 tree.')
if args.minhook:
    checkout(src/submodule, args.minhook.resolve(), hook)
else:
    git(src, 'submodule', 'update', '--init', '--recursive')

if args.stock:
    if git(src, 'status', '--porcelain', capture_output=True).stdout:
        raise SystemExit('Stock components require a clean --out directory.')
else:
    policy = root/('remix/WeaponBloomPolicy.inl' if args.classic else 'bot-build/policy/KtbBotPolicy.h')
    target = src/'FortniteGame/Source/FortniteGame/Private/Athena/AI'/policy.name
    if target.is_symlink() or (target.exists() and target.read_bytes() != policy.read_bytes()):
        raise SystemExit(f'Policy differs at {target}. Review the changes or choose a fresh --out directory.')
    if git(src, 'apply', '--reverse', '--check', patch, stderr=sp.DEVNULL, check=False).returncode:
        git(src, 'apply', '--check', patch)
        git(src, 'apply', patch)
    if not target.exists():
        shutil.copyfile(policy, target)
print('Prepared', 'stock components' if args.stock else 'KTB bots', 'in', src)

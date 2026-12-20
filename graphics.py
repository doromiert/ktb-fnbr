"""Bounded Gamescope profiles and a separate Windows render-scale picker."""
import json, os, re, shutil, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent
PROFILE = ROOT / 'graphics.local.json'
DEFAULT = dict(output=1080, mode='native', scale=100, sharp=15)
MODES = ('native', 'fsr', 'nis', 'linear', 'nearest', 'sgsr')
SCALES = (100, 85, 75, 67, 59, 50)
OUTPUTS = (1080, 1440, 2160)

def validate(p):
    if (not isinstance(p, dict) or set(p) != set(DEFAULT)
        or any(type(p[k]) is not int for k in ('output', 'scale', 'sharp'))
        or p['output'] not in OUTPUTS or p['mode'] not in MODES
        or p['scale'] not in SCALES or not 0 <= p['sharp'] <= 20):
        raise ValueError('Choose a supported resolution, filter and sharpness.')
    if (p['mode'] == 'native') != (p['scale'] == 100):
        raise ValueError('Use 100% for native and a lower resolution for scaling.')
    return p

def read():
    return validate(json.loads(PROFILE.read_bytes())) if PROFILE.exists() else DEFAULT.copy()

def atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as fp:
        fp.write(data)
    try:
        os.replace(fp.name, path)
    finally:
        Path(fp.name).unlink(missing_ok=True)

def save(p):
    atomic(PROFILE, json.dumps(validate(p)).encode())

def sizes(p):
    validate(p)
    height = p['output']
    width = height * 16 // 9
    scale = 2/3 if p['scale'] == 67 else p['scale']/100
    return width, height, round(width*scale/2)*2, round(height*scale/2)*2

def gamescope(p):
    w,h,x,y = sizes(p)
    mode = 'linear' if p['mode']=='native' else p['mode']
    return ['-W',str(w),'-H',str(h),'-w',str(x),'-h',str(y),'-F',mode,'--sharpness',str(20-p['sharp'])]

def windows_scale(ini, scale):
    if scale not in SCALES:
        raise ValueError('Unsupported render scale')
    data = ini.read_bytes()
    target = rb'(?im)^sg\.ResolutionQuality[ \t]*=[^\r\n]*'
    changed, count = re.subn(target, f'sg.ResolutionQuality={scale:.6f}'.encode(), data)
    if count != 1:
        raise ValueError('Expected one sg.ResolutionQuality setting. Start the game and save graphics settings first.')
    backup = ini.with_suffix('.ktb-backup.ini')
    if not backup.exists():
        shutil.copy2(ini, backup)
    atomic(ini, changed)

def windows():
    print('KTB | Unreal 3D resolution (Windows)\nClose Fortnite first. This edits the shared Fortnite user settings.')
    print('100 = native, 85 = light scaling, 75 = balanced, 67 = quality upscaling, 59 or 50 = performance')
    print('For NVIDIA Image Scaling, enable NIS in NVIDIA Control Panel, choose 100 here and select a lower fullscreen resolution in-game.')
    ini = Path(os.environ['LOCALAPPDATA'])/'FortniteGame/Saved/Config/WindowsClient/GameUserSettings.ini'
    print(ini)
    choice = input('Enter a percentage or press Enter to cancel: ').strip()
    if choice:
        windows_scale(ini, int(choice))
        print('Saved. A backup is beside GameUserSettings.ini.')

if __name__ == '__main__':
    if os.name == 'nt':
        windows()
    else:
        print(' '.join(gamescope(read())))

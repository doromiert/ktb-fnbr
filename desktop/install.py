"""One Linux desktop transfer. Only the trusted adjacent repository supplies code and URLs."""
import fcntl
import json
import os
from pathlib import Path
import shutil
import signal
import sys
import threading
from contextlib import contextmanager

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import manager


@contextmanager
def shared_lock(cache, key, action):
    # BuildPatch takes this same lock inside its Node worker. The Python
    # downloader and deleter must also serialize against local backups.
    if manager.items[key].get('format') == 'buildpatch' and action != 'delete':
        yield
        return
    path = cache/'native.lock'
    try:
        handle = path.open('x')
    except FileExistsError:
        raise RuntimeError('Another KTB transfer is active. If KTB crashed, close all KTB windows and remove only native.lock from ' + str(cache))
    try:
        yield
    finally:
        handle.close()
        path.unlink()


def check_inactive(key, proc=Path('/proc')):
    for entry in proc.iterdir():
        if not entry.name.isdecimal():
            continue
        try:
            if entry.stat().st_uid != os.getuid():
                continue
            command = (entry/'cmdline').read_bytes().lower().replace(b'\\', b'/')
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue
        if b'fortniteclient-win64-shipping.exe' in command and ('/cl-' + key + '/').encode() in command:
            raise RuntimeError('Close the running game and its servers before deleting this build.')


def transfer(root, key, action, output, job, proc=Path('/proc')):
    if key not in manager.items or not key.isdecimal() or action not in ('download', 'delete', 'clear'):
        raise ValueError('Unknown build or action.')
    root.mkdir(exist_ok=True, parents=True)
    # Archive downloads are isolated from the web manager. Both entry points
    # use native.lock when staging a BuildPatch transfer.
    cache = root/'cache'/'desktop'
    for folder in (root/'builds', root/'cache', cache):
        if folder.is_symlink():
            raise ValueError('Refusing to modify a linked builds or cache folder.')
        folder.mkdir(exist_ok=True)
    manager.root = root
    manager.paths = lambda k: (root/'builds'/('CL-'+k), cache/(k+'.7z'), cache/(k+'.work'))
    with (cache/'transfer.lock').open('a') as lock, shared_lock(cache, key, action):
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError('Another KTB transfer is active.')
        dest, archive, work = manager.paths(key)
        parts = manager.pieces(archive)
        if any(f.is_symlink() for f in (dest, archive, work, parts)):
            raise ValueError('Unexpected symbolic link in transfer paths.')
        if parts.is_dir() and any(not f.is_file() or f.is_symlink() for f in parts.iterdir()):
            raise ValueError('Unexpected entry in transfer cache.')
        if action == 'clear':
            if manager.items[key].get('format') == 'buildpatch':
                manager.run_patch(key, 'clear', job)
                if job.get('error'):
                    raise RuntimeError(job['error'])
                return
            manager.clear(archive)
            archive.unlink(missing_ok=True)
            return
        if action == 'delete':
            marker = dest/'.chapter1-managed'
            if marker.is_symlink() or not marker.is_file() or marker.read_text().strip() != key:
                raise RuntimeError('Only KTB-managed installations can be deleted.')
            check_inactive(key, proc)
        elif manager.items[key].get('format') != 'buildpatch':
            missing = [exe for exe in ('curl','bwrap','7zz') if not shutil.which(exe)]
            if missing:
                raise RuntimeError('Install the missing download tools: ' + ', '.join(missing))
        initial = manager.saved(archive) if action == 'download' else 0
        thread = threading.Thread(target=manager.run, args=(key,action,job))
        thread.start()
        while thread.is_alive():
            phase = job.get('phase')
            if phase:
                if phase == 'Verifying' or manager.items[key].get('format') == 'buildpatch':
                    done = job['done']
                elif phase == 'Downloading':
                    done = manager.saved(archive)
                else:
                    done = manager.size(archive)
                output({'phase': phase, 'bytes': done, 'initialBytes': initial, 'total': job.get('total'), 'connections': job.get('connections',0), 'source': job.get('source'),
                        'percent': job.get('percent') if phase == 'Extracting' else None})
            thread.join(0.35)
        if job.get('error'):
            raise RuntimeError(job['error'])
        if action == 'download' and not manager.valid(dest) and not job['stop']:
            raise RuntimeError('No valid build was installed.')


if __name__ == '__main__':
    def emit(msg):
        print(json.dumps(msg), flush=True)
    job = dict(phase='Starting', done=0, stop=False)
    signal.signal(signal.SIGTERM, lambda *_: job.update(stop=True))
    try:
        base, key, action = sys.argv[1:4]
        job['requested_connections'] = int(sys.argv[4]) if len(sys.argv)>4 else 8
        job['choice'] = sys.argv[5] if len(sys.argv)>5 else 'auto'
        job['fastest'] = sys.argv[6] if len(sys.argv)>6 else None
        if job['requested_connections'] < 1:
            raise ValueError('Use a positive whole number of connections.')
        root = Path(base).resolve()
        transfer(root, key, action, emit, job)
        dest, archive, _ = manager.paths(key)
        installed = manager.valid(dest)
        result = dict(complete=True, paused=bool(job['stop'] and not installed), installed=installed)
        if action == 'download' and result['paused']:
            result['savedBytes'] = manager.saved(archive)
        emit(result)
    except Exception as error:
        emit(dict(error=str(error)))
        sys.exit(1)

"""Private, network-free transfer tests. Never access a real installation."""
import hashlib
import json
import threading
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import install
import parallel

class Installer(unittest.TestCase):
    key = '3724489'

    def setUp(self):
        tmp = tempfile.TemporaryDirectory(dir='/tmp')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        os.environ['HOME'] = tmp.name
        self.proc = self.root/'proc'
        self.proc.mkdir()
        self.target = self.root/'builds'/('CL-'+self.key)
        self.cache = self.root/'cache/desktop'
        self.cache.mkdir(parents=True)
        self.archive = self.cache/(self.key+'.7z')
        self.messages = []

    def transfer(self, action):
        install.transfer(self.root,self.key,action,self.messages.append,dict(stop=False,done=0),self.proc)

    def test_concurrent_ranges_and_legacy_resume(self):
        data = bytes(range(251)) * 55000
        chunks = parallel.pieces(self.archive)
        chunks.mkdir()
        (chunks/'plan').write_text(json.dumps([0,len(data)//2,len(data)]))
        (chunks/'0.part').write_bytes(data[:103])
        (chunks/'1.part').write_bytes(data[len(data)//2:len(data)//2+97])
        self.assertEqual(parallel.saved(self.archive),200)
        for count in (12,1,8):
            plan,workers = parallel.plan_parts(self.archive,len(data),count)
            self.assertEqual(workers,count)
            self.assertEqual(parallel.saved(self.archive),200)
        barrier = threading.Barrier(12,timeout=5)
        requested = []
        class Curl:
            def __init__(self,args,stdout):
                start,end = map(int,args[args.index('-r')+1].split('-'))
                requested.append((start,end))
                if len(requested)<=12:
                    barrier.wait()
                stdout.write(data[start:end+1])
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def poll(self):return 0
        with patch.object(parallel.subprocess,'Popen',Curl):
            parallel.download(self.archive,dict(size=len(data),url='https://example.invalid'),dict(stop=False,requested_connections=12))
        self.assertEqual(sum(end-start+1 for start,end in requested),len(data)-200)
        self.assertEqual(self.archive.read_bytes(),data)
        self.assertFalse(chunks.exists())

    def test_default_and_invalid_connection_counts(self):
        for value in (0,-1,1.5,True):
            with self.assertRaises(ValueError):
                parallel.download(self.archive,dict(size=1),dict(requested_connections=value))
        with patch.object(parallel,'plan_parts',side_effect=InterruptedError) as plan:
            with self.assertRaises(InterruptedError):
                parallel.download(self.archive,dict(size=123),dict(stop=False))
            plan.assert_called_once_with(self.archive,123,8)

    def test_exact_marker_only(self):
        self.target.mkdir(parents=True)
        marker = self.target/'.chapter1-managed'
        for v in ('wrong',''):
            marker.write_text(v)
            with self.assertRaises(RuntimeError): self.transfer('delete')
        marker.unlink()
        (self.root/'marker').write_text(self.key)
        marker.symlink_to(self.root/'marker')
        with self.assertRaises(RuntimeError): self.transfer('delete')
        self.assertTrue(marker.exists())

    def test_active(self):
        self.target.mkdir(parents=True)
        (self.target/'.chapter1-managed').write_text(self.key)
        (self.proc/'42').mkdir()
        (self.proc/'42/cmdline').write_bytes(b'C:\\users\\steamuser\\Desktop\\CL-3724489\\FortniteGame\\FortniteClient-Win64-Shipping.exe\0-nullrhi')
        with self.assertRaisesRegex(RuntimeError,'running'): self.transfer('delete')
        self.assertTrue(self.target.exists())

    def test_linked_folder_and_bad_id(self):
        with self.assertRaises(ValueError):
            install.transfer(self.root,'../bad','delete',self.messages.append,{},self.proc)
        (self.root/'builds').symlink_to(self.cache)
        with self.assertRaises(ValueError): self.transfer('clear')

    def test_clear_keeps_build(self):
        self.target.mkdir(parents=True)
        self.archive.write_bytes(b'partial')
        self.transfer('clear')
        self.assertTrue(self.target.is_dir())
        self.assertFalse(self.archive.exists())

    @unittest.skipUnless(shutil.which('7zz') and shutil.which('bwrap'),'Linux installer tools required')
    def test_extract_verify_remove(self):
        for fmt in ('7z', 'zip'):
            with self.subTest(format=fmt):
                self.extract_and_remove(fmt)

    def extract_and_remove(self, fmt):
        fixture = self.root/f'data-{fmt}'
        (fixture/'Engine').mkdir(parents=True)
        exe = fixture/'FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe'
        exe.parent.mkdir(parents=True)
        exe.write_bytes(b'fixture')
        subprocess.run([shutil.which('7zz'),'a','-t'+fmt,str(self.archive),'Engine','FortniteGame'],cwd=fixture,check=True,stdout=subprocess.DEVNULL)
        data = self.archive.read_bytes()
        with patch.object(install.manager,'download',side_effect=AssertionError('unexpected network request')), patch.dict(install.manager.items[self.key],dict(size=len(data),sha1=hashlib.sha1(data).hexdigest(),url='https://example.invalid/build.'+fmt,expanded=7)):
            self.transfer('download')
            self.assertTrue(install.manager.valid(self.target))
            self.assertEqual((self.target/'.chapter1-managed').read_text(),self.key)
            self.transfer('delete')
            self.assertFalse(self.target.exists())
            self.archive.write_bytes(bytes(len(data)))
            with self.assertRaisesRegex(RuntimeError,'Checksum'): self.transfer('download')
            self.assertFalse(self.archive.exists())

if __name__ == '__main__': unittest.main()

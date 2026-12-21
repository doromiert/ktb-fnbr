"""Private, network-free transfer tests. Never access a real installation."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import install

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
        fixture = self.root/'data'
        (fixture/'Engine').mkdir(parents=True)
        exe = fixture/'FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe'
        exe.parent.mkdir(parents=True)
        exe.write_bytes(b'fixture')
        subprocess.run([shutil.which('7zz'),'a',str(self.archive),'Engine','FortniteGame'],cwd=fixture,check=True,stdout=subprocess.DEVNULL)
        data = self.archive.read_bytes()
        with patch.object(install.manager,'download',side_effect=AssertionError('unexpected network request')), patch.dict(install.manager.items[self.key],dict(size=len(data),sha1=hashlib.sha1(data).hexdigest())):
            self.transfer('download')
            self.assertTrue(install.manager.valid(self.target))
            self.assertEqual((self.target/'.chapter1-managed').read_text(),self.key)
            self.transfer('delete')
            self.assertFalse(self.target.exists())
            self.archive.write_bytes(bytes(len(data)))
            with self.assertRaisesRegex(RuntimeError,'Checksum'): self.transfer('download')
            self.assertFalse(self.archive.exists())

if __name__ == '__main__': unittest.main()

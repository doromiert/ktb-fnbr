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

    @unittest.skipUnless(shutil.which('node'), 'requires the optional web manager Node.js runtime')
    def test_buildpatch_web_manager_shares_resume_and_clear(self):
        self.key = '61568780'
        build = install.manager.items[self.key]
        stage = self.root/'builds'/('.ktb-CL-'+self.key+'.partial')
        stage.mkdir(parents=True)
        (stage/'owner').write_text(self.key)
        (stage/'state.json').write_text(json.dumps(dict(sha256=build['sha256'],bytes=12345)))
        install.manager.root = self.root
        self.assertEqual(install.manager.patch_saved(build),12345)
        self.transfer('clear')
        self.assertFalse(stage.exists())
        self.assertIsNone(install.manager.patch_saved(build))
        stage.mkdir()
        (stage/'owner').write_text('different')
        with self.assertRaisesRegex(RuntimeError,'Unexpected file'):
            self.transfer('clear')
        self.assertTrue(stage.is_dir())

    def test_buildpatch_never_enters_archive_extraction(self):
        self.key = '61568780'
        def fake(key,op,job):
            self.assertEqual((key,op),(self.key,'download'))
            job.update(phase='Verifying',done=32,total=100,stop=True)
        with patch.object(install.manager,'run_patch',side_effect=fake) as run, \
             patch.object(install.manager,'download',side_effect=AssertionError('unexpected archive')):
            self.transfer('download')
            run.assert_called_once()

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
                Path(args[args.index('--dump-header')+1]).write_text(f'HTTP/2 206\r\nContent-Range: bytes {start}-{end}/{len(data)}\r\n')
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

    def test_bad_range_is_discarded_before_retrying_inside_a_wrapper(self):
        data=b'archive'
        urls=['https://first.example/7z','https://second.example/zip']
        received=[]
        class Curl:
            def __init__(self,args,stdout):
                received.append((args[-1],args[args.index('-r')+1]))
                header=Path(args[args.index('--dump-header')+1])
                if args[-1]==urls[0]:
                    header.write_text('HTTP/2 200\r\n')
                    stdout.write(b'invalid')
                else:
                    header.write_text('HTTP/2 206\r\nContent-Range: bytes 63-69/150\r\n')
                    stdout.write(data)
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def poll(self):return 0
        job=dict(stop=False)
        record=dict(size=len(data),url=urls[0],routes=urls,backup=dict(url=urls[1],offset=63,size=150))
        with patch.object(parallel.subprocess,'Popen',Curl):
            parallel.download(self.archive,record,job)
        self.assertEqual(received,[(urls[0],'0-6'),(urls[1],'63-69')])
        self.assertEqual(self.archive.read_bytes(),data)
        self.assertEqual(job['source'],'second.example')

    def test_manual_choice_never_accepts_arbitrary_urls(self):
        record=install.manager.items['4019403']
        routes=install.manager.archive_routes(record,{'choice':'builds.rebootfn.org'})
        self.assertEqual(routes,['https://builds.rebootfn.org/windows-3.06.zip'])
        with self.assertRaisesRegex(ValueError,'Unknown download source'):
            install.manager.archive_routes(record,{'choice':'https://example.invalid/'})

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
        stale = fixture/'.egstore/bps/Install'
        (stale/'Engine').mkdir(parents=True)
        stale_client = stale/exe.relative_to(fixture)
        stale_client.parent.mkdir(parents=True)
        stale_client.write_bytes(b'unfinished')
        subprocess.run([shutil.which('7zz'),'a','-t'+fmt,str(self.archive),'Engine','FortniteGame','.egstore'],cwd=fixture,check=True,stdout=subprocess.DEVNULL)
        data = self.archive.read_bytes()
        with patch.object(install.manager,'download',side_effect=AssertionError('unexpected network request')), patch.dict(install.manager.items[self.key],dict(size=len(data),sha1=hashlib.sha1(data).hexdigest(),url='https://example.invalid/build.'+fmt,expanded=7)):
            with patch.object(install.manager,'scan_tree',side_effect=RuntimeError('Blocked scan')):
                with self.assertRaisesRegex(RuntimeError,'Blocked scan'): self.transfer('download')
            self.assertFalse(self.target.exists())
            self.assertTrue(self.archive.is_file())
            with patch.object(install.manager,'scan_tree') as scan:
                self.transfer('download')
                scan.assert_called_once()
            self.assertTrue(install.manager.valid(self.target))
            self.assertFalse((self.target/'.egstore').exists())
            self.assertEqual((self.target/exe.relative_to(fixture)).read_bytes(),b'fixture')
            self.assertEqual((self.target/'.chapter1-managed').read_text(),self.key)
            self.transfer('delete')
            self.assertFalse(self.target.exists())
            self.archive.write_bytes(bytes(len(data)))
            with self.assertRaisesRegex(RuntimeError,'Checksum'): self.transfer('download')
            self.assertFalse(self.archive.exists())

if __name__ == '__main__': unittest.main()

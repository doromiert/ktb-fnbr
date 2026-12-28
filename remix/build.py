#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Build KTB's Season 3 Remix client in a clean, disposable CoreV2 tree."""

import argparse
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tarfile
import tempfile


ROOT = Path(__file__).resolve().parents[1]
CORE = "1996ab25ba461037b0a60b6e1662cabf23d92394"
MINHOOK = "8af6b4acae5a9388fd742b56fa79ece89d96f823"
SUBMODULE = "ThirdParty/MinHook"
DEFAULT_OUT = ROOT / "desktop/local/host/KtbRemix.dll"


def fetch(directory, url, revision):
    subprocess.run(["git", "init", "--quiet", "--bare", directory], check=True)
    subprocess.run(["git", "-C", directory, "fetch", "--quiet", "--no-tags",
                    "--depth=1", url, revision], check=True)
    return directory


def archive(repository, revision, destination, work):
    # Archive the exact object even when the supplied working tree is dirty.
    archive_path = work / "source.tar"
    subprocess.run(["git", "--no-replace-objects", "-C", repository,
                    "-c", "core.autocrlf=false", "archive", "--format=tar",
                    "--output", archive_path, revision], check=True)
    with tarfile.open(archive_path) as source:
        source.extractall(destination, filter="data")
    archive_path.unlink()


def stage(work, source):
    if source is None:
        core = fetch(work / "core.git", "https://github.com/PongooDev/CoreV2.git", CORE)
        hook = fetch(work / "minhook.git", "https://github.com/TsudaKageyu/minhook.git", MINHOOK)
    else:
        core = source.expanduser().resolve(strict=True)
        hook = core / SUBMODULE
    revision = subprocess.check_output(
        ["git", "--no-replace-objects", "-C", core, "rev-parse", f"{CORE}:{SUBMODULE}"],
        text=True).strip()
    if revision != MINHOOK:
        raise ValueError(f"CoreV2 expects a different MinHook commit ({revision})")
    src = work / "src"
    archive(core, CORE, src, work)
    archive(hook, MINHOOK, src / SUBMODULE, work)

    client = src / "Client"
    for path in sorted((ROOT / "remix").glob("*.inl")):
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Expected a local source file: {path.name}")
        shutil.copyfile(path, client / path.name)
    for name in ("KtbRemix.inl", "PoiDuel.inl", "DuelJump.inl", "DuelCamera.inl", "DuelStreaming.inl", "DuelLevels.inl",
                 "GroundLoot.inl", "PostProcess.inl", "Profiles.inl",
                 "RunByDefault.inl", "SprintIntent.inl", "RequeueLayout.inl", "RequeueBar.inl",
                 "WeaponBloomPolicy.inl", "WeaponBloom.inl", "Client.vcxproj"):
        if not (client / name).is_file():
            raise ValueError(f"Missing client source: {name}")
    boot = client / "Boot.cpp"
    code = boot.read_bytes()
    newline = b"\r\n" if b"\r\n" in code else b"\n"
    for anchor, line in (
        (b'#include "pch.h"', b'#include "KtbRemix.inl"'),
        (b"        UFortPartyContext::StartAthenaPartyBar();", b"        KtbRemix::Start();"),
    ):
        if code.count(anchor + newline) != 1 or line in code:
            raise ValueError(f"Unexpected Client/Boot.cpp near {anchor!r}")
        code = code.replace(anchor + newline, anchor + newline + line + newline)
    boot.write_bytes(code)
    return src


def notices(src):
    sections = [
        (f"KTB Remix client, modified from CoreV2 {CORE}", src / "LICENSE"),
        (f"MinHook {MINHOOK}", src / SUBMODULE / "LICENSE.txt"),
        ("Memcury", src / "ThirdParty/Memcury/LICENSE"),
    ]
    return "\n\n".join(f"{title}\n\n{path.read_text(encoding='utf-8-sig')}"
                       for title, path in sections)


def compile_client(work, src, sdk):
    if sdk is None:
        subprocess.run(["msbuild", "Client/Client.vcxproj", "/m", "/nologo", "/v:minimal",
                        "/p:Configuration=Release", "/p:Platform=x64",
                        f"/p:SolutionDir={src}\\"], cwd=src, check=True)
        return src / "x64/Release/CoreClient.dll"

    (work / "sdk").symlink_to(sdk.expanduser().resolve(strict=True), target_is_directory=True)
    try:
        subprocess.run([sys.executable, ROOT / "bot-build/build.py", "--client"],
                       cwd=work, check=True)
    except subprocess.CalledProcessError:
        # The cross-compiler writes per-file logs in the temporary tree.
        for log in sorted(work.rglob("*.log")):
            if log.stat().st_size:
                print(log.name, log.read_text(errors="replace")[-4000:], file=sys.stderr)
        raise
    return work / "KtbRemix.dll"


def check_dll(path):
    with path.open("rb") as f:
        if f.read(2) == b"MZ":
            f.seek(60)
            offset = int.from_bytes(f.read(4), "little")
            f.seek(offset)
            header = f.read(26)
            if len(header) == 26:
                sig, machine, flags, magic = struct.unpack("<4sH16xHH", header)
                if sig == b"PE\0\0" and machine == 0x8664 and flags & 0x2000 and magic == 0x20B:
                    return
    raise ValueError(f"Expected a Windows x64 DLL at {path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, help="Local CoreV2 checkout with MinHook initialized")
    parser.add_argument("--sdk", type=Path, help="Cross-compile using this xwin SDK and clang/lld-link")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Destination DLL path")
    parser.add_argument("--check", action="store_true", help="Validate sources without compiling or publishing")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="ktb-remix-") as directory:
        work = Path(directory).resolve()
        src = stage(work, args.source)
        licenses = notices(src)
        print(f"Staged CoreV2 {CORE} and MinHook {MINHOOK}", flush=True)
        if args.check:
            return
        client = compile_client(work, src, args.sdk)
        check_dll(client)
        target = args.out.expanduser().absolute()
        target.parent.mkdir(parents=True, exist_ok=True)
        # Move only complete files into place, even when the scratch tree
        # and the packaging directory reside on different filesystems.
        with tempfile.TemporaryDirectory(dir=target.parent) as temp:
            dll = Path(temp) / "KtbRemix.dll"
            note = Path(temp) / "KtbRemix.NOTICES.txt"
            shutil.copyfile(client, dll)
            note.write_text(licenses, encoding="utf-8", newline="\n")
            dll.replace(target)
            note.replace(target.with_suffix(".NOTICES.txt"))
        print(f"Built {target}")


if __name__ == "__main__":
    main()

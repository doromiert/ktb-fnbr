#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Prepare a separate header overlay for one reviewed Radarnite server revision."""

import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
REVISION = "c03fc8ff14a8403faad07315b6e9d159cbbe2f28"
DIGEST = "822d00f8c959611d5b19d4caa0101e69a4f4973dbec7859b194fe22576ebbaa2"


def stage(source: Path, destination: Path) -> None:
    data = source.read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError(f"Unrecognized bots.h. Use an unmodified server checkout at {REVISION}.")
    # Keep git apply outside the caller's repository, even for an output
    # directory inside a checkout. Apply only the reviewed, pinned patch.
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(f"Choose a new output directory: {destination}")
    with tempfile.TemporaryDirectory(prefix="ktb-14-") as work:
        root = Path(work)
        (root / "bots.h").write_bytes(data)
        subprocess.run(["git", "apply", "--unidiff-zero", "--whitespace=error",
                        str(HERE / "steering.patch")], cwd=root, check=True)
        for header in (HERE / "KtbRadarnitePolicy.h", HERE.parents[1] / "policy/KtbBotPolicy.h"):
            shutil.copyfile(header, root / header.name)
        shutil.copytree(root, destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bots", type=Path, help="Original Project Reboot 3.0/bots.h")
    parser.add_argument("output", type=Path, help="New directory for the three source headers")
    args = parser.parse_args()
    try:
        stage(args.bots, args.output)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")

#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Prepare a source overlay for the two reviewed Velora bot evaluators."""
import argparse
import hashlib
from pathlib import Path
import shutil
import tempfile

HERE = Path(__file__).resolve().parent
REVISION = "afea5485126224423d2217f487160aedbc3f71c3"
AI = Path("Velora/FortniteGame/Source/FortniteAIServer/Private/Athena/AI")
CHANGES = {
    "Heal": (
        "4c11ca2a8005ac2ae721302fca6f82aa90dff6cd6f5d7f607ea6493465c86ff7",
        "    if (bIsSafe)\n    {\n        auto ShieldItemTagQuery",
        """    if (KtbVelora::DeferHeal(BotController, bIsSafe, BotPawn->GetHealth()))
    {
        bOutCanRetry = true;
        return nullptr;
    }

"""),
    "ReloadWeapon": (
        "7942af0f38324d4282ac6801da94b2c1c3969548a20db0e505f6d887647e0de1",
        "            UpdateExecutionStatus(BlackboardComp, EExecutionStatus::ExecutionAllowed);\n            return;",
        """            if (KtbVelora::KeepLoadedWeapon(BotController, Weapon->GetMagazineAmmoCount()))
            {
                UpdateExecutionStatus(BlackboardComp, EExecutionStatus::ExecutionDenied);
                return;
            }
"""),
}
INCLUDES = """#include "Athena/AI/FortBotTargetHandler.h"
#include "Engine/World.h"
#include "Math/Vector.h"
#include "KtbVeloraPolicy.h"
"""


def stage(source: Path, destination: Path) -> None:
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(f"Choose a new output directory: {destination}")
    with tempfile.TemporaryDirectory(prefix="ktb-velora-") as tmp:
        output = Path(tmp) / AI
        output.mkdir(parents=True)
        for key, (digest, anchor, code) in CHANGES.items():
            filename = f"FortAthenaAIBotEvaluator_{key}.cpp"
            original = (source / AI / filename).read_bytes().replace(b"\r\n", b"\n")
            if hashlib.sha256(original).hexdigest() != digest:
                raise ValueError(f"Unexpected {filename}. Use an unmodified checkout at {REVISION}.")
            text = original.decode("utf8")
            if text.count(anchor) != 1:
                raise ValueError(f"Expected a single {key} decision.")
            point = text.index("\n", text.rindex("#include ")) + 1
            text = text[:point] + INCLUDES + text[point:]
            (output / filename).write_bytes(text.replace(anchor, code + anchor).encode("utf8"))
        for header in (HERE / "KtbVeloraPolicy.h", HERE.parents[1] / "policy/KtbBotPolicy.h"):
            shutil.copyfile(header, output / header.name)
        shutil.copyfile(HERE / "LICENSE.velora", Path(tmp) / "LICENSE.velora")
        shutil.copytree(tmp, destination)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Velora repository root")
    parser.add_argument("output", type=Path, help="New directory for the source overlay")
    args = parser.parse_args()
    try:
        stage(args.source, args.output)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")

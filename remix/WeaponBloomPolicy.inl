// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include "Containers/UnrealString.h"

namespace KtbRemix::WeaponBloom
{
    inline constexpr float AngleScale = .75f;

    // Both the client and the bot server use the CL-4019403 definition name,
    // independent of rarity or display language. This also excludes non-guns.
    inline bool Eligible(const FString& name)
    {
        // Shotguns and snipers (including the hunting rifle) have their own
        // families. Exclude both the minigun (LMG) and light machine gun (LMGSaw).
        if (name.StartsWith(L"WID_Assault_")) return !name.StartsWith(L"WID_Assault_LMG");
        // The regular, suppressed and PDW SMGs are AutoHeavy variants. The
        // tactical SMG is Scavenger. Suppressed pistols are still SemiAuto.
        if (name.StartsWith(L"WID_Pistol_"))
            return !name.StartsWith(L"WID_Pistol_AutoHeavy") && !name.StartsWith(L"WID_Pistol_Scavenger_");
        return name.StartsWith(L"WID_DualPistol_") || name.StartsWith(L"WID_Launcher_") ||
            name.StartsWith(L"WID_RC_Rocket_") || name.StartsWith(L"WID_Explosive_Crossbow_");
    }
}

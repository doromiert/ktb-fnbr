// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include "KtbBotPolicy.h"

// Use the same perception checks as Velora's aim evaluator. An actor handle
// alone can be a last-known position, an obstacle or an unconfirmed threat.
namespace KtbVelora
{
template<class Controller>
float SeenRange(Controller* Bot)
{
    auto Target = Bot ? Bot->GetCurrentTarget() : nullptr;
    if (!Target) return -1.f;
    auto Info = Bot->GetTargetHandler().FindTargetInfo(Target);
    if (!Info || Info->GetPerceptionState() != EPerceptionState::Threat_Seeing) return -1.f;
    auto World = Bot->GetWorld();
    const float* Rates = Bot->GetSightRates();
    if (!World || !Rates || !(Info->GetSightAlpha(World->GetTimeSeconds(), Rates) >= .5f)) return -1.f;
    return Bot->EvaluateDistanceToTarget(Target, nullptr, FVector(0.f, 0.f, 0.f));
}

template<class Controller>
bool DeferHeal(Controller* Bot, bool SafeFromStorm, float Health)
{
    // Let the server decide emergency heals and storm survival. At selection
    // time we don't know the item, so use the shortest commitment in KTB.
    if (!SafeFromStorm || Health <= 40.f) return false;
    const float Range = SeenRange(Bot);
    return Range >= 0.f && KtbBotPolicy::HealRisk(0.f, Range, 2.f, 0.f, false);
}

template<class Controller>
bool KeepLoadedWeapon(Controller* Bot, int Loaded)
{
    if (Loaded <= 0) return false;
    const float Range = SeenRange(Bot);
    // This callback has no per-player memory. Only the current confirmed
    // sighting can defer a top-up, and only inside KTB's normal pressure range.
    const bool Close = Range >= 0.f && KtbBotPolicy::PressureWindow(0.f, 1.f, Range);
    return KtbBotPolicy::KeepMagazine(0.f, Close, Range >= 0.f, false);
}
}

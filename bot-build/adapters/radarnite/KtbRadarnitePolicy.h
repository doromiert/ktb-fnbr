// SPDX-License-Identifier: GPL-3.0-only
// Adapter for the observations available to Radarnite's 14.x ground steering.
#pragma once
#include "KtbBotPolicy.h"

namespace KtbRadarnite
{
struct HealthHistory
{
    float previous = -1.f;
    double hitAt = -1.0;

    // Sample on each steering decision, including quiet ticks. Health, unlike
    // shields and weapon counts, is available in this version of the callback.
    float observe(float health, double now)
    {
        if (now < hitAt) hitAt = -1.0;
        if (previous > health) hitAt = now;
        previous = health;
        float age = hitAt < 0.0 ? -1.f : static_cast<float>(now - hitAt);
        return KtbBotPolicy::BotFear(.5f, health, 0.f, age, 0);
    }
};

inline constexpr float spacing(bool melee, float fear)
{
    return melee ? 150.f : KtbBotPolicy::RivalSpacing(fear, 800.f);
}

// Keep the original hard sight radius even for the current target. Unknown
// human proximity, attacker and downed state contribute no bias.
inline constexpr float threat(float distance, bool current)
{
    if (!(distance >= 0.f && distance < 6000.f)) return 6000.f;
    return KtbBotPolicy::ThreatCost(distance, -1.f, false, false, false, current);
}

inline constexpr bool canTake(float distance, float dz)
{
    return distance >= 0.f && distance < 200.f &&
           KtbBotPolicy::WalkArrived(distance, dz, 200.f);
}

// The upstream inventory check already restricts this pass to a gun or
// ammunition for a gun the pawn owns. No other pickup is treated as ammo.
inline constexpr bool inSearch(float distance, float dz)
{
    return distance >= 0.f && distance < 5000.f && dz > -600.f && dz < 600.f &&
           (distance >= 200.f || KtbBotPolicy::SameWalkLevel(dz));
}

inline constexpr float travel(float distance, float dz, bool ranged)
{
    float height = dz < 0.f ? -dz : dz;
    return KtbBotPolicy::PickupTravelCost(distance, height, false, ranged, !ranged, false);
}
} // namespace KtbRadarnite

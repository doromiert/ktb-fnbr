// SPDX-License-Identifier: GPL-3.0-only
#include <cassert>

enum class EPerceptionState { Threat_Seeing, Threat_LKP };
struct FVector { FVector(float, float, float) {} };
struct Observation
{
    EPerceptionState state = EPerceptionState::Threat_Seeing;
    float alpha = .5f, distance = 2200.f;
    bool target = true, seen = true, world = true, rates = true;
    int probes = 0;
    Observation* GetCurrentTarget() { return target ? this : nullptr; }
    Observation& GetTargetHandler() { return *this; }
    Observation* FindTargetInfo(Observation*) { return seen ? this : nullptr; }
    EPerceptionState GetPerceptionState() const { return state; }
    Observation* GetWorld() { return world ? this : nullptr; }
    float GetTimeSeconds() const { return 73.f; }
    const float* GetSightRates() const { return rates ? &alpha : nullptr; }
    float GetSightAlpha(float now, const float* sight) const
    {
        assert(now == 73.f && sight == &alpha);
        return alpha;
    }
    float EvaluateDistanceToTarget(Observation*, float*, const FVector&) { ++probes; return distance; }
};
#include "KtbVeloraPolicy.h"

#ifdef KTB_STAGED_DECISIONS
struct Pawn { float hp; float GetHealth() const { return hp; } };
struct Gun { int loaded; int GetMagazineAmmoCount() const { return loaded; } };
enum class EExecutionStatus { ExecutionAllowed, ExecutionDenied };
static void UpdateExecutionStatus(EExecutionStatus* status, EExecutionStatus next) { *status = next; }
static Pawn* heal(Observation* BotController, Pawn* BotPawn, bool bIsSafe, bool& bOutCanRetry)
{
#include "Heal.inc"
    return BotPawn;
}
static void reload(Observation* BotController, Gun* Weapon, EExecutionStatus* BlackboardComp)
{
#include "ReloadWeapon.inc"
    UpdateExecutionStatus(BlackboardComp, EExecutionStatus::ExecutionAllowed);
}
#endif

int main()
{
    using namespace KtbVelora;
    Observation obs;
    assert(!DeferHeal(&obs, false, 80.f) && !DeferHeal(&obs, true, 40.f));
    assert(!KeepLoadedWeapon(&obs, 0) && obs.probes == 0);
    for (auto flag : {&obs.target, &obs.seen, &obs.world, &obs.rates})
    {
        *flag = false;
        assert(!DeferHeal(&obs, true, 75.f) && !KeepLoadedWeapon(&obs, 12));
        *flag = true;
    }
    obs.state = EPerceptionState::Threat_LKP;
    assert(!DeferHeal(&obs, true, 75.f) && !KeepLoadedWeapon(&obs, 12));
    obs.state = EPerceptionState::Threat_Seeing;
    obs.alpha = .49f;
    assert(!DeferHeal(&obs, true, 75.f) && !KeepLoadedWeapon(&obs, 12) && !obs.probes);
    obs.alpha = .5f;
    obs.distance = 2770.f;
    assert(DeferHeal(&obs, true, 75.f));
    obs.distance = 2771.f;
    assert(!DeferHeal(&obs, true, 75.f));
    obs.distance = 4500.f;
    assert(KeepLoadedWeapon(&obs, 1));
    obs.distance = 4501.f;
    assert(!KeepLoadedWeapon(&obs, 12));
#ifdef KTB_STAGED_DECISIONS
    obs.distance = 1500.f;
    bool retry = false;
    Pawn pawn{75.f};
    assert(!heal(&obs, &pawn, true, retry) && retry);
    retry = false;
    assert(heal(&obs, &pawn, false, retry) == &pawn && !retry);
    Gun gun{4};
    auto status = EExecutionStatus::ExecutionAllowed;
    reload(&obs, &gun, &status);
    assert(status == EExecutionStatus::ExecutionDenied);
    gun.loaded = 0;
    reload(&obs, &gun, &status);
    assert(status == EExecutionStatus::ExecutionAllowed);
#endif
}

// SPDX-License-Identifier: GPL-3.0-only
// KTB player bot decisions. Source derived from KTB's CoreV2 bot changes.
// No engine, game objects, global match state, platform headers or runtime ABI.
// Distances use centimetres. Times use seconds on the match clock.
#pragma once
#include <initializer_list>

namespace KtbBotPolicy
{
// A storey is 384 cm. Allow for the pawn origin, floor traces and small steps.
static constexpr bool SameWalkLevel(float Dz)
{
    return Dz > -220.f && Dz < 220.f;
}

static constexpr bool WalkArrived(float Flat, float Dz, float Radius)
{
    return Flat <= Radius && SameWalkLevel(Dz);
}

// Prefer the shallowest supported turn and stay on that side on a tie.
template<class Supported>
static float EdgeTurn(float Side, Supported Safe)
{
    const float First = Side < 0 ? -1.f : 1.f;
    for (float Angle : { 50.f, 80.f, 105.f, 135.f })
    {
        if (Safe(First * Angle)) return First * Angle;
        if (Safe(-First * Angle)) return -First * Angle;
    }
    return Safe(180.f) ? 180.f : 0.f;
}

// Only shorten recovery on the level where this bot touched down. A floor below the first hole is off limits.
static constexpr bool NearTouchdown(float Age, float Distance, float HeightChange)
{
    return Age >= 2.f && Age <= 45.f && Distance <= 1800.f && HeightChange >= -145.f && HeightChange <= 145.f;
}
static constexpr bool SafeRoofLanding(float Drop, float NormalZ, float AboveGoal)
{
    return Drop >= 250.f && Drop <= 768.f && NormalZ >= .72f && AboveGoal >= -300.f;
}
static constexpr bool CanClearObstacle(bool Structural, bool SolidWall, bool Door, bool Storm)
{
    return !Door && (!Structural || (Storm && SolidWall));
}

// For an unhurt player with one gun and no shield, the panel controls the
// fraction of temperaments willing to initiate at ordinary engagement range.
static constexpr float BotFear(float Baseline, float Health, float Shield, float SinceHit, int Guns)
{
    const float Injury = Health < 100.0f ? (100.0f - Health) * 0.004f : 0.0f;
    const float Shock = SinceHit >= 0.0f && SinceHit < 10.0f ? (10.0f - SinceHit) * 0.026f : 0.0f;
    const float Prepared = (Shield > 100.0f ? 100.0f : Shield) * 0.001f + (Guns >= 2 ? 0.035f : 0.0f);
    const float Value = Baseline + Injury + Shock - Prepared;
    return Value < 0.0f ? 0.0f : Value > 1.0f ? 1.0f : Value;
}

// The human's vicinity sets the pace, not the identity of the preferred victim.
// Full effect in the immediate area, taper through 80 m to ambient at 140 m.
static constexpr float LocalAction(float HumanDistance)
{
    if (HumanDistance < 0.0f) return 0.0f;
    if (HumanDistance < 4000.0f) return 1.0f;
    if (HumanDistance >= 14000.0f) return 0.0f;
    return (14000.0f - HumanDistance) / 10000.0f;
}

// SafeZonePhase is the current circle, starting at 1. Holding and shrinking
// are two steps of the same circle. Increase aggression only on the next one.
static constexpr float StormAggression(int Circle, bool LateGame)
{
    const int Completed = Circle <= 1 ? 0 : Circle >= 8 ? 7 : Circle - 1;
    const float Scale = (55 + 15 * Completed) / 100.f;
    return LateGame && Scale < 1.f ? 1.f : Scale;
}

static constexpr float BotAggression(float Distance, float HumanDistance, int Dial, bool LateGame, bool Gunfire = false, float Scale = 1.f)
{
    if (Dial <= 0) return 0.0f;
    const float Local = LocalAction(HumanDistance);
    const float Range = HumanDistance / 9500.0f;
    const float Proximity = HumanDistance < 0.0f ? 1.0f : 0.10f + 0.90f / (1.0f + Range * Range);
    const float Base = Dial / (70.0f + Dial * 0.30f);
    const float Close = Distance < 2000.0f ? (2000.0f - Distance) * 0.000115f : 0.0f;
    const float Far = Distance > 4000.0f ? (Distance - 4000.0f) / 4500.0f : 0.0f;
    const float Join = Gunfire && Distance < 8500.0f ? (0.09f * Proximity + 0.27f * Local) * (1.0f - Distance / 10000.0f) : 0.0f;
    const float LocalBudget = (Dial < 10 ? Dial * 0.1f : 1.0f) * Local;
    const float Threshold = Scale * ((Base + Close + (LateGame ? 0.32f : 0.0f)) * Proximity + 0.42f * LocalBudget + Join) / (1.0f + Far);
    const float Willing = LateGame ? Threshold + .32f * Base + .24f * LocalBudget : Threshold;
    return Willing > 1.0f ? 1.0f : Willing;
}

// Baseline for distant exchanges. Nearby fights also check visibility below.
static constexpr float DistantFight(float Range, bool Late)
{
    if (Late || Range <= 9000.f) return 0.f;
    return Range >= 18000.f ? 1.f : (Range - 9000.f) / 9000.f;
}

// Only gate new AI-vs-AI encounters. A stable pair preference avoids rolling
// every perception tick until even the most cautious bot inevitably attacks.
// Distances in cm. Increase roaming aggression with storm progress.
static constexpr float InitiationRange(float HumanDistance, float StormScale, bool Late)
{
    if (Late || HumanDistance <= 9000.f) return 1.f;
    const float Radius = 9000.f * (StormScale < .55f ? 1.f : StormScale / .55f);
    const float Extra = (HumanDistance - 9000.f) / Radius;
    return 1.f / (1.f + Extra * Extra);
}

// Compare the same temperament with the storm-adjusted fight drive. Injury
// and incoming fire raise Fear. Nearby fights and later circles favor standing.
static constexpr bool WantsWithdrawal(float Fear, float StormScale, float Remote, bool Late, int Dial = 10)
{
    const float DialBias = Dial < 10 ? (Dial - 10) * .012f : (Dial - 10) * .0025f;
    const float Resolve = .34f + .56f * StormScale + DialBias - .26f * Remote;
    return !Late && Fear > Resolve;
}

static constexpr float EncounterPreference(unsigned A, unsigned B, float Baseline)
{
    unsigned Key = A * 2654435761u + B * 2246822519u + static_cast<unsigned>(Baseline * 65535.f);
    Key ^= Key >> 16;
    Key *= 0x7feb352du;
    Key ^= Key >> 15;
    return static_cast<float>(Key & 65535u) / 65536.f;
}

// Only opposing AI use this pacing signal. The observer check never feeds
// a bot's target selection with a player position or a new sighting.
static constexpr bool InObserverCone(float Range, float Forward)
{
    return Range >= 0 && Range <= 9000.f && (Range <= 1200.f || Forward >= .57f);
}

static constexpr float ExchangeDistance(float Range, bool Watched, bool Late, int Phase)
{
    if (Range < 0 || Late) return 0.f;
    if (Watched || Phase >= 5) return DistantFight(Range, Late);
    const float Hidden = .5f + .5f * (Range < 9000.f ? Range / 9000.f : 1.f);
    return Phase <= 3 ? Hidden : .5f * (Hidden + DistantFight(Range, Late));
}

// Interpolate over the whole circle, including the hold. A new circle
// should not instantly release every fight the previous one was slowing.
static constexpr float FieldTarget(int Phase, float Progress)
{
    const float T = Progress < 0 ? 0.f : Progress > 1 ? 1.f : Progress;
    if (Phase < 1) return 1.f;
    if (Phase == 1) return 1.f - .12f * T;
    if (Phase == 2) return .88f - .17f * T;
    if (Phase == 3) return .71f - .20f * T;
    if (Phase == 4) return .51f - .22f * T;
    return 0.f;
}

struct FFieldPace
{
    int Peak = 0, Circle = -1;
    float Since = 0, Pressure = 0;

    constexpr void Update(int Phase, int Alive, float Now, float Finish)
    {
        if (Alive > Peak) Peak = Alive;
        if (Phase != Circle) { Circle = Phase; Since = Now; }
        Pressure = 0;
        if (Phase >= 5 || Alive <= 10 || Peak <= 0) return;
        const float Progress = Finish > Since ? (Now - Since) / (Finish - Since) : .5f;
        const float Behind = FieldTarget(Phase, Progress) - float(Alive) / Peak;
        Pressure = Behind <= 0.f ? 0.f : Behind >= .10f ? 1.f : Behind * 10.f;
    }

    constexpr float Initiation(float Remote) const
    {
        if (Remote <= 0 || Circle >= 5) return 1.f;
        const float Limit = Circle <= 2 ? .62f : Circle == 3 ? .73f : .89f;
        return 1.f - Remote * (1.f - Limit * (1.f - .84f * Pressure));
    }

    constexpr float Tempo() const
    {
        if (Circle >= 5) return 1.f;
        const float Base = Circle <= 2 ? 2.8f : Circle == 3 ? 2.2f : 1.5f;
        return Base * (1.f + 1.2f * Pressure);
    }
};

struct FExchangePace
{
    float Resume = 0;
    int Rounds = 0;
    constexpr bool Waiting(float Now, float Remote) const { return Remote > 0 && Now < Resume; }
    constexpr void Fired(float Now, float Remote, float Caution, bool Heavy, float Tempo = 1.f)
    {
        if (Remote <= 0) { Resume = 0; Rounds = 0; return; }
        ++Rounds;
        if (Heavy || (Tempo > 1.f && Remote >= .5f) || Rounds >= (Caution < .35f ? 3 : 2))
        {
            Resume = Now + Remote * Tempo * (1.8f + 1.6f * Caution);
            Rounds = 0;
        }
    }
};

// Centimeters. Fear changes spacing, not awareness of a nearby armed rival.
// Away from the human fight, keep the smaller personal-space radius.
static constexpr bool CloseRival(float Distance, float HumanDistance, int Dial, bool Down, bool Armed, bool Shooting, bool Late = false)
{
    return Dial > 0 && !Down && (Armed || Shooting)
        && Distance <= 600.0f + 400.0f * LocalAction(HumanDistance) - 370.f * DistantFight(HumanDistance, Late);
}

static constexpr bool BreakDamageFocus(float RivalDistance, float AttackerDistance)
{
    return RivalDistance < 0.65f * AttackerDistance;
}

static constexpr float RivalSpacing(float FearLevel, float Usual)
{
    return FearLevel > 0.60f ? Usual + (1000.0f - Usual) * ((FearLevel - 0.60f) / 0.40f) : Usual;
}

static constexpr float ThreatCost(float Distance, float HumanDistance, bool IsBot, bool Shooting, bool Down, bool Previous)
{
    const float Local = LocalAction(HumanDistance);
    const float Weight = IsBot ? (Shooting ? 0.76f - 0.20f * Local : 1.0f - 0.15f * Local) : 1.0f;
    const float Stay = Previous ? (IsBot ? 0.70f : 0.70f + 0.18f * Local) : 1.0f;
    return (Distance * Weight + (Down ? 2000.0f : 0.0f)) * Stay;
}

// One scan feeds several search radii in a tick. Rank rooms before route progress,
// retaining a distant fallback for the later 50 m search when the room is empty.
static constexpr float RoomSweep(bool Armed)
{
    return Armed ? 950.f : 350.f;
}
static constexpr float LocalSearchRadius(bool Armed, int Index)
{
    return Armed ? (Index % 3 == 0 ? 1100.f : 2100.f) : 1500.f;
}
static constexpr int ReserveGoal(float Caution, bool Ambush, bool Forts)
{
    return 320 + int(Caution * 220.f) + (Ambush ? 60 : 0) + (Forts ? 80 : 0);
}
static constexpr float ScoutInterval(float Caution, bool Ambush)
{
    return 18.f - 6.f * Caution - (Ambush ? 4.f : 0.f);
}
static constexpr float PropCost(float Distance, float Durability, float Yield, float Alignment, bool Travelling)
{
    // Do not turn a rotation into a long detour for a low-yield prop.
    if (Durability <= 0 || Yield <= 0 || (Travelling && Distance > 230 && Alignment < .35f))
        return 1.e9f;
    return (140.f + Distance + Durability * 1.5f) / (Yield > 65.f ? 65.f : Yield);
}
static constexpr float ContainerCost(float Range, float Height, bool Chest, bool Armed, float Radius, float RouteWeight, float RoomCost = 1.f)
{
    const bool InRoom = Range <= RoomSweep(Armed) && Height < 250.f;
    const float Band = Range > Radius ? 3.f : InRoom ? (Chest ? 0.f : 1.f) : 2.f;
    const float Travel = (Range + 1.35f * Height) * (Chest ? .62f : 1.f);
    // Keep cost within its band even if the route strongly favors a distant destination.
    const float Weight = InRoom || Range <= 2500.f ? 1.f : RouteWeight;
    return Band + Travel / (Travel + 1000.f * Weight / RoomCost);
}

// Tactics use the same fear roll for the entire life, independently of aim skill.
static constexpr float OpeningCost(float Cost, bool Busy, bool Hurt, bool Distracted, float Caution)
{
    const float Benefit = (Busy ? .28f : 0.f) + (Hurt ? .13f : 0.f) + (Distracted ? .19f : 0.f);
    return Cost * (1.f - Benefit * (1.f - .25f * Caution));
}
static constexpr float GuessSeconds(float Age)
{
    return Age <= 0 ? 0 : Age < .8f ? Age * (1.f - .625f * Age) : .4f;
}
static constexpr bool LosingFight(float EffectiveHealth, float Caution, float SinceHit)
{
    return EffectiveHealth < 35.f + 36.f * Caution && SinceHit < 3.f;
}
static constexpr float NoiseRange(bool Build, bool Chest, bool Heal, bool Running)
{
    return Build ? 2550.f : Chest ? 1850.f : Heal ? 900.f : Running ? 1350.f : 0.f;
}
static constexpr bool TakeCover(float Distance, bool Losing, bool Reload, float Caution)
{
    return Distance > (Losing ? 350.f : 650.f) && Distance < 5500.f && (Losing || Reload || Caution > .25f);
}
// The player building grid: 512 uu cells, 384 uu a level.
static constexpr float BuildingCellSize = 512.0f;
static constexpr float BuildingLevelHeight = 384.0f;
// A short commitment to plausible cover, bounded by the original sight memory.
static constexpr bool PressureWindow(float Age, float Memory, float Distance, bool Final = false)
{
    return Age >= 0 && Age < Memory && Age <= (Final ? 6.f : 4.f) && Distance <= (Final ? 9000.f : 4500.f);
}
static constexpr bool PressurePiece(bool Built, bool Friendly, bool Wall, bool Door, float FromUs, float FromEnemy)
{
    if (Friendly || Door) return false;
    return Built ? FromUs < 2 * BuildingCellSize || FromEnemy < 3 * BuildingCellSize
                 : Wall && (FromUs < BuildingCellSize || FromEnemy < 2 * BuildingCellSize);
}
// Local fights can spend a longer burst on a player build. A sound can extend
// sight memory, but regular map walls and distant duels keep the shorter window.
static constexpr bool BuildPressureWindow(float Age, float Memory, float Range, bool Final, bool HearingHeal, bool Remote)
{
    if (Remote) return PressureWindow(Age, Memory, Range, Final);
    return Age >= 0.f && Age < Memory && Age <= (HearingHeal ? 10.f : Final ? 6.f : 5.5f)
        && Range <= (Final ? 9000.f : 6500.f);
}
static constexpr bool KeepMagazine(float Age, bool Local, bool Remembered, bool Pressuring)
{
    // ManageWeapon runs before the first obstruction trace on loss of sight.
    return Pressuring || (Local && Remembered && Age >= 0.f && Age < .65f);
}
static constexpr float BreachHold(float Interval, bool Urgent)
{
    // Keep trigger presses short and never change the gun's refire interval.
    const float Burst = Interval * (Urgent ? 7.5f : 5.5f);
    return Burst > 1.15f ? 1.15f : Burst;
}
static constexpr bool LookForSupport(float Height, float Range, bool Seen, bool Remote, bool Final = false)
{
    if (Final) return !Remote && Range >= 325.f && Range <= 9000.f && Height >= .75f * BuildingLevelHeight;
    return !Remote && Range >= BuildingCellSize && Range <= 4500.f
        && Height >= (Seen ? 2.f : .85f) * BuildingLevelHeight;
}
static constexpr float SupportCost(float Drop, float Across, float Health, bool Final = false)
{
    if (Drop < .70f * BuildingLevelHeight || Across > (Final ? 4.5f : 2.5f) * BuildingCellSize || Health <= 0.f) return 1.e9f;
    return Across * .25f + Health * 2.f - Drop * .5f;
}
static constexpr bool ResetReaction(bool Changed, bool Visible, float Gap)
{
    return Changed || (Visible && Gap > 1.f);
}
static constexpr bool FortPhase(int Alive)
{
    return Alive > 1 && Alive <= 50;
}
static constexpr bool LocalBuildFight(float HumanRange, float EnemyRange, float Contact, int Visible, bool Ambush)
{
    if (HumanRange < 0.f || HumanRange > 9000.f || EnemyRange < 900.f || EnemyRange > 5500.f) return false;
    return Visible >= 2 || Contact >= (Ambush ? 2.4f : 1.55f);
}
static constexpr int WholePieces(int Stock, int Cost)
{
    return Cost > 0 ? Stock / Cost : 6;
}
static constexpr int FortSize(int Available, float Distance, bool Wide)
{
    if (Available < 3 || Distance < 850.f || Distance > 6800.f) return 0;
    return Wide && Available >= 6 && Distance >= 1600.f ? 6 : Available >= 4 ? 4 : 3;
}
// Early cover is a single commitment per contact. Leave the full fort plan in charge once affordable.
static constexpr int OpeningCoverPieces(int Budget, bool Forts, float Range, float Contact, float SinceBuilt, bool Ambush)
{
    if (Budget < 1 || (Forts && Budget >= 3) || Range <= 650.f || Range > 5500.f ||
        Contact < (Ambush ? .9f : .45f) || SinceBuilt <= Contact || SinceBuilt < 4.f) return 0;
    return Budget >= 2 ? 2 : 1;
}
static constexpr bool PrepareFort(float Range, float Contact, float SinceBuilt, bool Retreat, bool Busy)
{
    return !Retreat && !Busy && Range >= 1200.f && Range <= 5500.f && Contact >= .85f && SinceBuilt > 4.f;
}
static constexpr bool ContestHeight(int Budget, float Range, float Height)
{
    return Budget >= 8 && Range >= 1050.f && Range <= 8000.f && Height > -650.f;
}
static constexpr bool FinalSetUp(float Range, float Contact, float SinceBuilt, bool Cutting)
{
    return !Cutting && Range >= 950.f && Range <= 8000.f && Contact >= .32f && SinceBuilt > 2.2f;
}
static constexpr bool WithinFortStep(float Distance, bool Overhang)
{
    return Distance < (Overhang ? 720.f : 550.f);
}
static constexpr bool OnLanding(float Distance, float Height, float Level)
{
    return Distance < 68.f && Height > Level + 25.f && Height < Level + 180.f;
}
static constexpr bool PressBeforeLoot(float Health, float Shield, bool JustHealed, float BuildAge)
{
    return Health >= 55.f || Health + Shield >= 105.f || (JustHealed && Health + Shield >= 65.f)
        || (BuildAge >= 0 && BuildAge < 4.f && Health + Shield >= 80.f);
}
static constexpr bool AllowArch(bool Storm, bool Trapped, bool Fresh, bool Holding, bool InPath)
{
    return Storm || Trapped || (!Fresh && !Holding && InPath);
}
static constexpr bool CanOpenPeek(float SinceBuild, float SinceHit, bool HoldingFort, bool Loaded)
{
    return Loaded && !HoldingFort && SinceBuild >= 1.2f && SinceHit >= .65f;
}
// Risk is based on remembered sight and audible activity. The time needed
// for the item matters: a quiet enough gap for a mini may not fit a medkit.
static constexpr bool HealRisk(float Age, float Range, float Seconds, float Caution, bool Sound)
{
    const float Commitment = Seconds < 2.f ? 2.f : Seconds > 10.f ? 10.f : Seconds;
    const float Memory = (Sound ? 1.8f : 4.f) + .42f * Commitment + 1.5f * Caution;
    const float Radius = Sound ? 3000.f : 2300.f + 235.f * Commitment + 800.f * Caution;
    return Age >= 0 && Age < Memory && Range <= Radius;
}
enum class EHealSafety { Quiet, Covered, Exposed };
static constexpr EHealSafety JudgeHeal(bool SightRisk, bool SightBlocked, bool SoundRisk, bool SoundBlocked,
    bool UnknownHit, int ShelteredSides)
{
    if ((SightRisk && !SightBlocked) || (SoundRisk && !SoundBlocked) || (UnknownHit && ShelteredSides < 3))
        return EHealSafety::Exposed;
    return SightRisk || SoundRisk || UnknownHit ? EHealSafety::Covered : EHealSafety::Quiet;
}
static constexpr float HealTargetCost(float Cost, float Range, bool UsingHeal, float Caution)
{
    return UsingHeal && Range <= 4500.f ? Cost * (.48f + .16f * Caution) : Cost;
}
static constexpr bool CommitToHealer(float Health, float SinceHit, bool Storm, bool Remote)
{
    return Health >= 45.f && SinceHit > 1.25f && !Storm && !Remote;
}

// Probe in order of walking distance. Once a ray finds a passage, require
// both shoulders to fit, even if that means moving farther along the wall.
template<class Probe, class Reach>
static bool FindDoorLane(Probe Clear, Reach Reachable, float& Offset)
{
    // A 64 cm sweep cannot skip a capsule-wide opening. Refine near
    // the first clear sample, including narrow doors between grid points.
    for (int i = 0; i <= 30; ++i)
    {
        const float Shift = ((i + 1) / 2) * (i % 2 ? -64.f : 64.f);
        if (!Clear(Shift)) continue;
        for (float Adjust : { 0.f, -16.f, 16.f, -32.f, 32.f })
        {
            const float Center = Shift + Adjust;
            if (Center < -960.f || Center > 960.f || (Adjust != 0 && !Clear(Center))
                || !Clear(Center - 36.f) || !Clear(Center + 36.f)) continue;
            if (Reachable(Center))
            {
                Offset = Center;
                return true;
            }
            break;
        }
    }
    return false;
}

// A slow pump's own ReadyTime stays on the pump. The trigger delay, warning
// pause and remote encounter pacing still apply across weapons.
static constexpr bool PumpFollowUp(float Range, float Remaining, float NextShot, float Ready, float NextPress)
{
    return Range < 1600.f && Remaining > .65f && NextShot <= Ready && NextPress < NextShot;
}

static constexpr bool BeatsReload(float DrawDelay, float Remaining)
{
    return DrawDelay + .2f < Remaining;
}

struct FWeaponOpportunity
{
    float Range;
    bool Breach, Exposed, FollowUp, Bold;

    template<class Kind>
    constexpr float Score(Kind Type, int Loaded, float Reach, float RangeFit, float Wait) const
    {
        if (Loaded <= 0 || Range > Reach || (Type == Kind::Launcher && Range < 600.f)) return -1000.f;
        const bool Rifle = Type == Kind::AssaultRifle;
        const bool SMG = Type == Kind::SMG;
        // The stock short-range curve ties pistols, SMGs and pumps from 4 to 28 m.
        float Value = .32f * RangeFit - 26.f * Wait;
        if (Breach)
        {
            if (Rifle || SMG) Value += Rifle ? 88.f : 64.f;
            else if (Type == Kind::Shotgun) Value -= 22.f;
        }
        else
        {
            if (Type == Kind::Shotgun) Value += Range <= 900.f ? 46.f : Range <= 1300.f ? 16.f : -18.f;
            if (Rifle) Value += Range < 1500.f ? 11.f : Range < 5000.f ? 39.f : 5.f;
            if (SMG) Value += Range < 1800.f ? 19.f : 4.f;
            if ((FollowUp || Exposed) && Range < 2500.f && (SMG || Rifle))
                Value += (FollowUp ? 47.f : 15.f) + (Bold ? 12.f : 0.f);
            if (FollowUp && Type == Kind::Pistol) Value += 21.f;
        }
        // Keep enough rounds for the next burst. A single loaded shell is
        // still a full shotgun shot, unlike the last round of an automatic.
        if ((Rifle || SMG) && Loaded < 5) Value -= (5 - Loaded) * (Breach ? 15.f : 11.f);
        return Value;
    }
};

// Negative cost skips a detour for an unarmed player. Loot already at their
// feet is worth sweeping up even before they find their first gun.
static constexpr float PickupTravelCost(float Distance, float Height, bool bArmed, bool bWeapon, bool bReload, bool bConsumable)
{
    if (!bArmed && !bWeapon && !bReload && Distance >= 190.0f)
    {
        return -1.0f;
    }
    const float Weight = bWeapon ? (bArmed ? 0.85f : 0.55f) : bReload ? 0.45f : bConsumable ? 1.0f : 1.4f;
    const float Room = Distance < 190.0f ? 0.2f : (Distance <= 550.0f && Height < 240.0f ? 0.65f : 1.0f);
    return (Distance + (Height > 240.0f ? (bArmed ? 650.0f : 1500.0f) : 0.0f)) * Weight * Room;
}

// Intersect the actual path segment with the wall, not just its infinite plane.
static constexpr bool ThroughPanel(float Depth, float Offset, float EndDepth, float EndOffset, float Width)
{
    if (Depth * EndDepth >= 0) return false;
    const float At = Offset + (EndOffset - Offset) * Depth / (Depth - EndDepth);
    return At > -Width && At < Width;
}
static constexpr bool ExitNeeded(bool Blocked, bool Storm, bool Fighting, bool Threat, float Depth, bool Path, bool Goal)
{
    if ((Fighting || Threat) && !Storm) return false;
    return (Blocked && Goal) || (Depth < 320.f && Path);
}
static constexpr bool AlignForArch(float Forward, float Sideways)
{
    return Forward < 0 && (Sideways > 30.f || Sideways < -30.f);
}

// These are the game's edit patterns. Mirroring changes the opening's side
// without rotating the wall. The two corner patterns are single continuous swipes.
enum class EWallCut { Window, Center, Wide, Triangle };
static constexpr EWallCut PreferredCut(float Offset, bool Cautious, bool Storm)
{
    return !Storm && (Offset > 100.f || Offset < -100.f || Cautious) ? EWallCut::Triangle : EWallCut::Wide;
}
static constexpr float CutLane(EWallCut Cut, float Side)
{
    return Cut == EWallCut::Triangle ? Side * 154.f : Cut == EWallCut::Wide ? Side * 94.f : 0.f;
}
static constexpr bool BoxExitReady(bool Healing, bool Combat, bool Holding, bool Watched, float Depth, float Age)
{
    return !Healing && !Combat && !Holding && !Watched && Depth >= 45.f && Age >= 1.65f;
}
template<class Probe>
static constexpr bool FindExitLane(float& Lane, const Probe& Reachable)
{
    if (Reachable(Lane, true)) return true;
    if (Lane == 0) return false;
    if (Reachable(-Lane, true)) Lane = -Lane;
    else if (Reachable(0, true)) Lane = 0;
    else return false;
    return true;
}

// Compare both positions to the same live storm centre, even in a moving zone.
// Each adapter supplies its own position type and horizontal distance in cm.
template<class Vector>
struct ZoneProgress
{
    Vector Anchor{};
    float Since = -100, Last = -100;

    template<class Distance>
    bool Check(float Now, const Vector& Here, const Vector& Center, Distance Dist2D)
    {
        const bool Start = Now - Last > .75f;
        Last = Now;
        if (Start || Dist2D(Anchor, Center) - Dist2D(Here, Center) > 160.f)
        {
            Anchor = Here;
            Since = Now;
        }
        if (Now - Since < 1.25f) return false;
        Anchor = Here;
        Since = Now;
        return true;
    }
};
} // namespace KtbBotPolicy

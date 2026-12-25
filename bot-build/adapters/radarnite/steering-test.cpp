// SPDX-License-Identifier: GPL-3.0-only
// Compile the reviewed steering excerpts with fake observations and inventory.
#include "KtbRadarnitePolicy.h"
#include <algorithm>
#include <cassert>
#include <cmath>
#include <vector>

struct FVector { float X, Y, Z; };
struct AFortPlayerStateAthena {
    int team = 0;
    int GetTeamIndex() const { return team; }
};
template<class T> T* Cast(T* p) { return p; }
struct AActor {
    FVector pos{};
    bool destroyed = false;
    bool IsActorBeingDestroyed() const { return destroyed; }
    FVector GetActorLocation() const { return pos; }
};
bool LiveObj(AActor* actor) { return actor != nullptr; }
struct UFortWeaponMeleeItemDefinition { static int StaticClass() { return 1; } };
struct UObject {
    bool melee = false;
    bool IsA(int) const { return melee; }
    template<class T> T* GetWeaponData() { return this; }
};
struct AFortPawn : AActor {
    AFortPlayerStateAthena state;
    float health = 100;
    bool visible = true;
    UObject weapon;
    AFortPlayerStateAthena* GetPlayerState() { return &state; }
    float GetHealth() const { return health; }
    UObject* GetCurrentWeapon() { return &weapon; }
};
enum class Item { Gun, Ammo, Unwanted };
struct Entry {
    Item kind;
    Item* GetItemDefinition() { return &kind; }
};
struct AFortPickup : AActor {
    Entry* entry = nullptr;
    Entry* GetPrimaryPickupItemEntry() { return entry; }
};
bool IsRanged(Item* i) { return i && *i == Item::Gun; }
bool WantsPickup(bool*, Item* i) { return i && *i != Item::Unwanted; }
bool HasUsableGun(bool* inventory) { return *inventory; }
float Dist2D(FVector a, FVector b) { return std::hypot(a.X-b.X, a.Y-b.Y); }
FVector NearbyLandingSpot(FVector, float) { return {1000, 1000, 0}; }

#include "steer.inc"

struct Scene {
    AFortPawn player;
    bool equipped = false;
    SteerState S;
    AFortPickup* taken = nullptr;

    void think(double Now, std::vector<AFortPawn*> Pawns, std::vector<AFortPickup*> Pickups)
    {
        auto Pawn = &player;
        auto C = Pawn;
        auto Loc = Pawn->pos;
        auto InventoryOf = [&](AFortPawn*) { return &equipped; };
        auto TakePickup = [&](AFortPawn*, AFortPawn*, bool*, AFortPickup* item) { taken = item; };
        #include "decisions.inc"
    }
};

int main()
{
    Scene combat;
    AFortPawn enemy, second, ally;
    enemy.state.team = second.state.team = 1;
    enemy.pos.X = 900;
    second.pos.X = 800;
    ally.pos.X = 100;
    combat.think(1, {&ally, &enemy}, {});
    assert(combat.S.Enemy == &enemy && combat.S.bHasGoal);
    combat.player.health = 60;
    combat.think(2, {&second, &enemy}, {});
    assert(combat.S.Enemy == &enemy && !combat.S.bHasGoal);
    combat.player.weapon.melee = true;
    combat.think(3, {&enemy, &second}, {});
    assert(combat.S.bMelee && combat.S.bHasGoal);
    enemy.visible = false;
    combat.think(4, {&enemy, &second}, {});
    assert(combat.S.Enemy == &second);
    second.pos.X = 6000;
    combat.think(5, {&enemy, &second}, {});
    assert(!combat.S.Enemy);

    Scene loot;
    Entry gun{Item::Gun}, ammo{Item::Ammo}, unwanted{Item::Unwanted};
    AFortPickup far, upstairs, near, ignored, missing;
    far.entry = upstairs.entry = &gun;
    near.entry = &ammo;
    ignored.entry = &unwanted;
    far.pos.X = 350;
    upstairs.pos = {5, 0, 384};
    near.pos.X = 300;
    loot.think(1, {}, {nullptr, &missing, &ignored, &far, &upstairs, &near});
    assert(!loot.taken && loot.S.LootTarget == &near && loot.S.Goal.X == 300);
    loot.S.LootSkip.push_back(&near);
    loot.think(2, {}, {&far, &near});
    assert(!loot.taken && loot.S.LootTarget == &far);
    far.pos.X = 150;
    loot.think(3, {}, {&far, &near});
    assert(loot.taken == &far);
    Scene armed;
    armed.equipped = true;
    armed.S.Goal = {50, 0, -384};
    armed.S.bHasGoal = true;
    armed.think(1, {}, {&far});
    assert(!armed.taken && armed.S.Goal.Z == -384);
}

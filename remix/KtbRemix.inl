// SPDX-License-Identifier: GPL-3.0-only
// Both v3.6 clients support Duel. Only Remix starts the optional gameplay
// and graphics callbacks. Neither writes engine settings or game assets.
#pragma once
#include "Athena/FortGameStateAthena.h"
#include "Athena/FortSafeZoneIndicator.h"
#include "Building/BuildingFoundation.h"
#include "Components/SceneComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/DataTable.h"
#include "Engine/Level.h"
#include "Engine/LevelStreaming.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/Pawn.h"
#include "Items/FortItemDefinition.h"
#include "Pawns/FortPawn.h"
#include "Templates/Casts.h"
#include "Weapons/FortWeapon.h"
#include "WeaponBloomPolicy.inl"
#include "Kismet/GameplayStatics.h"
#include "Kismet/KismetTextLibrary.h"
#include "Log.h"
#include "Finder.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include <cmath>
#include <cstring>
#include <initializer_list>
#include "Math/Color.h"
#include "Math/Vector2D.h"
#include "Natives.h"
#include "Packed.h"
#include "ReflectionParams.h"
#include "TimerManager.h"
#include "UObject/UObjectGlobals.h"
#include "UObject/UnrealType.h"
#include "UObject/ObjectKey.h"
#include "UObject/Stack.h"
#include "UObject/WeakObjectPtr.h"
#include <algorithm>
#include <deque>
#include <unordered_map>
#include <vector>
#include <string_view>

namespace KtbRemix
{
    static UProperty* Field(UStruct* schema, const wchar_t* name, EClassCastFlags type)
    {
        auto field = schema ? schema->FindPropertyByName(FName(name, FNAME_Find)) : nullptr;
        return field && field->GetClass()->HasAnyCastFlag(type) ? field : nullptr;
    }

    static UBoolProperty* Flag(UStruct* schema, const wchar_t* name)
    {
        return static_cast<UBoolProperty*>(Field(schema, name, CASTCLASS_UBoolProperty));
    }

    static UObject* ObjectField(UObject* object, const wchar_t* name)
    {
        if (!object) return nullptr;
        auto field = Field(object->GetClass(), name, CASTCLASS_UObjectProperty);
        return field ? *field->ContainerPtrToValuePtr<UObject*>(object) : nullptr;
    }

    static bool EnableController(UObject* controller)
    {
        if (!controller) return false;
        // The game still owns eligibility, party handling, travel and cancellation.
        auto disabled = Flag(controller->GetClass(), L"bNoInGameMatchmaking");
        if (disabled) disabled->SetPropertyValue_InContainer(controller, false);
        return disabled != nullptr;
    }

    // Use the stock game-over widget's input action. Both tap and hold hints
    // must use the new name, including when a controller is connected.
    static bool Requeue(UDataTable* table)
    {
        if (!table || !table->RowStruct) return false;
        auto row = table->FindRowUnchecked(FName(TEXT("InGameMatchmaking"), FNAME_Find));
        if (!row) return false;
        auto tap = Field(table->RowStruct, L"DisplayName", CASTCLASS_UTextProperty);
        auto hold = Field(table->RowStruct, L"HoldDisplayName", CASTCLASS_UTextProperty);
        if (!tap || !hold || tap->ElementSize != sizeof(FText) || hold->ElementSize != sizeof(FText)) return false;
        const auto label = UKismetTextLibrary::Conv_StringToText(FString(TEXT("Requeue")));
        if (!label.HasTextData()) return false;
        *tap->ContainerPtrToValuePtr<FText>(row) = label;
        *hold->ContainerPtrToValuePtr<FText>(row) = label;
        return UKismetTextLibrary::Conv_TextToString(*tap->ContainerPtrToValuePtr<FText>(row)).ToStdString() == L"Requeue";
    }

    namespace DuelJump { static const wchar_t* Hint(APlayerController* pc); }
    #include "PoiDuel.inl"
    #include "PostProcess.inl"
    #include "GroundLoot.inl"
    #include "RunByDefault.inl"
    #include "DuelJump.inl"
    #include "DuelCamera.inl"
    #include "DuelStreaming.inl"
    #include "WeaponBloom.inl"
    #include "RequeueLayout.inl"
    #include "RequeueBar.inl"

    static TWeakObjectPtr<APlayerController> lastController;

    static void Refresh()
    {
        UWorld* world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world) return;
        static TWeakObjectPtr<UWorld> lastWorld;
        static TWeakObjectPtr<UDataTable> actions;
        static bool defaults = false;
        static int frames = 0;
        static bool frontend = false;
        if (lastWorld.Get() != world)
        {
            lastWorld = world;
            lastController = {};
            RequeueBar::Reset();
            RunByDefault::Bind(nullptr);
            defaults = false;
            frames = 0;
            const auto map = world->GetName().ToStdString();
            frontend = map == L"Frontend";
            if (frontend) GroundLoot::Preload();
            Log::Info(L"KTB Remix: entered {}", map);
        }
        // Do not repeatedly search for assets while they stream in. All calls
        // run on the game thread, and weak references expire across travel.
        if (frames++ % 4 == 0)
        {
            if (!actions.IsValid())
            {
                auto table = FindObject<UDataTable>(nullptr, TEXT("/Game/UI/Foundation/Input/InputActionDataTable.InputActionDataTable"));
                if (Requeue(table))
                {
                    actions = table;
                    Log::Info(L"KTB Remix: Requeue input labels ready");
                }
            }
            if (!defaults)
            {
                auto cls = FindObject<UClass>(nullptr, TEXT("/Game/Athena/Athena_PlayerController.Athena_PlayerController_C"));
                defaults = cls && EnableController(cls->GetDefaultObject(false));
                if (defaults) Log::Info(L"KTB Remix: Athena matchmaking defaults ready");
            }
            PostProcess::Refresh(world, frontend, frames == 1);
        }
        if (frontend) return;
        auto pc = UGameplayStatics::GetPlayerController(world, 0);
        if (!pc) return;
        if (pc != lastController.Get())
        {
            if (!EnableController(pc)) return;
            lastController = pc;
            RunByDefault::Bind(pc);
            Log::Info(L"KTB Remix: local Athena controller ready");
        }
        if (frames % 4 == 1) RunByDefault::ReadBindings(pc);
        PostProcess::UpdateView(pc);
        RequeueBar::Refresh(world, pc, frames % 4 == 1);
        GroundLoot::Refresh(world, pc);
    }

    static void Start()
    {
        const auto build = Packed::Changelist();
        if (build != 4019403)
        {
            Log::Error(L"KTB Remix: skipped unsupported client CL-{}", build);
            return;
        }
        // The game can finish its hotfix before Core starts on the game thread.
        PoiDuel::Refresh();
        static FTimerHandle lobby;
        FTimerManager::Fallback().SetTimer(lobby, FTimerDelegate::CreateLambda([] {
            PoiDuel::Refresh();
            DuelStreaming::Tick();
        }), .1f, true);
        // A short button press can fit between HUD refreshes. Only read
        // bindings for a confirmed returning passenger, including in classic.
        static FTimerHandle passenger;
        FTimerManager::Fallback().SetTimer(passenger, FTimerDelegate::CreateLambda([] {
            DuelCamera::Tick();
            if (auto pc = PoiDuel::returning.Get()) DuelJump::Tick(pc);
        }), .001f, true);
        wchar_t remix[2]{};
        if (GetEnvironmentVariableW(L"KTB_REMIX", remix, 2) != 1 || remix[0] != L'1') return;

        static FTimerHandle timer;
        FTimerManager::Fallback().SetTimer(timer, FTimerDelegate::CreateLambda([] { Refresh(); }), .35f, true, .5f);
        // The fallback manager runs each callback at most once per game tick.
        // Input, HUD actions and newly dropped loot need first-frame updates
        // independently of the slower world and settings refresh.
        static FTimerHandle input;
        FTimerManager::Fallback().SetTimer(input, FTimerDelegate::CreateLambda([] {
            RunByDefault::Tick();
            WeaponBloom::Tick(lastController.Get());
            PostProcess::UpdateAim(lastController.Get());
            RequeueBar::Tick();
            GroundLoot::Tick();
        }), .001f, true);
        Log::Info(L"KTB Remix: started for CL-{}", build);
    }
}

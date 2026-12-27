// SPDX-License-Identifier: GPL-3.0-only
namespace RunByDefault
{
    #include "SprintIntent.inl"

    // CL-6165369 initializes bWantsToSprint with the sprint button up and
    // auto-run off. CL-4019403 has the same intent and input bits but lacks
    // bSprintByDefault. Read the bound action, so rebinding and gamepad input
    // stay native. Never change movement speed, ability state or key mappings.
    static TWeakObjectPtr<APlayerController> controller;
    static TWeakObjectPtr<APawn> lastPawn;
    static UClass* playerPawn;
    static UProperty* currentWeapon;
    static UBoolProperty *held, *toggle, *wants, *reloading;
    static UFunction* keyDown;
    static std::vector<FName> bindings;
    static SprintIntent intent;

    static void AddBindings(UObject* settings, const wchar_t* action, std::vector<FName>& out = bindings)
    {
        if (!settings) return;
        auto array = static_cast<UArrayProperty*>(Field(settings->GetClass(), L"ActionMappings", CASTCLASS_UArrayProperty));
        if (!array || !array->Inner || !array->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UStructProperty)) return;
        auto type = static_cast<UStructProperty*>(array->Inner)->Struct;
        auto name = Field(type, L"ActionName", CASTCLASS_UNameProperty);
        auto key = static_cast<UStructProperty*>(Field(type, L"Key", CASTCLASS_UStructProperty));
        if (!name || !key || key->ElementSize != sizeof(FKey) || !key->Struct
            || key->Struct->GetFName() != FName(TEXT("Key"), FNAME_Find)) return;
        auto mappings = array->ContainerPtrToValuePtr<TArray<uint8_t>>(settings);
        const FName actionName(action, FNAME_Find);
        if (actionName.IsNone()) return;
        for (int i = 0; i < mappings->Num(); ++i)
        {
            auto data = mappings->GetData() + i * array->Inner->ElementSize;
            if (*name->ContainerPtrToValuePtr<FName>(data) != actionName) continue;
            auto id = key->ContainerPtrToValuePtr<FKey>(data)->KeyName;
            if (!id.IsNone() && std::find(out.begin(), out.end(), id) == out.end())
                out.push_back(id);
        }
    }

    static void ReadBindings(APlayerController* pc)
    {
        // 3.6 does not reliably set bHoldingSprint when the sprint intent is
        // already true. Read the bound action through Unreal's input system.
        // Refresh on the slow timer so rebinding works in the current match.
        if (pc != controller.Get()) return;
        bindings.clear();
        auto input = ObjectField(pc, L"PlayerInput");
        auto keyboard = ObjectField(input, L"DesiredKBMPlayerInputSettings");
        if (!keyboard)
        {
            auto type = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortPlayerInputSettings"));
            if (type) keyboard = StaticFindObject(type, nullptr, TEXT("/Engine/Transient.ConfigKBM"));
        }
        AddBindings(keyboard, L"Sprint");
        AddBindings(ObjectField(input, L"DesiredGamepadPlayerInputSettings"), L"GamepadSprint");
    }

    static bool Pressed(APlayerController* pc)
    {
        if (held->GetPropertyValue_InContainer(pc)) return true;
        if (keyDown) for (auto key : bindings)
        {
            Reflection::FParams args(keyDown);
            if (args.Set(L"Key", FKey{key, {}}) && args.Call(pc) && args.Take<bool>(L"ReturnValue"))
                return true;
        }
        return false;
    }

    static void Bind(APlayerController* pc)
    {
        controller = {};
        lastPawn = {};
        bindings.clear();
        if (!pc) return;
        playerPawn = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortPlayerPawnAthena"));
        auto weapon = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortWeapon"));
        currentWeapon = Field(playerPawn, L"CurrentWeapon", CASTCLASS_UObjectProperty);
        reloading = Flag(weapon, L"bIsReloadingWeapon");
        auto type = pc->GetClass();
        held = Flag(type, L"bHoldingSprint");
        toggle = Flag(type, L"bSprintToggleable");
        wants = Flag(type, L"bWantsToSprint");
        keyDown = pc->FindFunction(FName(TEXT("IsInputKeyDown"), FNAME_Find));
        if (!playerPawn || !held || !toggle || !wants)
        {
            Log::Error(L"KTB Remix: sprint input unavailable");
            return;
        }
        controller = pc;
        ReadBindings(pc);
    }

    static void Tick()
    {
        auto pc = controller.Get();
        if (!pc) return;
        auto pawn = pc->GetPawn();
        if (!pawn || !pawn->IsA(playerPawn))
        {
            lastPawn = {};
            return;
        }
        if (lastPawn.Get() != pawn)
        {
            lastPawn = pawn;
            intent = {};
            Log::Info(L"KTB Remix: Run by Default ready");
        }
        // The reload flag belongs to the equipped weapon, which can change
        // without changing our pawn. Do not retain it across ticks.
        auto weapon = currentWeapon ? *currentWeapon->ContainerPtrToValuePtr<UObject*>(pawn) : nullptr;
        const bool sprint = intent.Update(Pressed(pc),
            toggle->GetPropertyValue_InContainer(pc),
            weapon && reloading && reloading->GetPropertyValue_InContainer(weapon));
        if (wants->GetPropertyValue_InContainer(pc) != sprint)
            wants->SetPropertyValue_InContainer(pc, sprint);
    }
}

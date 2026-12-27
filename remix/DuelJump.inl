// SPDX-License-Identifier: GPL-3.0-only
// Included in KtbRemix after PoiDuel and RunByDefault.
namespace DuelJump
{
    static TWeakObjectPtr<APlayerController> owner;
    static TWeakObjectPtr<AFortAthenaAircraft> aircraft;
    static std::vector<FName> keys;
    static std::wstring hint;
    static UFunction* keyDown;
    static UFunction* jump;
    static bool held, ready;
    static double nextRequest, nextCheck, pending;

    static const wchar_t* Hint(APlayerController* pc)
    {
        return ready && pc && owner.Get() == pc && aircraft.IsValid() && !pc->GetPawn() ? hint.c_str() : nullptr;
    }

    static std::wstring KeyName(FName key)
    {
        if (key == FName(L"SpaceBar", FNAME_Find)) return L"SPACE";
        if (key == FName(L"Gamepad_FaceButton_Bottom", FNAME_Find)) return L"A / CROSS";
        return key.ToString().ToStdString();
    }

    static void ReadBindings(APlayerController* pc)
    {
        keys.clear();
        auto input = ObjectField(pc, L"PlayerInput");
        auto keyboard = ObjectField(input, L"DesiredKBMPlayerInputSettings");
        if (!keyboard)
        {
            auto type = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortPlayerInputSettings"));
            if (type) keyboard = StaticFindObject(type, nullptr, TEXT("/Engine/Transient.ConfigKBM"));
        }
        RunByDefault::AddBindings(keyboard, L"AircraftJump", keys);
        RunByDefault::AddBindings(keyboard, L"Jump", keys);
        if (keys.empty()) keys.push_back(FName(L"SpaceBar", FNAME_Find));
        const auto keyboardCount = keys.size();
        auto pad = ObjectField(input, L"DesiredGamepadPlayerInputSettings");
        RunByDefault::AddBindings(pad, L"GamepadAircraftJump", keys);
        RunByDefault::AddBindings(pad, L"GamepadJump", keys);
        if (keys.size() == keyboardCount) keys.push_back(FName(L"Gamepad_FaceButton_Bottom", FNAME_Find));
        hint = L"[" + KeyName(keys.front()) + L"]   /   [" + KeyName(keys[keyboardCount]) + L"]   TO JUMP";
    }

    static UFunction* FindJump(APlayerController* pc)
    {
        auto fn = pc->FindFunction(FName(L"ServerAttemptAircraftJump", FNAME_Find));
        if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || !fn->HasAnyFunctionFlags(FUNC_NetServer)
            || !fn->HasAnyFunctionFlags(FUNC_Net)) return nullptr;
        // CL-4019403's client keeps Core's legacy NumParms/ParmsSize layout.
        // On this build the old count slot contains the argument byte size.
        // Validate the reflected parameters directly, just as FParams does.
        auto rot = static_cast<UStructProperty*>(Field(fn, L"ClientRotation", CASTCLASS_UStructProperty));
        if (!rot || (rot->PropertyFlags & (CPF_Parm | CPF_ReturnParm)) != CPF_Parm
            || rot->GetOffset_ForInternal() != 0 || rot->ArrayDim != 1 || rot->ElementSize != sizeof(FRotator)
            || !rot->Struct || rot->Struct->GetFName() != FName(L"Rotator", FNAME_Find)) return nullptr;
        for (auto arg = fn->GetChildProperties(); arg; arg = arg->Next)
        {
            if (arg->GetClass()->HasAnyCastFlag(CASTCLASS_UProperty) && (arg->PropertyFlags & CPF_Parm)
                && arg != rot) return nullptr;
        }
        return fn;
    }

    static bool CanJump(APlayerController* pc, AFortGameStateAthena* state, AFortAthenaAircraft* bus)
    {
        const float now = state->GetServerWorldTimeSeconds();
        if (!(now >= bus->DropStartTime && now < bus->DropEndTime)) return false;
        if (auto lock = Flag(state->GetClass(), L"bAircraftIsLocked"); lock && lock->GetPropertyValue_InContainer(state)) return false;
        if (auto cursor = Flag(pc->GetClass(), L"bShowMouseCursor"); cursor && cursor->GetPropertyValue_InContainer(pc)) return false;
        // On a return flight neither the view target nor IsInAircraft proves
        // that native input is listening. The server verifies the actual seat.
        return true;
    }

    static void Tick(APlayerController* pc)
    {
        if (!pc || pc->GetPawn()) { ready = false; pending = 0.; return; }
        int ours = 0, theirs = 0;
        if (!PoiDuel::ReadScore(pc, ours, theirs) || ours + theirs == 0 || ours >= 10 || theirs >= 10)
        {
            ready = false;
            pending = 0.;
            return;
        }
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        auto state = world && pc->GetWorld() == world ? Cast<AFortGameStateAthena>(world->GetGameState()) : nullptr;
        auto bus = state && state->GamePhase == EAthenaGamePhase::GetAircraft() ? state->GetAircraft(0) : nullptr;
        if (!bus || bus->IsPendingKill() || !AFortAthenaAircraft::HasDropTimes()) { ready = false; pending = 0.; return; }
        const bool changed = aircraft.Get() != bus || owner.Get() != pc;
        if (changed)
        {
            owner = pc;
            aircraft = bus;
            ready = false;
            nextCheck = nextRequest = pending = 0.;
            keyDown = pc->FindFunction(FName(L"IsInputKeyDown", FNAME_Find));
            jump = FindJump(pc);
            ReadBindings(pc);
            if (!keyDown) Log::Error(L"KTB: POI Duel missing IsInputKeyDown");
            if (!jump) Log::Error(L"KTB: POI Duel missing or incompatible ServerAttemptAircraftJump(ClientRotation)");
            if (!keyDown || !jump) return;
            Log::Info(L"KTB: POI Duel return flight, {}", hint);
        }
        if (!keyDown || !jump) return;
        bool down = false;
        for (auto key : keys)
        {
            if (key.IsNone()) continue;
            Reflection::FParams args(keyDown);
            if (args.Set(L"Key", FKey{key, {}}) && args.Call(pc) && args.Take<bool>(L"ReturnValue"))
            {
                down = true;
                break;
            }
        }
        // Sample through the lock so a held Jump from the previous round or
        // countdown cannot drop a player as soon as the doors open.
        const bool pressed = !changed && down && !held;
        held = down;
        const double now = FPlatformTime::Seconds();
        if (pressed || now >= nextCheck || (pending && now >= pending))
        {
            ready = CanJump(pc, state, bus);
            nextCheck = now + .1;
        }
        if (!ready) { pending = 0.; return; }
        if (pressed && !pending && now >= nextRequest)
        {
            // On return flights the normal input can still be active even
            // when IsInAircraft() is false. Let native possession win first.
            pending = now + .10;
        }
        if (!pending || now < pending) return;
        pending = 0.;
        if (pc->GetPawn()) return;
        nextRequest = now + .4;
        const FRotator rotation = pc->ControlRotation;
        Reflection::FParams request(jump);
        if (request.Set(L"ClientRotation", rotation) && request.Call(pc))
            Log::Info(L"KTB: POI Duel returning passenger requested a jump");
    }
}

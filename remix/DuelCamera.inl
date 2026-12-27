// SPDX-License-Identifier: GPL-3.0-only
// Included in KtbRemix after PoiDuel. Start() limits this timer to CL-4019403.
namespace DuelCamera
{
    // Do not call the server-only GetViewTarget virtual through the client.
    static AActor* Target(APlayerController* pc, UObject* manager)
    {
        Reflection::FParams get(pc->FindFunction(FName(L"GetViewTarget", FNAME_Find)));
        if (get.Call(pc)) return get.Take<AActor*>(L"ReturnValue");
        auto view = manager ? static_cast<UStructProperty*>(Field(manager->GetClass(), L"ViewTarget", CASTCLASS_UStructProperty)) : nullptr;
        auto target = view ? Field(view->Struct, L"Target", CASTCLASS_UObjectProperty) : nullptr;
        return target ? *target->ContainerPtrToValuePtr<AActor*>(view->ContainerPtrToValuePtr<void>(manager)) : nullptr;
    }

    struct Orbit
    {
        TWeakObjectPtr<UWorld> world;
        TWeakObjectPtr<APlayerController> player;
        TWeakObjectPtr<AFortAthenaAircraft> bus;
        TWeakObjectPtr<AActor> local;
        FVector offset{};
        FRotator delta{};
        float fov = 0.f;
        double boarded = 0., inside = 0.;
        bool calibrated = false, attempted = false, athena = false;

        void Release()
        {
            auto actor = local.Get();
            local = nullptr;
            if (!actor) return;
            auto pc = player.Get();
            if (pc && !pc->IsPendingKill() && pc->GetWorld() == world.Get())
            {
                auto target = Target(pc, ObjectField(pc, L"PlayerCameraManager"));
                if (target == actor || !target)
                {
                    AActor* restore = pc->GetPawn();
                    if (!restore) restore = bus.Get();
                    pc->SetViewTargetWithBlend(restore ? restore : pc);
                }
            }
            actor->K2_DestroyActor();
        }

        void Learn(APlayerCameraManager* manager, const FVector& relative, const FRotator& control)
        {
            // Capture the real camera arm in camera space, including its vertical
            // and lateral offsets. Ignore the blend from the old player location.
            Reflection::FParams rotation(manager->FindFunction(FName(L"GetCameraRotation", FNAME_Find)));
            if (!rotation.Call(manager)) return;
            const auto view = rotation.Take<FRotator>(L"ReturnValue");
            const auto arm = view.Quaternion().UnrotateVector(relative);
            if (!(arm.X < -600.f && arm.SizeSquared() < 15000.f * 15000.f)) return;
            Reflection::FParams angle(manager->FindFunction(FName(L"GetFOVAngle", FNAME_Find)));
            if (angle.Call(manager)) fov = angle.Take<float>(L"ReturnValue");
            offset = arm;
            delta = FRotator(std::remainder(view.Pitch - control.Pitch, 360.f),
                             std::remainder(view.Yaw - control.Yaw, 360.f), view.Roll);
            calibrated = true;
            Log::Info(L"KTB: POI Duel learned native bus camera arm ({}, {}, {})", arm.X, arm.Y, arm.Z);
        }

        AActor* Create(const FVector& position, const FRotator& rotation)
        {
            attempted = true;
            auto cameraClass = FindObject<UClass>(nullptr, L"/Script/Engine.CameraActor");
            if (!cameraClass || !UGameplayStatics::FindStaticFunction_BeginDeferredActorSpawnFromClass()
                || !UGameplayStatics::FindStaticFunction_FinishSpawningActor()
                || !AActor::FindStaticFunction_K2_SetActorLocationAndRotation()
                || !AActor::FindStaticFunction_K2_DestroyActor()
                || !APlayerController::FindStaticFunction_SetViewTargetWithBlend()) return nullptr;
            FTransform pose{};
            pose.Translation = position;
            pose.Rotation = rotation.Quaternion();
            auto raw = UGameplayStatics::BeginDeferredActorSpawnFromClass(world.Get(), cameraClass, pose,
                ESpawnActorCollisionHandlingMethod::AlwaysSpawn);
            if (!raw) return nullptr;
            auto actor = UGameplayStatics::FinishSpawningActor(raw, pose);
            if (!actor && !raw->IsPendingKill()) raw->K2_DestroyActor();
            if (!actor || actor->IsPendingKill()) return nullptr;
            if (auto component = ObjectField(actor, L"CameraComponent"))
            {
                if (auto ratio = Flag(component->GetClass(), L"bConstrainAspectRatio"))
                    ratio->SetPropertyValue_InContainer(component, false);
                if (auto field = Field(component->GetClass(), L"FieldOfView", CASTCLASS_UFloatProperty);
                    field && field->ElementSize == sizeof(float) && fov > 10.f && fov < 170.f)
                    *field->ContainerPtrToValuePtr<float>(component) = fov;
            }
            local = actor;
            return actor;
        }

        void Update(APlayerController* pc, AFortAthenaAircraft* flight, bool first)
        {
            const double now = FPlatformTime::Seconds();
            if (flight != bus.Get())
            {
                Release();
                bus = flight;
                boarded = now;
                inside = 0.;
                attempted = false;
            }
            if (!flight || (first && calibrated) || now - boarded < .18) return;
            auto manager = static_cast<APlayerCameraManager*>(ObjectField(pc, L"PlayerCameraManager"));
            if (!manager || manager->IsPendingKill() || !AActor::FindStaticFunction_GetTransform()) { Release(); return; }
            const auto origin = flight->GetTransform().GetLocation();
            const FRotator control = pc->ControlRotation;
            if (!std::isfinite(origin.SizeSquared()) || !std::isfinite(control.Yaw) || !std::isfinite(control.Pitch)) return;
            if (first)
            {
                if (now - boarded > .4) Learn(manager, manager->GetCameraLocation() - origin, control);
                return;
            }

            auto actor = local.Get();
            if (!calibrated || (!actor && attempted)) return;
            auto target = Target(pc, manager);
            if (target && target != flight && target != actor) { Release(); inside = 0.; return; }
            bool attach = !actor;
            if (!actor || target != actor)
            {
                // A server view-target resend can put us back inside the bus.
                // Leave a working native flight alone even if it is pawnless.
                const float distance2 = (manager->GetCameraLocation() - origin).SizeSquared();
                if (distance2 < .25f * offset.SizeSquared())
                {
                    if (!inside) inside = now;
                    if (now - inside < .12) return;
                    attach = true;
                }
                else
                {
                    inside = 0.;
                    if (!actor || target == flight) return;
                }
            }
            const FRotator view(std::clamp(std::remainder(control.Pitch + delta.Pitch, 360.f), -89.f, 89.f),
                                control.Yaw + delta.Yaw, delta.Roll);
            const auto position = origin + view.Quaternion().RotateVector(offset);
            if (!std::isfinite(position.SizeSquared())) { Release(); return; }
            if (!actor)
            {
                actor = Create(position, view);
                if (!actor) { Log::Error(L"KTB: POI Duel fallback bus camera unavailable"); return; }
                Log::Info(L"KTB: POI Duel restored return flight camera");
            }
            else actor->SetActorLocationAndRotation(position, view, false, true);
            if (attach && !pc->SetViewTargetWithBlend(actor)) Release();
        }
    };

    static void Tick()
    {
        static Orbit orbit;
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world || world->IsPendingKill() || world != orbit.world.Get())
        {
            // Travel tears down the old world's local CameraActor with it.
            orbit = Orbit{};
            if (!world || world->IsPendingKill()) return;
            orbit.world = world;
            orbit.athena = world->GetName().ToStdString() == L"Athena_Terrain";
        }
        if (!orbit.athena) return;
        auto pc = orbit.player.Get();
        if (!pc || pc->IsPendingKill() || pc->GetWorld() != world)
        {
            orbit.Release();
            pc = UGameplayStatics::GetPlayerController(world, 0);
            orbit.player = pc;
        }
        // Even while the bus continues down its route, a newly possessed
        // player owns the view again. Never sample the freefall camera.
        if (!pc || pc->IsPendingKill() || pc->GetPawn())
        {
            orbit.Release();
            orbit.bus = nullptr;
            return;
        }
        auto state = Cast<AFortGameStateAthena>(world->GetGameState());
        auto flight = state && !state->IsPendingKill() && state->GamePhase == EAthenaGamePhase::GetAircraft()
            ? state->GetAircraft(0) : nullptr;
        int ours, theirs;
        if (!flight || flight->IsPendingKill() || !PoiDuel::ReadScore(pc, ours, theirs)
            || ours >= 10 || theirs >= 10)
        {
            orbit.Release();
            orbit.bus = nullptr;
            return;
        }
        orbit.Update(pc, flight, ours + theirs == 0);
    }
}

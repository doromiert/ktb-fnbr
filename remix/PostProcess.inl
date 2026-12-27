// SPDX-License-Identifier: GPL-3.0-only
// Included inside KtbRemix. All modifications are local to this process.
namespace PostProcess
{
    #include "Profiles.inl"

    // Let the client resolve the layout of its own FPostProcessSettings,
    // including the packed bOverride bits. No offsets are shared across builds.
    struct Settings
    {
        UStruct* schema = nullptr;
        void* data = nullptr;
        bool complete = true;

        explicit Settings(UObject* object)
        {
            if (!object) return;
            auto field = static_cast<UStructProperty*>(Field(object->GetClass(), L"Settings", CASTCLASS_UStructProperty));
            if (!field || !field->Struct || field->Struct->GetName().ToStdString() != L"PostProcessSettings") return;
            schema = field->Struct;
            data = field->ContainerPtrToValuePtr<void>(object);
        }

        void Missing(const wchar_t* name)
        {
            if (complete) Log::Error(L"KTB Remix: incompatible post-process field {}", name);
            complete = false;
        }

        void Override(const wchar_t* name, bool enabled)
        {
            auto bit = Flag(schema, (std::wstring(L"bOverride_") + name).c_str());
            if (!bit) return Missing(name);
            bit->SetPropertyValue_InContainer(data, enabled);
        }

        void Inherit(std::initializer_list<const wchar_t*> names)
        {
            for (auto name : names) Override(name, false);
        }

        void Float(const wchar_t* name, float value, bool enabled = true)
        {
            if (!enabled) return Override(name, false);
            auto p = Field(schema, name, CASTCLASS_UFloatProperty);
            if (!p || p->ElementSize != sizeof(float)) return Missing(name);
            *p->ContainerPtrToValuePtr<float>(data) = value;
            Override(name, true);
        }

        float* FocalDistance() const
        {
            auto field = Field(schema, L"DepthOfFieldFocalDistance", CASTCLASS_UFloatProperty);
            return data && field && field->ElementSize == sizeof(float)
                ? field->ContainerPtrToValuePtr<float>(data) : nullptr;
        }

        void Mode(const wchar_t* name, uint8_t value, bool enabled = true)
        {
            if (!enabled) return Override(name, false);
            auto p = Field(schema, name, CASTCLASS_UByteProperty);
            if (!p) p = Field(schema, name, CASTCLASS_UEnumProperty);
            if (!p || p->ElementSize != sizeof(uint8_t)) return Missing(name);
            *p->ContainerPtrToValuePtr<uint8_t>(data) = value;
            Override(name, true);
        }

        void Rgb(const wchar_t* name, float level, float weight = 1.f)
        {
            auto p = static_cast<UStructProperty*>(Field(schema, name, CASTCLASS_UStructProperty));
            if (!p || !p->Struct || p->Struct->GetName().ToStdString() != L"Vector4"
                || p->ElementSize != sizeof(float) * 4) return Missing(name);
            const float channels[] = {level, level, level, weight};
            std::memcpy(p->ContainerPtrToValuePtr<void>(data), channels, sizeof(channels));
            Override(name, true);
        }
    };

    static TWeakObjectPtr<AActor> manager;
    static bool inAthena = false;
    static bool aerial = false;
    static bool restoreSharpen = false;
    // The manager inserts its outline MID into a live component's
    // WeightedBlendables. The BR flag alone doesn't detach an existing MID.
    // Find it by identity on every update as phase changes can move entries.
    static float* OutlineWeight(Settings& settings, UObject* material)
    {
        if (!material || !settings.data) return nullptr;
        auto list = static_cast<UStructProperty*>(Field(settings.schema, L"WeightedBlendables", CASTCLASS_UStructProperty));
        if (!list || !list->Struct) return nullptr;
        auto array = static_cast<UArrayProperty*>(Field(list->Struct, L"Array", CASTCLASS_UArrayProperty));
        if (!array || !array->Inner || !array->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UStructProperty)) return nullptr;
        auto type = static_cast<UStructProperty*>(array->Inner)->Struct;
        if (!type || type->GetFName() != FName(L"WeightedBlendable", FNAME_Find)) return nullptr;
        auto object = Field(type, L"Object", CASTCLASS_UObjectProperty);
        auto weight = Field(type, L"Weight", CASTCLASS_UFloatProperty);
        if (!object || object->ElementSize != sizeof(UObject*) || !weight || weight->ElementSize != sizeof(float))
            return nullptr;
        auto entries = array->ContainerPtrToValuePtr<TArray<uint8_t>>(list->ContainerPtrToValuePtr<void>(settings.data));
        for (int i = 0; i < entries->Num(); ++i)
        {
            auto entry = entries->GetData() + i * array->Inner->ElementSize;
            if (*object->ContainerPtrToValuePtr<UObject*>(entry) == material)
                return weight->ContainerPtrToValuePtr<float>(entry);
        }
        return nullptr;
    }

    struct FocusComponent
    {
        FWeakObjectPtr component, muted;
        float savedWeight = 0.f;

        void SetOutline(Settings& settings, UObject* target)
        {
            if (savedWeight > 0.f && muted.Get() != target)
            {
                if (auto weight = OutlineWeight(settings, muted.Get()); weight && *weight == 0.f)
                    *weight = savedWeight;
                savedWeight = 0.f;
                muted = {};
            }
            if (auto weight = OutlineWeight(settings, target); weight && *weight > 0.f)
            {
                if (savedWeight == 0.f)
                    Log::Info(L"KTB Remix: suspended flight outline on {}", component.Get()->GetName().ToStdString());
                muted = target;
                savedWeight = *weight;
                *weight = 0.f;
            }
        }
    };
    static std::vector<FocusComponent> focusComponents;
    static float focusBlend = 0.f;

    namespace Aim
    {
        struct SavedDistance
        {
            FWeakObjectPtr component;
            float distance;
        };
        static std::vector<SavedDistance> saved;
        static TWeakObjectPtr<AFortWeapon> active;
        static UClass* componentType = nullptr;
        static bool allowed = false;

        static AFortWeapon* TargetedWeapon(APlayerController* pc)
        {
            if (!pc || !allowed || !manager.IsValid()) return nullptr;
            auto pawn = Cast<AFortPawn>(reinterpret_cast<UObject*>(pc->GetPawn()));
            if (!pawn || pawn->IsPendingKill() || pawn->bIsDying || pawn->bIsDBNO) return nullptr;
            static TWeakObjectPtr<AFortPawn> previousPawn;
            static UBoolProperty* targeting = nullptr;
            if (pawn != previousPawn.Get())
            {
                previousPawn = pawn;
                targeting = Flag(pawn->GetClass(), L"bIsTargeting");
            }
            if (!targeting || !targeting->GetPropertyValue_InContainer(pawn)) return nullptr;
            auto weapon = static_cast<AFortWeapon*>(pawn->CurrentWeapon);
            return weapon && !weapon->IsPendingKill() && weapon->WeaponData ? weapon : nullptr;
        }

        static bool IsSniper(AFortWeapon* weapon)
        {
            const auto name = weapon->WeaponData->GetName();
            // NoScope is the Hunting Rifle. Crossbows also use the Sniper prefix.
            return name.StartsWith(L"WID_Sniper_BoltAction_Scope_") ||
                   name.StartsWith(L"WID_Sniper_Standard_Scope_") ||
                   name.StartsWith(L"WID_Sniper_NoScope_");
        }

        static void Extend(UObject* component)
        {
            Settings settings(component);
            auto distance = settings.FocalDistance();
            if (!distance || !std::isfinite(*distance) || *distance >= Profiles::SniperFocusDistance) return;
            auto enabled = Flag(settings.schema, L"bOverride_DepthOfFieldFocalDistance");
            if (!enabled || !enabled->GetPropertyValue_InContainer(settings.data)) return;
            auto existing = std::find_if(saved.begin(), saved.end(),
                [component](const SavedDistance& item) { return item.component.Get() == component; });
            if (existing == saved.end()) saved.push_back({component, *distance});
            else existing->distance = *distance;
            *distance = Profiles::SniperFocusDistance;
        }

        static void Scope()
        {
            // Also handle live copies created before the templates loaded.
            // In B_Ranged_Generic, 10 is DownScope and 11 is the reticle.
            auto weapon = active.Get();
            if (!weapon || weapon->IsPendingKill() || !componentType) return;
            for (auto component : weapon->GetComponentsByClass(componentType))
            {
                if (!component || component->IsPendingKill()) continue;
                auto field = Field(component->GetClass(), L"Priority", CASTCLASS_UFloatProperty);
                if (!field || field->ElementSize != sizeof(float)) continue;
                const auto priority = *field->ContainerPtrToValuePtr<float>(component);
                if (priority != 10.f && priority != 11.f) continue;
                Settings settings(component);
                if (settings.data) Profiles::Scope(settings);
            }
        }

        static void Restore()
        {
            for (const auto& item : saved)
            {
                auto distance = Settings(item.component.Get()).FocalDistance();
                if (distance && *distance == Profiles::SniperFocusDistance) *distance = item.distance;
            }
            saved.clear();
            active = {};
        }
    }

    static void UpdateAim(APlayerController* pc)
    {
        auto weapon = Aim::TargetedWeapon(pc);
        if (weapon == Aim::active.Get() && (weapon || Aim::saved.empty())) return;
        Aim::Restore();
        if (!weapon) return;
        Aim::active = weapon;
        if (Aim::IsSniper(weapon))
            for (auto& entry : focusComponents) Aim::Extend(entry.component.Get());
        Aim::Scope();
    }

    static void AerialEdges(bool high)
    {
        if (high == aerial) return;
        // 3.6 normally suppresses SkinAndMeshOutlinePostProcess in BR.
        // Keep its ground-level look, but don't add that edge pass to an
        // already defocused island. Never disable a camera or storm volume.
        if (auto actor = manager.Get())
            if (auto flag = Flag(actor->GetClass(), L"bBasePostProcessMaterialDisabledInBROnly"))
                flag->SetPropertyValue_InContainer(actor, high);
        aerial = high;
        auto sharpen = IConsoleManager::Get().FindConsoleVariable(L"r.Tonemapper.Sharpen");
        if (sharpen && high && sharpen->GetFloat() == .5f)
        {
            sharpen->SetWithCurrentPriority(0.f);
            restoreSharpen = sharpen->GetFloat() == 0.f;
        }
        else if (!high && restoreSharpen)
        {
            if (sharpen && sharpen->GetFloat() == 0.f) sharpen->SetWithCurrentPriority(.5f);
            restoreSharpen = false;
        }
        Log::Info(L"KTB Remix: aerial depth of field {}", high);
    }

    // CL-4019403 can apply scalability again after the world is loaded.
    // Check on the existing view refresh, even when focus has stopped moving.
    // Only undo overrides we made, and leave the variable's priority intact.
    static void SyncTranslucency(bool beforeDof, bool enteringFlight = false)
    {
        static bool restore = false;
        auto separate = IConsoleManager::Get().FindConsoleVariable(L"r.SeparateTranslucency");
        if (!separate) return;
        const int before = separate->GetInt();
        if (beforeDof && before == 1)
        {
            const bool reapplied = restore;
            separate->SetWithCurrentPriority(0);
            restore = separate->GetInt() == 0;
            Log::Info(L"KTB Remix: composite translucency before depth of field {}, reapplied {}", restore, reapplied);
        }
        else if (!beforeDof && restore)
        {
            if (before == 0) separate->SetWithCurrentPriority(1);
            restore = false;
        }
        if (enteringFlight)
            Log::Info(L"KTB Remix: flight r.SeparateTranslucency {} -> {}", before, separate->GetInt());
    }

    static void UpdateView(APlayerController* pc)
    {
        Aim::allowed = false;
        if (!inAthena || !manager.IsValid()) return;
        auto camera = static_cast<APlayerCameraManager*>(ObjectField(pc, L"PlayerCameraManager"));
        if (!camera) return;
        // The bus has a camera even between pawns. A height buffer keeps
        // the pass stable through the handoff to diving and gliding.
        const auto z = camera->GetCameraLocation().Z;
        auto quality = IConsoleManager::Get().FindConsoleVariable(L"r.DepthOfFieldQuality");
        const bool enabled = quality && quality->GetInt() > 0;
        const bool high = enabled && z > (aerial ? 22000.f : 25000.f);
        SyncTranslucency(enabled, high && !aerial);
        AerialEdges(high);
        const float blend = enabled ? std::clamp((z - 22000.f) / 13000.f, 0.f, 1.f) : 0.f;
        Aim::allowed = enabled && !high && blend == 0.f;
        if (!Aim::allowed) Aim::Restore();
        else Aim::Scope(); // Catch a scope component created after ADS began.
        const bool changed = focusBlend != blend;
        if (!changed && !aerial && focusBlend == 0.f) return;
        UObject* outline = nullptr;
        if (aerial)
        {
            auto base = ObjectField(manager.Get(), L"BasePostProcessMaterial");
            auto mid = ObjectField(manager.Get(), L"PostProcessMaterialMID");
            if (base && base->GetFName() == FName(L"SkinAndMeshOutlinePostProcess", FNAME_Find)
                && ObjectField(mid, L"Parent") == base) outline = mid;
        }
        for (auto& entry : focusComponents)
        {
            Settings settings(entry.component.Get());
            if (!settings.data) continue;
            entry.SetOutline(settings, outline);
            if (changed) Profiles::WorldFocus(settings, blend);
        }
        focusBlend = blend;
        if (changed && (blend == 0.f || blend == 1.f))
            Log::Info(L"KTB Remix: flight focus blend {}, {} components", blend, focusComponents.size());
    }

    static void Renderer(bool athena)
    {
        inAthena = false;
        if (!Natives::IConsoleManager_Singleton || !*Natives::IConsoleManager_Singleton) return;
        if (Natives::IConsoleManager_FindConsoleVariableIndex < 0 && !Finder::ResolveConsoleManager()) return;
        AerialEdges(false);
        inAthena = athena;
        auto exposure = IConsoleManager::Get().FindConsoleVariable(L"r.EyeAdaptationQuality");
        // 1.11 uses histogram metering. Respect explicitly disabled eye adaptation.
        if (exposure && exposure->GetInt() == 1) exposure->Set(TEXT("2"));

        // Drawing foliage translucency after Gaussian DoF leaves sharp cutouts.
        auto quality = IConsoleManager::Get().FindConsoleVariable(L"r.DepthOfFieldQuality");
        SyncTranslucency(athena && quality && quality->GetInt() > 0);
    }

    static void ApplyTimeOfDay(AActor* manager, UClass* componentClass, bool menu)
    {
        Aim::Restore();
        Aim::componentType = componentClass;
        focusComponents.clear();
        focusBlend = 0.f;
        auto skipMaterial = Flag(manager->GetClass(), L"bBasePostProcessMaterialDisabledInBROnly");
        if (skipMaterial) skipMaterial->SetPropertyValue_InContainer(manager, aerial);
        // The low-priority copies are used during the transition through dawn.
        // Do not touch the live phase, time, blend weights or storm/camera FX.
        static constexpr std::wstring_view names[] = {
            L"MorningPostProcessComponent", L"DayPostProcessComponent",
            L"EveningPostProcessComponent", L"NightPostProcessComponent",
            L"DayLowPriClonedPPC", L"EveningLowPriClonedPPC", L"NightLowPriClonedPPC"
        };
        int applied = 0;
        for (auto component : manager->GetComponentsByClass(componentClass))
        {
            if (!component) continue;
            auto name = component->GetName().ToStdString();
            const auto it = std::find(std::begin(names), std::end(names), name);
            if (it == std::end(names)) continue;
            const auto index = it - std::begin(names);
            Settings settings(component);
            if (!settings.data) continue;
            Profiles::TimeOfDay(settings, static_cast<Profiles::Phase>(index < 4 ? index : index - 3), menu);
            if (inAthena && !menu) focusComponents.push_back({FWeakObjectPtr(component), {}});
            if (menu)
            {
                if (auto bit = Flag(component->GetClass(), L"bEnabled"))
                    bit->SetPropertyValue_InContainer(component, true);
            }
            if (settings.complete) ++applied;
        }
        Log::Info(L"KTB Remix: {} of 7 time-of-day profiles applied in {}", applied, menu ? L"frontend" : L"Athena");
    }

    // In v3.6 the upper asphalt slab by Tilted's clock tower occludes its
    // own surface. The lower road uses the same asset and lights correctly.
    static void TiltedUnderpass(UWorld* world)
    {
        auto slab = FindObject<AActor>(ANY_PACKAGE, L"S_Elevation_Ground_Z35_2");
        if (!slab || slab->GetWorld() != world) return;
        auto component = slab->GetRootComponent();
        auto mesh = ObjectField(component, L"StaticMesh");
        if (!mesh || mesh->GetFName() != FName(L"S_Elevation_Ground_Z", FNAME_Find)) return;
        if (FVector::DistSquared(component->GetComponentLocation(), FVector(29108.f, -64384.f, 384.f)) > 1.f)
            return;

        auto lighting = Flag(component->GetClass(), L"bAffectDistanceFieldLighting");
        auto shadow = Flag(component->GetClass(), L"CastShadow");
        if (!lighting || !shadow || !lighting->GetPropertyValue_InContainer(component)) return;
        // This build exposes no SetAffectDistanceFieldLighting. Invalidate
        // the render state via SetCastShadow, restoring the original setting
        // in the same game-thread callback, before the proxy is rebuilt.
        auto set = component->FindFunction(FName(L"SetCastShadow", FNAME_Find));
        if (!set) return;
        bool casts = shadow->GetPropertyValue_InContainer(component);
        Reflection::FParams change(set, true), restore(set, true);
        if (!change.Set(L"NewCastShadow", !casts) || !restore.Set(L"NewCastShadow", casts)) return;
        lighting->SetPropertyValue_InContainer(component, false);
        change.Call(component);
        restore.Call(component);
        Log::Info(L"KTB Remix: corrected Tilted underpass distance-field lighting");
    }

    static void Refresh(UWorld* world, bool menu, bool first)
    {
        static FWeakObjectPtr scopes[2];
        static std::vector<FWeakObjectPtr> volumes;
        if (first)
        {
            Aim::allowed = false;
            Aim::Restore();
            manager = {};
            volumes.clear();
            focusComponents.clear();
            focusBlend = 0.f;
            Renderer(world->GetName().ToStdString() == L"Athena_Terrain");
        }
        if (inAthena && !menu) TiltedUnderpass(world);
        auto componentClass = FindObject<UClass>(nullptr, TEXT("/Script/Engine.PostProcessComponent"));
        if (!componentClass) return;
        if (!manager.IsValid())
        {
            auto type = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortTimeOfDayManager"));
            if (type) for (auto actor : UGameplayStatics::GetAllActorsOfClass(world, type))
            {
                if (!actor) continue;
                const auto cls = actor->GetClass()->GetName().ToStdString();
                if (cls != (menu ? L"TODM_Disabled_C" : L"TODM_A_Child_Athena_Optimize_C")) continue;
                ApplyTimeOfDay(actor, componentClass, menu);
                manager = actor;
                break;
            }
        }
        // Scope components are created on demand from the two templates.
        // Set them before the player equips a scoped weapon.
        constexpr const wchar_t* templates[] = {
            L"/Game/Weapons/Blueprints/B_Ranged_Generic.B_Ranged_Generic_C:NODE_AddPostProcessComponent-1",
            L"/Game/Weapons/Blueprints/B_Ranged_Generic.B_Ranged_Generic_C:NODE_AddPostProcessComponent-2",
        };
        for (int i = 0; i < 2; ++i)
        {
            if (scopes[i].IsValid()) continue;
            auto object = StaticFindObject(componentClass, nullptr, templates[i]);
            Settings settings(object);
            if (!settings.data) continue;
            Profiles::Scope(settings);
            scopes[i] = object;
            if (settings.complete) Log::Info(L"KTB Remix: scope profile {} applied", i + 1);
        }
        if (!menu) return;
        auto type = FindObject<UClass>(nullptr, TEXT("/Script/Engine.PostProcessVolume"));
        if (!type) return;
        std::erase_if(volumes, [](const auto& entry) { return !entry.IsValid(); });
        for (auto volume : UGameplayStatics::GetAllActorsOfClass(world, type))
        {
            if (!volume || std::any_of(volumes.begin(), volumes.end(),
                [volume](const auto& entry) { return entry.Get() == volume; })) continue;
            Settings settings(volume);
            if (!settings.data) continue;
            auto name = volume->GetName().ToStdString();
            if (Profiles::Frontend(settings, name) && settings.complete)
                Log::Info(L"KTB Remix: {} profile applied", name);
            volumes.emplace_back(volume);
        }
    }
}

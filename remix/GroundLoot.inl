// SPDX-License-Identifier: GPL-3.0-only
// Included inside KtbRemix. Work with the client's local pickup visuals only.
// There is no replicated change to an item, its rarity, or its inventory entry.
namespace GroundLoot
{
    constexpr float Range = 3200.f;
    constexpr size_t Limit = 24;
    // CL-3807424 B_Pickups_C. Linear values straight from Outline Rarity
    // Colors. These are the Color values on the 1.11 weapon materials.
    // FortPickupEffect.PickupColor is a separate, brighter vector.
    constexpr FLinearColor Tints[] = {
        {.085f, .067984f, .0527f, 1.f}, {.027193f, .1f, .013316f, 1.f},
        {.058398f, .322668f, .68703f, 1.f}, {.213776f, .073712f, .98283f, 1.f},
        {.555f, .328764f, .024975f, 1.f}, {.775f, .325329f, .0155f, 1.f}
    };
    constexpr float Sweep[] = {0.f, .4f, 1.f, 2.f, 3.f, 4.f};

    // The 3.6 blueprint re-reads these arrays when its mesh streams in.
    // Keep a copy of only this actor's tier and leave shared defaults alone.
    template <class T>
    struct SavedEntry
    {
        T original{};
        bool saved = false;

        void Set(AActor* actor, const wchar_t* name, int tier, const T& value, bool restore)
        {
            if (restore && !saved) return;
            auto field = static_cast<UArrayProperty*>(Field(actor->GetClass(), name, CASTCLASS_UArrayProperty));
            if (!field || !field->Inner || field->Inner->ElementSize != sizeof(T)) return;
            auto& array = *field->ContainerPtrToValuePtr<TArray<T>>(actor);
            if (tier < 0 || tier >= array.Num()) return;
            auto& entry = array[tier];
            if (std::memcmp(&entry, &value, sizeof(T)) == 0)
            {
                if (restore) entry = original;
            }
            else if (!restore)
            {
                original = entry;
                saved = true;
                entry = value;
            }
        }
    };

    static bool Initialize(AActor* pickup, UObject* mid, const wchar_t* name)
    {
        if (!mid) return false;
        auto fn = pickup->FindFunction(FName(name, FNAME_Find));
        if (!fn) return false;
        Reflection::FParams args(fn, true);
        return args.Set(L"Mid", mid) && args.Call(pickup);
    }

    // The blueprint's Mesh MIDs array is empty on live 3.6 weapons.
    // Update the actual per-weapon materials, never their shared parent.
    static bool Retint(AActor* pickup, FLinearColor tint)
    {
        auto color = Field(pickup->GetClass(), L"Rarity Color", CASTCLASS_UStructProperty);
        if (!color || color->ElementSize != sizeof(tint)) return false;
        *color->ContainerPtrToValuePtr<FLinearColor>(pickup) = tint;
        auto midClass = FindObject<UClass>(nullptr, TEXT("/Script/Engine.MaterialInstanceDynamic"));
        auto mesh = ObjectField(pickup, L"SkeletalOrStaticMeshAssetPrimitive");
        if (!midClass || !mesh) return false;
        auto num = mesh->FindFunction(FName(TEXT("GetNumMaterials"), FNAME_Find));
        auto get = mesh->FindFunction(FName(TEXT("GetMaterial"), FNAME_Find));
        if (!num || !get) return false;
        Reflection::FParams count(num);
        if (!count.Call(mesh)) return false;
        const auto slots = count.Take<int32_t>(L"ReturnValue");
        bool applied = false;
        for (int32_t i = 0; i < slots; ++i)
        {
            Reflection::FParams material(get);
            if (!material.Set(L"ElementIndex", i) || !material.Call(mesh)) continue;
            auto mid = material.Take<UObject*>(L"ReturnValue");
            if (mid && mid->IsA(midClass))
                applied |= Initialize(pickup, mid, L"SetInitialHologramParams");
        }
        return applied;
    }

    static bool ColorParameter(UObject* mid, FLinearColor color)
    {
        auto set = mid ? mid->FindFunction(FName(L"SetVectorParameterValue", FNAME_Find)) : nullptr;
        if (!set) return false;
        Reflection::FParams params(set);
        return params.Set(L"ParameterName", FName(L"Color")) && params.Set(L"Value", color) && params.Call(mid);
    }

    static UObject* CreateMaterial(UObject* component, int32_t slot, UObject* source)
    {
        auto create = component->FindFunction(FName(L"CreateDynamicMaterialInstance", FNAME_Find));
        if (!source || !create || slot < 0) return nullptr;
        Reflection::FParams params(create);
        if (!params.Set(L"ElementIndex", slot) || !params.Set(L"SourceMaterial", source)
            || !params.Call(component)) return nullptr;
        return params.Take<UObject*>(L"ReturnValue");
    }

    static bool ScalarParameter(UObject* mid, const wchar_t* name, float value)
    {
        auto set = mid->FindFunction(FName(L"SetScalarParameterValue", FNAME_Find));
        if (!set) return false;
        Reflection::FParams params(set, true);
        return params.Set(L"ParameterName", FName(name)) && params.Set(L"Value", value) && params.Call(mid);
    }

    // The 3.6 grid is a mesh with an already initialized, potentially
    // pooled material. Changing BackgroundRarityColors does not recolor it.
    // Give this component its own instance, preserving the original for exit.
    struct Grid
    {
        FWeakObjectPtr component, original, owned;

        static UObject* Material(UObject* mesh)
        {
            auto get = mesh->FindFunction(FName(L"GetMaterial", FNAME_Find));
            if (!get) return nullptr;
            Reflection::FParams params(get);
            if (!params.Set(L"ElementIndex", 0) || !params.Call(mesh)) return nullptr;
            return params.Take<UObject*>(L"ReturnValue");
        }

        void Release()
        {
            auto mesh = component.Get();
            if (mesh && owned.IsValid() && Material(mesh) == owned.Get())
            {
                if (auto set = mesh->FindFunction(FName(L"SetMaterial", FNAME_Find)))
                {
                    Reflection::FParams params(set);
                    if (params.Set(L"ElementIndex", 0) && params.Set(L"Material", original.Get()))
                        params.Call(mesh);
                }
            }
            *this = {};
        }

        void Apply(AActor* pickup, int tier)
        {
            auto mesh = ObjectField(pickup, L"Background");
            if (mesh != component.Get()) Release();
            if (!mesh) return;
            auto current = Material(mesh);
            if (!current || current == owned.Get()) return;
            auto parent = ObjectField(current, L"Parent");
            auto base = parent ? parent : current;
            if (base->GetFName() != FName(L"M_Pickup_Blueprint_BG_01", FNAME_Find)) return;
            auto instance = CreateMaterial(mesh, 0, base);
            if (!instance || instance == current) return;
            component = mesh;
            original = current;
            owned = instance;
            // Retain the game's fade distances and animation phase setup,
            // then override only the color it just took from the S3 table.
            if (!Initialize(pickup, instance, L"SetInitialBGRaysParams") || !ColorParameter(instance, Tints[tier]))
            {
                Release();
                return;
            }
        }
    };

    // The native shader uses angular U and radial V. Give U=0 and U=1
    // identical positions but separate vertices so no triangle interpolates
    // across the wrap. Red controls ray intensity in this material.
    static bool BuildFlareSurface(USceneComponent* mesh)
    {
        auto create = mesh->FindFunction(FName(L"CreateMeshSection_LinearColor", FNAME_Find));
        if (!create) return false;
        Reflection::FParams section(create, true);
        auto points = section.Get<TArray<FVector>>(L"Vertices");
        auto indices = section.Get<TArray<int32_t>>(L"Triangles");
        auto normals = section.Get<TArray<FVector>>(L"Normals");
        auto uv = section.Get<TArray<FVector2D>>(L"UV0");
        auto colors = section.Get<TArray<FLinearColor>>(L"VertexColors");
        if (!points || !indices || !normals || !uv || !colors) return false;

        constexpr float radius = 56.f;
        constexpr int sectors = 96, rings = 20, stride = sectors + 1;
        constexpr int count = stride * (rings + 1);
        points->Reserve(count);
        normals->Reserve(count);
        uv->Reserve(count);
        colors->Reserve(count);
        indices->Reserve(6 * sectors * (2 * rings - 1));
        FVector rim[stride];
        for (int k = 0; k < sectors; ++k)
        {
            const float angle = (float(k) / sectors) * 6.283185307f;
            rim[k] = {std::cos(angle), std::sin(angle), 0.f};
        }
        rim[sectors] = rim[0];
        for (int j = 0; j <= rings; ++j)
        {
            const float v = float(j) / rings;
            // Keep the core intact, then fall smoothly to zero at the rim.
            const float t = std::clamp((v - .14f) / .86f, 0.f, 1.f);
            const float intensity = 1.f - t * t * (3.f - 2.f * t);
            for (int k = 0; k <= sectors; ++k)
            {
                points->Add(rim[k] * (v * radius));
                normals->Add({0.f, 0.f, 1.f});
                uv->Add({float(k) / sectors, v});
                colors->Add({intensity, 0.f, 0.f, 0.f});
                if (!j || !k) continue;
                // Both windings, with a single triangle per side at the center.
                const int d = j * stride + k, c = d - 1, b = d - stride, a = b - 1;
                if (j > 1)
                    for (int i : {a, b, c, c, b, a}) indices->Add(i);
                for (int i : {b, d, c, c, d, b}) indices->Add(i);
            }
        }
        return section.Call(mesh);
    }

    // 3.6 registers dynamic components through the blueprint's AddComponent
    // template lookup. Expose a transient template only during that call on
    // the game thread. Restore the exact original array, including its storage.
    static USceneComponent* AddFlareSurface(AActor* local, UClass* bp, const FTransform& transform)
    {
        auto type = FindObject<UClass>(nullptr, L"/Script/ProceduralMeshComponent.ProceduralMeshComponent");
        auto add = local->FindFunction(FName(L"AddComponent", FNAME_Find));
        auto field = static_cast<UArrayProperty*>(Field(bp->GetClass(), L"ComponentTemplates", CASTCLASS_UArrayProperty));
        auto context = bp->GetDefaultObject();
        if (!type || !add || !context || !field || !field->Inner ||
            !field->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UObjectProperty)) return nullptr;
        static TWeakObjectPtr<USceneComponent> prototype;
        auto source = prototype.Get();
        if (!source || source->GetOuter() != bp)
        {
            source = NewObject<USceneComponent>(bp, type, FName(),
                static_cast<EObjectFlags>(RF_Transient | RF_ArchetypeObject));
            if (!source) return nullptr;
            source->GetMember_Mobility() = EComponentMobility::Movable;
            if (auto flag = Flag(type, L"CastShadow")) flag->SetPropertyValue_InContainer(source, false);
            prototype = source;
        }
        Reflection::FParams args(add, true);
        if (!args.Set(L"TemplateName", source->GetFName()) || !args.Set(L"ComponentTemplateContext", context)
            || !args.Set(L"RelativeTransform", transform)) return nullptr;
        auto& templates = *field->ContainerPtrToValuePtr<TArray<UObject*>>(bp);
        TArray<UObject*> copy = templates;
        copy.Add(source);
        {
            struct Restore
            {
                TArray<UObject*>& live;
                TArray<UObject*>& saved;
                ~Restore() { std::swap(live, saved); }
            } restore{templates, copy};
            std::swap(templates, copy);
            if (!args.Call(local)) return nullptr;
        }
        auto mesh = args.Take<USceneComponent*>(L"ReturnValue");
        return mesh && mesh->IsA(type) && local->GetRootComponent() == mesh ? mesh : nullptr;
    }

    // The grid and rays are two distance ranges of one material. Keep the
    // pickup's background intact and draw a local, non-colliding second
    // instance just before it in the translucent pass.
    struct Flare
    {
        TWeakObjectPtr<AActor> actor;
        FWeakObjectPtr background, material;

        void Release()
        {
            if (auto local = actor.Get())
            {
                local->SetActorHiddenInGame(true);
                local->K2_DestroyActor();
            }
            *this = {};
        }

        bool Create(UWorld* world, AActor* owner, USceneComponent* grid, UObject* base, FLinearColor tint)
        {
            auto cls = FindObject<UClass>(nullptr, L"/Script/Engine.Actor");
            if (!owner || !base || !cls) return false;
            FTransform transform;
            transform.Translation = grid->GetComponentLocation();
            // M_Pickup_Blueprint_BG_01 already turns its YZ plane toward the
            // view. Rotating it toward the camera a second time makes the
            // rays collapse to a line at some headings.
            transform.Rotation = FRotator(90.f, 0.f, 0.f).Quaternion();
            auto local = UGameplayStatics::BeginDeferredActorSpawnFromClass(world, cls, transform,
                ESpawnActorCollisionHandlingMethod::AlwaysSpawn, owner);
            if (!local) return false;
            local = UGameplayStatics::FinishSpawningActor(local, transform);
            if (!local) return false;
            actor = local;
            local->SetActorEnableCollision(false);
            auto mesh = AddFlareSurface(local, owner->GetClass(), transform);
            if (!mesh || !BuildFlareSurface(mesh)) return false;
            auto sort = mesh->FindFunction(FName(L"SetTranslucentSortPriority", FNAME_Find));
            if (!sort) return false;
            Reflection::FParams order(sort, true);
            int32_t priority = 0;
            auto field = Field(grid->GetClass(), L"TranslucencySortPriority", CASTCLASS_UInt16Property);
            if (field && field->ElementSize == sizeof(int16_t))
                priority = *field->ContainerPtrToValuePtr<int16_t>(grid);
            if (!order.Set(L"NewTranslucentSortPriority", priority - 1) || !order.Call(mesh)) return false;
            auto mid = CreateMaterial(mesh, 0, base);
            if (!mid || !Initialize(owner, mid, L"SetInitialBGRaysParams")) return false;
            // The long-range rays pull 90 cm toward the camera. At pickup
            // distance that puts them in front of the player despite depth
            // testing. Keep just this extra layer at the item's depth.
            if (!ScalarParameter(mid, L"MoveTowardsCamera", 0.f)) return false;
            // The flare adds light. Halve its linear contribution without
            // fading the front grid or changing the generic material asset.
            const FLinearColor half{tint.R * .5f, tint.G * .5f, tint.B * .5f, tint.A};
            if (!ColorParameter(mid, half) || !ScalarParameter(mid, L"Start Fade", 10.f)
                || !ScalarParameter(mid, L"End Fade", 90.f)) return false;
            // Follow the grid's bob and scale without inheriting its spin.
            auto absolute = Flag(mesh->GetClass(), L"bAbsoluteRotation");
            if (!absolute) return false;
            absolute->SetPropertyValue_InContainer(mesh, true);
            local->AttachToComponent(grid, EAttachmentRule::SnapToTarget, EAttachmentRule::KeepWorld,
                EAttachmentRule::SnapToTarget);
            if (ObjectField(mesh, L"AttachParent") != grid) return false;
            background = grid;
            material = mid;
            return true;
        }

        void Apply(UWorld* world, AActor* pickup, const Grid& grid, int tier)
        {
            auto mesh = static_cast<USceneComponent*>(grid.component.Get());
            if (mesh && mesh == background.Get() && actor.IsValid() && material.IsValid()) return;
            Release();
            if (!mesh || !grid.owned.IsValid()) return;
            auto base = ObjectField(grid.owned.Get(), L"Parent");
            if (!Create(world, pickup, mesh, base, Tints[tier])) Release();
        }
    };

    // Keep only the shared sparkle template resident on the bus. All world
    // objects, actors, material instances and emitters remain weakly held.
    static UObject* SharedAsset(FWeakObjectPtr& cache, const wchar_t* type, const wchar_t* path, bool load)
    {
        if (auto asset = cache.Get()) return asset;
        auto cls = FindObject<UClass>(nullptr, type);
        if (!cls) return nullptr;
        auto asset = StaticFindObject(cls, nullptr, path);
        if (!asset && load) asset = StaticLoadObject(cls, nullptr, path, nullptr, LOAD_NoWarn | LOAD_Quiet);
        if (asset && !asset->IsRooted()) asset->AddToRoot();
        cache = asset;
        return asset;
    }

    // Preload once in the lobby. 3.6 removed the old P_Pickup system.
    // Its collection ribbon only emits with movement, so it cannot produce
    // a persistent effect on stationary equipment.
    static UObject* StationaryTemplate(bool load)
    {
        static FWeakObjectPtr source;
        return SharedAsset(source, L"/Script/Engine.ParticleSystem",
            L"/Game/Effects/Fort_Effects/Effects/Characters/Outlander/InTheZone/P_Outlander_InTheZone_Running.P_Outlander_InTheZone_Running", load);
    }

    static void Preload()
    {
        StationaryTemplate(true);
    }

    static void Stop(UObject* effect)
    {
        if (!effect) return;
        if (auto fn = effect->FindFunction(FName(TEXT("Deactivate"), FNAME_Find)))
            Reflection::FParams(fn).Call(effect);
    }

    static UObject* Sparkles(AActor* pickup)
    {
        auto ps = StationaryTemplate(false);
        auto root = pickup->GetRootComponent();
        auto statics = UGameplayStatics::StaticClass();
        if (!ps || !root || !statics) return nullptr;
        auto spawn = statics->FindFunctionByName(FName(TEXT("SpawnEmitterAttached"), FNAME_Find));
        if (!spawn) return nullptr;
        Reflection::FParams params(spawn);
        // The native emitter starts at torso height. Keep the small
        // sparkles centered on the pickup as it bobs, away from the grip.
        constexpr float scale = .60f;
        if (!params.Set(L"EmitterTemplate", ps) || !params.Set(L"AttachToComponent", root)
            || !params.Set(L"Location", FVector(0.f, 0.f, -36.f))
            || !params.Set(L"Scale", FVector(scale, scale, scale)) || !params.Set(L"bAutoDestroy", true)
            || !params.Call(statics->GetDefaultObject())) return nullptr;
        auto effect = params.Take<UObject*>(L"ReturnValue");
        if (!effect) return nullptr;
        auto enable = effect->FindFunction(FName(TEXT("SetEmitterEnable"), FNAME_Find));
        if (!enable) { Stop(effect); return nullptr; }
        const auto disable = [&](const wchar_t* name)
        {
            Reflection::FParams channel(enable);
            return channel.Set(L"EmitterName", FName(name)) && channel.Set(L"bNewEnableState", false)
                && channel.Call(effect);
        };
        if (!disable(L"DotsMoving") || !disable(L"Light Running")) { Stop(effect); return nullptr; }
        return effect;
    }

    struct Active
    {
        TWeakObjectPtr<AActor> actor;
        TWeakObjectPtr<UObject> effect;
        int tier;
        bool seen;
        FLinearColor original;
        FWeakObjectPtr mesh;
        bool shine = false;
        SavedEntry<FLinearColor> outline;
        SavedEntry<float> sweep;
        Grid grid;
        Flare flare;

        void Palette(AActor* item, bool restore)
        {
            outline.Set(item, L"Outline Rarity Colors", tier, Tints[tier], restore);
            sweep.Set(item, L"Sweep Brightness", tier, Sweep[tier], restore);
        }
    };
    static std::vector<Active> active;

    static TWeakObjectPtr<UWorld> lastWorld;
    static TWeakObjectPtr<APlayerController> controller;
    static TWeakObjectPtr<UClass> pickupClass;
    static int32_t scanned = 0;

    static void Refresh(UWorld* world, APlayerController* pc, const std::vector<AActor*>* dropped = nullptr)
    {
        auto viewer = pc->GetPawn();
        static TWeakObjectPtr<AActor> lastViewer;
        static bool reported = false;
        if (!viewer || lastViewer.Get() != viewer || lastWorld.Get() != world)
        {
            lastViewer = viewer;
            reported = false;
        }
        if (lastWorld.Get() != world)
        {
            active.clear();
            lastWorld = world;
            Preload();
            Log::Info(L"KTB Remix: sparkle emitter available {}", StationaryTemplate(false) != nullptr);
        }
        auto pickups = FindObject<UClass>(nullptr, TEXT("/Game/Effects/Fort_Effects/Gameplay/Pickups/B_Pickups.B_Pickups_C"));
        auto weapons = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortWeaponItemDefinition"));
        auto origin = viewer ? viewer->GetRootComponent() : nullptr;
        if (!dropped)
        {
            controller = origin ? pc : nullptr;
            pickupClass = pickups;
            ULevel* level = world->PersistentLevel;
            scanned = level && origin && pickups ? level->GetActors().Num() : 0;
        }
        for (auto& entry : active) entry.seen = false;
        if (origin && pickups && weapons)
        {
            auto pos = origin->GetComponentLocation();
            auto collected = Flag(pickups, L"PickedUp");
            auto rarity = Field(pickups, L"Rarity Level", CASTCLASS_UIntProperty);
            auto color = Field(pickups, L"Rarity Color", CASTCLASS_UStructProperty);
            if (!collected || !rarity || !color || color->ElementSize != sizeof(FLinearColor)) return;
            struct Nearby { AActor* actor; float distance; int tier; };
            std::vector<Nearby> nearby;
            auto consider = [&](AActor* item)
            {
                if (!item || item->bHidden || collected->GetPropertyValue_InContainer(item)) return;
                auto root = item->GetRootComponent();
                if (!root) return;
                auto dist = FVector::DistSquared(root->GetComponentLocation(), pos);
                if (dist > Range * Range) return;
                auto def = ObjectField(item, L"ItemDefinition");
                if (!def || !def->IsA(weapons)) return;
                int tier = *rarity->ContainerPtrToValuePtr<int32_t>(item);
                if (tier >= 0 && tier < static_cast<int>(std::size(Tints))) nearby.push_back({item, dist, tier});
            };
            if (dropped)
            {
                for (auto item : *dropped) consider(item);
                if (nearby.empty()) return;
                // Keep the same nearest-24 budget even during rapid swaps.
                for (const auto& entry : active) consider(entry.actor.Get());
            }
            else
            {
                for (auto item : UGameplayStatics::GetAllActorsOfClass(world, pickups)) consider(item);
            }
            const auto count = (std::min)(Limit, nearby.size());
            std::partial_sort(nearby.begin(), nearby.begin() + count, nearby.end(),
                [](const Nearby& a, const Nearby& b) { return a.distance < b.distance; });
            for (size_t i = 0; i < count; ++i)
            {
                auto item = nearby[i].actor;
                auto tier = nearby[i].tier;
                auto found = std::find_if(active.begin(), active.end(), [&](const Active& a) {
                    return a.actor.Get() == item && a.tier == tier;
                });
                auto& current = *color->ContainerPtrToValuePtr<FLinearColor>(item);
                if (found == active.end())
                {
                    active.push_back({item, {}, tier, true, current, {}});
                    found = active.end() - 1;
                }
                found->seen = true;
                // A replicated pickup may finish building its mesh or set its
                // own color after the actor first becomes visible.
                const auto mesh = ObjectField(item, L"SkeletalOrStaticMeshAssetPrimitive");
                const auto& tint = Tints[tier];
                const bool changed = std::memcmp(&current, &tint, sizeof(tint)) != 0;
                if (changed) found->original = current;
                if (changed || !found->shine || found->mesh.Get() != mesh)
                {
                    found->Palette(item, false);
                    found->mesh = mesh;
                    found->shine = Retint(item, tint);
                }
                found->grid.Apply(item, tier);
                found->flare.Apply(world, item, found->grid, tier);
                if (!found->effect.IsValid()) found->effect = Sparkles(item);
                if (!reported && mesh && found->effect.IsValid() && found->shine && found->flare.actor.IsValid())
                {
                    Log::Info(L"KTB Remix: ground weapon tier {}, sparkle and sweep active, half-strength native flare behind grid", tier);
                    reported = true;
                }
            }
        }
        active.erase(std::remove_if(active.begin(), active.end(), [](Active& a) {
            if (a.seen) return false;
            Stop(a.effect.Get());
            a.flare.Release();
            if (auto item = a.actor.Get())
            {
                a.Palette(item, true);
                auto taken = Flag(item->GetClass(), L"PickedUp");
                // A collected item is still visible as it flies into the
                // backpack. Let it take its private grid material with it.
                if (taken && taken->GetPropertyValue_InContainer(item)) return true;
                auto level = Field(item->GetClass(), L"Rarity Level", CASTCLASS_UIntProperty);
                if (taken && level &&
                    *level->ContainerPtrToValuePtr<int32_t>(item) == a.tier) Retint(item, a.original);
            }
            a.grid.Release();
            return true;
        }), active.end());
    }

    static void Tick()
    {
        auto world = lastWorld.Get();
        if (!world || world != GWorld) return;
        for (auto& entry : active)
        {
            auto pickup = entry.actor.Get();
            if (!pickup || pickup->bHidden || !entry.flare.background.IsValid())
                entry.flare.Release();
        }

        // Replicated drops append to the persistent level before it renders.
        // Read just the new entries, including when there was no loot nearby.
        // The periodic pass still covers streaming and player movement.
        auto pc = controller.Get();
        auto pickups = pickupClass.Get();
        ULevel* level = world->PersistentLevel;
        if (!pc || !pickups || !level) return;
        auto& actors = level->GetActors();
        const auto end = actors.Num();
        if (end == scanned) return;
        if (end < scanned)
        {
            // Garbage collection can compact the array past a fresh drop.
            Refresh(world, pc);
            return;
        }
        std::vector<AActor*> dropped;
        for (int32_t i = scanned; i < end; ++i)
        {
            auto item = actors[i];
            if (item && item->IsA(pickups)) dropped.push_back(item);
        }
        // Applying the flare appends its own actor and can reallocate Actors.
        scanned = end;
        if (!dropped.empty()) Refresh(world, pc, &dropped);
    }
}

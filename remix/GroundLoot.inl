// SPDX-License-Identifier: GPL-3.0-only
// Included inside KtbRemix. Work with the client's local pickup visuals only.
// There is no replicated change to an item, its rarity, or its inventory entry.
namespace GroundLoot
{
    // Only the extra geometry and particle emitters have a proximity budget.
    constexpr float FlareRange = 3200.f;
    constexpr size_t FlareLimit = 24;
    constexpr size_t MaterialBudget = 8; // amortize a streamed-in batch across game ticks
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
    static bool Retint(AActor* pickup, FLinearColor tint, std::vector<FWeakObjectPtr>* bound = nullptr)
    {
        auto color = Field(pickup->GetClass(), L"Rarity Color", CASTCLASS_UStructProperty);
        if (!color || color->ElementSize != sizeof(tint)) return false;
        *color->ContainerPtrToValuePtr<FLinearColor>(pickup) = tint;
        static TWeakObjectPtr<UClass> dynamicMaterial;
        auto midClass = dynamicMaterial.Get();
        if (!midClass)
        {
            midClass = FindObject<UClass>(nullptr, TEXT("/Script/Engine.MaterialInstanceDynamic"));
            dynamicMaterial = midClass;
        }
        auto mesh = ObjectField(pickup, L"SkeletalOrStaticMeshAssetPrimitive");
        if (!midClass || !mesh) return false;
        auto num = mesh->FindFunction(FName(TEXT("GetNumMaterials"), FNAME_Find));
        auto get = mesh->FindFunction(FName(TEXT("GetMaterial"), FNAME_Find));
        if (!num || !get) return false;
        Reflection::FParams count(num);
        if (!count.Call(mesh)) return false;
        const auto slots = count.Take<int32_t>(L"ReturnValue");
        if (slots <= 0) return false;
        if (bound) bound->resize(slots);
        bool applied = false;
        for (int32_t i = 0; i < slots; ++i)
        {
            Reflection::FParams material(get);
            if (!material.Set(L"ElementIndex", i) || !material.Call(mesh)) continue;
            auto mid = material.Take<UObject*>(L"ReturnValue");
            if (!mid || !mid->IsA(midClass))
            {
                if (bound) (*bound)[i].Reset();
                continue;
            }
            // Streaming can replace just one material without changing the mesh.
            if (bound && (*bound)[i].Get() == mid) applied = true;
            else if (Initialize(pickup, mid, L"SetInitialHologramParams"))
            {
                if (bound) (*bound)[i] = mid;
                applied = true;
            }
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

        void Apply(AActor* pickup, int tier, bool refresh)
        {
            auto mesh = ObjectField(pickup, L"Background");
            if (mesh != component.Get()) Release();
            if (!mesh) return;
            auto current = Material(mesh);
            if (!current) return;
            if (current == owned.Get())
            {
                if (refresh) ColorParameter(current, Tints[tier]);
                return;
            }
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
        int tier = -1;
        bool seen = false, queued = false;
        float distance = 0.f;
        double settleUntil = 0., verifyAt = 0.;
        FLinearColor original{};
        SavedEntry<FLinearColor> outline;
        SavedEntry<float> sweep;
        FWeakObjectPtr mesh;
        std::vector<FWeakObjectPtr> materials;
        Grid grid;
        TWeakObjectPtr<UObject> effect;
        Flare flare;

        void Palette(AActor* item, bool restore)
        {
            outline.Set(item, L"Outline Rarity Colors", tier, Tints[tier], restore);
            sweep.Set(item, L"Sweep Brightness", tier, Sweep[tier], restore);
        }

        void StopExtras()
        {
            Stop(effect.Get());
            effect = {};
            flare.Release();
        }

        void Release(bool taken)
        {
            StopExtras();
            if (auto item = actor.Get(); item && tier >= 0)
            {
                Palette(item, true);
                // Keep the private grid attached during the flight into the backpack.
                if (taken) return;
                auto level = Field(item->GetClass(), L"Rarity Level", CASTCLASS_UIntProperty);
                if (level && *level->ContainerPtrToValuePtr<int32_t>(item) == tier)
                    Retint(item, original);
            }
            grid.Release();
        }
    };

    struct KeyHash
    {
        size_t operator()(const FObjectKey& key) const { return GetTypeHash(key); }
    };

    // An object index alone can be reused after GC. Keys include the serial
    // number, and none of these records keeps a pickup or material alive.
    static std::unordered_map<FObjectKey, Active, KeyHash> active;
    static std::deque<FObjectKey> work, drops;
    static std::vector<Active*> close;
    static TWeakObjectPtr<UWorld> lastWorld;
    static TWeakObjectPtr<APlayerController> controller;
    static TWeakObjectPtr<UClass> pickupClass, weaponClass;
    static int32_t scanned = 0;
    static bool reported = false, reportedDistant = false;

    struct Fields
    {
        UClass* weapons;
        UBoolProperty* collected;
        UProperty *rarity, *color, *definition;

        explicit Fields(UClass* pickups)
            : weapons(weaponClass.Get()), collected(Flag(pickups, L"PickedUp")),
              rarity(Field(pickups, L"Rarity Level", CASTCLASS_UIntProperty)),
              color(Field(pickups, L"Rarity Color", CASTCLASS_UStructProperty)),
              definition(Field(pickups, L"ItemDefinition", CASTCLASS_UObjectProperty)) {}

        bool Ready() const
        {
            return weapons && collected && rarity && rarity->ElementSize == sizeof(int32_t)
                && color && color->ElementSize == sizeof(FLinearColor) && definition;
        }
    };

    static void Queue(Active& entry, bool urgent)
    {
        if (entry.queued) return;
        auto item = entry.actor.Get();
        if (!item) return;
        entry.queued = true;
        (urgent ? drops : work).emplace_back(item);
    }

    static bool Nearer(const Active* a, const Active* b) { return a->distance < b->distance; }

    // Only the nearest 24 need a second mesh and a particle system. Losing
    // that slot must never undo a weapon's color or its own animated grid.
    static void ConsiderExtras(Active& entry)
    {
        if (entry.distance > FlareRange * FlareRange)
        {
            if (std::erase(close, &entry)) entry.StopExtras();
            return;
        }
        if (std::find(close.begin(), close.end(), &entry) != close.end()) return;
        if (close.size() == FlareLimit)
        {
            // Distances can change between sweeps as a dropped item moves.
            auto farthest = std::max_element(close.begin(), close.end(), Nearer);
            if (entry.distance >= (*farthest)->distance) return;
            (*farthest)->StopExtras();
            *farthest = &entry;
            return;
        }
        close.push_back(&entry);
    }

    // Seed this instance's palette before the blueprint finishes streaming
    // the weapon. Material work is queued separately, nearest first.
    static Active* Observe(AActor* item, const Fields& fields, const FVector* origin, double now, bool appended)
    {
        if (!item || item->IsPendingKill() || fields.collected->GetPropertyValue_InContainer(item)) return nullptr;
        auto def = *fields.definition->ContainerPtrToValuePtr<UObject*>(item);
        if (def && !def->IsA(fields.weapons)) return nullptr;
        auto [it, fresh] = active.try_emplace(FObjectKey(item));
        auto& entry = it->second;
        if (fresh)
        {
            entry.actor = item;
            entry.settleUntil = now + .35;
        }
        entry.seen = true;
        auto root = item->GetRootComponent();
        entry.distance = root && origin ? FVector::DistSquared(root->GetComponentLocation(), *origin) : FLT_MAX;
        auto tier = *fields.rarity->ContainerPtrToValuePtr<int32_t>(item);
        const bool ready = def && tier >= 0 && tier < static_cast<int>(std::size(Tints));
        if (appended || (fresh && (!ready || item->bHidden))) Queue(entry, appended);
        if (!ready) return nullptr;
        auto& current = *fields.color->ContainerPtrToValuePtr<FLinearColor>(item);
        if (entry.tier != tier)
        {
            if (entry.tier >= 0) entry.Release(false);
            entry.tier = tier;
            entry.outline = {};
            entry.sweep = {};
            entry.materials.clear();
            entry.original = current;
            entry.Palette(item, false);
            entry.settleUntil = now + .35;
            entry.verifyAt = 0.;
        }
        if (std::memcmp(&current, &Tints[tier], sizeof(current)) != 0)
        {
            entry.original = current;
            entry.Palette(item, false);
            current = Tints[tier];
            entry.materials.clear();
            entry.verifyAt = 0.;
        }
        return &entry;
    }

    static void Refresh(UWorld* world, APlayerController* pc)
    {
        auto viewer = pc->GetPawn();
        static TWeakObjectPtr<AActor> lastViewer;
        if (lastViewer.Get() != viewer || lastWorld.Get() != world)
        {
            lastViewer = viewer;
            reported = reportedDistant = false;
        }
        if (lastWorld.Get() != world)
        {
            close.clear();
            active.clear();
            work.clear();
            drops.clear();
            lastWorld = world;
            Preload();
            Log::Info(L"KTB Remix: sparkle emitter available {}", StationaryTemplate(false) != nullptr);
        }
        controller = pc;
        auto pickups = FindObject<UClass>(nullptr, TEXT("/Game/Effects/Fort_Effects/Gameplay/Pickups/B_Pickups.B_Pickups_C"));
        pickupClass = pickups;
        weaponClass = FindObject<UClass>(nullptr, TEXT("/Script/FortniteGame.FortWeaponItemDefinition"));
        ULevel* level = world->PersistentLevel;
        scanned = level && pickups ? level->GetActors().Num() : 0;
        if (!pickups) return;
        const Fields fields(pickups);
        if (!fields.Ready()) return;

        auto root = viewer ? viewer->GetRootComponent() : nullptr;
        const auto pos = root ? root->GetComponentLocation() : FVector{};
        const auto now = FPlatformTime::Seconds();
        std::vector<Active*> ranked;
        ranked.reserve(active.size());
        for (auto& [key, entry] : active) entry.seen = false;
        for (auto item : UGameplayStatics::GetAllActorsOfClass(world, pickups))
        {
            auto entry = Observe(item, fields, root ? &pos : nullptr, now, false);
            if (entry && !item->bHidden && entry->actor.IsValid()) ranked.push_back(entry);
        }
        std::sort(ranked.begin(), ranked.end(), Nearer);
        close.clear();
        for (auto entry : ranked)
        {
            if (close.size() < FlareLimit && entry->distance <= FlareRange * FlareRange)
                close.push_back(entry);
            Queue(*entry, false);
        }
        // References to unordered_map values survive insertion. Drop all
        // close-list references to expired records before erasing them.
        for (auto it = active.begin(); it != active.end();)
        {
            auto& entry = it->second;
            auto item = entry.actor.Get();
            if (!entry.seen || !item)
            {
                std::erase(close, &entry);
                entry.Release(item && fields.collected->GetPropertyValue_InContainer(item));
                it = active.erase(it);
                continue;
            }
            if ((entry.flare.actor.IsValid() || entry.effect.IsValid())
                && std::find(close.begin(), close.end(), &entry) == close.end())
                entry.StopExtras();
            ++it;
        }
    }

    static void Tick()
    {
        auto world = lastWorld.Get();
        auto pc = controller.Get();
        auto pickups = pickupClass.Get();
        if (!world || world != GWorld || !pc || !pickups) return;
        for (auto entry : close)
        {
            auto item = entry->actor.Get();
            if (!item || item->bHidden || !entry->flare.background.IsValid())
                entry->flare.Release();
        }
        ULevel* level = world->PersistentLevel;
        if (!level) return;
        auto& actors = level->GetActors();
        const auto end = actors.Num();
        if (end < scanned)
        {
            // Garbage collection can compact the array past a fresh drop.
            Refresh(world, pc);
            return;
        }
        if (scanned == end && work.empty() && drops.empty()) return;
        const Fields fields(pickups);
        if (!fields.Ready()) return;
        auto viewer = pc->GetPawn();
        auto root = viewer ? viewer->GetRootComponent() : nullptr;
        const auto pos = root ? root->GetComponentLocation() : FVector{};
        const auto now = FPlatformTime::Seconds();
        for (int32_t i = scanned; i < end; ++i)
        {
            auto item = actors[i];
            if (item && item->IsA(pickups)) Observe(item, fields, root ? &pos : nullptr, now, true);
        }
        // Creating a flare can append actors and invalidate the level array.
        scanned = end;
        // A drop can arrive during an entire city streaming in. Retry it
        // ahead of the backlog, leaving room for regular work each tick.
        const auto urgent = (std::min)(MaterialBudget - 1, drops.size());
        const auto count = urgent + (std::min)(MaterialBudget - urgent, work.size());
        for (size_t i = 0; i < count; ++i)
        {
            auto& queue = i < urgent ? drops : work;
            auto it = active.find(queue.front());
            queue.pop_front();
            if (it == active.end()) continue;
            auto& entry = it->second;
            entry.queued = false;
            auto item = entry.actor.Get();
            if (!item || fields.collected->GetPropertyValue_InContainer(item))
            {
                entry.StopExtras();
                continue;
            }
            if (item->bHidden || !Observe(item, fields, root ? &pos : nullptr, now, false))
            {
                entry.StopExtras();
                if (now < entry.settleUntil) Queue(entry, i < urgent);
                continue;
            }
            const auto tier = entry.tier;
            const auto mesh = ObjectField(item, L"SkeletalOrStaticMeshAssetPrimitive");
            if (entry.verifyAt > now && mesh == entry.mesh.Get() && entry.grid.owned.IsValid()
                && ObjectField(item, L"Background") == entry.grid.component.Get())
            {
                Queue(entry, false);
                continue;
            }
            // The blueprint can initialize an already-bound MID a second
            // time. Check shortly after creation and once more after streaming.
            const bool verifying = entry.verifyAt != 0.;
            if (entry.verifyAt || mesh != entry.mesh.Get())
            {
                entry.mesh = mesh;
                entry.materials.clear();
                entry.verifyAt = 0.;
            }
            const bool rebind = entry.materials.empty();
            const bool shine = mesh && Retint(item, Tints[tier], &entry.materials);
            entry.grid.Apply(item, tier, rebind);
            if (now < entry.settleUntil)
            {
                if (shine && entry.grid.owned.IsValid())
                    entry.verifyAt = verifying ? entry.settleUntil : (std::min)(now + .04, entry.settleUntil);
                Queue(entry, !entry.verifyAt && i < urgent);
            }
            if (!reportedDistant && root && entry.distance != FLT_MAX
                && entry.distance > FlareRange * FlareRange && shine && entry.grid.owned.IsValid())
            {
                Log::Info(L"KTB Remix: ground weapon tier {} colored at {} m before close effects",
                    tier, static_cast<int>(std::sqrt(entry.distance) / 100.f));
                reportedDistant = true;
            }
            ConsiderExtras(entry);
            if (std::find(close.begin(), close.end(), &entry) == close.end()) continue;
            entry.flare.Apply(world, item, entry.grid, tier);
            if (!entry.effect.IsValid()) entry.effect = Sparkles(item);
            if (!reported && shine && entry.effect.IsValid() && entry.flare.actor.IsValid())
            {
                Log::Info(L"KTB Remix: ground weapon tier {}, sparkle and sweep active, half-strength native flare behind grid", tier);
                reported = true;
            }
        }
    }
}

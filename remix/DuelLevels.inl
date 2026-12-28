// SPDX-License-Identifier: GPL-3.0-only
// Included in KtbRemix::DuelStreaming. Only CL-4019403 uses this path.
// A new level cannot be requested by changing the flags on a missing object.
// Remember how this world registered its *own* first drop, and only reconstruct
// missing instances which can be tied to the same map and a live foundation.
namespace Levels
{
    enum class Kind { Terrain, Poi, Building, Invalid };

    struct Identity
    {
        FName package;
        std::wstring source, asset;
        Kind kind = Kind::Invalid;

        // Only accept the game's actual instance names. The trailing eight
        // characters identify a particular placement, not the source asset.
        static Identity Read(FName name)
        {
            if (name.IsNone()) return {};
            auto text = name.ToString().ToStdString();
            if (text.size() < 39 || text.size() > 220 || text[text.size() - 9] != L'_' ||
                text.find_first_not_of(L"0123456789abcdefABCDEF", text.size() - 8) != std::wstring::npos ||
                text.find_first_not_of(L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/_") != std::wstring::npos ||
                text.find(L"//") != std::wstring::npos) return {};
            Kind kind = Kind::Invalid;
            if (text.starts_with(L"/Temp/Game/Athena/Maps/Streaming/Sublevel_X")) kind = Kind::Terrain;
            else if (text.starts_with(L"/Temp/Game/Athena/Maps/POI/Athena_POI_")) kind = Kind::Poi;
            else if (text.starts_with(L"/Temp/Game/Athena/Maps/Buildings/")) kind = Kind::Building;
            else return {};
            const auto source = text.substr(5, text.size() - 14);
            const auto asset = source.substr(source.rfind(L'/') + 1);
            if (asset.empty() || (kind == Kind::Building && !asset.starts_with(L"Athena_"))) return {};
            return {name, source, asset, kind};
        }

        bool Matches(FName local) const
        {
            if (kind == Kind::Invalid || local.IsNone()) return false;
            if (local == package) return true;
            return local == FName(source.c_str(), FNAME_Find) || local == FName(asset.c_str(), FNAME_Find)
                || local == FName((source + L"." + asset).c_str(), FNAME_Find);
        }
    };

    // The host already sends the actual instance name in its normal level
    // status RPC. Remember just that name for foundations which only carry a
    // source name. Never change the message, its result or the engine's ack.
    static TWeakObjectPtr<APlayerController> receiver;
    static FNativeFuncPtr nativeStatus = nullptr;
    static UFunction* status = nullptr;
    static UProperty* packageField = nullptr;
    static std::vector<Identity> requests;
    static double nextSetup = 0.;

    static void Receive(UObject* context, void* stack, void* result)
    {
        if (stack && context == receiver.Get() && requests.size() < 256)
        {
            auto* frame = static_cast<FFrame*>(stack);
            if (!frame->Code && frame->Locals)
            {
                const FName name = *packageField->ContainerPtrToValuePtr<FName>(static_cast<uint8_t*>(frame->Locals));
                if (std::none_of(requests.begin(), requests.end(), [name](const Identity& entry) { return entry.package == name; }))
                {
                    auto id = Identity::Read(name);
                    if (id.kind != Kind::Invalid) requests.push_back(std::move(id));
                }
            }
        }
        nativeStatus(context, stack, result);
    }

    static void Stop()
    {
        if (status && status->GetNativeFunc() == &Receive)
        {
            status->SetNativeFunc(nativeStatus);
            status = nullptr;
            nativeStatus = nullptr;
            packageField = nullptr;
        }
        receiver = {};
        nextSetup = 0.;
        requests.clear();
    }

    static void Listen(APlayerController* pc)
    {
        if (status)
        {
            if (receiver.Get() != pc && status->GetNativeFunc() == &Receive)
            {
                requests.clear();
                receiver = pc;
            }
            return;
        }
        const double now = FPlatformTime::Seconds();
        if (now < nextSetup) return;
        const bool first = nextSetup == 0.;
        nextSetup = now + 2.;
        if (Natives::FFrame_Code < 0 || Natives::FFrame_Locals < 0)
        {
            if (first) Log::Info(L"KTB: POI Duel waiting for level status parameters");
            return;
        }
        auto fn = pc->FindFunction(FName(L"ClientUpdateLevelStreamingStatus", FNAME_Find));
        if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || !fn->HasAnyFunctionFlags(FUNC_NetClient) ||
            !fn->HasAnyFunctionFlags(FUNC_Net) || !fn->GetNativeFunc()) return;
        auto field = Field(fn, L"PackageName", CASTCLASS_UNameProperty);
        if (!field || field->GetOffset_ForInternal() != 0 || field->ArrayDim != 1 || field->ElementSize != sizeof(FName) ||
            (field->PropertyFlags & (CPF_Parm | CPF_ReturnParm)) != CPF_Parm) return;
        packageField = field;
        receiver = pc;
        status = fn;
        nativeStatus = fn->GetNativeFunc();
        fn->SetNativeFunc(&Receive);
        Log::Info(L"KTB: POI Duel listening for host level names");
    }

    static bool Registered(UWorld* world, ULevelStreaming* stream)
    {
        return stream && !stream->IsPendingKill() &&
            static_cast<const TArray<ULevelStreaming*>&>(world->StreamingLevels).Contains(stream);
    }

    // Only copy an observed transform convention. Some placements have a
    // non-identity foundation transform and a local-space bounds box.
    static bool SamePlacement(const FTransform& a, const FTransform& b)
    {
        if (!((a.Translation - b.Translation).Size() < 1.f && (a.Scale3D - b.Scale3D).Size() < .001f)) return false;
        const auto& p = a.Rotation;
        const auto& q = b.Rotation;
        const float dot = p.X * q.X + p.Y * q.Y + p.Z * q.Z + p.W * q.W;
        return std::abs(std::abs(dot) - 1.f) < .00001f;
    }

    static FName* Source(ULevelStreaming* stream)
    {
        auto field = Field(stream->GetClass(), L"PackageNameToLoad", CASTCLASS_UNameProperty);
        return field && field->ElementSize == sizeof(FName) && field->ArrayDim == 1 ?
            field->ContainerPtrToValuePtr<FName>(stream) : nullptr;
    }

    static bool HasPlacementFields()
    {
        static Reflection::FMemberInfo asset{&ULevelStreaming::StaticReflectionOwner, L"WorldAsset",
            sizeof(TAssetPtr<UWorld>), Reflection::EMemberKind::Value, nullptr, Reflection::SoftPathGrowth<TAssetPtr<UWorld>>};
        static Reflection::FMemberInfo transform{&ULevelStreaming::StaticReflectionOwner, L"LevelTransform",
            sizeof(FTransform), Reflection::EMemberKind::Value};
        return ObjectLayout::Current.bSoftObjectPaths && asset.IsAvailable() && transform.IsAvailable();
    }

    static FMulticastScriptDelegate* Event(ULevelStreaming* stream, const wchar_t* name)
    {
        auto field = Field(stream->GetClass(), name, CASTCLASS_UMulticastDelegateProperty);
        if (!field || field->ArrayDim != 1 || field->ElementSize != sizeof(FMulticastScriptDelegate)) return nullptr;
        return field->ContainerPtrToValuePtr<FMulticastScriptDelegate>(stream);
    }

    struct Binding
    {
        const wchar_t* event;
        FName method;
    };

    struct Model
    {
        TWeakObjectPtr<UClass> type;
        std::vector<Binding> bindings;
        enum class Path { Bare, SourceObject, InstanceObject };
        Path format = Path::Bare;
        bool sampled = false;
        bool initialLoad = false, initialShow = false;

        void Observe(ABuildingFoundation* plot, ULevelStreaming* stream, const Identity& id)
        {
            if (type.IsValid()) return;
            auto* original = Source(stream);
            auto worldPath = stream->GetMember_WorldAsset().ToStringReference().ToString().ToStdString();
            const auto dst = id.package.ToString().ToStdString();
            const bool placed = SamePlacement(stream->GetMember_LevelTransform(), plot->GetTransform());
            if (!sampled)
            {
                sampled = true;
                Log::Info(L"KTB: POI Duel first drop {} uses {}, source {}, placement {}, asset {}, loaded {}, world owner {}",
                    plot->LevelToStream.ToString().ToStdString(), stream->GetClass()->GetName().ToStdString(),
                    original ? original->ToString().ToStdString() : L"(none)", placed, worldPath, dst,
                    stream->GetOuter() == plot->GetWorld());
            }
            if (!original || original->IsNone() || *original != FName(id.source.c_str(), FNAME_Find) || !placed ||
                !id.Matches(plot->LevelToStream) || stream->GetOuter() != plot->GetWorld() ||
                stream->GetWorldAssetPackageFName() != id.package) return;
            if (worldPath == dst) format = Path::Bare;
            else if (worldPath == dst + L"." + id.asset) format = Path::SourceObject;
            else if (worldPath == dst + L"." + dst.substr(dst.rfind(L'/') + 1)) format = Path::InstanceObject;
            else return;
            bindings.clear();
            for (auto event : {L"OnLevelLoaded", L"OnLevelShown", L"OnLevelHidden", L"OnLevelUnloaded"})
            {
                auto dispatcher = Event(stream, event);
                if (!dispatcher) continue;
                for (auto method : {L"OnLevelStreamedIn", L"OnLevelLoaded", L"OnLevelShown",
                    L"OnLevelHidden", L"OnLevelUnloaded", L"OnLevelAddedToWorld"})
                {
                    FName name(method, FNAME_Find);
                    if (!name.IsNone() && dispatcher->Contains(plot, name) && plot->FindFunction(name))
                        bindings.push_back({event, name});
                }
            }
            if (auto flag = Flag(stream->GetClass(), L"bInitiallyLoaded"))
                initialLoad = flag->GetPropertyValue_InContainer(stream);
            if (auto flag = Flag(stream->GetClass(), L"bInitiallyVisible"))
                initialShow = flag->GetPropertyValue_InContainer(stream);
            type = stream->GetClass();
            Log::Info(L"KTB: POI Duel recorded first-drop level setup for {} with {} callbacks, initial load {} show {}",
                id.asset, bindings.size(), initialLoad, initialShow);
        }
    };

    // On 3.6 appending a new object to UWorld::StreamingLevels leaves it
    // outside the streaming state machine. CreateInstance registers it with
    // the engine. Unlike LoadLevelInstance it accepts the replicated name.
    static ULevelStreaming* CreateRegistered(UWorld* world, const Model& model, const Identity& id,
        const FTransform& transform)
    {
        // The caller limits attempts to once per package per flight stage.
        auto reject = [&](const wchar_t* reason) -> ULevelStreaming* {
            Log::Info(L"KTB: POI Duel could not register {} ({})", id.asset, reason);
            return nullptr;
        };
        auto type = model.type.Get();
        if (!type || type->IsPendingKill() || type->GetFName() != FName(L"LevelStreamingKismet", FNAME_Find))
            return reject(L"unexpected first-drop class");
        auto prototype = NewObject<ULevelStreaming>(world, type, FName(), RF_Transient);
        if (!prototype || prototype->GetOuter() != world || prototype->LoadedLevel)
            return reject(L"invalid level prototype");
        auto fn = prototype->FindFunction(FName(L"CreateInstance", FNAME_Find));
        if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || fn->HasAnyFunctionFlags(FUNC_Net) ||
            !fn->GetNativeFunc()) return reject(L"native CreateInstance unavailable");
        UProperty* input = nullptr;
        for (auto arg = fn->GetChildProperties(); arg; arg = arg->Next)
        {
            if (!arg->GetClass()->HasAnyCastFlag(CASTCLASS_UProperty) ||
                (arg->PropertyFlags & (CPF_Parm | CPF_ReturnParm)) != CPF_Parm) continue;
            if (input || !arg->GetClass()->HasAnyCastFlag(CASTCLASS_UStrProperty))
                return reject(L"unexpected CreateInstance input");
            input = arg;
        }
        auto output = static_cast<UObjectProperty*>(Field(fn, L"ReturnValue", CASTCLASS_UObjectProperty));
        if (!input || input->ArrayDim != 1 || input->ElementSize != sizeof(FString) || input->GetOffset_ForInternal() != 0 ||
            !output || output->ArrayDim != 1 ||
            output->ElementSize != sizeof(ULevelStreaming*) || output->GetOffset_ForInternal() != sizeof(FString) ||
            !(output->PropertyFlags & CPF_ReturnParm) || output->PropertyClass != ULevelStreaming::StaticClass())
            return reject(L"unexpected CreateInstance signature");

        // The prototype supplies the destination directory. Its unique leaf
        // belongs to this exact placement. The disk package is the original
        // /Game asset, never the transient /Temp instance.
        const auto dst = id.package.ToString().ToStdString();
        const auto leaf = dst.substr(dst.rfind(L'/') + 1);
        auto path = dst;
        if (model.format == Model::Path::SourceObject) path += L"." + id.asset;
        if (model.format == Model::Path::InstanceObject) path += L"." + leaf;
        auto original = Source(prototype);
        if (!original) return reject(L"missing source field");
        const FName source(id.source.c_str());
        prototype->GetMember_WorldAsset().SetPath(FString(path.c_str()));
        *original = source;
        prototype->GetMember_LevelTransform() = transform;
        if (source.IsNone() || prototype->GetWorldAssetPackageFName() != id.package)
            return reject(L"unresolved level identity");
        Reflection::FParams call(fn, true);
        if (!call.Set(*input->GetFName().ToString(), FString(leaf.c_str())) || !call.Call(prototype))
            return reject(L"CreateInstance failed");
        auto stream = call.Take<ULevelStreaming*>(L"ReturnValue");
        if (!Registered(world, stream) || stream == prototype || stream->GetOuter() != world ||
            stream->GetClass() != type || stream->LoadedLevel) return reject(L"invalid returned stream");
        auto actual = stream->GetWorldAssetPackageFName();
        if (actual != id.package || world->GetLevelStreamingForPackageName(id.package) != stream)
        {
            Log::Info(L"KTB: POI Duel rejected level instance {}, expected {}",
                actual.ToString().ToStdString(), dst);
            return nullptr;
        }
        // CreateInstance derives PackageNameToLoad from the prototype's
        // WorldAsset. Specify the cooked source before requesting any I/O.
        auto disk = Source(stream);
        Flags before;
        if (!disk || !before.Read(stream)) return reject(L"unavailable initial state");
        if ((before.load || before.show) && !Flags{-1, false, false}.Apply(stream))
            return reject(L"could not defer initial load");
        *disk = source;
        stream->GetMember_LevelTransform() = transform;
        if (model.initialLoad)
            if (auto flag = Flag(type, L"bInitiallyLoaded")) flag->SetPropertyValue_InContainer(stream, true);
        if (model.initialShow)
            if (auto flag = Flag(type, L"bInitiallyVisible")) flag->SetPropertyValue_InContainer(stream, true);
        return stream;
    }

    struct Lease
    {
        TWeakObjectPtr<ABuildingFoundation> plot;
        TWeakObjectPtr<ULevelStreaming> stream;
        FName package;
        bool active = true;
    };

    struct Catalog
    {
        Model models[3];
        std::vector<Lease> leases;
        struct NameHash { size_t operator()(const FName& name) const { return GetTypeHash(name); } };
        std::unordered_map<FName, int, NameHash> counts;
        bool notedUnknown = false;

        void Observe(ABuildingFoundation* plot, UWorld* world)
        {
            auto stream = static_cast<ULevelStreaming*>(plot->LevelStreamInfo);
            if (!Registered(world, stream) || !HasPlacementFields()) return;
            ULevel* level = stream->LoadedLevel;
            if (!level || level->IsPendingKill() || level == world->PersistentLevel) return;
            auto outer = level->GetOutermost();
            if (!outer) return;
            auto id = Identity::Read(outer->GetFName());
            if (id.kind == Kind::Invalid)
            {
                if (!notedUnknown)
                    Log::Info(L"KTB: POI Duel unrecognized foundation {} with loaded level {}",
                        plot->LevelToStream.ToString().ToStdString(), outer->GetFName().ToString().ToStdString());
                notedUnknown = true;
                return;
            }
            models[static_cast<int>(id.kind)].Observe(plot, stream, id);
        }

        void Count(FName source)
        {
            if (!source.IsNone()) ++counts[source];
        }

        Identity Match(FName source) const
        {
            auto exact = Identity::Read(source);
            if (exact.kind != Kind::Invalid) return exact;
            auto count = counts.find(source);
            if (count == counts.end() || count->second != 1) return {};
            const Identity* chosen = nullptr;
            for (const auto& candidate : requests)
            {
                if (!candidate.Matches(source)) continue;
                if (chosen) return {};
                chosen = &candidate;
            }
            return chosen ? *chosen : Identity{};
        }

        // Game thread, after the initial flight and after native activation
        // has had an opportunity to complete. Never rename a loaded or
        // pending package, or report a visible level on the engine's behalf.
        ULevelStreaming* Restore(ABuildingFoundation* plot, UWorld* world, const Identity& id)
        {
            if (id.kind == Kind::Invalid || !id.Matches(plot->LevelToStream) || leases.size() >= 512) return nullptr;
            auto& model = models[static_cast<int>(id.kind)];
            auto type = model.type.Get();
            if (!type || type->IsPendingKill() || !HasPlacementFields() || !Natives::StaticConstructObject_Internal) return nullptr;
            auto old = static_cast<ULevelStreaming*>(plot->LevelStreamInfo);
            if (old && !old->IsPendingKill() && (old->LoadedLevel || Registered(world, old))) return nullptr;
            if (world->GetLevelStreamingForPackageName(id.package)) return nullptr;
            auto transform = plot->GetTransform();
            if (!SamePlacement(transform, transform)) return nullptr;
            for (const auto& binding : model.bindings)
                if (!plot->FindFunction(binding.method)) return nullptr;
            auto stream = CreateRegistered(world, model, id, transform);
            if (!stream || plot->IsPendingKill() || plot->GetWorld() != world || plot->LevelStreamInfo != old ||
                !id.Matches(plot->LevelToStream) || !SamePlacement(stream->GetMember_LevelTransform(), transform)) return nullptr;
            for (auto& binding : model.bindings)
            {
                auto dispatcher = Event(stream, binding.event);
                if (!dispatcher || !plot->FindFunction(binding.method)) return nullptr;
                dispatcher->AddUniqueDynamic(plot, binding.method);
            }
            // Ask for the false -> true transition only once both owners can
            // see this instance. SetShouldBeLoaded now schedules a real load.
            plot->LevelStreamInfo = stream;
            leases.push_back({plot, stream, id.package});
            if (!Flags{}.Apply(stream)) return nullptr;
            return stream;
        }

        // Keep unloaded entries in the world's bounded cache. Removing a
        // registered stream while its I/O completes can invalidate a callback.
        bool Reuse(ABuildingFoundation* plot, ULevelStreaming* stream)
        {
            for (auto& lease : leases)
            {
                if (lease.stream.Get() != stream) continue;
                if (lease.plot.Get() != plot || stream->GetWorldAssetPackageFName() != lease.package) return false;
                lease.active = true;
                break;
            }
            return true;
        }

        void Release(UWorld* world, FVector center, float range, bool all)
        {
            int budget = 4;
            for (size_t i = leases.size(); i-- && budget;)
            {
                auto& lease = leases[i];
                auto plot = lease.plot.Get();
                auto stream = lease.stream.Get();
                if (stream && !lease.active) continue;
                if (!all && plot && !plot->IsPendingKill() && plot->GetWorld() == world &&
                    stream && !stream->IsPendingKill() && Near(plot, center, range)) continue;
                if (Registered(world, stream) && stream->GetWorldAssetPackageFName() == lease.package)
                {
                    Flags current;
                    if (!current.Read(stream)) continue;
                    if (current.Full())
                    {
                        if (!Flags{-1, false, false}.Apply(stream)) continue;
                        --budget;
                    }
                    lease.active = false;
                    continue;
                }
                leases[i] = leases.back();
                leases.pop_back();
            }
        }
    };
}

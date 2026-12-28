// SPDX-License-Identifier: GPL-3.0-only
// Included inside KtbRemix. The 3.6 terrain grid and POIs both use building
// foundations. A second flight can miss the local Enter/ExitAircraft pair,
// leaving only the distant meshes. Server level requests cannot create a
// foundation's missing client-side streaming object.
namespace DuelStreaming
{
    static bool Near(ABuildingFoundation* plot, const FVector& center, float range)
    {
        const FBox local = plot->StreamingBoundingBox;
        FBox box;
        if (local.IsValid && local.Max.X > local.Min.X && local.Max.Y > local.Min.Y)
            box = local.TransformBy(plot->GetTransform());
        else
        {
            FVector origin{}, extent{};
            plot->GetActorBounds(false, origin, extent);
            if (extent.X <= 0.f && extent.Y <= 0.f) origin = plot->GetTransform().GetLocation();
            box = FBox(origin - extent, origin + extent);
        }
        // Some Sublevel_X*Y* tiles extend a long way from their pivot.
        const float dx = center.X - FMath::Clamp(center.X, box.Min.X, box.Max.X);
        const float dy = center.Y - FMath::Clamp(center.Y, box.Min.Y, box.Max.Y);
        return dx * dx + dy * dy <= range * range;
    }

    struct Flags
    {
        int32_t lod = -1;
        bool load = true, show = true;

        bool Read(ULevelStreaming* stream)
        {
            auto type = stream->GetClass();
            auto index = Field(type, L"LevelLODIndex", CASTCLASS_UIntProperty);
            auto loaded = Flag(type, L"bShouldBeLoaded");
            auto visible = Flag(type, L"bShouldBeVisible");
            auto block = Flag(type, L"bShouldBlockOnLoad");
            if (block && block->GetPropertyValue_InContainer(stream)) return false;
            if (index && index->ElementSize == sizeof(int32_t))
                lod = *index->ContainerPtrToValuePtr<int32_t>(stream);
            ULevel* level = stream->LoadedLevel;
            load = loaded ? loaded->GetPropertyValue_InContainer(stream) : level != nullptr;
            show = visible ? visible->GetPropertyValue_InContainer(stream) :
                (level && ULevel::HasIsVisible() && level->bIsVisible);
            return lod >= -1;
        }

        bool Full() const { return load && show && lod == -1; }

        // The 3.6 setters don't share an argument naming convention. Use
        // the one reflected input, and reject any other signature.
        template<typename T>
        static bool Input(Reflection::FParams& params, UFunction* fn, EClassCastFlags type, T value)
        {
            if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || fn->HasAnyFunctionFlags(FUNC_Net)) return false;
            UProperty* field = nullptr;
            for (auto arg = fn->GetChildProperties(); arg; arg = arg->Next)
            {
                if (!arg->GetClass()->HasAnyCastFlag(CASTCLASS_UProperty) || !(arg->PropertyFlags & CPF_Parm)) continue;
                if (field || (arg->PropertyFlags & CPF_ReturnParm) || arg->GetOffset_ForInternal() != 0 ||
                    !arg->GetClass()->HasAnyCastFlag(type) || arg->ArrayDim != 1 || arg->ElementSize != sizeof(T)) return false;
                field = arg;
            }
            return field && params.Set(*field->GetFName().ToString(), value);
        }

        bool Apply(ULevelStreaming* stream) const
        {
            auto level = stream->FindFunction(FName(L"SetLevelLODIndex", FNAME_Find));
            auto loading = stream->FindFunction(FName(L"SetShouldBeLoaded", FNAME_Find));
            auto visibility = stream->FindFunction(FName(L"SetShouldBeVisible", FNAME_Find));
            if (!loading || !visibility) return false;
            Reflection::FParams a(level), b(loading), c(visibility);
            if (!Input(b, loading, CASTCLASS_UBoolProperty, load) ||
                !Input(c, visibility, CASTCLASS_UBoolProperty, show)) return false;
            if (level && Input(a, level, CASTCLASS_UIntProperty, lod)) a.Call(stream);
            return b.Call(stream) && c.Call(stream);
        }
    };

    struct Change
    {
        TWeakObjectPtr<ABuildingFoundation> plot;
        TWeakObjectPtr<ULevelStreaming> stream;
        FName package;
        FName instance;
        Flags before;
    };

    #include "DuelLevels.inl"

    static bool Notify(UObject* object, const wchar_t* name)
    {
        auto fn = object->FindFunction(FName(name, FNAME_Find));
        if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || fn->HasAnyFunctionFlags(FUNC_Net)) return false;
        // Use the reflected fields. 3.6's client does not resolve NumParms.
        for (auto arg = fn->GetChildProperties(); arg; arg = arg->Next)
            if (arg->GetClass()->HasAnyCastFlag(CASTCLASS_UProperty) && (arg->PropertyFlags & CPF_Parm)) return false;
        Reflection::FParams call(fn);
        return call.Call(object);
    }

    static int Riding(APlayerController* pc)
    {
        auto fn = pc->FindFunction(FName(L"IsInAircraft", FNAME_Find));
        if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || fn->HasAnyFunctionFlags(FUNC_Net)) return -1;
        Reflection::FParams query(fn);
        const auto* aboard = query.Call(pc) ? query.Get<bool>(L"ReturnValue") : nullptr;
        return aboard ? (*aboard ? 1 : 0) : -1;
    }

    struct Flight
    {
        Levels::Catalog catalog;
        double lastScore = 0., nextSample = 0.;
        int lastPoint = -1, prepared = -1, restored = 0;
        bool reboarded = false, missedBoarding = false;
        int firstPassenger = -1;
        std::vector<TWeakObjectPtr<ABuildingFoundation>> samples;
        std::vector<FName> attempted;
        TWeakObjectPtr<UWorld> world;
        TWeakObjectPtr<APlayerController> player;
        TWeakObjectPtr<AFortAthenaAircraft> bus;
        TWeakObjectPtr<AFortSafeZoneIndicator> circle;
        int round = -1, pass = 0, grids = 0, plots = 0, loaded = 0, visible = 0, requested = 0, armed = 0;
        bool athena = false, warnedPlacement = false;
        int stage = -1, missing = 0, detached = 0, refused = 0, sent = 0;
        FVector center{};
        float range = 0.f;
        double started = 0.;
        std::vector<TWeakObjectPtr<ABuildingFoundation>> pending, notified;
        std::vector<Change> changed;
        size_t release = 0;

        // Only undo requests we made, on the same live instance and when it
        // still has our target flags. Leave overlapping tiles in place.
        void ReleaseOutside(UWorld* w, bool all = false)
        {
            // Bound cleanup as well. A city can have many nested plots.
            for (int i = 0; release && i < 4; ++i)
            {
                const auto& entry = changed[--release];
                auto plot = entry.plot.Get();
                auto stream = entry.stream.Get();
                if (plot && !plot->IsPendingKill() && stream && !stream->IsPendingKill() && plot->GetWorld() == w &&
                    plot->LevelToStream == entry.package &&
                    static_cast<const TArray<ULevelStreaming*>&>(w->StreamingLevels).Contains(stream) &&
                    (entry.instance.IsNone() ? plot->LevelStreamInfo == stream :
                        entry.instance == stream->GetWorldAssetPackageFName()))
                {
                    if (!all && Near(plot, center, range)) continue;
                    Flags current;
                    if (current.Read(stream) && current.Full()) entry.before.Apply(stream);
                }
                changed[release] = changed.back();
                changed.pop_back();
            }
        }

        void Stop(UWorld* w)
        {
            Levels::Stop();
            catalog.Release(w, center, range, true);
            release = changed.size();
            ReleaseOutside(w, true);
        }

        // A score changes while the last pawn is still on the ground.
        // The intermediate Warmup is our opportunity to restore the owning
        // player's pre-boarding state before the next aircraft replicates.
        void Prepare(APlayerController* pc, AFortGameStateAthena* state, int score)
        {
            if (score != lastPoint)
            {
                lastPoint = score;
                Levels::requests.clear();
            }
            if (state->GamePhase != EAthenaGamePhase::GetWarmup() || prepared == score || !pc->GetPawn()) return;
            auto owner = ObjectField(pc, L"PlayerState");
            if (!owner || owner->IsPendingKill()) return;
            prepared = score;
            auto passenger = Flag(owner->GetClass(), L"bInAircraft");
            if (passenger)
            {
                if (!score) firstPassenger = passenger->GetPropertyValue_InContainer(owner) ? 1 : 0;
                else if (firstPassenger == 0) passenger->SetPropertyValue_InContainer(owner, false);
            }
            Log::Info(L"KTB: POI Duel boarding {} with {}, initial passenger {}",
                score + 1, pc->StateName.ToString().ToStdString(), firstPassenger);
        }

        // Sample real native grids, POIs and houses on round one. No world
        // writes, distance overrides or extra load requests on that flight.
        void Learn(UWorld* w, double now)
        {
            if (catalog.models[0].type.IsValid() && catalog.models[1].type.IsValid() &&
                catalog.models[2].type.IsValid()) return;
            if (samples.empty())
            {
                if (now < nextSample) return;
                nextSample = now + 3.;
                auto type = ABuildingFoundation::StaticClass();
                if (!type) return;
                for (auto actor : UGameplayStatics::GetAllActorsOfClass(w, type))
                    if (actor && !actor->IsPendingKill()) samples.emplace_back(static_cast<ABuildingFoundation*>(actor));
            }
            for (int n = 0; !samples.empty() && n < 64; ++n)
            {
                auto plot = samples.back().Get();
                samples.pop_back();
                if (plot && !plot->IsPendingKill() && plot->GetWorld() == w) catalog.Observe(plot, w);
            }
        }

        // A notification before possession can do nothing. Allow one further
        // attempt per missing plot when the pawn arrives and one on landing.
        bool Visit(ABuildingFoundation* plot, UWorld* w)
        {
            if (!plot || plot->IsPendingKill() || plot->GetWorld() != w || !Near(plot, center, range)) return false;
            const FName package = plot->LevelToStream;
            if (package.IsNone()) return false;
            const FString path = package.ToString();
            const bool grid = path.StartsWith(L"Sublevel_X") || path.Contains(L"/Streaming/Sublevel_X");
            if (!grid && !path.StartsWith(L"Athena_") &&
                !path.StartsWith(L"/Temp/Game/Athena/Maps/", ESearchCase::IgnoreCase) &&
                !path.StartsWith(L"/Game/Athena/Maps/", ESearchCase::IgnoreCase)) return false;
            if (path.Contains(L"/Landscape/") || path.Contains(L"/Background/")) return false;
            if (grid) ++grids;
            else ++plots;
            ULevelStreaming* stream = plot->LevelStreamInfo;
            bool touched = false;
            FName instance{};
            auto registered = [w](ULevelStreaming* s) { return Levels::Registered(w, s); };
            auto existing = [&](FName name) {
                if (registered(stream) || Levels::Identity::Read(name).kind == Levels::Kind::Invalid) return;
                if (auto live = w->GetLevelStreamingForPackageName(name); registered(live))
                {
                    stream = live;
                    instance = name;
                }
            };
            // The old instance pointer can be detached while LevelToStream
            // already names an attached replacement. Check both identities.
            if (!registered(stream))
            {
                existing(package);
                if (stream && !stream->IsPendingKill() && !registered(stream))
                    existing(stream->GetWorldAssetPackageFName());
            }
            if (!registered(stream) && std::none_of(notified.begin(), notified.end(), [plot](const auto& p) { return p.Get() == plot; }))
            {
                notified.emplace_back(plot);
                if (Notify(plot, L"OnRep_LevelToStream")) ++sent;
                touched = true;
                if (plot->IsPendingKill() || plot->LevelToStream != package) return touched;
                stream = plot->LevelStreamInfo;
                existing(package);
            }
            // A missing EnterAircraft also skips the usual exit preload.
            // Give the native plot one pass, then start while still on the
            // bus when that transition is known to have failed.
            if (!registered(stream) && pass > 0 && (stage > 0 || missedBoarding))
            {
                const auto id = catalog.Match(package);
                if (id.kind != Levels::Kind::Invalid)
                {
                    existing(id.package);
                    if (!registered(stream) && std::find(attempted.begin(), attempted.end(), id.package) == attempted.end() &&
                        catalog.models[static_cast<int>(id.kind)].type.IsValid())
                    {
                        attempted.push_back(id.package);
                        touched = true;
                        if (catalog.Restore(plot, w, id))
                        {
                            ++restored;
                            ++requested;
                            return true;
                        }
                        ++refused;
                    }
                }
            }
            if (!stream) { ++missing; return touched; }
            if (!registered(stream)) { ++detached; return touched; }
            if (!catalog.Reuse(plot, stream)) { ++refused; return touched; }
            ULevel* level = stream->LoadedLevel;
            const bool present = level && !level->IsPendingKill() && level != w->PersistentLevel;
            const bool shown = present && ULevel::HasIsVisible() && level->bIsVisible;
            if (present) ++loaded;
            if (shown) ++visible;
            Flags before;
            if (!before.Read(stream)) { ++refused; return touched; }
            if (before.Full())
            {
                ++armed;
                return touched;
            }
            if (!Flags{}.Apply(stream)) { ++refused; return touched; }
            if (std::none_of(changed.begin(), changed.end(), [stream](const Change& c) { return c.stream.Get() == stream; }))
                changed.push_back({plot, stream, package, instance, before});
            ++requested;
            return true;
        }

        void Update(UWorld* w, APlayerController* pc, AFortGameStateAthena* state, int score)
        {
            Prepare(pc, state, score);
            const bool flying = state->GamePhase == EAthenaGamePhase::GetAircraft();
            if (!flying && state->GamePhase != EAthenaGamePhase::GetSafeZones()) return;
            auto current = flying ? state->GetAircraft(0) : nullptr;
            const double now = FPlatformTime::Seconds();
            const bool canPlace = Levels::HasPlacementFields();
            if (!score && canPlace) Learn(w, now);
            if (current && !current->IsPendingKill() && current != bus.Get() && !pc->GetPawn())
            {
                bus = current;
                round = score;
                range = 0.f;
                started = now;
                stage = -1;
                pending.clear();
                notified.clear();
                pass = restored = 0;
                attempted.clear();
                reboarded = missedBoarding = false;
                Log::Info(L"KTB: POI Duel flight {} native aboard {}, controller {}", score + 1,
                    Riding(pc), pc->StateName.ToString().ToStdString());
            }
            // Arm only on a fresh aircraft after a point, never on a score
            // change over the old POI. Keep working after the passenger jumps.
            if (score != round || now - started > 85.) return;
            // The aircraft array and the phase can arrive on separate
            // updates. Give normal replication a tick, then replay only the
            // local aircraft notification, once, for a missing passenger.
            if (score && !reboarded && flying && current && current == bus.Get() &&
                !current->IsPendingKill() && !pc->GetPawn() && now - started >= .1)
            {
                reboarded = true;
                if (Riding(pc) == 0 && Notify(state, L"OnRep_Aircraft"))
                    Log::Info(L"KTB: POI Duel flight {} replayed boarding, native aboard {}", score + 1, Riding(pc));
                missedBoarding = Riding(pc) == 0;
            }
            // Boarding and manual jump must work even when this build cannot
            // describe a level transform. Never guess a placement in that case.
            if (!canPlace)
            {
                if (!warnedPlacement) Log::Info(L"KTB: POI Duel level placement unavailable, using native streaming");
                warnedPlacement = true;
                return;
            }
            if (!AFortGameStateAthena::HasSafeZoneIndicator() || !AFortSafeZoneIndicator::HasNextCenter()) return;
            AFortSafeZoneIndicator* zone = state->SafeZoneIndicator;
            if (!zone || zone->IsPendingKill() || zone->GetWorld() != w) return;
            if (!score) { circle = zone; return; }
            if (!range)
            {
                if (circle.Get() == zone) return;
                const float radius = zone->LastRadius;
                const FVector point = zone->NextCenter;
                if (!(radius > 500.f && radius < 50000.f) || !std::isfinite(point.X) || !std::isfinite(point.Y)) return;
                circle = zone;
                center = point;
                range = radius + 6000.f;
                release = changed.size();
            }
            if (circle.Get() != zone) return;
            if (release) ReleaseOutside(w);
            catalog.Release(w, center, range, false);
            auto pawn = pc->GetPawn();
            int currentStage = 0;
            if (pawn && pawn->GetWorld() == w && !pawn->IsPendingKill())
            {
                auto flyingFlag = Flag(pawn->GetClass(), L"bIsSkydiving");
                auto chute = Flag(pawn->GetClass(), L"bIsParachuteOpen");
                const bool falling = (flyingFlag && flyingFlag->GetPropertyValue_InContainer(pawn)) ||
                    (chute && chute->GetPropertyValue_InContainer(pawn));
                currentStage = falling || now - started < 13. ? 1 : 2;
            }
            const bool changedStage = currentStage > stage;
            if (changedStage)
            {
                stage = currentStage;
                pending.clear();
                notified.clear();
                // A stale instance can finish unloading during the dive.
                // Retry a rejected registration once on landing.
                attempted.clear();
                sent = 0;
                Log::Info(L"KTB: POI Duel return {} stage {}, controller {}, waiting {}",
                    round + 1, stage, pc->StateName.ToString().ToStdString(),
                    APlayerController::HasPlayerIsWaiting() && pc->bPlayerIsWaiting);
            }
            // Recollect a few times to include nested foundations that appear
            // only after their parent POI loads. Never flush or pin a level.
            static constexpr double times[] = {0., 1., 2.5, 4., 6., 9., 13., 19., 27., 42., 67.};
            if (!changedStage && pending.empty() &&
                (pass >= static_cast<int>(sizeof(times) / sizeof(*times)) || now - started < times[pass])) return;
            if (pending.empty())
            {
                auto type = ABuildingFoundation::StaticClass();
                if (!type) return;
                grids = plots = loaded = visible = requested = armed = 0;
                missing = detached = refused = 0;
                catalog.counts.clear();
                for (auto actor : UGameplayStatics::GetAllActorsOfClass(w, type))
                {
                    if (!actor || actor->IsPendingKill()) continue;
                    auto plot = static_cast<ABuildingFoundation*>(actor);
                    pending.emplace_back(plot);
                    catalog.Count(plot->LevelToStream);
                }
            }
            // 100 ms timer. Bound both the spatial checks and the async work.
            for (int checked = 0, calls = 0; !pending.empty() && checked < 96 && calls < 3; ++checked)
            {
                auto plot = pending.back().Get();
                pending.pop_back();
                if (Visit(plot, w)) ++calls;
            }
            if (pending.empty())
            {
                ++pass;
                Log::Info(L"KTB: POI Duel return {} stream pass {} stage {}: {} terrain, {} plots, {} load flags set, {} loaded, {} visible, {} requested, {} notified, {} missing, {} detached, {} refused, {} restored, {} host packages",
                    round + 1, pass, stage, grids, plots, armed, loaded, visible, requested, sent, missing, detached, refused,
                    restored, Levels::requests.size());
            }
        }
    };

    static void Tick()
    {
        static Flight flight;
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world || world->IsPendingKill() || world != flight.world.Get())
        {
            Levels::Stop();
            flight = Flight{};
            if (!world || world->IsPendingKill()) return;
            flight.world = world;
            flight.athena = world->GetName().ToStdString() == L"Athena_Terrain";
        }
        if (!flight.athena) return;
        auto pc = flight.player.Get();
        if (!pc || pc->GetWorld() != world)
        {
            pc = UGameplayStatics::GetPlayerController(world, 0);
            flight.player = pc;
        }
        int ours, theirs;
        const double now = FPlatformTime::Seconds();
        if (!pc || pc->IsPendingKill() || !PoiDuel::ReadScore(pc, ours, theirs))
        {
            // A replacement player state can briefly have no replicated score.
            if (flight.lastScore && now - flight.lastScore > 2.) flight.Stop(world);
            return;
        }
        if (ours >= 10 || theirs >= 10)
        {
            flight.Stop(world);
            return;
        }
        auto state = Cast<AFortGameStateAthena>(world->GetGameState());
        if (!state || state->IsPendingKill()) return;
        flight.lastScore = now;
        if (Levels::HasPlacementFields()) Levels::Listen(pc);
        flight.Update(world, pc, state, ours + theirs);
    }
}

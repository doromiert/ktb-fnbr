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

    // The foundation manager samples these values on its own update, outside
    // of any LevelToStream notify. 3.6 can lose the streaming source on its
    // second flight. Let the original source register the island over time
    // and retain those instances for the series, including location revisits.
    // No synchronous loading, global streaming disable, or file changes.
    struct Distance
    {
        const wchar_t* name;
        IConsoleVariable* variable = nullptr;
        float previous = 0.f, applied = 0.f;
        unsigned priority = 0;

        bool Capture()
        {
            variable = IConsoleManager::Get().FindConsoleVariable(name);
            if (!variable || (variable->GetFlags() & (ECVF_ReadOnly | ECVF_Unregistered))) return false;
            previous = applied = variable->GetFloat();
            priority = variable->GetFlags() & ECVF_SetByMask;
            return std::isfinite(previous);
        }

        bool Ours() const
        {
            return variable && variable == IConsoleManager::Get().FindConsoleVariable(name) &&
                (variable->GetFlags() & (ECVF_SetByMask | ECVF_ReadOnly | ECVF_Unregistered)) == priority &&
                variable->GetFloat() == applied;
        }

        bool Raise(float distance)
        {
            if (!Ours()) return false;
            if (distance <= applied) return true;
            variable->SetWithCurrentPriority(distance);
            applied = variable->GetFloat();
            return applied >= distance;
        }

        void Restore()
        {
            if (applied != previous && Ours()) variable->SetWithCurrentPriority(previous);
            variable = nullptr;
        }
    };

    struct Residency
    {
        Distance load{L"Athena.BuildingFoundationStreamInDistance"};
        Distance keep{L"Athena.BuildingFoundationStreamOutDistance"};
        bool blocked = false, reported = false, active = false, complete = false;
        int samples = 0, backlog = 0;
        double next = 0., lastScore = 0.;

        static bool Console()
        {
            return Natives::IConsoleManager_Singleton && *Natives::IConsoleManager_Singleton &&
                (Natives::IConsoleManager_FindConsoleVariableIndex >= 0 || Finder::ResolveConsoleManager());
        }

        void Stop(bool permanent = false)
        {
            if (active && Console())
            {
                load.Restore();
                keep.Restore();
                Log::Info(L"KTB: POI Duel released foundation distances");
            }
            blocked |= permanent;
            active = complete = false;
            samples = backlog = 0;
            next = 0.;
        }

        // Count only dynamic Athena instances. Static landscape and backdrop
        // levels can all be present even though the entire POI is missing.
        int Pending(UWorld* world, bool report) const
        {
            int grids = 0, plots = 0, loadedGrids = 0, loadedPlots = 0;
            for (auto stream : static_cast<const TArray<ULevelStreaming*>&>(world->StreamingLevels))
            {
                if (!stream || stream->IsPendingKill()) continue;
                const FString path = stream->GetWorldAssetPackageFName().ToString();
                if (!path.StartsWith(L"/Temp/Game/Athena/Maps/", ESearchCase::IgnoreCase)) continue;
                if (path.Contains(L"/Streaming/Sublevel_X"))
                {
                    ++grids;
                    if (stream->LoadedLevel) ++loadedGrids;
                }
                else
                {
                    ++plots;
                    if (stream->LoadedLevel) ++loadedPlots;
                }
            }
            if (report)
                Log::Info(L"KTB: POI Duel foundation distance {} cm, {}/{} terrain and {}/{} plots loaded",
                    load.applied, loadedGrids, grids, loadedPlots, plots);
            return grids + plots - loadedGrids - loadedPlots;
        }

        void Update(UWorld* world, double now)
        {
            lastScore = now;
            if (blocked || now < next) return;
            if (!active)
            {
                // The score can replicate before foundation streaming starts.
                next = now + 1.;
                if (!Console()) return;
                auto enabled = IConsoleManager::Get().FindConsoleVariable(L"Athena.BuildingFoundationStreamingEnabled");
                if (!enabled || !enabled->GetInt() || !load.Capture() || !keep.Capture())
                {
                    if (!reported) Log::Info(L"KTB: POI Duel waiting for foundation distance controls");
                    reported = true;
                    return;
                }
                active = true;
                Log::Info(L"KTB: POI Duel initial foundation distances {} / {} cm", load.previous, keep.previous);
            }
            next = now + (complete ? 5. : .5);
            // Keep the unload edge outside the load edge before expanding.
            // One small step per tick, never catch up in a burst after a hitch.
            // 4 km covers the diagonal of the playable v3.6 island.
            constexpr float coverage = 400000.f;
            MEMORYSTATUSEX memory{};
            memory.dwLength = sizeof(memory);
            if (GlobalMemoryStatusEx(&memory) && memory.ullAvailPhys < 2048ull * 1024 * 1024)
            {
                if (memory.ullAvailPhys < 1024ull * 1024 * 1024) Stop(true);
                next = now + 5.;
                return;
            }
            // Async work can arrive well after the last radius change. Keep
            // checking memory and respect manual edits until the series ends.
            if (!Console() || !load.Ours() || !keep.Ours())
            {
                Stop(true);
                return;
            }
            ++samples;
            const int prior = backlog;
            backlog = Pending(world, samples == 1 || samples % (complete ? 6 : 15) == 0 ||
                (complete && (prior != 0 || samples == 2)));
            if (complete || (backlog >= 12 && backlog > prior)) return;
            if (!keep.Raise(coverage + 30000.f) ||
                !load.Raise(FMath::Min(coverage, FMath::Max(0.f, load.applied) + 7000.f)))
            {
                Stop(true);
                return;
            }
            if (load.applied >= coverage)
            {
                complete = true;
                samples = 0;
            }
        }
    };

    static bool NotifyPlot(ABuildingFoundation* plot)
    {
        auto fn = plot->FindFunction(FName(L"OnRep_LevelToStream", FNAME_Find));
        if (!fn || !fn->HasAnyFunctionFlags(FUNC_Native) || fn->HasAnyFunctionFlags(FUNC_Net)) return false;
        // Use the reflected fields. 3.6's client does not resolve NumParms.
        for (auto arg = fn->GetChildProperties(); arg; arg = arg->Next)
            if (arg->GetClass()->HasAnyCastFlag(CASTCLASS_UProperty) && (arg->PropertyFlags & CPF_Parm)) return false;
        Reflection::FParams call(fn);
        return call.Call(plot);
    }

    struct Flight
    {
        Residency residency;
        TWeakObjectPtr<UWorld> world;
        TWeakObjectPtr<APlayerController> player;
        TWeakObjectPtr<AFortAthenaAircraft> bus;
        TWeakObjectPtr<AFortSafeZoneIndicator> circle;
        int round = -1, pass = 0, grids = 0, plots = 0, visible = 0, requested = 0;
        bool athena = false;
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
                if (plot && stream && plot->GetWorld() == w &&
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

        void Stop(UWorld* w, bool permanent = false)
        {
            residency.Stop(permanent);
            release = changed.size();
            ReleaseOutside(w, true);
        }

        // A notification before possession can do nothing. Allow one further
        // attempt per missing plot when the pawn arrives and one on landing.
        bool Visit(ABuildingFoundation* plot, UWorld* w)
        {
            if (!plot || plot->GetWorld() != w || !Near(plot, center, range)) return false;
            const FName package = plot->LevelToStream;
            if (package.IsNone()) return false;
            const FString path = package.ToString();
            const bool grid = path.StartsWith(L"Sublevel_X") || path.Contains(L"/Streaming/Sublevel_X");
            if (!grid && !path.StartsWith(L"Athena_POI_") &&
                !path.StartsWith(L"/Temp/Game/Athena/Maps/", ESearchCase::IgnoreCase) &&
                !path.StartsWith(L"/Game/Athena/Maps/", ESearchCase::IgnoreCase)) return false;
            if (path.Contains(L"/Landscape/") || path.Contains(L"/Background/")) return false;
            if (grid) ++grids;
            else ++plots;
            ULevelStreaming* stream = plot->LevelStreamInfo;
            bool touched = false;
            auto registered = [w](ULevelStreaming* level) {
                return level && !level->IsPendingKill() &&
                    static_cast<const TArray<ULevelStreaming*>&>(w->StreamingLevels).Contains(level);
            };
            // A plot can retain a detached object after streaming out. Reuse
            // only its exact network package in this world, including the
            // instance suffix. A source map name alone can refer to many plots.
            FName instance{};
            if (!registered(stream) && stage > 0)
            {
                const FName name = stream && !stream->IsPendingKill() ? stream->GetWorldAssetPackageFName() : package;
                if (!name.IsNone() && name.ToString().StartsWith(L"/Temp/Game/Athena/Maps/", ESearchCase::IgnoreCase))
                {
                    if (auto live = w->GetLevelStreamingForPackageName(name); registered(live))
                    {
                        stream = live;
                        instance = name;
                    }
                    touched = true;
                }
            }
            if (!registered(stream) && std::none_of(notified.begin(), notified.end(), [plot](const auto& p) { return p.Get() == plot; }))
            {
                notified.emplace_back(plot);
                if (NotifyPlot(plot)) ++sent;
                touched = true;
                if (plot->IsPendingKill() || plot->LevelToStream != package) return touched;
                stream = plot->LevelStreamInfo;
            }
            if (!stream) { ++missing; return touched; }
            if (!registered(stream)) { ++detached; return touched; }
            ULevel* level = stream->LoadedLevel;
            const bool shown = level && ULevel::HasIsVisible() && level->bIsVisible;
            Flags before;
            if (!before.Read(stream)) { ++refused; return touched; }
            if (before.Full() && (shown || !stage))
            {
                if (shown) ++visible;
                return touched;
            }
            if (!Flags{}.Apply(stream)) { ++refused; return touched; }
            if (!before.Full() && std::none_of(changed.begin(), changed.end(), [stream](const Change& c) { return c.stream.Get() == stream; }))
                changed.push_back({plot, stream, package, instance, before});
            ++requested;
            return true;
        }

        void Update(UWorld* w, APlayerController* pc, AFortGameStateAthena* state, int score)
        {
            const bool flying = state->GamePhase == EAthenaGamePhase::GetAircraft();
            if (!flying && state->GamePhase != EAthenaGamePhase::GetSafeZones()) return;
            auto current = flying ? state->GetAircraft(0) : nullptr;
            const double now = FPlatformTime::Seconds();
            if (current && !current->IsPendingKill() && current != bus.Get() && !pc->GetPawn())
            {
                bus = current;
                round = score;
                range = 0.f;
                started = now;
                stage = -1;
                pending.clear();
                notified.clear();
                pass = 0;
            }
            // Arm only on a fresh aircraft after a point, never on a score
            // change over the old POI. Keep working after the passenger jumps.
            if (score != round || now - started > 85.) return;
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
            // Do not undo a retained request on each subsequent drop. A
            // detached level cannot be recovered by toggling its old flags.
            if (!residency.active && release) ReleaseOutside(w);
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
                sent = 0;
                Log::Info(L"KTB: POI Duel return {} stage {}, controller {}, waiting {}",
                    round + 1, stage, pc->StateName.ToString().ToStdString(),
                    APlayerController::HasPlayerIsWaiting() && pc->bPlayerIsWaiting);
            }
            // Recollect a few times to include nested foundations that appear
            // only after their parent POI loads. Never flush or pin a level.
            static constexpr double times[] = {0., 2., 7., 13., 23., 42., 67.};
            if (!changedStage && pending.empty() &&
                (pass >= static_cast<int>(sizeof(times) / sizeof(*times)) || now - started < times[pass])) return;
            if (pending.empty())
            {
                auto type = ABuildingFoundation::StaticClass();
                if (!type) return;
                grids = plots = visible = requested = 0;
                missing = detached = refused = 0;
                for (auto actor : UGameplayStatics::GetAllActorsOfClass(w, type))
                    if (actor && !actor->IsPendingKill()) pending.emplace_back(static_cast<ABuildingFoundation*>(actor));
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
                Log::Info(L"KTB: POI Duel return {} stream pass {} stage {}: {} terrain, {} plots, {} visible, {} requested, {} notified, {} missing, {} detached, {} refused",
                    round + 1, pass, stage, grids, plots, visible, requested, sent, missing, detached, refused);
            }
        }
    };

    static void Tick()
    {
        static Flight flight;
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world || world->IsPendingKill() || world != flight.world.Get())
        {
            flight.residency.Stop();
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
            if (now - flight.residency.lastScore > 2.) flight.Stop(world);
            return;
        }
        if (ours >= 10 || theirs >= 10)
        {
            flight.Stop(world, true);
            return;
        }
        auto state = Cast<AFortGameStateAthena>(world->GetGameState());
        if (!state || state->IsPendingKill()) return;
        const bool retained = flight.residency.active;
        flight.residency.Update(world, now);
        if (retained && !flight.residency.active) flight.release = flight.changed.size();
        flight.Update(world, pc, state, ours + theirs);
    }
}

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
            if (!index || index->ElementSize != sizeof(int32_t) || !loaded || !visible ||
                !block || block->GetPropertyValue_InContainer(stream)) return false;
            lod = *index->ContainerPtrToValuePtr<int32_t>(stream);
            load = loaded->GetPropertyValue_InContainer(stream);
            show = visible->GetPropertyValue_InContainer(stream);
            return lod >= -1;
        }

        bool Full() const { return load && show && lod == -1; }

        bool Apply(ULevelStreaming* stream) const
        {
            auto level = stream->FindFunction(FName(L"SetLevelLODIndex", FNAME_Find));
            auto loading = stream->FindFunction(FName(L"SetShouldBeLoaded", FNAME_Find));
            auto visibility = stream->FindFunction(FName(L"SetShouldBeVisible", FNAME_Find));
            if (!level || !loading || !visibility) return false;
            Reflection::FParams a(level), b(loading), c(visibility);
            if (!a.Set(a.Has(L"LODIndex") ? L"LODIndex" : L"InLODIndex", lod) ||
                !b.Set(b.Has(L"bShouldBeLoaded") ? L"bShouldBeLoaded" : L"bInShouldBeLoaded", load) ||
                !c.Set(c.Has(L"bInShouldBeVisible") ? L"bInShouldBeVisible" : L"bShouldBeVisible", show)) return false;
            return a.Call(stream) && b.Call(stream) && c.Call(stream);
        }
    };

    struct Change
    {
        TWeakObjectPtr<ABuildingFoundation> plot;
        TWeakObjectPtr<ULevelStreaming> stream;
        FName package;
        Flags before;
    };

    struct Flight
    {
        TWeakObjectPtr<UWorld> world;
        TWeakObjectPtr<APlayerController> player;
        TWeakObjectPtr<AFortAthenaAircraft> bus;
        TWeakObjectPtr<AFortSafeZoneIndicator> circle;
        int round = -1, pass = 0, grids = 0, plots = 0, visible = 0, requested = 0;
        bool athena = false;
        FVector center{};
        float range = 0.f;
        double started = 0.;
        std::vector<TWeakObjectPtr<ABuildingFoundation>> pending, notified;
        std::vector<Change> changed;
        size_t release = 0;

        // Only undo requests we made, on the same live instance and when it
        // still has our target flags. Leave overlapping tiles in place.
        void ReleaseOutside(UWorld* w)
        {
            // Bound cleanup as well. A city can have many nested plots.
            for (int i = 0; release && i < 4; ++i)
            {
                const auto& entry = changed[--release];
                auto plot = entry.plot.Get();
                auto stream = entry.stream.Get();
                if (plot && stream && plot->GetWorld() == w && plot->LevelStreamInfo == stream &&
                    plot->LevelToStream == entry.package &&
                    static_cast<const TArray<ULevelStreaming*>&>(w->StreamingLevels).Contains(stream))
                {
                    if (Near(plot, center, range)) continue;
                    Flags current;
                    if (current.Read(stream) && current.Full()) entry.before.Apply(stream);
                }
                changed[release] = changed.back();
                changed.pop_back();
            }
        }

        // One notification per plot per flight. LevelToStream is replicated
        // with this notify, whereas LevelStreamInfo exists only on this client.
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
            if (!stream && std::none_of(notified.begin(), notified.end(), [plot](const auto& p) { return p.Get() == plot; }))
            {
                auto fn = plot->FindFunction(FName(L"OnRep_LevelToStream", FNAME_Find));
                if (!fn || fn->NumParms != 0 || !fn->HasAnyFunctionFlags(FUNC_Native) || fn->HasAnyFunctionFlags(FUNC_Net)) return false;
                notified.emplace_back(plot);
                Reflection::FParams call(fn);
                touched = call.Call(plot);
                if (plot->IsPendingKill() || plot->LevelToStream != package) return touched;
                stream = plot->LevelStreamInfo;
            }
            if (!stream || stream->IsPendingKill() ||
                !static_cast<const TArray<ULevelStreaming*>&>(w->StreamingLevels).Contains(stream)) return touched;
            Flags before;
            if (!before.Read(stream)) return touched;
            if (before.Full())
            {
                ULevel* level = stream->LoadedLevel;
                if (level && ULevel::HasIsVisible() && level->bIsVisible) ++visible;
                return touched;
            }
            if (!Flags{}.Apply(stream)) return touched;
            if (std::none_of(changed.begin(), changed.end(), [stream](const Change& c) { return c.stream.Get() == stream; }))
                changed.push_back({plot, stream, package, before});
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
            if (release) ReleaseOutside(w);
            // Recollect a few times to include nested foundations that appear
            // only after their parent POI loads. Never flush or pin a level.
            static constexpr double times[] = {0., 2., 7., 13., 23., 42., 67.};
            if (pass >= static_cast<int>(sizeof(times) / sizeof(*times)) || now - started < times[pass]) return;
            if (pending.empty())
            {
                auto type = ABuildingFoundation::StaticClass();
                if (!type) return;
                grids = plots = visible = requested = 0;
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
                Log::Info(L"KTB: POI Duel return {} stream pass {}: {} terrain, {} plots, {} visible, {} requested, {} notified",
                    round + 1, pass, grids, plots, visible, requested, notified.size());
            }
        }
    };

    static void Tick()
    {
        static Flight flight;
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world || world->IsPendingKill()) return;
        if (world != flight.world.Get())
        {
            flight = Flight{};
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
        if (!pc || !PoiDuel::ReadScore(pc, ours, theirs) || ours >= 10 || theirs >= 10) return;
        auto state = Cast<AFortGameStateAthena>(world->GetGameState());
        if (state && !state->IsPendingKill()) flight.Update(world, pc, state, ours + theirs);
    }
}

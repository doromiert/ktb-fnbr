// SPDX-License-Identifier: GPL-3.0-only
// v3.6 reads the lobby from the playlist and the travel screen from its
// mission generator. Only change them while KTB offers the two-player LTM.
namespace PoiDuel
{
    static bool Offered(UObject* instance)
    {
        if (!instance) return false;
        auto array = static_cast<UArrayProperty*>(Field(instance->GetClass(), L"PlaylistOverrides", CASTCLASS_UArrayProperty));
        if (!array || !array->Inner || !array->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UStructProperty)) return false;
        auto type = static_cast<UStructProperty*>(array->Inner)->Struct;
        auto enabled = Flag(type, L"bEnabled");
        auto name = Field(type, L"PlaylistName", CASTCLASS_UNameProperty);
        auto string = Field(type, L"PlaylistName", CASTCLASS_UStrProperty);
        if (!enabled || (!name && !string)) return false;
        auto overrides = array->ContainerPtrToValuePtr<TArray<uint8_t>>(instance);
        const FName marker(L"KTB_POIDuel"), carrier(L"Playlist_Impact_Duos");
        bool marked = false, active = false;
        for (int i = 0; i < overrides->Num(); ++i)
        {
            auto row = overrides->GetData() + i * array->Inner->ElementSize;
            auto id = name ? *name->ContainerPtrToValuePtr<FName>(row)
                           : FName(**string->ContainerPtrToValuePtr<FString>(row), FNAME_Find);
            if (id.IsNone()) continue;
            if (id == marker) marked = !enabled->GetPropertyValue_InContainer(row);
            if (id == carrier) active = enabled->GetPropertyValue_InContainer(row);
        }
        return marked && active;
    }

    static bool IsCarrier(UObject* playlist)
    {
        if (!playlist) return false;
        auto name = Field(playlist->GetClass(), L"PlaylistName", CASTCLASS_UNameProperty);
        auto id = Field(playlist->GetClass(), L"PlaylistId", CASTCLASS_UIntProperty);
        return id && *id->ContainerPtrToValuePtr<int32_t>(playlist) == 45 &&
            name && *name->ContainerPtrToValuePtr<FName>(playlist) == FName(L"Playlist_Impact_Duos", FNAME_Find);
    }

    static UObject* FindCarrier(UWorld* world, UObject* instance)
    {
        auto manager = ObjectField(ObjectField(world, L"AuthorityGameMode"), L"PlaylistManager");
        if (!manager) manager = ObjectField(instance, L"PlaylistManager");
        auto list = manager ? static_cast<UArrayProperty*>(Field(manager->GetClass(), L"AthenaPlaylists", CASTCLASS_UArrayProperty)) : nullptr;
        if (list && list->Inner && list->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UObjectProperty))
        {
            for (auto playlist : *list->ContainerPtrToValuePtr<TArray<UObject*>>(manager))
                if (IsCarrier(playlist)) return playlist;
        }
        // Frontend can load the assets before the game mode has its manager.
        auto type = FindObject<UClass>(nullptr, L"/Script/FortniteGame.FortPlaylistAthena");
        auto asset = type ? StaticFindObject(type, ANY_PACKAGE, L"Playlist_Impact_Duos") : nullptr;
        return IsCarrier(asset) ? asset : nullptr;
    }

    static FText* TextAt(UStruct* schema, void* data, const wchar_t* name)
    {
        auto field = Field(schema, name, CASTCLASS_UTextProperty);
        return field && field->ElementSize == sizeof(FText) ? field->ContainerPtrToValuePtr<FText>(data) : nullptr;
    }

    static FText* Text(UObject* object, const wchar_t* name)
    {
        return TextAt(object->GetClass(), object, name);
    }

    // Headings is an inline array of three ZoneLoadingScreenHeadingConfig
    // structs in CL-4019403. Resolve addresses only while the owner is live.
    struct LoadingFields
    {
        FText* words[8]{}; // title, subtitle, then three heading / description pairs
        UObject** icons[3]{};

        bool Resolve(UObject* mission)
        {
            if (!mission) return false;
            auto config = static_cast<UStructProperty*>(Field(mission->GetClass(), L"LoadingScreenConfig", CASTCLASS_UStructProperty));
            if (!config || !config->Struct) return false;
            auto data = config->ContainerPtrToValuePtr<void>(mission);
            auto rows = static_cast<UStructProperty*>(Field(config->Struct, L"Headings", CASTCLASS_UStructProperty));
            if (!rows || !rows->Struct || rows->ArrayDim != 3) return false;
            auto image = Field(rows->Struct, L"HeadingImage", CASTCLASS_UObjectProperty);
            if (!image || image->ElementSize != sizeof(UObject*)) return false;
            words[0] = TextAt(config->Struct, data, L"Title");
            words[1] = TextAt(config->Struct, data, L"TitleDescription");
            for (int i = 0; i < 3; ++i)
            {
                auto row = rows->ContainerPtrToValuePtr<void>(data, i);
                words[2 + 2 * i] = TextAt(rows->Struct, row, L"Heading");
                words[3 + 2 * i] = TextAt(rows->Struct, row, L"HeadingDescription");
                icons[i] = image->ContainerPtrToValuePtr<UObject*>(row);
            }
            for (auto word : words)
                if (!word || !word->HasTextData()) return false;
            return true;
        }
    };

    // The normal BR mission generators already reference the three native
    // drop, loot and survival illustrations. Never load a package for these.
    static bool FindIcons(LoadingFields& source)
    {
        for (auto path : {
            L"/Game/World/MissionGens/Athena/MissionGen_Athena.MissionGen_Athena_C",
            L"/Game/World/MissionGens/Athena/MissionGen_AthenaDuo.MissionGen_AthenaDuo_C",
            L"/Game/World/MissionGens/Athena/MissionGen_AthenaSquad.MissionGen_AthenaSquad_C" })
        {
            auto type = FindObject<UClass>(nullptr, path);
            if (!type || !source.Resolve(type->GetDefaultObject(false))) continue;
            auto a = *source.icons[0], b = *source.icons[1], c = *source.icons[2];
            if (a && b && c && a != b && b != c && a != c &&
                !a->IsPendingKill() && !b->IsPendingKill() && !c->IsPendingKill()) return true;
        }
        return false;
    }

    struct LoadingOverride
    {
        FWeakObjectPtr owner;
        FText original[8];
        FWeakObjectPtr images[3];
        bool rooted[3]{};
        bool haveIcons = false;
        double nextLookup = 0;

        void Restore()
        {
            if (!original[0].HasTextData()) return;
            LoadingFields fields;
            if (fields.Resolve(owner.Get()))
            {
                for (int i = 0; i < 8; ++i) *fields.words[i] = original[i];
                for (int i = 0; i < 3; ++i) *fields.icons[i] = images[i].Get();
            }
            for (int i = 0; i < 3; ++i)
                if (auto image = images[i].Get(); image && rooted[i]) image->RemoveFromRoot();
            *this = LoadingOverride{};
        }

        void Apply(UObject* playlist)
        {
            if (owner.IsValid() && haveIcons) return;
            auto now = FPlatformTime::Seconds();
            if (now < nextLookup) return;
            nextLookup = now + .5;
            // The three Impact party sizes share Event44 in 3.6. Playlist 45
            // is KTB's carrier. Never write into a regular playlist's defaults.
            auto gen = Field(playlist->GetClass(), L"PlaylistMissionGen", CASTCLASS_UClassProperty);
            auto type = gen ? *gen->ContainerPtrToValuePtr<UClass*>(playlist) : nullptr;
            if (!type || type->GetFName() != FName(L"MissionGen_AthenaEvent44_C", FNAME_Find)) return;
            auto mission = type->GetDefaultObject(false);
            LoadingFields fields;
            if (!fields.Resolve(mission)) return;
            if (owner.Get() != mission)
            {
                Restore();
                const wchar_t* lines[] = {
                    L"POI Duel", L"Battle Royale",
                    L"Drop In", L"The bus flies over a new location each round. Land inside the circle.",
                    L"Gear Up", L"You both start with 200 health, 200 shield and 200 of each material.",
                    L"First to 10", L"Eliminate your rival to win the round. Win 10 rounds to take the match."
                };
                FText tips[8];
                for (int i = 0; i < 8; ++i)
                {
                    tips[i] = UKismetTextLibrary::Conv_StringToText(FString(lines[i]));
                    if (!tips[i].HasTextData()) return;
                }
                owner = mission;
                for (int i = 0; i < 8; ++i)
                {
                    original[i] = *fields.words[i];
                    *fields.words[i] = tips[i];
                }
                // Removing a hard reference can leave the original texture
                // collectible on travel. Release only roots we added ourselves.
                for (int i = 0; i < 3; ++i)
                {
                    auto image = *fields.icons[i];
                    images[i] = image;
                    if (image && !image->IsRooted())
                    {
                        image->AddToRoot();
                        rooted[i] = true;
                    }
                    *fields.icons[i] = nullptr;
                }
                Log::Info(L"KTB: POI Duel loading screen ready on {} (3 tips, first to 10)", type->GetName().ToStdString());
            }
            LoadingFields source;
            if (FindIcons(source))
            {
                for (int i = 0; i < 3; ++i) *fields.icons[i] = *source.icons[i];
                haveIcons = true;
                Log::Info(L"KTB: POI Duel loading icons {}, {}, {}", (*fields.icons[0])->GetName().ToStdString(),
                    (*fields.icons[1])->GetName().ToStdString(), (*fields.icons[2])->GetName().ToStdString());
            }
        }
    };

    // Both ordinary Solo and Duel run playlist 2. Only a Duel server writes
    // this exact fractional marker on the local player's replicated Score.
    // The integer is our wins, the low four bits are the rival's wins. All
    // values are exact binary fractions, even at 10 wins. We never need the
    // remote pawn or bot's player state to stay relevant across a re-drop.
    static bool ReadScore(APlayerController* pc, int& ours, int& theirs)
    {
        auto state = ObjectField(pc, L"PlayerState");
        auto score = state ? Field(state->GetClass(), L"Score", CASTCLASS_UFloatProperty) : nullptr;
        if (!score || score->ElementSize != sizeof(float)) return false;
        const float value = *score->ContainerPtrToValuePtr<float>(state);
        if (!(value >= 0.f && value < 11.f)) return false;
        ours = static_cast<int>(value);
        const float rival = (value - ours) * 16384.f - 45 * 16;
        if (rival < 0.f || rival > 10.f) return false;
        theirs = static_cast<int>(rival);
        return rival == theirs && !(ours == 10 && theirs == 10);
    }

    // Find the local match HUD, never an arbitrary menu or game-over widget.
    // Narrow the UMG search to AthenaHUD itself, and only on first attachment.
    static UObject* HudTree(UWorld* world, APlayerController* pc)
    {
        auto library = FindObject<UClass>(nullptr, L"/Script/UMG.WidgetBlueprintLibrary");
        auto type = FindObject<UClass>(ANY_PACKAGE, L"AthenaHUD_C");
        if (!library || !type) return nullptr;
        auto find = library->FindFunctionByName(FName(L"GetAllWidgetsOfClass", FNAME_Find));
        if (!find) return nullptr;
        Reflection::FParams args(find, true);
        if (!args.Set(L"WorldContextObject", world) || !args.Set(L"WidgetClass", type)
            || !args.Set(L"TopLevelOnly", false) || !args.Call(library->GetDefaultObject())) return nullptr;
        auto widgets = args.Get<TArray<UObject*>>(L"FoundWidgets");
        if (!widgets) return nullptr;
        for (auto hud : *widgets)
        {
            if (!hud || hud->IsPendingKill()) continue;
            auto get = hud->FindFunction(FName(L"GetOwningPlayer", FNAME_Find));
            Reflection::FParams owner(get);
            if (owner.Call(hud) && owner.Take<UObject*>(L"ReturnValue") == pc)
                return ObjectField(hud, L"WidgetTree");
        }
        return nullptr;
    }

    template <class T>
    static bool SetWidget(UObject* widget, const wchar_t* method, const wchar_t* parameter, const T& value)
    {
        auto fn = widget->FindFunction(FName(method, FNAME_Find));
        if (!fn) return false;
        Reflection::FParams args(fn);
        return args.Set(parameter, value) && args.Call(widget);
    }

    static void RemoveScore(UObject* label)
    {
        if (label && ObjectField(label, L"Slot"))
            Reflection::FParams(label->FindFunction(FName(L"RemoveFromParent", FNAME_Find))).Call(label);
    }

    static UObject* AddScore(UObject* tree)
    {
        auto panel = ObjectField(tree, L"RootWidget");
        // A safe-zone or scaling wrapper may sit above the full-screen panel.
        // Stop at a branch rather than putting the score in an unrelated slot.
        UFunction* add = nullptr;
        bool canvas = false;
        for (int depth = 0; panel && depth < 6; ++depth)
        {
            add = panel->FindFunction(FName(L"AddChildToCanvas", FNAME_Find));
            canvas = add != nullptr;
            if (!add) add = panel->FindFunction(FName(L"AddChildToOverlay", FNAME_Find));
            if (add) break;
            auto slots = static_cast<UArrayProperty*>(Field(panel->GetClass(), L"Slots", CASTCLASS_UArrayProperty));
            if (!slots || !slots->Inner || !slots->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UObjectProperty)) return nullptr;
            auto children = slots->ContainerPtrToValuePtr<TArray<UObject*>>(panel);
            if (children->Num() != 1) return nullptr;
            panel = ObjectField((*children)[0], L"Content");
        }
        auto type = add ? FindObject<UClass>(nullptr, L"/Script/UMG.TextBlock") : nullptr;
        if (!type || !Natives::StaticConstructObject_Internal) return nullptr;
        auto label = NewObject<UObject>(tree, type, FName(), RF_Transient);
        // HitTestInvisible. This widget must never take a click or focus.
        if (!label || !SetWidget(label, L"SetVisibility", L"InVisibility", uint8_t(3))) return nullptr;
        // Initialize only our own block, before the panel constructs its Slate
        // widget. Use the existing game font if resident, without streaming it.
        auto font = static_cast<UStructProperty*>(Field(type, L"Font", CASTCLASS_UStructProperty));
        if (font && font->Struct)
        {
            auto data = font->ContainerPtrToValuePtr<void>(label);
            if (auto size = Field(font->Struct, L"Size", CASTCLASS_UIntProperty))
                *size->ContainerPtrToValuePtr<int32_t>(data) = 18;
            auto face = Field(font->Struct, L"TypefaceFontName", CASTCLASS_UNameProperty);
            auto object = Field(font->Struct, L"FontObject", CASTCLASS_UObjectProperty);
            auto burbank = FindObject<UObject>(nullptr, L"/Game/UI/Foundation/Fonts/Burbank.Burbank");
            if (face && object && burbank && !burbank->IsPendingKill())
            {
                *object->ContainerPtrToValuePtr<UObject*>(data) = burbank;
                *face->ContainerPtrToValuePtr<FName>(data) = FName(L"Burbank-Black");
            }
        }
        SetWidget(label, L"SetShadowColorAndOpacity", L"InShadowColorAndOpacity", FLinearColor{0.f, 0.f, 0.f, .85f});
        SetWidget(label, L"SetShadowOffset", L"InShadowOffset", FVector2D(1.f, 2.f));
        Reflection::FParams insert(add);
        if (!insert.Set(L"Content", label) || !insert.Call(panel)) return nullptr;
        auto slot = insert.Take<UObject*>(L"ReturnValue");
        // Center below the compass, without changing any existing layout.
        struct Anchors { FVector2D minimum, maximum; };
        struct Padding { float left, top, right, bottom; };
        const bool positioned = slot && (canvas
            ? SetWidget(slot, L"SetAnchors", L"InAnchors", Anchors{{.5f, 0.f}, {.5f, 0.f}})
                && SetWidget(slot, L"SetAlignment", L"InAlignment", FVector2D(.5f, 0.f))
                && SetWidget(slot, L"SetPosition", L"InPosition", FVector2D(0.f, 94.f))
                && SetWidget(slot, L"SetAutoSize", L"InbAutoSize", true)
            : SetWidget(slot, L"SetHorizontalAlignment", L"InHorizontalAlignment", uint8_t(2))
                && SetWidget(slot, L"SetVerticalAlignment", L"InVerticalAlignment", uint8_t(1))
                && SetWidget(slot, L"SetPadding", L"InPadding", Padding{0.f, 94.f, 0.f, 0.f}));
        if (positioned) return label;
        RemoveScore(label);
        return nullptr;
    }

    static TWeakObjectPtr<APlayerController> returning;

    struct ScoreHud
    {
        TWeakObjectPtr<APlayerController> player;
        FWeakObjectPtr label;
        int displayed = -1;
        bool showingJump = false;
        int attempts = 0;
        double nextAttach = 0, nextRound = 0;

        void Clear()
        {
            returning = {};
            RemoveScore(label.Get());
            *this = ScoreHud{};
        }

        void Update(UWorld* world)
        {
            auto pc = player.Get();
            if (!pc || pc->GetWorld() != world)
            {
                pc = UGameplayStatics::GetPlayerController(world, 0);
                player = pc;
            }
            int ours, theirs;
            if (!ReadScore(pc, ours, theirs))
            {
                returning = {};
                if (label.IsValid()) Clear();
                return;
            }
            if (ours + theirs > 0 && ours < 10 && theirs < 10 && !pc->GetPawn()) returning = pc;
            else returning = {};
            const double now = FPlatformTime::Seconds();
            auto text = label.Get();
            if (!text || !ObjectField(text, L"Slot"))
            {
                if (now < nextAttach) return;
                nextAttach = now + 1.;
                auto tree = HudTree(world, pc);
                text = AddScore(tree);
                if (!text)
                {
                    if (++attempts == 4)
                    {
                        auto root = ObjectField(tree, L"RootWidget");
                        Log::Info(L"KTB: POI Duel score received, waiting for HUD panel (root {})",
                            root ? root->GetClass()->GetName().ToStdString() : std::wstring(L"unavailable"));
                    }
                    return;
                }
                label = text;
                displayed = -1;
                attempts = 0;
            }
            const int score = 16 * ours + theirs;
            const auto jump = DuelJump::Hint(pc);
            if (score == displayed && showingJump == (jump != nullptr) && (nextRound == 0. || now < nextRound)) return;
            // The server holds for three seconds before the next flight. Only
            // announce a result when we actually saw that single point change.
            const bool final = ours == 10 || theirs == 10;
            const bool won = displayed >= 0 && score == displayed + 16;
            const bool lost = displayed >= 0 && score == displayed + 1;
            const wchar_t* result = final ? (ours == 10 ? L"VICTORY" : L"DEFEAT")
                : won ? L"ROUND WON" : lost ? L"ROUND LOST" : nullptr;
            auto line = result
                ? FString::Printf(L"POI DUEL     %s     YOU %d  -  %d RIVAL", result, ours, theirs)
                : jump ? FString::Printf(L"POI DUEL     YOU %d  -  %d RIVAL     %s", ours, theirs, jump)
                : FString::Printf(L"POI DUEL     ROUND %d     YOU %d  -  %d RIVAL     FIRST TO 10", ours + theirs + 1, ours, theirs);
            auto value = UKismetTextLibrary::Conv_StringToText(line);
            if (value.HasTextData() && SetWidget(text, L"SetText", L"InText", value))
            {
                displayed = score;
                showingJump = jump && !result;
                nextRound = result && !final ? now + 2.5 : 0.;
                Log::Info(L"KTB: POI Duel HUD {}", line.ToStdString());
            }
        }
    };

    static void Refresh()
    {
        static TWeakObjectPtr<UWorld> lastWorld;
        static bool frontend = false, athena = false;
        static ScoreHud hud;
        static FWeakObjectPtr changed;
        static FText title, description;
        static LoadingOverride loading;
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world) return;
        if (lastWorld.Get() != world)
        {
            hud.Clear();
            lastWorld = world;
            const auto map = world->GetName().ToStdString();
            frontend = map == L"Frontend";
            athena = map == L"Athena_Terrain";
        }
        if (athena)
        {
            if (Offered(ObjectField(world, L"OwningGameInstance"))) hud.Update(world);
            else if (hud.label.IsValid()) hud.Clear();
            return;
        }
        if (!frontend) return;
        auto instance = ObjectField(world, L"OwningGameInstance");
        if (!instance) return;
        auto offered = Offered(instance);
        if (!offered || !changed.IsValid()) loading.Restore();
        if (auto asset = changed.Get())
        {
            if (offered)
            {
                loading.Apply(asset);
                return;
            }
            if (auto text = Text(asset, L"UIDisplayName")) *text = title;
            if (auto text = Text(asset, L"UIDescription"); text && description.HasTextData()) *text = description;
            changed = {};
            title = description = FText{};
            return;
        }
        if (!offered) return;
        auto asset = FindCarrier(world, instance);
        if (!asset) return;
        auto label = Text(asset, L"UIDisplayName");
        if (!label || !label->HasTextData()) return;
        auto duel = UKismetTextLibrary::Conv_StringToText(FString(L"POI Duel"));
        if (!duel.HasTextData()) return;
        title = *label;
        *label = duel;
        description = FText{};
        if (auto info = Text(asset, L"UIDescription"); info && info->HasTextData())
        {
            auto rules = UKismetTextLibrary::Conv_StringToText(FString(
                L"Play solo against a bot or duel a friend in a party of two. First to 10 round wins. Leave the custom key blank."));
            if (rules.HasTextData()) { description = *info; *info = rules; }
        }
        changed = asset;
        loading.Apply(asset);
        Log::Info(L"KTB: POI Duel lobby playlist ready");
    }
}

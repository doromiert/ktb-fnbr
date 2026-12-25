// SPDX-License-Identifier: GPL-3.0-only
// Included inside KtbRemix. The HUD reuses its action buttons. Keep their
// input bindings, including the native hold action and matchmaking cancel.
namespace RequeueBar
{
    using Kind = RequeueLayout::Action;
    static FWeakObjectPtr panel, gameOver, lastSlot;
    static UArrayProperty* slotList = nullptr;

    static UObject* FindWidget(UWorld* world, bool findGameOver)
    {
        auto library = FindObject<UClass>(nullptr, TEXT("/Script/UMG.WidgetBlueprintLibrary"));
        auto type = FindObject<UClass>(nullptr, findGameOver
            ? TEXT("/Script/UMG.UserWidget") : TEXT("/Script/FortniteUI.FortInputReflector"));
        if (!library || !type) return nullptr;
        auto get = library->FindFunctionByName(FName(TEXT("GetAllWidgetsOfClass"), FNAME_Find));
        if (!get) return nullptr;
        Reflection::FParams args(get, true);
        if (!args.Set(L"WorldContextObject", world) || !args.Set(L"WidgetClass", type)
            || !args.Set(L"TopLevelOnly", false) || !args.Call(library->GetDefaultObject())) return nullptr;
        auto widgets = args.Get<TArray<UObject*>>(L"FoundWidgets");
        if (!widgets) return nullptr;
        for (auto widget : *widgets)
        {
            if (!widget) continue;
            if (findGameOver)
            {
                if (widget->GetClass()->GetFName() != FName(TEXT("AthenaGameOverWidget_C"), FNAME_Find)) continue;
                auto pushed = Flag(widget->GetClass(), L"bIsAlreadyOnContentPanelStack");
                if (pushed && pushed->GetPropertyValue_InContainer(widget)) return widget;
                continue;
            }
            const auto path = widget->GetPathName().ToStdString();
            if (path.find(L".AthenaHUD_C_") != std::wstring::npos &&
                path.find(L".BottomBar.") != std::wstring::npos)
                return ObjectField(widget, L"ButtonBox");
        }
        return nullptr;
    }

    static FName Action(UObject* object, const wchar_t* name)
    {
        if (!object) return {};
        auto field = static_cast<UStructProperty*>(Field(object->GetClass(), name, CASTCLASS_UStructProperty));
        if (!field || !field->Struct || field->Struct->GetFName() != FName(TEXT("DataTableRowHandle"), FNAME_Find))
            return {};
        return field->ContainerPtrToValuePtr<FDataTableRowHandle>(object)->RowName;
    }

    static Kind Identify(UObject* button)
    {
        const auto row = Action(ObjectField(button, L"InputActionWidget"), L"InputActionDataRow");
        if (row == FName(TEXT("InGameMatchmaking"), FNAME_Find)) return Kind::Queue;
        if (row == FName(TEXT("InGameMatchmakingCancel"), FNAME_Find)) return Kind::Cancel;
        if (row == FName(TEXT("ReturnToLobby"), FNAME_Find)) return Kind::Lobby;
        return Kind::Other;
    }

    struct Margin { float left, top, right, bottom; };
    static double nextSync = 0;
    static int lastState = -1;

    // On a win the HUD can collapse the matchmaking button in place.
    // Its row handle and last desired width both survive that change.
    static bool Visible(UObject* button)
    {
        auto get = button ? button->FindFunction(FName(L"GetVisibility", FNAME_Find)) : nullptr;
        if (!get) return false;
        Reflection::FParams args(get);
        if (!args.Call(button)) return false;
        const auto visibility = args.Take<uint8_t>(L"ReturnValue");
        // ESlateVisibility: Visible, HitTestInvisible, SelfHitTestInvisible.
        return visibility == 0 || visibility == 3 || visibility == 4;
    }

    static Margin* Padding(UObject* slot)
    {
        if (!slot) return nullptr;
        auto p = static_cast<UStructProperty*>(Field(slot->GetClass(), L"Padding", CASTCLASS_UStructProperty));
        return p && p->Struct && p->Struct->GetFName() == FName(TEXT("Margin"), FNAME_Find)
            && p->ElementSize == sizeof(Margin) ? p->ContainerPtrToValuePtr<Margin>(slot) : nullptr;
    }

    // The reflector pools UCommonButtons and rebuilds the horizontal box.
    // Append its original action once per rebuild. AddChildToHorizontalBox
    // removes the old slot itself. This lets Slate allocate the actual width
    // and hit target even if the button collapses or its label changes later.
    static UObject* AppendAction(UObject* box, UObject* slot)
    {
        auto button = ObjectField(slot, L"Content");
        auto padding = Padding(slot);
        auto add = box->FindFunction(FName(L"AddChildToHorizontalBox", FNAME_Find));
        if (!button || !padding || !add || ObjectField(slot, L"Parent") != box) return nullptr;

        // Snapshot the margin before reattachment invalidates the slot.
        const Margin original = *padding;
        Reflection::FParams args(add);
        if (!args.Set(L"Content", button) || !args.Call(box)) return nullptr;
        auto attached = args.Take<UObject*>(L"ReturnValue");
        if (!attached || ObjectField(attached, L"Parent") != box || ObjectField(attached, L"Content") != button)
            return nullptr;
        if (auto set = attached->FindFunction(FName(L"SetPadding", FNAME_Find)))
        {
            Reflection::FParams margin(set);
            if (margin.Set(L"InPadding", original)) margin.Call(attached);
        }
        return attached;
    }

    static void Reset()
    {
        panel.Reset();
        gameOver.Reset();
        lastSlot.Reset();
        slotList = nullptr;
        nextSync = 0;
        lastState = -1;
    }

    static float Width(UObject* slot, UObject* button)
    {
        auto padding = Padding(slot);
        auto get = button->FindFunction(FName(TEXT("GetDesiredSize"), FNAME_Find));
        if (!get || !padding) return 0.f;
        Reflection::FParams args(get);
        if (!args.Call(button)) return 0.f;
        auto width = args.Take<FVector2D>(L"ReturnValue").X;
        if (!(width > 0.f)) return 0.f;
        return width + (padding->left + padding->right);
    }

    static bool ReadState(APlayerController* pc, const wchar_t* name, bool& result)
    {
        auto fn = pc->FindFunction(FName(name, FNAME_Find));
        if (!fn) return false;
        Reflection::FParams args(fn);
        if (!args.Call(pc)) return false;
        result = args.Take<bool>(L"ReturnValue");
        return true;
    }

    static void Update(UWorld* world = nullptr, APlayerController* pc = nullptr);

    // Cancellation can finish after the game-over panel selected the Cancel
    // action. Ask that panel to re-evaluate its own handlers only on a mismatch.
    static void Sync(UWorld* world, APlayerController* pc, Kind shown)
    {
        if (FPlatformTime::Seconds() < nextSync) return;
        bool eligible, searching;
        if (!ReadState(pc, L"CanQueueForSoloMatchmaking", eligible) ||
            !ReadState(pc, L"IsSoloMatchmaking", searching)) return;
        const int state = static_cast<int>(shown) * 4 + 2 * eligible + searching;
        if (state != lastState)
        {
            Log::Info(L"KTB Remix: game-over bar eligible {}, searching {}, Requeue visible {}, Cancel visible {}",
                eligible, searching, shown == Kind::Queue, shown == Kind::Cancel);
            lastState = state;
            // A press can change matchmaking state before the reflector
            // swaps Queue and Cancel. Give the native transition one update
            // to settle before asking the panel to rebuild its input handlers.
            if (shown != Kind::Other) return;
        }
        if (!RequeueLayout::NeedsRefresh(shown, eligible, searching)) return;
        if (!gameOver.IsValid()) gameOver = FindWidget(world, true);
        auto widget = gameOver.Get();
        if (!widget) return;
        auto pushed = Flag(widget->GetClass(), L"bIsAlreadyOnContentPanelStack");
        if (!pushed || !pushed->GetPropertyValue_InContainer(widget))
        {
            gameOver.Reset();
            return;
        }
        auto refresh = widget->FindFunction(FName(TEXT("InputRefresh"), FNAME_Find));
        if (!refresh || refresh->ParmsSize != 0) return;
        Reflection::FParams args(refresh, true);
        if (args.Call(widget))
        {
            nextSync = FPlatformTime::Seconds() + 1.;
            Log::Info(L"KTB Remix: refreshed game-over actions (searching {})", searching);
            Update();
        }
    }

    static void Update(UWorld* world, APlayerController* pc)
    {
        auto box = panel.Get();
        if (!box || !slotList) return;
        auto& slots = *slotList->ContainerPtrToValuePtr<TArray<UObject*>>(box);
        auto tail = slots.Num() ? slots[slots.Num() - 1] : nullptr;
        const bool changed = tail != lastSlot.Get();
        if (!changed && !pc) return;
        lastSlot = tail;
        if (slots.Num() < 2) return;
        if (changed)
        {
            if (auto prepass = box->FindFunction(FName(TEXT("ForceLayoutPrepass"), FNAME_Find)))
                Reflection::FParams(prepass).Call(box);
        }
        std::vector<RequeueLayout::Entry> entries;
        entries.reserve(slots.Num());
        Kind shown = Kind::Other;
        bool lobby = false;
        int lastVisible = -1;
        for (auto slot : slots)
        {
            auto button = ObjectField(slot, L"Content");
            const bool visible = Visible(button);
            const auto kind = visible ? Identify(button) : Kind::Other;
            const auto width = visible ? Width(slot, button) : 0.f;
            if (visible) lastVisible = static_cast<int>(entries.size());
            if ((kind == Kind::Queue || kind == Kind::Cancel) && width > 0.f) shown = kind;
            if (kind == Kind::Lobby) lobby = true;
            entries.push_back({kind, width, visible});
        }

        // Do not touch unrelated controls or remount an already ordered
        // action. During a partial rebuild leave the native layout intact.
        const auto order = RequeueLayout::Measure(entries.data(), slots.Num());
        if (order.queue >= 0 && order.queue < order.lobby && order.lobby == lastVisible)
        {
            auto appended = AppendAction(box, slots[order.queue]);
            if (appended)
            {
                lastSlot = appended;
                Log::Info(L"KTB Remix: moved {} after Return to Lobby, width {}",
                    shown == Kind::Cancel ? L"Cancel" : L"Requeue", order.queueWidth);
            }
            else if (changed) Log::Error(L"KTB Remix: could not append matchmaking action");
            // The slot array can reallocate. Never inspect the previous
            // slots after appending or trigger a second rebuild this frame.
            return;
        }
        // A refresh may rebuild the entire row, so never reuse slots after it.
        if (lobby && pc) Sync(world, pc, shown);
    }

    static void Tick()
    {
        Update();
    }

    static void Refresh(UWorld* world, APlayerController* pc, bool lookup)
    {
        if (!panel.IsValid() && lookup)
        {
            Reset();
            auto box = FindWidget(world, false);
            if (!box) return;
            auto list = static_cast<UArrayProperty*>(Field(box->GetClass(), L"Slots", CASTCLASS_UArrayProperty));
            if (!list || !list->Inner || !list->Inner->GetClass()->HasAnyCastFlag(CASTCLASS_UObjectProperty)) return;
            panel = box;
            slotList = list;
        }
        Update(world, pc);
    }
}

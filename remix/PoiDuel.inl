// SPDX-License-Identifier: GPL-3.0-only
// v3.6 reads the title/description from the playlist asset. Its game ini
// overrides can enable a playlist but cannot supply the strings. Only change
// the live asset while the KTB marker and its two-player override coexist.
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
        return name && *name->ContainerPtrToValuePtr<FName>(playlist) == FName(L"Playlist_Impact_Duos", FNAME_Find);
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

    static FText* Text(UObject* object, const wchar_t* name)
    {
        auto field = Field(object->GetClass(), name, CASTCLASS_UTextProperty);
        return field && field->ElementSize == sizeof(FText) ? field->ContainerPtrToValuePtr<FText>(object) : nullptr;
    }

    static void Refresh()
    {
        static TWeakObjectPtr<UWorld> lastWorld;
        static bool frontend = false;
        static FWeakObjectPtr changed;
        static FText title, description;
        auto world = Natives::GWorld ? static_cast<UWorld*>(GWorld) : nullptr;
        if (!world) return;
        if (lastWorld.Get() != world)
        {
            lastWorld = world;
            frontend = world->GetName().ToStdString() == L"Frontend";
        }
        if (!frontend) return;
        auto instance = ObjectField(world, L"OwningGameInstance");
        if (!instance) return;
        auto offered = Offered(instance);
        if (auto asset = changed.Get())
        {
            if (offered) return;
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
                L"Ready up alone to face one bot. In a party of two, fight each other without bots. Leave the custom key blank."));
            if (rules.HasTextData()) { description = *info; *info = rules; }
        }
        changed = asset;
        Log::Info(L"KTB: POI Duel lobby playlist ready");
    }
}

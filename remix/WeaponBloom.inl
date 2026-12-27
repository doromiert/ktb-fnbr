// SPDX-License-Identifier: GPL-3.0-only
namespace WeaponBloom
{
    struct AppliedRow
    {
        TWeakObjectPtr<UDataTable> table;
        FName name;
    };

    static void Tick(APlayerController* pc)
    {
        if (!pc) return;
        auto pawn = Cast<AFortPawn>(reinterpret_cast<UObject*>(pc->GetPawn()));
        auto weapon = pawn ? static_cast<AFortWeapon*>(pawn->CurrentWeapon) : nullptr;
        auto definition = weapon ? static_cast<UFortWeaponItemDefinition*>(weapon->WeaponData) : nullptr;
        static TWeakObjectPtr<UFortWeaponItemDefinition> previous;
        if (!definition || previous.Get() == definition) return;

        const auto name = definition->GetName();
        if (!Eligible(name))
        {
            previous = definition;
            return;
        }
        const FDataTableRowHandle& handle = definition->WeaponStatHandle;
        UDataTable* table = handle.DataTable;
        const FName key = handle.RowName;
        UScriptStruct* schema = table ? static_cast<UScriptStruct*>(table->RowStruct) : nullptr;
        auto row = schema && !key.IsNone() ? table->FindRowUnchecked(key) : nullptr;
        if (!row) return; // Finish streaming before caching the definition.
        previous = definition;

        // A single row can outlive a match and serve multiple weapon instances.
        // Keep weak table identities across travel so re-equipping never compounds the scale.
        static std::vector<AppliedRow> applied;
        std::erase_if(applied, [](const AppliedRow& entry) { return !entry.table.IsValid(); });
        for (const auto& entry : applied)
            if (entry.table.Get() == table && entry.name == key) return;

        // Spread supplies the per-shot angular step. HeatY multiplies that step.
        // Scale the angular axes and degrees cooled per second equally, preserving
        // shots to max bloom, recovery timing, ADS, stance and recoil.
        static constexpr const wchar_t* fields[] = {
            L"Spread", L"HeatX1", L"HeatX2", L"HeatX3", L"CoolX1", L"CoolX2", L"CoolX3",
            L"CoolY1", L"CoolY2", L"CoolY3"
        };
        float* values[UE_ARRAY_COUNT(fields)];
        for (int i = 0; i < UE_ARRAY_COUNT(fields); ++i)
        {
            auto field = Field(schema, fields[i], CASTCLASS_UFloatProperty);
            if (!field || field->ElementSize != sizeof(float))
            {
                Log::Error(L"KTB Remix: missing bloom field {} for {}", fields[i], name.ToStdString());
                return;
            }
            values[i] = field->ContainerPtrToValuePtr<float>(row);
            if (!std::isfinite(*values[i])) return;
        }
        applied.push_back({table, key});
        for (auto value : values) *value *= AngleScale;
        Log::Info(L"KTB Remix: 25% less weapon bloom on {}", name.ToStdString());
    }
}

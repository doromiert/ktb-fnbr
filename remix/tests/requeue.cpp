#include "../RequeueLayout.inl"

using namespace RequeueLayout;

constexpr bool spectateAndCancel()
{
    // The first button is collapsed. Rounding fractional Slate units would
    // gradually drift sideways on different UI scales and languages.
    Entry bar[] = {
        {Action::Other, 0}, {Action::Other, 206.5f}, {Action::Queue, 170},
        {Action::Other, 260.75f}, {Action::Other, 192.5f}, {Action::Lobby, 230.75f},
        {Action::Other, 64}
    };
    auto order = Measure(bar, 7);
    if (order.Offset(0) || order.Offset(1) || order.Offset(6)) return false;
    if (order.Offset(2) != 684 || order.Offset(3) != -170 || order.Offset(4) != -170 ||
        order.Offset(5) != -170) return false;
    bar[2] = {Action::Cancel, 280.25f};
    order = Measure(bar, 7);
    if (order.Offset(2) != 684 || order.Offset(3) != -280.25f || order.Offset(5) != -280.25f) return false;
    bar[2] = {Action::Other, 160}; // A recycled button now handles another action.
    return Measure(bar, 7).Offset(2) == 0 && Measure(bar, 7).Offset(5) == 0;
}

constexpr Entry ordered[] = {{Action::Lobby, 230}, {Action::Queue, 170}};
constexpr Entry stale[] = {{Action::Queue, 170}, {Action::Cancel, 280}, {Action::Lobby, 230}};
constexpr Entry pending[] = {{Action::Queue, 170}, {Action::Other, 0}, {Action::Lobby, 230}};
static_assert(spectateAndCancel());
static_assert(Measure(ordered, 2).Offset(1) == 0);
static_assert(Measure(stale, 3).Offset(1) == 0);
static_assert(Measure(pending, 3).Offset(0) == 0);
static_assert(Measure(nullptr, 0).Offset(0) == 0);
static_assert(NeedsRefresh(Action::Cancel, true, false));
static_assert(NeedsRefresh(Action::Other, true, false));
static_assert(NeedsRefresh(Action::Queue, false, true));
static_assert(!NeedsRefresh(Action::Other, false, false));
static_assert(!NeedsRefresh(Action::Cancel, false, true));
static_assert(!NeedsRefresh(Action::Queue, true, false));

// SPDX-License-Identifier: GPL-3.0-only
// Widths are Slate units, including the slot's two horizontal margins.
namespace RequeueLayout
{
    enum class Action { Other, Queue, Cancel, Lobby };

    struct Entry
    {
        Action action;
        float width;
        // A collapsed action has no footprint. A visible action with no
        // measured width is still waiting for a layout pass.
        bool visible = true;
    };

    struct Order
    {
        int queue = -1;
        int lobby = -1;
        float queueWidth = 0.f;
        float shift = 0.f;

        constexpr float Offset(int i) const
        {
            if (queue < 0 || lobby <= queue || i < queue || i > lobby) return 0.f;
            return i == queue ? shift : -queueWidth;
        }
    };

    constexpr Order Measure(const Entry* entries, int count)
    {
        Order order;
        for (int i = 0; i < count; ++i)
        {
            const auto& item = entries[i];
            if (!item.visible) continue;
            if (item.action == Action::Queue || item.action == Action::Cancel)
            {
                if (order.queue >= 0) return {}; // Transitional duplicate actions.
                order.queue = i;
                order.queueWidth = item.width;
            }
            if (item.action == Action::Lobby)
            {
                if (order.lobby >= 0) return {};
                order.lobby = i;
            }
        }
        if (order.queue >= 0 && order.queue < order.lobby)
        {
            if (!(order.queueWidth > 0.f)) return {};
            for (int i = order.queue + 1; i <= order.lobby; ++i)
            {
                if (!entries[i].visible) continue;
                if (!(entries[i].width > 0.f)) return {};
                order.shift += entries[i].width;
            }
        }
        return order;
    }

    constexpr bool NeedsRefresh(Action shown, bool eligible, bool searching)
    {
        if (searching) return shown != Action::Cancel;
        return eligible && shown != Action::Queue;
    }
}

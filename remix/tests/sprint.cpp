#include "../SprintIntent.inl"

constexpr bool holdAndRelease()
{
    SprintIntent state;
    return state.Update(false, false, false)     // Spawn with no sprint button pressed
        && !state.Update(true, false, false)     // Walk as long as it is held
        && !state.Update(true, false, false)
        && state.Update(false, false, false)
        && !state.Update(false, false, true)     // Do not interrupt a reload
        && state.Update(false, false, false);
}

constexpr bool toggleAndRebind()
{
    SprintIntent state;
    return state.Update(false, true, false)
        && !state.Update(true, true, false)
        && !state.Update(true, true, false)      // One transition per press
        && !state.Update(false, true, false)
        && !state.Update(false, true, true)
        && !state.Update(false, true, false)     // Still walking after reloading
        && state.Update(true, true, false)
        && state.Update(false, true, false)
        && !state.Update(true, false, false)     // Switch to hold during play
        && state.Update(false, false, false);
}

static_assert(holdAndRelease());
static_assert(toggleAndRebind());
static_assert(!SprintIntent{}.Update(true, false, false));
static_assert(!SprintIntent{}.Update(true, true, false));

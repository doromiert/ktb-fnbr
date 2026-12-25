// SPDX-License-Identifier: GPL-3.0-only
// Sprint is a movement modifier, never a request to move forward.
struct SprintIntent
{
    bool wasHeld = false;
    bool wasToggle = false;
    bool walking = false;

    constexpr bool Update(bool held, bool toggle, bool reloading)
    {
        if (!toggle || toggle != wasToggle) walking = held;
        else if (held && !wasHeld) walking = !walking;
        wasHeld = held;
        wasToggle = toggle;
        return !walking && !reloading;
    }
};

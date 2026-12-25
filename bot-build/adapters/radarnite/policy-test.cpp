// SPDX-License-Identifier: GPL-3.0-only
#include "KtbRadarnitePolicy.h"
#include <cassert>
#include <limits>
using namespace KtbRadarnite;

static_assert(threat(5000, true) < threat(4300, false));
static_assert(threat(5000, true) > threat(3000, false));
static_assert(threat(6000, true) == 6000);
static_assert(!inSearch(5000, 0) && !inSearch(300, -600));
static_assert(inSearch(4999, -599) && inSearch(210, 380));
static_assert(!inSearch(10, 384) && !inSearch(30, -220));
static_assert(!canTake(200, 0) && !canTake(55, 220));
static_assert(canTake(199, -219));
static_assert(travel(500, 0, true) < travel(300, -384, true));
static_assert(travel(350, 0, false) < travel(350, 0, true));
static_assert(!inSearch(std::numeric_limits<float>::quiet_NaN(), 10));
static_assert(threat(std::numeric_limits<float>::quiet_NaN(), true) == 6000);

int main()
{
    HealthHistory a, b;
    assert(spacing(false, a.observe(100, 1)) == 800);
    auto hurt = a.observe(65, 2);
    assert(spacing(false, hurt) > 800 && spacing(false, hurt) <= 1000);
    assert(spacing(true, hurt) == 150);
    assert(b.observe(65, 2) < hurt);
    assert(a.observe(65, 12) == b.observe(65, 12));
    assert(spacing(false, a.observe(100, 20)) == 800);
}

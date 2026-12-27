// SPDX-License-Identifier: GPL-3.0-only
// Measured on CL-3807424, compared with CL-4019403 at the same quality.
// Change only differing overrides and the focus chain. Unchecked properties
// inherit lower priority volumes, which is different from overriding with 0.
namespace Profiles
{
    enum Phase { Morning, Day, Evening, Night };

    // Keep the normal 250 m transition width, but start it at 500 m while aiming.
    inline constexpr float SniperFocusDistance = 50000.f;

    template<class Settings>
    static void WorldFocus(Settings& s, float altitudeBlend)
    {
        // The bottom of a downward-looking frame sees the nearest canopy.
        // Keep the bus in focus, but finish the transition before the
        // island. Return to the regular 150 m focus as the player descends.
        s.Float(L"DepthOfFieldFocalDistance", 15000.f - 10500.f * altitudeBlend);
        s.Float(L"DepthOfFieldFarTransitionRegion", 25000.f - 17500.f * altitudeBlend);
        s.Float(L"DepthOfFieldFarBlurSize", .02f + .10f * altitudeBlend);
        // The high camera can see terrain past the normal 2 km sky cutoff.
        // Don't bring that part of the landscape back into focus in flight.
        s.Float(L"DepthOfFieldSkyFocusDistance", altitudeBlend > 0.f ? 0.f : 200000.f);
    }

    template<class Settings>
    static void TimeOfDay(Settings& s, Phase phase, bool menu)
    {
        const auto byPhase = [phase](float morning, float day, float evening, float night) {
            const float values[] = { morning, day, evening, night };
            return values[phase];
        };
        const bool day = phase == Day;
        const bool night = phase == Night;
        s.Inherit({L"AutoExposureCalibrationConstant", L"BloomMethod", L"CameraISO",
            L"CameraShutterSpeed", L"ChromaticAberrationStartOffset", L"ColorGradingIntensity",
            L"DepthOfFieldFstop", L"DepthOfFieldScale", L"SceneColorTint"});

        // 1.11 has neither of these extra color transforms. The 3.6 engine
        // defaults are nonzero even with both volume overrides unchecked.
        s.Float(L"BlueCorrection", 0);
        s.Float(L"ExpandGamut", 0);
        s.Float(L"AmbientOcclusionBias", 2.4f);
        s.Float(L"AmbientOcclusionMipThreshold", .009f);
        s.Float(L"AmbientOcclusionIntensity", menu ? .5f : day ? .56422f : 1.f);
        s.Float(L"AutoExposureBias", .47f, !menu && day);
        s.Mode(L"AutoExposureMethod", 0, day);
        s.Float(L"AutoExposureLowPercent", day || night ? 80.f : 50.f);
        s.Float(L"AutoExposureMaxBrightness", 1);
        s.Float(L"AutoExposureMinBrightness", byPhase(.35f, menu ? .43f : .75f, .38f, .3f));
        s.Float(L"AutoExposureSpeedDown", 1);
        s.Float(L"AutoExposureSpeedUp", 3);
        s.Float(L"BloomIntensity", .675f);
        s.Float(L"BloomThreshold", -1);
        s.Float(L"WhiteTemp", byPhase(6995.4126f, menu ? 6500.f : 7366.972f, 7940.3623f, 4650.f));

        s.Float(L"ColorCorrectionHighlightsMin", .5f);
        s.Float(L"ColorCorrectionShadowsMax", .09f);
        for (auto channel : { L"ColorContrast", L"ColorContrastHighlights", L"ColorContrastMidtones",
            L"ColorGain", L"ColorGainHighlights", L"ColorGainMidtones", L"ColorGainShadows",
            L"ColorGamma", L"ColorGammaShadows", L"ColorSaturationHighlights" })
            s.Rgb(channel, 1);
        s.Rgb(L"ColorContrastShadows", night ? .9f : 1.f);
        s.Rgb(L"ColorGammaMidtones", byPhase(1.1f, 1, 1, 1.05f));
        s.Rgb(L"ColorOffsetShadows", 0, 0);
        s.Rgb(L"ColorSaturation", night ? 1.15f : 1.f);
        s.Rgb(L"ColorSaturationMidtones", byPhase(1.23f, 1.25f, 1.15f, 1.1f));
        s.Rgb(L"ColorSaturationShadows", byPhase(1.25f, 1.25f, 1.5f, 1.2f));

        // Gaussian focus in centimeters. Both scope layers inherit this pass.
        s.Mode(L"DepthOfFieldMethod", 1);
        if (menu)
        {
            s.Float(L"DepthOfFieldFocalDistance", 4000.f);
            s.Float(L"DepthOfFieldFarTransitionRegion", 20000.f);
            s.Float(L"DepthOfFieldFarBlurSize", .02f);
            s.Float(L"DepthOfFieldSkyFocusDistance", 200000.f);
        }
        else WorldFocus(s, 0.f);
        s.Float(L"DepthOfFieldFocalRegion", 0, phase == Morning || day);
        s.Float(L"DepthOfFieldNearTransitionRegion", 0);
        s.Float(L"DepthOfFieldNearBlurSize", 0);
        s.Float(L"DepthOfFieldOcclusion", .25f, menu || !day);
        s.Float(L"DepthOfFieldVignetteSize", 0, menu || !day);

        s.Float(L"FilmContrast", .03f);
        s.Float(L"FilmDynamicRange", 4, !night);
        s.Float(L"FilmHealAmount", 1, !night);
        s.Float(L"FilmToeAmount", 1, !night);
        s.Float(L"FilmShoulder", menu ? .26f : byPhase(.12844f, .06422f, .058165f, .104037f));
        s.Float(L"FilmSlope", menu ? .88f : byPhase(.944954f, .92f, .94422f, .908257f));
        s.Float(L"FilmToe", menu ? byPhase(.41f, .38f, .39f, .32f) : byPhase(.541285f, .45f, .316605f, .481743f));
        s.Float(L"MotionBlurAmount", menu ? .25f : .125f, !menu || day);
        s.Float(L"MotionBlurMax", menu ? 2.5f : 2.f, !menu || day);
        s.Float(L"VignetteIntensity", .01f);
    }

    template<class Settings>
    static bool Frontend(Settings& s, std::wstring_view name)
    {
        if (name == L"PostProcessVolume-Global" || name == L"PostProcessVolume-Lobby_0")
        {
            s.Inherit({L"FilmHealAmount", L"FilmWhitePoint"});
            s.Float(L"FilmContrast", .123056f);
            s.Float(L"FilmToeAmount", .729277f);
        }
        if (name == L"PostProcessVolume-Lobby_0")
        {
            // In 1.11 a second, higher-priority volume overlays this lobby.
            // Fold its active overrides into the corresponding 3.6 volume.
            s.Inherit({L"FilmDynamicRange", L"FilmSaturation"});
            s.Float(L"WhiteTemp", 6500);
            s.Float(L"BloomIntensity", 1);
            s.Float(L"FilmSlope", 1);
            s.Float(L"FilmShoulder", 0);
            s.Float(L"FilmToe", .561773f);
            s.Float(L"VignetteIntensity", .583486f);
            s.Float(L"MotionBlurAmount", 0);
            s.Float(L"MotionBlurMax", 0);
            s.Mode(L"DepthOfFieldMethod", 1);
            s.Float(L"DepthOfFieldFocalDistance", 1492.1376f);
            s.Float(L"DepthOfFieldFocalRegion", 0);
            s.Float(L"DepthOfFieldNearTransitionRegion", 10000);
            s.Float(L"DepthOfFieldFarTransitionRegion", 1500);
            s.Float(L"DepthOfFieldNearBlurSize", 0);
            s.Float(L"DepthOfFieldFarBlurSize", .2f);
        }
        else if (name == L"PostProcessVolume-Global" || name == L"PostProcessVolume-SkillTree")
        {
            s.Float(L"MotionBlurAmount", 1);
            s.Float(L"MotionBlurMax", 15);
        }
        else if (name == L"PostProcessVolume-Worldmap")
            s.Inherit({L"MotionBlurAmount", L"MotionBlurMax"});
        else return false;
        return true;
    }

    template<class Settings>
    static void Scope(Settings& s)
    {
        // CL-4019403's primary scope sets near blur to 20 with no transition.
        // Moving that layer's focus out to 500 m blurs everything closer.
        // Both scope layers should inherit the world DoF chain. Keep their
        // native reticle, vignette intensity and night vision blendables.
        s.Inherit({L"DepthOfFieldMethod", L"DepthOfFieldScale", L"DepthOfFieldFocalDistance",
            L"DepthOfFieldNearTransitionRegion", L"DepthOfFieldNearBlurSize", L"DepthOfFieldVignetteSize"});
    }
}

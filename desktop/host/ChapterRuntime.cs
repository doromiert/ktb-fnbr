// SPDX-License-Identifier: GPL-3.0-only
using Core.Launcher.Hosting.Builds;
using Core.Launcher.Hosting.Settings;

// Each chapter host is shipped beside its matching Core components. Keep
// the normal (possibly customised) Season 1 and Remix providers on disk.
internal static class ChapterRuntime
{
    internal static bool Supports(int cl) => cl >= 9562734 &&
        KnownBuilds.SupportOf(cl) == BuildSupport.Full && KnownBuilds.HasBattleRoyale(cl);

    internal static string? Select(LauncherSettings settings, int cl, string folder, bool externalBackend,
        string? managedNode = null)
    {
        if (!Supports(cl) || settings.Builds.FirstOrDefault(b => b.Changelist == cl) is not { } build)
            throw new InvalidOperationException($"No supported chapter build registered for CL-{cl}.");
        settings.SelectedBuild = build.Name;
        settings.Dlls.Source = DllSource.Local;
        settings.Dlls.LocalFolder = folder;
        if (settings.Backend.UseRemote) return null;
        settings.Backend.Port = 5596;
        settings.Backend.Source = externalBackend ? BackendSource.External : BackendSource.Folder;
        if (!externalBackend)
        {
            settings.Backend.Folder = Path.Combine(folder, "backend");
            settings.Backend.DataFolder = Path.GetFullPath(Path.Combine(folder, "..", "..", "chapter-data"));
            if (!string.IsNullOrWhiteSpace(managedNode)) settings.Backend.Node = managedNode;
        }
        return settings.Servers.Enabled ? cl.ToString(System.Globalization.CultureInfo.InvariantCulture) : null;
    }
}

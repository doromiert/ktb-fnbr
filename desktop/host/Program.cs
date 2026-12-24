// SPDX-License-Identifier: GPL-3.0-only
using Core.Launcher.Hosting;
using Core.Launcher.Hosting.Builds;
using Core.Launcher.Hosting.Dlls;
using Core.Launcher.Hosting.Settings;
using Core.Launcher.Hosting.Servers;

if (args is not [var id] || !int.TryParse(id, out var changelist) || changelist <= 0)
    return 2;
using var single = new Mutex(false, @"Local\Core-Launcher", out var first);
if (!first) return 3;
var paths = LauncherPaths.Default;
if (!File.Exists(paths.Settings)) return 4;
await using var host = new LauncherHost(paths);
var status = Path.Combine(paths.Root, "ktb-session.json");
var token = Guid.NewGuid().ToString("N");
var stop = Path.Combine(paths.Root, $"ktb-stop-{token}");

// Use the same status and stop protocol in Windows and in the Proton prefix.
// No process lookup by executable name, and no credentials on disk here.
var missedHeartbeat = false;
bool Publish(string phase)
{
    if (File.Exists(stop)) return false;
    try
    {
        File.WriteAllText(status + ".tmp", System.Text.Json.JsonSerializer.Serialize(new { id, token, phase }));
        File.Move(status + ".tmp", status, true);
        missedHeartbeat = false;
    }
    catch (Exception error) when (error is IOException or UnauthorizedAccessException)
    {
        // Windows may report access denied while another process has the
        // destination open. A missed UI refresh must never stop the game.
        if (!missedHeartbeat)
            host.Log.Write($"KTB: session status write delayed ({error.GetType().Name}), retrying.");
        missedHeartbeat = true;
    }
    return true;
}

try
{
    var settings = host.Settings;
    if (!settings.SetupComplete || settings.FindSelectedBuild()?.Changelist != changelist)
    {
        host.Log.Write("KTB: finish setup and select a matching build before launching.");
        return 5;
    }
    host.Log.Write($"KTB: preparing CL-{changelist}");
    // Only the Windows package carries this server. Keep Core's managed
    // client and redirect updates and respect explicitly chosen DLL sources.
    var server = Path.Combine(AppContext.BaseDirectory, "bots", "Core.dll");
    if (File.Exists(server) && !settings.Backend.UseRemote && settings.Servers.Enabled &&
        settings.Dlls.Source == DllSource.Release &&
        settings.Dlls.Repository.Equals("PongooDev/CoreV2", StringComparison.OrdinalIgnoreCase))
    {
        host.Dlls.Configure(settings.Dlls);
        host.Dlls.KtbServer = server;
        host.Log.Write($"KTB: advanced bots and fast fill selected ({host.Dlls.Resolve(DllRole.Server)})");
    }
    var config = Path.Combine(paths.BackendData, "ktb-config.json");
    if (LauncherHost.ManagesBackend(settings.Backend) && settings.Backend.DataFolder.Length == 0 && File.Exists(config))
        host.Backend.KtbConfig = config;
    host.Start();
    if (!settings.Backend.UseRemote && settings.Servers.Enabled &&
        settings.Servers.BattleRoyaleInstances > 0 && KnownBuilds.HasBattleRoyale(changelist))
    {
        // Core starts one slot at a time. priority.patch puts this build's BR
        // slots first. Wait for the backend registration, not just a UDP bind.
        host.Log.Write("KTB: waiting for Battle Royale matchmaking");
        var waiting = System.Diagnostics.Stopwatch.StartNew();
        var retried = false;
        while (true)
        {
            var slots = host.Servers.Slots.Where(slot =>
                host.ServerHosting(slot) is { BattleRoyale: true, Playlist: null } assignment &&
                assignment.Build == settings.SelectedBuild).ToList();
            if (slots.Any(slot => slot.State == ServerState.Ready)) break;
            if (!Publish("hosting")) return 0;
            // Bound the first cold start on the stock three-minute timeout.
            // Never interrupt a registering server or override a custom timeout.
            if (!retried && settings.Servers.ReadyTimeoutSeconds == 180 &&
                slots.FirstOrDefault(slot => slot.State == ServerState.Starting &&
                    slot.Since < DateTimeOffset.UtcNow.AddSeconds(-60)) is { } stuck)
            {
                retried = true;
                host.Log.Write("KTB: retrying stalled Battle Royale startup");
                host.Servers.Restart(stuck.Instance);
            }
            if (waiting.Elapsed > TimeSpan.FromSeconds(Math.Max(180, settings.Servers.ReadyTimeoutSeconds)))
                throw new TimeoutException("Battle Royale did not register. Check the server and backend logs.");
            await Task.Delay(500);
        }
        host.Log.Write("KTB: Battle Royale registered");
    }
    if (!Publish("starting")) return 0;
    var start = host.PlayAsync();
    while (!start.IsCompleted)
    {
        if (!Publish("starting")) break;
        await Task.WhenAny(start, Task.Delay(1000));
    }
    await start;
    var login = settings.PlayerName.Trim();
    var client = host.ClientFor(login);
    if (client == null) return 6;
    host.Log.Write("KTB: game started");
    while (!client.Game.Finished.IsCompleted)
    {
        if (!Publish("playing"))
        {
            host.StopClient(login);
            break;
        }
        await Task.WhenAny(client.Game.Finished, Task.Delay(1000));
    }
    await client.Game.Finished;
    // Keep guest matches alive after the local client leaves.
    while (host.Servers.Slots.Any(slot => host.ServerPlayers(slot)?.Current > 0))
    {
        Publish("guests");
        await Task.Delay(1000);
    }
    return 0;
}
catch (Exception error)
{
    host.Log.Write($"KTB: Play failed ({error.GetType().Name}): {error.Message}");
    return 1;
}
finally
{
    foreach (var file in new[] { status, stop })
    {
        try { File.Delete(file); }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            // The token is unique and an unrefreshed status expires in 8 seconds.
            host.Log.Write($"KTB: session cleanup skipped ({error.GetType().Name}).");
        }
    }
}

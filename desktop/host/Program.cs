// SPDX-License-Identifier: GPL-3.0-only
using Core.Launcher.Hosting;
using Core.Launcher.Hosting.Builds;
using Core.Launcher.Hosting.Dlls;
using Core.Launcher.Hosting.Settings;
using Core.Launcher.Hosting.Servers;

var remix = args is [_, "--remix"];
if ((!remix && args.Length != 1) || !int.TryParse(args[0], out var changelist) || changelist <= 0)
    return 2;
var id = args[0];
if (remix && id != "4019403") return 2;
var chapter = changelist >= 9562734;
if (chapter && !ChapterRuntime.Supports(changelist)) return 2;
var externalChapterBackend = chapter && Environment.GetEnvironmentVariable("KTB_CHAPTER_BACKEND") == "1";
using var single = new Mutex(false, @"Local\Core-Launcher", out var first);
if (!first) return 3;
var paths = LauncherPaths.Default;
if (!File.Exists(paths.Settings)) return 4;
await using var host = new LauncherHost(paths);
var chapterBackend = chapter && !host.Settings.Backend.UseRemote;
var status = Path.Combine(paths.Root, "ktb-session.json");
var token = Guid.NewGuid().ToString("N");
var stop = Path.Combine(paths.Root, $"ktb-stop-{token}");

// Use the same status and stop protocol in Windows and in the Proton prefix.
// No process lookup by executable name, and no credentials on disk here.
var missedHeartbeat = false;
bool Publish(string phase)
{
    // Stop only ends the local client. Keep reporting while the server
    // finishes a match, even though the stop request is still on disk.
    bool stopping = File.Exists(stop);
    if (stopping && phase != "guests") phase = "closing";
    try
    {
        File.WriteAllText(status + ".tmp", System.Text.Json.JsonSerializer.Serialize(new { id, token, phase, remix, chapterBackend }));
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
    return !stopping;
}

try
{
    var settings = host.Settings;
    var botBuild = chapter
        ? ChapterRuntime.Select(settings, changelist, AppContext.BaseDirectory, externalChapterBackend, host.Node.Executable)
        : null;
    Environment.SetEnvironmentVariable("KTB_ADVANCED_BOTS_CL", botBuild);
    // Stock and Remix share the same Season 3 executable and local bot server.
    // Derive the server rules from this launch, including when switching back to stock.
    Environment.SetEnvironmentVariable("KTB_REMIX", remix ? "1" : null);
    if (chapter)
    {
        host.Dlls.Configure(settings.Dlls);
        foreach (var role in CoreDlls.All) host.Dlls.Resolve(role);
        host.Log.Write($"KTB: chapter runtime for CL-{changelist}, advanced local player bots: {botBuild != null}");
    }
    // Remix is an alternate session of the registered Season 3 build. Leave
    // the user's usual selection and the configured Core providers on disk.
    if (remix && settings.Builds.FirstOrDefault(b => b.Changelist == changelist) is { } season3)
        settings.SelectedBuild = season3.Name;
    if (!settings.SetupComplete || settings.FindSelectedBuild()?.Changelist != changelist)
    {
        host.Log.Write("KTB: finish setup and select a matching build before launching.");
        return 5;
    }
    host.Log.Write($"KTB: preparing CL-{changelist}");
    // The usual BR-only configuration would start zero servers on these
    // Save the World builds. Supply one for this session without saving it.
    if (changelist is KnownBuilds.Cert or KnownBuilds.Fortnite12 &&
        settings.Servers.Enabled && !settings.Backend.UseRemote &&
        settings.Servers.Instances == 0 && settings.Servers.BattleRoyaleInstances > 0)
    {
        settings.Servers.Instances = 1;
        host.Log.Write("KTB: starting one local Save the World server for this pre-Battle Royale build.");
    }
    // Windows and Linux packages carry this server. Keep Core's managed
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
    var config = Path.Combine(chapter ? settings.Backend.DataFolder : paths.BackendData, "ktb-config.json");
    if (LauncherHost.ManagesBackend(settings.Backend) && (chapter || settings.Backend.DataFolder.Length == 0) && File.Exists(config))
        host.Backend.KtbConfig = config;
    if (changelist == 4019403 && !settings.Backend.UseRemote)
    {
        // Stock and Remix share the same party queue on Season 3 v3.6.
        var preload = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "backend-requeue.cjs"));
        if (File.Exists(preload)) host.Backend.MatchmakingPreload = preload;
    }
    // Both 3.6 clients can display a server-advertised POI Duel. The stock
    // client only needs the lobby label. Keep its normal server selection.
    if (remix || (changelist == 4019403 && File.Exists(Path.Combine(AppContext.BaseDirectory, "KtbRemix.dll"))))
    {
        host.Dlls.UseRemixClient = remix;
        host.Dlls.UseDuelLobbyClient = !remix;
        host.Dlls.Resolve(DllRole.Client); // Validate the bundled x64 client before starting servers.
        var roles = settings.FindSelectedBuild()!.ClientDlls;
        if (!roles.Contains(DllRole.Client)) roles.Add(DllRole.Client);
        host.Log.Write(remix ? "KTB: selected Season 3 Remix" : "KTB: selected Season 3 with POI Duel lobby support");
    }
    var waitForBattleRoyale = !settings.Backend.UseRemote && settings.Servers.Enabled &&
        settings.Servers.BattleRoyaleInstances > 0 && KnownBuilds.HasBattleRoyale(changelist);
    bool PrimaryBattleRoyale(ServerSlotView slot) =>
        host.ServerHosting(slot) is { BattleRoyale: true, Playlist: null } assignment &&
        assignment.Build == settings.SelectedBuild;
    bool BattleRoyaleReady(ServerSlotView slot) =>
        slot.State == ServerState.Ready && PrimaryBattleRoyale(slot);
    // On 3.6 simultaneous cold starts can stall all servers before any
    // of them opens a port. Bring up one BR server, then the client, then
    // spares. A failed slot stops blocking replacements immediately.
    host.Servers.RequireServerPort = waitForBattleRoyale && changelist == 4019403;
    using var clientStartHold = waitForBattleRoyale && changelist == 4019403 && ServerPlan.For(settings).Count > 1
        ? new CancellationTokenSource() : null;
    if (clientStartHold != null)
    {
        var hold = clientStartHold.Token;
        host.Servers.DeferStartsForClient = slot => !hold.IsCancellationRequested && PrimaryBattleRoyale(slot);
    }
    // Failed slots wait for other starts to finish before retrying alone.
    // Cover the whole local pool, including spares still booting after Play.
    if (waitForBattleRoyale && settings.Servers.ReadyTimeoutSeconds == 180)
        host.Servers.InitialReadyTimeout = TimeSpan.FromSeconds(60);
    host.Start();
    if (waitForBattleRoyale)
    {
        // Let the client start as soon as the first BR server registers.
        host.Log.Write("KTB: waiting for Battle Royale matchmaking");
        var waiting = System.Diagnostics.Stopwatch.StartNew();
        while (true)
        {
            if (host.Servers.Slots.Any(BattleRoyaleReady)) break;
            if (!Publish("hosting")) return 0;
            if (waiting.Elapsed > TimeSpan.FromSeconds(Math.Max(180, settings.Servers.ReadyTimeoutSeconds)))
                throw new TimeoutException("Battle Royale did not register. Check the server and backend logs.");
            await Task.Delay(500);
        }
        host.Log.Write("KTB: Battle Royale registered");
    }
    if (!Publish("starting")) return 0;
    // Some client builds do not log the menu, or open their logs exclusively.
    clientStartHold?.CancelAfter(TimeSpan.FromSeconds(45));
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
    var frontendMarker = remix ? "KTB Remix: entered Frontend" : "Cheats: FortPlayerControllerFrontEnd_";
    while (!client.Game.Finished.IsCompleted)
    {
        if (clientStartHold is { IsCancellationRequested: false } &&
            host.ClientLog(login).Snapshot().Any(line => line.Contains(frontendMarker, StringComparison.Ordinal)))
            clientStartHold.Cancel();
        if (!Publish("playing"))
        {
            // Give the client a chance to unregister from the match. Killing
            // it immediately leaves the local player listed until timeout.
            try
            {
                using var process = System.Diagnostics.Process.GetProcessById(client.Game.Id);
                if (process.CloseMainWindow())
                    await Task.WhenAny(client.Game.Finished, Task.Delay(3000));
            }
            catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
            {
                // The client may have exited or have no accessible window.
            }
            if (!client.Game.Finished.IsCompleted) host.StopClient(login);
            break;
        }
        await Task.WhenAny(client.Game.Finished, Task.Delay(1000));
    }
    await client.Game.Finished;
    clientStartHold?.Cancel();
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

// SPDX-License-Identifier: GPL-3.0-only
using Core.Launcher.Hosting;
using Core.Launcher.Hosting.Components;
using Core.Launcher.Hosting.Dlls;
using Core.Launcher.Hosting.Settings;

static class RemixClient
{
    public static void Verify()
    {
        // The script builds this test in a disposable directory. Use the x64
        // test assembly as a valid PE fixture. No game or DLL is started.
        var root = AppContext.BaseDirectory;
        var paths = new LauncherPaths(Path.Combine(root, "profile"));
        var stock = Directory.CreateDirectory(Path.Combine(root, "stock")).FullName;
        var image = typeof(DllStore).Assembly.Location;
        var companion = Path.Combine(root, "KtbRemix.dll");
        foreach (var role in CoreDlls.All)
            File.Copy(image, Path.Combine(stock, CoreDlls.FileName(role)));
        using var http = new HttpClient();
        var github = new GitHubClient(http);
        var settings = new DllSettings { Source = DllSource.Local, LocalFolder = stock };
        var ordinary = new DllStore(paths, github, _ => { });
        ordinary.Configure(settings);
        var session = new DllStore(paths, github, _ => { }) { UseRemixClient = true };
        session.Configure(settings);
        File.WriteAllText(companion, "invalid image");
        try
        {
            session.Resolve(DllRole.Client);
            throw new Exception("Invalid Remix component was accepted");
        }
        catch (DllException) { }
        File.Copy(image, companion, true);
        foreach (var role in CoreDlls.All)
        {
            var regularPath = ordinary.Resolve(role);
            if (Path.GetFileName(regularPath) != CoreDlls.FileName(role) ||
                session.Resolve(role) != (role == DllRole.Client ? companion : regularPath))
                throw new Exception($"Unexpected component for {role}");
        }
        var windowsServer = Path.Combine(root, "WindowsServer.dll");
        File.Copy(image, windowsServer);
        session.KtbServer = windowsServer;
        if (session.Resolve(DllRole.Server) == windowsServer)
            throw new Exception("Windows server must respect a custom Core folder");
        session.Configure(new DllSettings { Source = DllSource.Release });
        if (session.Resolve(DllRole.Server) != windowsServer)
            throw new Exception("Remix failed to select the Windows bot server");
        if (session.Resolve(DllRole.Client) != companion)
            throw new Exception("A release provider replaced the session client");
        Console.WriteLine("PASS Remix only changes this session's client and validates the bundled image");
    }
}

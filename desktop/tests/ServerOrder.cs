using Core.Launcher.Hosting.Logging;
using Core.Launcher.Hosting.Servers;
using Core.Launcher.Hosting.Settings;
using Core.Launcher.Hosting.Builds;
using System.Text.Json;
RemixClient.Verify();
using var catalog=JsonDocument.Parse(File.ReadAllText("catalog.json"));
var chapters = catalog.RootElement.EnumerateArray().Where(b => b.GetProperty("s").GetInt32() > 10)
    .Where(b => b.TryGetProperty("runtime", out var r) && r.GetString() == "core")
    .Select(b => int.Parse(b.GetProperty("id").GetString()!)).ToList();
if (chapters.Count != 26 || new[]{4019403,12170032,13715544,14312695,17388565}.Any(ChapterRuntime.Supports))
    throw new Exception("Unexpected chapter support or missing catalog entry");
foreach(var cl in new[]{3724489,3807424,4019403}.Concat(chapters)){
 var s=new LauncherSettings{SelectedBuild="Test",Builds=[new BuildSettings{Name="Test",Changelist=cl,ExtraServers=1}],Servers=new ServerSettings{Enabled=true,Instances=1,BattleRoyaleInstances=1}};
 if (chapters.Contains(cl)){
  s.SelectedBuild="Season 3";
  s.Builds.Add(new BuildSettings{Name="Season 3",Changelist=4019403});
  if(ChapterRuntime.Select(s,cl,"chapter",true)!=cl.ToString()||s.SelectedBuild!="Test"||
    s.Dlls.Source!=DllSource.Local||s.Dlls.LocalFolder!="chapter"||s.Backend.Port!=5596)
    throw new Exception("Wrong runtime, bot selection or backend");
  var winFolder=Path.GetFullPath("runtimes/core-chapters");
  if(ChapterRuntime.Select(s,cl,winFolder,false,"node.exe")!=cl.ToString()||
    s.Backend.Source!=BackendSource.Folder||s.Backend.Port!=5596||s.Backend.Node!="node.exe"||
    s.Backend.Folder!=Path.Combine(winFolder,"backend")||s.Backend.DataFolder!=Path.GetFullPath("chapter-data"))
    throw new Exception("Wrong local chapter backend on Windows");
  s.Backend.UseRemote=true;
  s.Backend.Port=5595;
  if(ChapterRuntime.Select(s,cl,"chapter",true)!=null||s.Backend.Port!=5595)throw new Exception("Remote settings changed");
  s.Backend.UseRemote=false;
 }
 var plan=ServerPlan.For(s);
 var sw=new ServerSwitcher(TimeProvider.System);
 var starts=new Starter();
 using var log=new LogChannel("test");
 using var pool=new ServerPool(starts,log,TimeProvider.System);
 pool.Configure(sw.Assign(plan,[]),TimeSpan.FromSeconds(180));
 pool.SetEnabled(true);
 pool.Tick();
 var extraPlaylists=KnownBuilds.HostedPlaylistServers(s.Servers,s.FindSelectedBuild());
 if(sw.Assignment(starts.First) is not { BattleRoyale: true, Playlist: null, Build: "Test" } ||
    plan.Count!=3+extraPlaylists.Count || plan[1].BattleRoyale || !plan[^1].BattleRoyale ||
    !plan.Skip(2).Take(extraPlaylists.Count).Select(slot=>slot.Playlist).SequenceEqual(extraPlaylists))
    throw new Exception($"CL-{cl} changed startup order or dropped server slots");
 pool.Tick();
 if(pool.Slots[0].State!=ServerState.Registering||starts.Count!=1)throw new Exception("Registration gate failed");
 starts.Registered=true;pool.Tick();
 if(pool.Slots[0].State!=ServerState.Ready||starts.Count!=2)throw new Exception("Registration failed");
 Console.WriteLine($"PASS CL-{cl}: Battle Royale first, waited for matchmaking, kept STW and extra slot");
}
class Starter:IServerStarter{
 public int First,Count;public bool Registered;
 public string? Blocker()=>null;
 public IServerInstance Start(int i){if(Count++==0)First=i;return new Server();}
 public SessionCheck Session(int i,DateTimeOffset since,IReadOnlyList<int> ports)=>Registered?SessionCheck.Listed:SessionCheck.Pending;
}
class Server:IServerInstance{
 public int Id=>123;
 public Task<uint> Exited {get;}=new TaskCompletionSource<uint>().Task;
 public Task Ready=>Task.CompletedTask;
 public Task Finished=>Exited;
 public void Terminate(){}
 public void Dispose(){}
 public IReadOnlyList<int> UdpPorts()=>[7777];
}

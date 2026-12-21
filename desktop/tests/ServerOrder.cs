using Core.Launcher.Hosting.Logging;
using Core.Launcher.Hosting.Servers;
using Core.Launcher.Hosting.Settings;
foreach(var cl in new[]{3724489,3807424,4019403}){
 var s=new LauncherSettings{SelectedBuild="Test",Builds=[new BuildSettings{Name="Test",Changelist=cl,ExtraServers=1}],Servers=new ServerSettings{Enabled=true,Instances=1,BattleRoyaleInstances=1}};
 var plan=ServerPlan.For(s);
 var sw=new ServerSwitcher(TimeProvider.System);
 var starts=new Starter();
 using var log=new LogChannel("test");
 using var pool=new ServerPool(starts,log,TimeProvider.System);
 pool.Configure(sw.Assign(plan,[]),TimeSpan.FromSeconds(180));
 pool.SetEnabled(true);
 pool.Tick();
 if(sw.Assignment(starts.First)?.BattleRoyale!=true||plan.Count!=3||plan[1].BattleRoyale)throw new Exception("BR was not first");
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

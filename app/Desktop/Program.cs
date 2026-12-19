using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AgentCollab;
internal record Request(string session="", string settings="", bool quit=false);
internal static class Program {
    public static readonly string Root=Path.GetFullPath(Path.Combine(AppContext.BaseDirectory,"..",".."));
    public static readonly string Identity="Tenmor.AgentCollab.Desktop";
    public static readonly string Pipe=Identity+"-"+Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(Root.ToLowerInvariant()+"|"+Environment.UserName)))[..20];
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)]
    static extern int SetCurrentProcessExplicitAppUserModelID(string name);
    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("kernel32.dll")]
    static extern bool GetNamedPipeServerProcessId(IntPtr handle,out int pid);
    internal static void Log(string error) {
        try {File.AppendAllText(Path.Combine(Root,"logs","window.log"),DateTimeOffset.Now.ToString("u")+" "+error+Environment.NewLine);}
        catch {}
    }
    [STAThread]
    static int Main(string[] args) {
        if(!OperatingSystem.IsWindows())return 1;
        ApplicationConfiguration.Initialize();
        SetCurrentProcessExplicitAppUserModelID(Identity);
        foreach(var name in new[]{"runtime","logs","cache","temp"})Directory.CreateDirectory(Path.Combine(Root,name));
        Directory.SetCurrentDirectory(Root);
        static string Option(string[] args,string name) {
            var option=args.FirstOrDefault(a=>a.StartsWith("--"+name+"="))?.Split('=',2)[1]??"";
            return Regex.IsMatch(option,@"\A[a-zA-Z0-9_-]{1,64}\z")?option:"";
        }
        var message=new Request(Option(args,"session"),Option(args,"settings"),args.Contains("--quit"));
        using var mutex=new Mutex(true,@"Local\"+Pipe,out bool first);
        try {
            if(!first) {
                using var client=new NamedPipeClientStream(".",Pipe,PipeDirection.Out,PipeOptions.CurrentUserOnly);
                client.Connect(6000);
                if(GetNamedPipeServerProcessId(client.SafePipeHandle.DangerousGetHandle(),out var pid))AllowSetForegroundWindow(pid);
                using var output=new StreamWriter(client,new UTF8Encoding(false)){AutoFlush=true};
                output.WriteLine(JsonSerializer.Serialize(message));
                return 0;
            }
            if(!message.quit) {
                Application.ThreadException+=(_,e)=>Log(e.Exception.Message);
                using var window=new Shell(message);
                Application.Run(window);
            }
            return 0;
        }catch(Exception e) {
            Log(e.Message);
            if(!message.quit)MessageBox.Show("无法打开榫合 | Tenmor。\n"+e.Message,"榫合 | Tenmor",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 2;
        }finally{if(first)mutex.ReleaseMutex();}
    }
}

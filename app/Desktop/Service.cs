using System.Diagnostics;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AgentCollab;
internal record Connection(int pid,string url,string token,string version);
internal static class Service {
    static string runtime=Path.Combine(Program.Root,"runtime","service.json");
    static string packageFile=Path.Combine(Program.Root,"package.json");
    static readonly HttpClient http = new(new HttpClientHandler{UseProxy=false,AllowAutoRedirect=false}){Timeout=TimeSpan.FromMilliseconds(1200)};
    static string? ExpectedVersion() {
        try {
            if(!File.Exists(packageFile)) return null;
            using var doc=JsonDocument.Parse(File.ReadAllText(packageFile));
            if(doc.RootElement.TryGetProperty("version",out var prop)&&prop.ValueKind==JsonValueKind.String) {
                var v=prop.GetString()?.Trim();
                if(!string.IsNullOrEmpty(v)) return v;
            }
        } catch {}
        return null;
    }
    public static async Task<Connection?> Ping() {
        try {
            var info=JsonSerializer.Deserialize<Connection>(await File.ReadAllTextAsync(runtime));
            var expected=ExpectedVersion();
            var versionOk=expected!=null?info?.version==expected:!string.IsNullOrWhiteSpace(info?.version)&&Regex.IsMatch(info.version,@"\A\d+\.\d+\.\d+(?:[-+][\w.-]+)?\z");
            if(info==null||!versionOk||!Regex.IsMatch(info.url,@"\Ahttp://127\.0\.0\.1:\d{1,5}\z")||!Regex.IsMatch(info.token,@"\A[a-f0-9]{64}\z"))return null;
            using var health=JsonDocument.Parse(await http.GetStringAsync(info.url+"/api/health"));
            var healthVersion=health.RootElement.TryGetProperty("version",out var vp)&&vp.ValueKind==JsonValueKind.String?vp.GetString():null;
            if(health.RootElement.GetProperty("app").GetString()!="AgentCollab"||health.RootElement.GetProperty("pid").GetInt32()!=info.pid||healthVersion!=info.version)return null;
            using var req=new HttpRequestMessage(HttpMethod.Post,info.url+"/api/ping");
            req.Headers.Authorization=new("Bearer",info.token);
            using var pong=await http.SendAsync(req);
            return pong.IsSuccessStatusCode?info:null;
        } catch {return null;}
    }
    public static async Task<Connection> Ensure() {
        var info=await Ping();
        if(info!=null)return info;
        var nodeFile=Path.Combine(Program.Root,"app","node.txt");
        var node=File.Exists(nodeFile)?File.ReadAllText(nodeFile).Trim():"";
        if(!File.Exists(node)) {
            var pathVar=Environment.GetEnvironmentVariable("PATH")??"";
            foreach(var dir in pathVar.Split(Path.PathSeparator,StringSplitOptions.RemoveEmptyEntries|StringSplitOptions.TrimEntries)) {
                var candidate=Path.Combine(dir,"node.exe");
                if(File.Exists(candidate)){node=candidate;break;}
            }
        }
        if(!File.Exists(node)) throw new InvalidOperationException("找不到本机 Node.js，请安装 Node.js 22+ 或在 app/node.txt 中指定 node.exe 路径。");
        var start=new ProcessStartInfo(node){CreateNoWindow=true,UseShellExecute=false,WorkingDirectory=Program.Root};
        start.ArgumentList.Add(Path.Combine(Program.Root,"studio","server","daemon.mjs"));
        start.Environment["TEMP"]=start.Environment["TMP"]=Path.Combine(Program.Root,"temp");
        using var daemon=Process.Start(start);
        for(int i=0;i<65;i++){
            await Task.Delay(200);
            info=await Ping();
            if(info!=null)return info;
        }
        throw new TimeoutException("本机服务未就绪。请检查 47821 端口和 logs 目录中的启动日志。");
    }
}

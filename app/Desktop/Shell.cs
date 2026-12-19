using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
namespace AgentCollab;
internal sealed class Shell: Form {
    record WindowInfo(int X,int Y,int Width,int Height,bool Maximized);
    readonly string boundsFile=Path.Combine(Program.Root,"runtime","window.json");
    readonly NotifyIcon tray;
    readonly WebView2 web=new(){Dock=DockStyle.Fill,DefaultBackgroundColor=Color.White,Visible=false};
    readonly Label status=new(){Text="正在启动榫合 | Tenmor…",TextAlign=ContentAlignment.MiddleCenter,Dock=DockStyle.Fill,Font=new Font("Microsoft YaHei UI",11)};
    readonly CancellationTokenSource lifetime=new();
    readonly ContextMenuStrip menu=new();
    Request target;
    Request? pending;
    string origin="";
    bool ready,quitting,loading,maximized;
    [DllImport("user32.dll")]static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("dwmapi.dll")]static extern int DwmSetWindowAttribute(IntPtr hwnd,int key,ref int value,int size);
    public Shell(Request initial){
        target=initial;
        Text="榫合 | Tenmor · Agent 协作室";Icon=Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        StartPosition=FormStartPosition.Manual;
        BackColor=Color.White;MinimumSize=new Size(700,490);
        var work=Screen.PrimaryScreen?.WorkingArea??new Rectangle(0,0,1320,820);
        var w=Math.Min(1440,(int)(work.Width*.91));var h=Math.Min(960,(int)(work.Height*.9));
        Bounds=new Rectangle(work.X+(work.Width-w)/2,work.Y+(work.Height-h)/2,w,h);
        try {
            var prev=JsonSerializer.Deserialize<WindowInfo>(File.ReadAllText(boundsFile));
            if(prev!=null && prev.Width>=500&&prev.Height>=400) {
                var b=new Rectangle(prev.X,prev.Y,prev.Width,prev.Height);
                var screen=Screen.FromRectangle(b).WorkingArea;
                if(Rectangle.Intersect(b,screen).Width>200 && b.Top>=screen.Top-10&&b.Top<screen.Bottom-80) {
                    b.Width=Math.Min(b.Width,screen.Width);b.Height=Math.Min(b.Height,screen.Height);
                    Bounds=b;
                    if(prev.Maximized){WindowState=FormWindowState.Maximized;maximized=true;}
                }
            }
        }catch{}
        Controls.Add(status);Controls.Add(web);
        menu.Items.Add("打开榫合 | Tenmor",null,(_,_)=>Receive(new Request()));
        menu.Items.Add("Agent 与模型",null,(_,_)=>Receive(new Request(settings:"connections")));
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出窗口（任务继续）",null,(_,_)=>Receive(new Request(quit:true)));
        tray=new NotifyIcon{Text="榫合 | Tenmor · Agent 协作室",Icon=Icon,Visible=true,ContextMenuStrip=menu};
        tray.MouseClick+=(_,e)=>{if(e.Button==MouseButtons.Left)Receive(new Request());};
        Shown+=async(_,_)=>{_ = Inbox();await StartPage();};
        Resize+=(_,_)=>{if(WindowState!=FormWindowState.Minimized)maximized=WindowState==FormWindowState.Maximized;};
        status.Click+=async (_,_)=>await StartPage();
    }
    async Task Inbox(){
        while(!lifetime.IsCancellationRequested){
            try{
                using var server=new NamedPipeServerStream(Program.Pipe,PipeDirection.In,1,PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous|PipeOptions.CurrentUserOnly,4096,4096);
                await server.WaitForConnectionAsync(lifetime.Token);
                using var reader=new StreamReader(server);
                var packet=await reader.ReadLineAsync(lifetime.Token).AsTask().WaitAsync(TimeSpan.FromSeconds(3));
                if(packet!=null&&packet.Length<1500){
                    var req=JsonSerializer.Deserialize<Request>(packet);
                    if(req!=null)Receive(req);
                }
            }catch(OperationCanceledException){break;}catch(Exception ex){Program.Log(ex.Message);}
        }
    }
    void Receive(Request req) {
        if(req.quit){quitting=true;Close();return;}
        if(!Visible)Show();
        if(WindowState==FormWindowState.Minimized)WindowState=maximized?FormWindowState.Maximized:FormWindowState.Normal;
        Activate();BringToFront();SetForegroundWindow(Handle);
        if(ready) {
            web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(req));
            web.Focus();
        } else {pending=req;if(!loading)_=StartPage();}
    }
    async Task StartPage(){
        if(loading||quitting)return;
        loading=true;
        try{
            var info=await Service.Ensure();
            if(quitting||IsDisposed)return;
            if(web.CoreWebView2==null) {
                var profile=Path.Combine(Program.Root,"cache","WebView2");
                var env=await CoreWebView2Environment.CreateAsync(null,profile);
                await web.EnsureCoreWebView2Async(env);
                Configure();
            }
            origin=info.url;
            ready=false;
            var core=web.CoreWebView2??throw new InvalidOperationException("请检查 Microsoft Edge WebView2 运行时。");
            core.Navigate(info.url+"/#token="+info.token+"&session="+Uri.EscapeDataString(target.session)+"&settings="+Uri.EscapeDataString(target.settings));
        }catch(Exception ex){
            Program.Log(ex.Message);
            if(!IsDisposed) {web.Visible=false;status.Visible=true;status.Text=ex.Message+"\n\n单击此处重试";}
        }finally{loading=false;}
    }
    bool SameOrigin(string source)=>Uri.TryCreate(source,UriKind.Absolute,out var uri)&&uri.GetLeftPart(UriPartial.Authority)==origin;
    void Configure(){
        var view=web.CoreWebView2;
        view.Settings.AreDevToolsEnabled=false;
        view.Settings.IsStatusBarEnabled=false;
        view.Settings.AreDefaultContextMenusEnabled=false;
        view.Settings.IsPasswordAutosaveEnabled=false;
        view.Settings.IsGeneralAutofillEnabled=false;
        view.Settings.IsZoomControlEnabled=true;
        view.Settings.AreHostObjectsAllowed=false;
        view.NavigationStarting+=(_,a)=>{if(!SameOrigin(a.Uri))a.Cancel=true;};
        view.NavigationCompleted+=(_,a)=>{
            if(!a.IsSuccess){web.Visible=false;status.Text="页面载入失败，单击重试";status.Visible=true;return;}
            web.Visible=true;web.BringToFront();status.Visible=false;
        };
        view.NewWindowRequested+=(_,a)=>{
            a.Handled=true;
            if(a.IsUserInitiated && Uri.TryCreate(a.Uri,UriKind.Absolute,out var uri) && uri.Scheme is "https" or "http")
                Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});
        };
        view.PermissionRequested+=(_,a)=>a.State=CoreWebView2PermissionState.Deny;
        view.WebMessageReceived+=async(_,e)=>{
            if(!SameOrigin(e.Source))return;
            try {
                using var json=JsonDocument.Parse(e.WebMessageAsJson);
                var msg=json.RootElement;
                switch(msg.GetProperty("action").GetString()) {
                    case "ready":
                        ready=true;target=new Request();
                        if(pending!=null){var p=pending;pending=null;Receive(p);}break;
                    case "theme":
                        int dark=msg.GetProperty("dark").GetBoolean()?1:0;
                        DwmSetWindowAttribute(Handle,20,ref dark,4);
                        break;
                    case "reconnect":await StartPage();break;
                }
            }catch(Exception ex){Program.Log(ex.Message);}
        };
        view.ProcessFailed+=(_,_)=>{if(!quitting){web.Visible=false;status.Visible=true;status.Text="页面进程已断开，单击重新载入";}};
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        SaveWindow();
        if(!quitting && e.CloseReason is CloseReason.UserClosing or CloseReason.TaskManagerClosing or CloseReason.None){
            e.Cancel=true;Hide();return;
        }
        quitting=true;lifetime.Cancel();tray.Visible=false;
        base.OnFormClosing(e);
    }
    void SaveWindow() {
        var b=WindowState==FormWindowState.Normal?Bounds:RestoreBounds;
        try { File.WriteAllText(boundsFile,JsonSerializer.Serialize(new WindowInfo(b.X,b.Y,b.Width,b.Height,maximized))); }
        catch(Exception ex){Program.Log(ex.Message);}
    }
    protected override void Dispose(bool disposing) {
        if(disposing){tray?.Dispose();menu?.Dispose();lifetime?.Dispose();}
        base.Dispose(disposing);
    }
}

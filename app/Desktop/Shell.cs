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
    [DllImport("shell32.dll")]static extern int SHGetPropertyStoreForWindow(IntPtr hwnd,ref Guid riid,out IPropertyStore ppv);
    [DllImport("ole32.dll")]static extern int PropVariantClear(ref PropVariant pvar);
    [StructLayout(LayoutKind.Sequential,Pack=4)]
    struct PropertyKey { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Sequential)]
    struct PropVariant { public ushort vt,r1,r2,r3; public IntPtr p1,p2; }
    [ComImport,Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        int GetCount(out uint count);
        int GetAt(uint index,out PropertyKey key);
        int GetValue(ref PropertyKey key,out PropVariant pv);
        int SetValue(ref PropertyKey key,ref PropVariant pv);
        int Commit();
    }
    [ComImport,Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class NativeFileOpenDialog {}
    [ComImport,Guid("d57c7288-d4ad-4768-be02-9d969532d960"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileOpenDialog {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint c,IntPtr rg); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint pi);
        void Advise(IntPtr p,out uint c); void Unadvise(uint c);
        void SetOptions(uint fos); void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi); void SetFolder(IShellItem psi); void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi); void AddPlace(IShellItem psi,int alignment);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        void Close(int hr); void SetClientGuid(ref Guid guid); void ClearClientData(); void SetFilter(IntPtr pFilter);
        void GetResults(out IShellItemArray ppenum); void GetSelectedItems(out IShellItemArray ppsai);
    }
    [ComImport,Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem {
        void BindToHandler(IntPtr pbc,ref Guid bhid,ref Guid riid,out IntPtr ppv);
        void GetParent(out IShellItem ppsi);
        void GetDisplayName(uint sigdnName,[MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes(uint sfgaoMask,out uint psfgaoAttribs);
        void Compare(IShellItem psi,uint hint,out int piOrder);
    }
    [ComImport,Guid("b63ea76d-1f85-456f-a19c-48159efa858b"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItemArray {
        void BindToHandler(IntPtr pbc,ref Guid rbhid,ref Guid riid,out IntPtr ppvOut);
        void GetPropertyStore(int Flags,ref Guid riid,out IntPtr ppv);
        void GetPropertyDescriptionList(IntPtr keyType,ref Guid riid,out IntPtr ppv);
        void GetAttributes(int dwAttribFlags,uint sfgaoMask,out uint psfgaoAttribs);
        void GetCount(out uint pdwNumItems);
        void GetItemAt(uint dwIndex,out IShellItem ppsi);
        void EnumItems(out IntPtr ppenumShellItems);
    }
    static string[] PickFoldersNative(IntPtr owner,string title,bool multi) {
        var dlg=(IFileOpenDialog)new NativeFileOpenDialog();
        uint opts=0x20u|0x40u|0x800u|(multi?0x200u:0u);
        dlg.SetOptions(opts);
        if(!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
        if(dlg.Show(owner)!=0) return Array.Empty<string>();
        var list=new List<string>();
        dlg.GetResults(out var arr);
        arr.GetCount(out var count);
        for(uint i=0;i<count;i++) {
            arr.GetItemAt(i,out var item);
            item.GetDisplayName(0x80058000u,out var p);
            if(!string.IsNullOrEmpty(p)) list.Add(p);
        }
        return list.ToArray();
    }
    static void SetWindowProp(IPropertyStore store,uint pid,string value) {
        var key=new PropertyKey{fmtid=new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),pid=pid};
        var pv=new PropVariant{vt=31,p1=Marshal.StringToCoTaskMemUni(value)};
        try { store.SetValue(ref key,ref pv); } finally { PropVariantClear(ref pv); }
    }
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e);
        try {
            var iid=new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
            if(SHGetPropertyStoreForWindow(Handle,ref iid,out var store)==0 && store!=null) {
                var exe=Environment.ProcessPath??Path.Combine(Program.Root,"AgentCollab.exe");
                SetWindowProp(store,5,Program.Identity);
                SetWindowProp(store,2,$"\"{exe}\"");
                SetWindowProp(store,4,"榫合 | Tenmor");
                SetWindowProp(store,3,$"{exe},0");
                store.Commit();
            }
        } catch (Exception ex) { Program.Log("AUMID: "+ex.Message); }
    }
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
                    case "pick-folders":{
                        var id=msg.TryGetProperty("id",out var idProp)?idProp.GetString()??"":"";
                        var multi=msg.TryGetProperty("multi",out var mProp)&&mProp.GetBoolean();
                        var title=msg.TryGetProperty("title",out var tProp)?tProp.GetString()??"选择项目文件夹":"选择项目文件夹";
                        var paths=PickFoldersNative(Handle,title,multi);
                        view.PostWebMessageAsJson(JsonSerializer.Serialize(new{action="pick-result",id,paths}));
                        break;
                    }
                    case "pick-files":{
                        var id=msg.TryGetProperty("id",out var idProp)?idProp.GetString()??"":"";
                        var multi=!msg.TryGetProperty("multi",out var mProp)||mProp.GetBoolean();
                        var title=msg.TryGetProperty("title",out var tProp)?tProp.GetString()??"选择本地文件":"选择本地文件";
                        using var dlg=new OpenFileDialog{Title=title,Multiselect=multi,CheckFileExists=true,DereferenceLinks=true};
                        var paths=dlg.ShowDialog(this)==DialogResult.OK?dlg.FileNames:Array.Empty<string>();
                        view.PostWebMessageAsJson(JsonSerializer.Serialize(new{action="pick-result",id,paths}));
                        break;
                    }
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

using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Diagnostics;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Collections.Generic;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly:System.Reflection.AssemblyTitle("JEF 电机测试")]
[assembly:System.Reflection.AssemblyDescription("ESP32 电机测试独立便携版")]
[assembly:System.Reflection.AssemblyVersion("1.5.0.0")]
static class MotorProgram {
    internal const string Title="JEF 电机测试";
    internal static readonly string Root=AppDomain.CurrentDomain.BaseDirectory;
    internal static string Home;
    internal static string Arg(string[] args,string key){int index=Array.IndexOf(args,key);return index>=0&&index+1<args.Length?args[index+1]:null;}
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string name,string title);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int command);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [STAThread] static int Main(string[] args){
        Home=Environment.GetEnvironmentVariable("MOTOR_TEST_HOME");
        if(String.IsNullOrWhiteSpace(Home))Home=Directory.Exists(@"D:\") ? @"D:\JEF Assistant\MotorTest" : Path.Combine(Path.GetDirectoryName(Arg(args,"--launcher")??System.Reflection.Assembly.GetExecutingAssembly().Location),"JEFMotorTestData");
        Directory.CreateDirectory(Home);
        if(args.Contains("--self-test"))return SelfTest(args).GetAwaiter().GetResult();
        using(var mutex=new Mutex(false,"Local\\JEF.MotorTest.Desktop.v1")){
            bool owned=false;try{owned=mutex.WaitOne(0);}catch(AbandonedMutexException){owned=true;}
            if(!owned){IntPtr handle=FindWindow(null,Title);if(handle!=IntPtr.Zero){ShowWindow(handle,9);SetForegroundWindow(handle);}return 0;}
            try{SetProcessDPIAware();Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);Application.Run(new MotorWindow());return 0;}
            catch(Exception error){MessageBox.Show(error.Message,Title);return 1;}finally{mutex.ReleaseMutex();}
        }
    }
    static async Task<int> SelfTest(string[] args){
        var report=new Dictionary<string,object>();int result=0;
        using(var server=new MotorServer()){
            try{
                string browser;try{browser=CoreWebView2Environment.GetAvailableBrowserVersionString();}catch{browser="系统未安装，支持默认浏览器备用方式";}
                report["webview2"]=browser;await server.Start();report["bundledNode"]=server.NodePath.StartsWith(Root,StringComparison.OrdinalIgnoreCase);
                // 等待超过父进程检查周期，验证服务不会在界面加载时自行退出。
                await Task.Delay(2500);
                using(var client=new WebClient()){
                    client.Encoding=System.Text.Encoding.UTF8;
                    string html=await client.DownloadStringTaskAsync(server.Url+"/");
                    if(!html.Contains("esp32Root")||html.Contains("hardwareTab")||html.Contains("accountTab")||html.Contains("mailboxTab")||html.Contains("vaultTab"))throw new Exception("独立页面隔离检查失败");
                    report["motorOnly"]=true;
                    foreach(string asset in new[]{"/esp32.js","/esp32.css","/base.css"})if((await client.DownloadStringTaskAsync(server.Url+asset)).Length<100)throw new Exception("界面文件缺失");
                    report["assets"]=true;
                    string release=await client.DownloadStringTaskAsync(server.Url+"/release-info.json");
                    var metadata=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(release);
                    if((string)metadata["version"]!=typeof(MotorProgram).Assembly.GetName().Version.ToString(3)||(string)metadata["motorPanelVersion"]!="1.30.3")throw new Exception("独立版发布信息不一致");
                    report["standaloneVersion"]=metadata["version"];report["motorPanelVersion"]=metadata["motorPanelVersion"];
                    client.Headers["Origin"]=server.Url;client.Headers["Content-Type"]="application/json";
                    string saved=await client.UploadStringTaskAsync(server.Url+"/api/esp32/connection","POST","{\"operation\":\"read\"}");
                    if(!saved.Contains("\"connection\":null"))throw new Exception("独立自检数据目录应无设备凭据");
                    report["cleanCredentials"]=true;
                    try{await client.DownloadStringTaskAsync(server.Url+"/api/coolstart");throw new Exception("不应提供其他模块接口");}catch(WebException error){var response=error.Response as HttpWebResponse;if(response==null||response.StatusCode!=HttpStatusCode.NotFound)throw;}
                    report["otherModulesUnavailable"]=true;
                }
                await server.Stop();report["shutdown"]=server.Exited;report["ok"]=true;
            }catch(Exception error){report["ok"]=false;report["error"]=error.ToString();result=1;}
            await server.Stop();
        }
        File.WriteAllText(Arg(args,"--report")??Path.Combine(Home,"self-test.json"),new JavaScriptSerializer().Serialize(report));return result;
    }
}
sealed class MotorServer:IDisposable {
    Process process;
    readonly string token=Guid.NewGuid().ToString("N")+Guid.NewGuid().ToString("N");
    public string Url{get;private set;}
    public string NodePath{get{return Path.Combine(MotorProgram.Root,"runtime","node.exe");}}
    public bool Exited{get{return process==null||process.HasExited;}}
    public async Task Start(){
        var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();int port=((IPEndPoint)listener.LocalEndpoint).Port;listener.Stop();Url="http://127.0.0.1:"+port;
        string data=Path.Combine(MotorProgram.Home,"data");Directory.CreateDirectory(data);
        var start=new ProcessStartInfo(NodePath,"server.mjs"){WorkingDirectory=MotorProgram.Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
        start.EnvironmentVariables["MOTOR_TEST_PORT"]=port.ToString();start.EnvironmentVariables["MOTOR_TEST_HOME"]=MotorProgram.Home;
        start.EnvironmentVariables["MOTOR_TEST_DATA_DIR"]=data;start.EnvironmentVariables["MOTOR_TEST_PARENT_PID"]=Process.GetCurrentProcess().Id.ToString();start.EnvironmentVariables["MOTOR_TEST_DESKTOP_TOKEN"]=token;
        process=new Process{StartInfo=start};process.ErrorDataReceived+=(sender,e)=>{if(e.Data!=null)try{File.AppendAllText(Path.Combine(data,"error.log"),e.Data+Environment.NewLine);}catch{}};
        process.Start();process.BeginErrorReadLine();process.BeginOutputReadLine();
        DateTime until=DateTime.UtcNow.AddSeconds(20);
        while(DateTime.UtcNow<until){if(process.HasExited)throw new Exception("电机服务未能启动，请重新打开程序。");try{using(var client=new WebClient()){string state=await client.DownloadStringTaskAsync(Url+"/api/health");if(state.Contains("jef-motor-test"))return;}}catch{}await Task.Delay(150);}
        throw new Exception("电机服务启动超时，请重新打开程序。");
    }
    public async Task<bool> Stop(){
        if(Exited)return true;
        try{using(var client=new WebClient()){
            client.Headers["X-Motor-Token"]=token;
            var shutdown=client.UploadStringTaskAsync(Url+"/api/desktop/shutdown","POST","");
            if(await Task.WhenAny(shutdown,Task.Delay(2500))==shutdown)await shutdown;
        }}catch(WebException error){
            using(var response=error.Response as HttpWebResponse){if(response!=null&&response.StatusCode==HttpStatusCode.Conflict)return false;}
        }catch{}
        if(!await Task.Run(()=>process.WaitForExit(6000)))try{process.Kill();}catch{}
        return true;
    }
    public void Dispose(){if(process==null)return;if(!process.HasExited)try{process.Kill();}catch{}process.Dispose();}
}
sealed class MotorWindow:Form {
    readonly MotorServer server=new MotorServer();
    readonly Label splash;
    WebView2 view;
    readonly WifiProfiles wifiProfiles=new WifiProfiles();
    readonly JavaScriptSerializer serializer=new JavaScriptSerializer();
    bool closing=false,canClose=false;
    bool fallback=false,pageLoaded=false;
    System.Windows.Forms.Timer loadTimer;
    public MotorWindow(){
        Text=MotorProgram.Title;Icon=new Icon(Path.Combine(MotorProgram.Root,"motor.ico"));BackColor=Color.FromArgb(12,16,23);
        var screen=Screen.FromPoint(Cursor.Position).WorkingArea;Size=new Size(Math.Min(1380,screen.Width-24),Math.Min(900,screen.Height-24));MinimumSize=new Size(680,480);StartPosition=FormStartPosition.CenterScreen;
        splash=new Label{Dock=DockStyle.Fill,Text="JEF 电机测试\n\n正在准备本机服务…",ForeColor=Color.FromArgb(141,239,193),Font=new Font("Segoe UI",17),TextAlign=ContentAlignment.MiddleCenter};Controls.Add(splash);
        Shown+=OnShown;FormClosing+=OnClosing;
    }
    async void OnShown(object sender,EventArgs e){
        try{
            await server.Start();if(closing)return;
            // 覆盖浏览器初始化与页面加载两个阶段的超时。
            loadTimer=new System.Windows.Forms.Timer{Interval=12000};loadTimer.Tick+=(s,args)=>{loadTimer.Stop();if(!pageLoaded&&!closing)Fallback("内嵌页面未能加载",false);};loadTimer.Start();
            try{
                var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(MotorProgram.Home,"browser"),new CoreWebView2EnvironmentOptions("--no-proxy-server"));if(closing||fallback)return;
                view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=BackColor};Controls.Add(view);view.BringToFront();await view.EnsureCoreWebView2Async(environment);if(closing||fallback)return;
                view.CoreWebView2.NewWindowRequested+=(s,args)=>{args.Handled=true;if(args.Uri==server.Url+"/manual.html")try{Process.Start(new ProcessStartInfo(args.Uri){UseShellExecute=true});}catch{}};
                view.CoreWebView2.WebMessageReceived+=OnWebMessage;
                ulong mainNavigation=0;
                view.CoreWebView2.NavigationStarting+=(s,args)=>{if(args.Uri==server.Url||args.Uri==server.Url+"/")mainNavigation=args.NavigationId;if(args.Uri!=server.Url&&args.Uri!="about:blank"&&!args.Uri.StartsWith(server.Url+"/",StringComparison.OrdinalIgnoreCase))args.Cancel=true;};
                view.CoreWebView2.NavigationCompleted+=(s,args)=>{if(args.NavigationId!=mainNavigation)return;if(args.IsSuccess){pageLoaded=true;if(loadTimer!=null)loadTimer.Stop();splash.Hide();}else Fallback("内嵌页面暂时无法打开",false);};
                // 页面未能加载时提供浏览器入口，不留下无法操作的空白窗口。
                view.CoreWebView2.Settings.AreDevToolsEnabled=false;view.Source=new Uri(server.Url);
            }catch(WebView2RuntimeNotFoundException){Fallback("系统未安装 WebView2",true);}
            catch(Exception error){Fallback("内嵌页面暂时不可用："+error.Message,false);}
        }catch(Exception error){splash.Text="电机测试暂时无法打开\n\n"+error.Message;}
    }
    async void OnWebMessage(object sender,CoreWebView2WebMessageReceivedEventArgs args){
        Uri source;
        if(closing||view==null||!Uri.TryCreate(args.Source,UriKind.Absolute,out source)||source.GetLeftPart(UriPartial.Path)!=server.Url+"/")return;
        Dictionary<string,object> request;
        string raw=args.WebMessageAsJson;
        if(raw.Length>512)return;
        try{request=serializer.Deserialize<Dictionary<string,object>>(raw);}catch{return;}
        object kind,number,key;
        if(request==null||!request.TryGetValue("kind",out kind)||!request.TryGetValue("id",out number)||!(number is int))return;
        string operation=kind as string;
        if(operation!="wifi-list"&&operation!="wifi-select")return;
        request.TryGetValue("profile",out key);
        object data=null;
        try{
            data=await Task.Run(()=>{
                lock(wifiProfiles){return operation=="wifi-list"?wifiProfiles.List():wifiProfiles.Selected(key as string);}
            });
        }catch{}
        if(closing||view.IsDisposed||view.Source.AbsolutePath!="/")return;
        try{view.CoreWebView2.PostWebMessageAsJson(serializer.Serialize(new {kind="wifi-response",id=number,data=data}));}catch{}
    }
    void Fallback(string reason,bool open){
        if(fallback||closing)return;fallback=true;if(loadTimer!=null)loadTimer.Stop();if(view!=null)view.Hide();
        splash.Show();splash.Text=reason+"\n\n可使用默认浏览器打开完整电机面板。\n请保持此程序运行，退出前先停机。";splash.BringToFront();
        var button=new Button{Text="在浏览器中打开电机测试",Dock=DockStyle.Bottom,Height=46,BackColor=Color.FromArgb(141,239,193),ForeColor=Color.FromArgb(12,16,23),FlatStyle=FlatStyle.Flat};
        button.Click+=(s,args)=>OpenBrowser();Controls.Add(button);button.BringToFront();if(open)OpenBrowser();
    }
    void OpenBrowser(){try{Process.Start(new ProcessStartInfo(server.Url){UseShellExecute=true});}catch{MessageBox.Show("请在浏览器打开："+server.Url,MotorProgram.Title);}}
    async void OnClosing(object sender,FormClosingEventArgs e){
        if(canClose)return;e.Cancel=true;if(closing)return;closing=true;
        if(!await server.Stop()){
            closing=false;MessageBox.Show("ESP32 正在烧录，请等待写入和校验完成。",MotorProgram.Title);return;
        }
        if(loadTimer!=null){loadTimer.Stop();loadTimer.Dispose();}if(view!=null)view.Dispose();splash.Show();splash.Text="正在关闭电机测试服务…";
        server.Dispose();canClose=true;Close();
    }
}

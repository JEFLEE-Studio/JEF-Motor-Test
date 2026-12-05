using System;
using System.IO;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// 在屏幕外验证实际 WebView 渲染，不占用用户桌面，不连接真实设备。
static class UiProbe {
    [STAThread] static int Main(string[] args){
        MotorProgram.Home=Path.GetFullPath(args[0]);Directory.CreateDirectory(MotorProgram.Home);
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new ProbeForm());return Environment.ExitCode;
    }
}
sealed class ProbeForm:Form {
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window,int command);
    readonly MotorServer server=new MotorServer();
    readonly WebView2 view=new WebView2{Dock=DockStyle.Fill};
    protected override bool ShowWithoutActivation{get{return true;}}
    public ProbeForm(){ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;Location=new Point(0,0);Opacity=0;ClientSize=new Size(1366,850);Controls.Add(view);Shown+=Run;}
    async void Run(object sender,EventArgs e){
        string report=Path.Combine(MotorProgram.Home,"ui-test.json");
        var timeout=new System.Windows.Forms.Timer{Interval=30000};timeout.Tick+=(s,args)=>{File.WriteAllText(report,"{\"ok\":false,\"error\":\"界面验证超时\"}");Environment.Exit(2);};timeout.Start();
        try{
            ShowWindow(Handle,4);
            await server.Start();
            File.WriteAllText(Path.Combine(MotorProgram.Home,"stage.txt"),"服务已启动");
            var environment=await CoreWebView2Environment.CreateAsync(null,Path.Combine(MotorProgram.Home,"browser"),new CoreWebView2EnvironmentOptions("--no-proxy-server --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows"));
            File.WriteAllText(Path.Combine(MotorProgram.Home,"stage.txt"),"浏览器环境已创建");
            await view.EnsureCoreWebView2Async(environment);
            File.WriteAllText(Path.Combine(MotorProgram.Home,"stage.txt"),"WebView已初始化");
            var loaded=new TaskCompletionSource<bool>();ulong targetNavigation=0;
            view.NavigationStarting+=(s,args)=>{if(args.Uri==server.Url||args.Uri==server.Url+"/")targetNavigation=args.NavigationId;};
            view.NavigationCompleted+=(s,args)=>{if(args.NavigationId!=targetNavigation)return;if(!args.IsSuccess)File.WriteAllText(Path.Combine(MotorProgram.Home,"navigation-error.txt"),args.WebErrorStatus.ToString()+" "+view.Source);loaded.TrySetResult(args.IsSuccess);};view.Source=new Uri(server.Url);
            File.WriteAllText(Path.Combine(MotorProgram.Home,"stage.txt"),"页面导航已开始");
            if(!await loaded.Task){
                string diagnostic="服务进程已退出："+server.Exited;
                try{using(var client=new System.Net.WebClient())diagnostic+="；本机访问："+await client.DownloadStringTaskAsync(server.Url+"/api/health");}catch(Exception error){diagnostic+="；本机访问失败："+error.Message;}
                throw new Exception("页面加载失败；"+diagnostic);
            }
            File.WriteAllText(Path.Combine(MotorProgram.Home,"stage.txt"),"页面导航已完成");
            await Task.Delay(2800);
            string script=@"(()=>{
              window.__testErrors=[];window.addEventListener('error',e=>window.__testErrors.push(e.message));window.addEventListener('unhandledrejection',e=>window.__testErrors.push(String(e.reason)));
              const s={device:'JEF-SWING',protocol:1,bridgeVersion:7,firmware:'panel-13',codeVersion:'1.17.3',maxRpm:100,wifiConnected:true,wifiRssi:-52,enableSettleMs:300,enableHigh:false,sleeping:false,sleepAfterSeconds:180,idleSeconds:0,watchdogReady:true,powerReady:true,watchdogTimeoutSeconds:15,state:'idle',rpm:35,commandRpm:0,angle:0,accelPercent:40,cruisePercent:20,decelPercent:40,driverEnabled:false,lastCommandId:0,commandError:'',pending:null,gearRatio:15,zeroValid:true,pulsesPerRev:800,swingAngle:78,rampStep:5,rampEnabled:false,gentleEnabled:false,capabilities:['wifiSignal','enableSettle300','enableTiming','powerStandby','taskWatchdog','eventLogs','resourceStats','gentleSpeedCap','gentleSwing','pulseConfig','swingSettings','resetDefaults','position','rotate','calibrate','gearRatio','fullProfile','reset','emergencyStop']};
              const original=window.fetch;window.__testCalls=[];
              window.fetch=(url,opts)=>{if(url==='/api/esp32/connection'&&JSON.parse(opts.body).operation==='scan')return Promise.resolve(Response.json({protocol:1,devices:[]}));if(url==='/api/esp32'){const input=JSON.parse(opts.body);window.__testCalls.push(input.operation);if(input.operation==='logs')return Promise.resolve(Response.json({device:'JEF-SWING',protocol:1,bootId:'1234abcd',firstId:0,lastId:0,nextAfter:0,more:false,lost:0,queueDropped:0,entries:[]}));return Promise.resolve(Response.json(s));}return original(url,opts);};
              document.getElementById('espRemember').checked=false;
              document.getElementById('espAddress').value='192.168.1.50';document.getElementById('espKey').value='synthetic-display-only';
              document.getElementById('espConnectForm').requestSubmit();
            })()";
            await view.ExecuteScriptAsync(script);await Task.Delay(600);
            string checkedResult=await view.ExecuteScriptAsync(@"(()=>{const ids=['espStart','espPositionGo','espRotateGo','espEmergency','espReset','espGearRatio','espZero','espCurve','espStop'];const modes=[...document.querySelectorAll('.esp-modes-row>section')].map(e=>{const r=e.getBoundingClientRect();return {left:r.left,top:r.top,width:r.width};});return {ok:window.__testErrors.length===0&&ids.every(id=>!!document.getElementById(id))&&['espStart','espPositionGo','espRotateGo','espEmergency','espReset'].every(id=>!document.getElementById(id).disabled)&&modes.length===3&&modes.every(r=>r.width>200)&&modes.every(r=>r.top===modes[0].top)&&document.documentElement.scrollWidth<=innerWidth&&window.__testCalls.length>1&&window.__testCalls.every(op=>op==='status'||op==='logs'),errors:window.__testErrors,connection:document.getElementById('espConnection').textContent,enabled:ids.map(id=>({id,disabled:document.getElementById(id).disabled})),modes,calls:window.__testCalls,viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight}};})()");
            File.WriteAllText(report,checkedResult);
            using(var output=File.Create(Path.Combine(MotorProgram.Home,"panel.png")))await view.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,output);
            Environment.ExitCode=checkedResult.Contains("\"ok\":true")?0:1;
        }catch(Exception error){File.WriteAllText(report,error.ToString());Environment.ExitCode=1;}
        finally{view.Dispose();}
        timeout.Stop();timeout.Dispose();await server.Stop();server.Dispose();Close();
    }
}

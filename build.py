"""明确白名单构建电机独立EXE，只在D盘准备与输出，不读取任何已保存设备。"""
from pathlib import Path
import hashlib,json,os,shutil,struct,subprocess,zipfile
ROOT=Path(__file__).resolve().parent
BUILD=ROOT/'build'
OUTPUT=ROOT/'release'
DEPS=ROOT/'.deps'
CSC=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
WEBVIEW=DEPS/'webview2'
IMAGES=['startup','panel','connection','controls','wiring','led','profile','network','motion','usb-flash']
FILES=['package.json','server.mjs','public/index.html','public/base.css','public/esp32.css','public/esp32.js','public/esp32-profile.js','public/release-info.json','public/startup.js','public/startup.css','public/manual.html','public/desktop.js','public/pulse-icon.png','src/esp32.mjs','src/secret-store.mjs','src/secret-store.ps1']+['public/manual-images/'+n+'.png' for n in IMAGES]
FLASH_FILES=['firmware.json','bootloader.bin','partitions.bin','boot_app0.bin','motor.bin','esptool.exe','esptool-LICENSE.txt','esptool-source.zip','arduino-esp32-LICENSE.txt']
FILES+=['public/usb-flash.js','public/usb-flash.css','src/usb-flash.mjs']+['flash/'+n for n in FLASH_FILES]
FILES+=['src/macos-store.mjs']
def copy(src,dst):dst.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(src,dst)
def compile_cs(name,output,refs):
    cmd=[str(CSC),'/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32icon:'+str(ROOT/'assets/motor.ico'),'/out:'+str(output)]+['/r:'+str(r) for r in refs]+[str(ROOT/'native'/name)]
    if name=='MotorDesktop.cs':cmd.append(str(ROOT/'native/WifiProfiles.cs'))
    subprocess.run(cmd,check=True)
def main():
    from tempfile import TemporaryDirectory
    BUILD.mkdir(exist_ok=True);OUTPUT.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=BUILD) as stage:
        build(Path(stage))
def build(PAYLOAD):
    for name in FILES:copy(ROOT/'app'/name,PAYLOAD/name)
    copy(DEPS/'node/node.exe',PAYLOAD/'runtime/node.exe');copy(ROOT/'assets/motor.ico',PAYLOAD/'motor.ico')
    for name in ['Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll']:copy(WEBVIEW/'lib/net462'/name,PAYLOAD/name)
    copy(WEBVIEW/'runtimes/win-x64/native/WebView2Loader.dll',PAYLOAD/'WebView2Loader.dll')
    copy(WEBVIEW/'LICENSE.txt',PAYLOAD/'licenses/WebView2-LICENSE.txt');copy(DEPS/'node/LICENSE',PAYLOAD/'licenses/Node-LICENSE.txt')
    compile_cs('MotorDesktop.cs',PAYLOAD/'MotorTest.App.exe',['System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll',PAYLOAD/'Microsoft.Web.WebView2.Core.dll',PAYLOAD/'Microsoft.Web.WebView2.WinForms.dll'])
    stub=BUILD/'MotorTest.Bootstrap.exe';compile_cs('Bootstrap.cs',stub,['System.Windows.Forms.dll','System.IO.Compression.dll','System.IO.Compression.FileSystem.dll'])
    allowed=set(FILES+['runtime/node.exe','motor.ico','Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll','licenses/WebView2-LICENSE.txt','licenses/Node-LICENSE.txt','MotorTest.App.exe'])
    pkg=json.loads((ROOT/'app/package.json').read_text(encoding='utf-8'));release=json.loads((ROOT/'app/public/release-info.json').read_text(encoding='utf-8'))
    assert pkg['version']==release['version'] and release['motorPanelVersion']=='1.30.3'
    firmware=json.loads((PAYLOAD/'flash/firmware.json').read_text(encoding='utf-8'))['version']
    manifest={'app':'JEF 电机测试','version':pkg['version'],'basedOnPanelVersion':'1.30.3','minimumFullFeatureFirmware':'1.17.3','bundledUsbFirmware':firmware,'platform':'Windows 10/11 x64','startupAnimation':'JEF assistant original vector and timing','defaultControlAndOtaPassword':'11112222','personalDataIncluded':False,'firmwareIncluded':True,'files':{n:hashlib.sha256((PAYLOAD/n).read_bytes()).hexdigest() for n in sorted(allowed)}}
    (PAYLOAD/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8');allowed.add('manifest.json')
    actual={p.relative_to(PAYLOAD).as_posix() for p in PAYLOAD.rglob('*') if p.is_file()};assert actual==allowed,actual-allowed
    archive=BUILD/'payload.zip'
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=7) as z:
        for name in sorted(allowed):z.write(PAYLOAD/name,name)
    data=archive.read_bytes();bootstrap=stub.read_bytes();exe=OUTPUT/f'JEF-Motor-Test-{pkg["version"]}-win-x64.exe';exe.write_bytes(bootstrap+data+struct.pack('<8sqq32s',b'JMT_PKG1',len(bootstrap),len(data),hashlib.sha256(data).digest()))
    digest=hashlib.sha256(exe.read_bytes()).hexdigest();(BUILD/'candidate-SHA256.txt').write_text(digest+'  '+exe.name+'\n',encoding='utf-8')
    report={'executable':str(exe),'bytes':exe.stat().st_size,'sha256':digest,'payloadFiles':len(allowed),'standaloneVersion':pkg['version'],'panelVersion':'1.30.3','firmware':firmware,'startupAnimation':True,'userDataIncluded':False}
    (BUILD/'candidate-build.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');print(json.dumps(report,ensure_ascii=False))
if __name__=='__main__':main()

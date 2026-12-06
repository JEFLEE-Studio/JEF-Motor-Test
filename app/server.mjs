import http from 'node:http';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {esp32Request,createEsp32Credentials} from './src/esp32.mjs';
import {encryptedSessionStore} from './src/secret-store.mjs';
import {createUsbFlasher,handleUsbFlash} from './src/usb-flash.mjs';
import {createMacStore} from './src/macos-store.mjs';

export const VERSION=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version;
const appRoot=path.dirname(fileURLToPath(import.meta.url));
const staticFiles={'/':['index.html','text/html'],'/base.css':['base.css','text/css'],'/startup.css':['startup.css','text/css'],'/startup.js':['startup.js','text/javascript'],'/manual.html':['manual.html','text/html'],'/esp32.css':['esp32.css','text/css'],'/esp32.js':['esp32.js','text/javascript'],'/esp32-profile.js':['esp32-profile.js','text/javascript']};

const manualImages=Object.fromEntries(['startup','panel','connection','controls','wiring','led','profile','network','motion','usb-flash'].map(name=>['/manual-images/'+name+'.png',name+'.png']));
staticFiles['/desktop.js']=['desktop.js','text/javascript'];
staticFiles['/pulse-icon.png']=['pulse-icon.png','image/png'];
staticFiles['/usb-flash.js']=['usb-flash.js','text/javascript'];
staticFiles['/usb-flash.css']=['usb-flash.css','text/css'];

// 此服务只提供电机页面与电机协议，不加载主工具的服务、模块、账号或后台任务。
export function createMotorServer({root=appRoot,directory,platform=process.platform,requester=esp32Request,discoverer,store=platform==='darwin'?createMacStore(directory):encryptedSessionStore(directory),desktopToken='',flasher=platform==='darwin'?{}:createUsbFlasher({root,directory})}={}){
  const credentials=createEsp32Credentials({store,requester,...(discoverer?{discoverer}:{})});
  const appearanceFile=directory?path.join(directory,'appearance.json'):null;
  let appearance={theme:'dark'};
  const appearanceReady=appearanceFile?fs.readFile(appearanceFile,'utf8').then(text=>{const value=JSON.parse(text);if(['dark','light'].includes(value.theme))appearance={theme:value.theme};}).catch(()=>{}):Promise.resolve();
  let appearanceWrite=Promise.resolve();
  let shuttingDown=false;
  const server=http.createServer(async(req,res)=>{
    const json=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if(!['127.0.0.1','localhost','[::1]'].includes((req.headers.host||'').replace(/:\d+$/,''))){json({error:'Host refused'},403);return;}
    const origin='http://'+req.headers.host;
    if(req.headers.origin&&req.headers.origin!==origin){json({error:'Origin refused'},403);return;}
    let url;try{url=new URL(req.url,origin);}catch{json({error:'无效地址'},400);return;}
    const flashRoute=/^\/api\/flash\/(status|scan|start)$/.exec(url.pathname);
    if(flashRoute){if(platform==='darwin'){json({error:'macOS 版请使用 Arduino IDE 进行 USB 烧录。'},404);return;}await handleUsbFlash(req,flashRoute[1],json,flasher,()=>shuttingDown);return;}
    // 外观单独持久化，跨随机端口保存；不读取或改写设备凭据。
    if(url.pathname==='/api/appearance'){
      await appearanceReady;
      if(req.method==='GET'){await appearanceWrite;json(appearance);return;}
      if(req.method!=='POST'){json({error:'仅支持 GET 或 POST'},405);return;}
      if(req.headers.origin!==origin){json({error:'Origin required'},403);return;}
      try{
        let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>256)throw Error('请求过大');}
        const input=JSON.parse(body);if(!input||Array.isArray(input)||Object.keys(input).length!==1||!['dark','light'].includes(input.theme))throw Error('无效主题');
        const next={theme:input.theme};
        const write=appearanceWrite.then(async()=>{if(appearanceFile){await fs.mkdir(directory,{recursive:true});await fs.writeFile(appearanceFile+'.tmp',JSON.stringify(next),'utf8');await fs.rename(appearanceFile+'.tmp',appearanceFile);}appearance=next;});
        appearanceWrite=write.catch(()=>{});await write;json(appearance);
      }catch(error){json({error:error.message},400);}return;
    }
    if(req.method==='GET'&&url.pathname==='/api/health'){json({app:'jef-motor-test',version:VERSION,compatibleFirmware:'1.17.3',usbFirmware:platform==='darwin'?null:'1.17.4',features:['motor']});return;}
    // 只返回独立电机版发布信息，不携带主工具其他模块的更新日志。
    if(req.method==='GET'&&url.pathname==='/release-info.json'){try{json(JSON.parse(await fs.readFile(path.join(root,'public/release-info.json'),'utf8')));}catch{json({error:'版本信息缺失'},500);}return;}
    if(req.method==='POST'&&url.pathname==='/api/desktop/shutdown'){
      if(!desktopToken||req.headers['x-motor-token']!==desktopToken){json({error:'Forbidden'},403);return;}
      if(flasher.busy){json({error:'ESP32 正在烧录。'},409);return;}
      shuttingDown=true;
      json({ok:true});setTimeout(()=>server.close(),30);return;
    }
    if(['/api/esp32','/api/esp32/connection'].includes(url.pathname)){
      if(req.method!=='POST'){json({error:'仅支持 POST'},405);return;}
      if(req.headers.origin!==origin){json({error:'Origin required'},403);return;}
      try{let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>4096)throw Error('请求过大');}const input=JSON.parse(body);const connection=url.pathname.endsWith('/connection');const result=await(connection?credentials(input):requester(input));json(connection&&store.kind?{...result,storage:store.kind}:result);}catch(error){if(!res.headersSent)json({error:error.message},400);}
      return;
    }
    if(/^\/manual-images\/[a-z0-9-]+\.png$/.test(url.pathname)&&Object.hasOwn(manualImages,url.pathname)){const name=manualImages[url.pathname];try{const data=await fs.readFile(path.join(root,'public/manual-images',name));res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store'});res.end(data);}catch{json({error:'说明图片缺失'},404);}return;}
    if(req.method==='GET'&&Object.hasOwn(staticFiles,url.pathname)){
      let [name,type]=staticFiles[url.pathname];
      if(platform==='darwin'&&name==='manual.html')name='manual-macos.html';
      if(platform==='darwin'&&(name==='usb-flash.js'||name==='usb-flash.css')){json({error:'Not found'},404);return;}
      try{
        let data=await fs.readFile(path.join(root,'public',name));
        if(name==='index.html'){
          data=data.toString('utf8').replace(/电机测试 · 独立版 v[\d.]+/,`电机测试 · ${platform==='darwin'?'macOS 预览版':'独立版'} v${VERSION}`);
          if(platform==='darwin')data=data.replace(/<link rel="stylesheet" href="\/usb-flash\.css"><script type="module" src="\/usb-flash\.js"><\/script>/,'').replace('<html lang="zh-CN">','<html lang="zh-CN" data-platform="macos">');
        }
        res.writeHead(200,{'Content-Type':type.startsWith('image/')?type:type+'; charset=utf-8','Cache-Control':'no-store'});
        res.end(data);
      }catch{json({error:'页面文件缺失，请重新下载软件包。'},500);}return;
    }
    if(req.method==='GET'&&url.pathname==='/favicon.ico'){res.writeHead(204).end();return;}
    json({error:'Not found'},404);
  });
  server.requestTimeout=10000;server.headersTimeout=10000;
  return server;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const directory=process.env.MOTOR_TEST_DATA_DIR;if(!directory)throw Error('缺少独立电机测试数据目录');await fs.mkdir(directory,{recursive:true});
  const server=createMotorServer({directory,desktopToken:process.env.MOTOR_TEST_DESKTOP_TOKEN||''});
  const parent=Number(process.env.MOTOR_TEST_PARENT_PID),timer=parent>0?setInterval(()=>{try{process.kill(parent,0);}catch{server.close();}},2000):null;
  server.on('close',()=>{if(timer)clearInterval(timer);});
  server.on('error',error=>{console.error('Motor server: '+error.code);process.exitCode=1;});
  server.listen(Number(process.env.MOTOR_TEST_PORT)||0,'127.0.0.1',()=>{
    console.log(process.env.MOTOR_TEST_PRINT_PORT==='1'?String(server.address().port):'Motor test server ready');
  });
  process.on('SIGINT',()=>server.close());process.on('SIGTERM',()=>server.close());
}

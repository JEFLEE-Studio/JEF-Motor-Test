import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createMotorServer} from '../app/server.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
let state='idle', starts=0, input;
const flasher={get busy(){return state==='running';},getStatus:()=>({state,progress:state==='done'?100:null,message:state==='done'?'固件已写入并校验。':'',log:state==='idle'?'':'Demo verification'}),scan:async()=>[{port:'COM4',name:'Espressif USB Serial/JTAG'}],start:async value=>{starts++;input=value;state='running';setTimeout(()=>state='done',1800);return flasher.getStatus();}};
await fs.mkdir('build',{recursive:true});
const directory=await fs.mkdtemp(path.resolve('build/usb-flash-browser-'));
const server=createMotorServer({directory,flasher,store:{load:async()=>null},requester:()=>{throw Error('Unexpected device request');}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.MOTOR_TEST_BROWSER,headless:true});
try {
 const page=await browser.newPage({viewport:{width:1366,height:900},deviceScaleFactor:1.4});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
   const bus=new EventTarget();
   Object.defineProperty(window.chrome,'webview',{value:{addEventListener:(...args)=>bus.addEventListener(...args),postMessage:msg=>{
    const data=msg.kind==='wifi-list'?[{id:'demo',ssid:'DemoHome-2.4G'},{id:'denied',ssid:'DemoGuest'}]:msg.profile==='demo'?{ssid:'DemoHome-2.4G',available:true,password:'demo-password-only'}:{ssid:'DemoGuest',available:false};
    queueMicrotask(()=>bus.dispatchEvent(new MessageEvent('message',{data:{kind:'wifi-response',id:msg.id,data}})));
   }}});
 });
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('#jefStartup').waitFor({state:'detached'});
 assert.equal(await page.locator('#espDeviceScan + #espUsbFlash').count(),1);
 await page.locator('#espUsbFlash').click();
 await page.locator('#usbWifiProfile').selectOption('denied');
 await page.waitForFunction(()=>document.querySelector('#usbWifiHelp').textContent.includes('未提供'));
 assert.equal(await page.locator('#usbWifiPassword').inputValue(),'');
 await page.locator('#usbWifiProfile').selectOption('demo');
 await page.waitForFunction(()=>document.querySelector('#usbWifiPassword').value==='demo-password-only'&&document.querySelector('#usbFlashPort').value==='COM4');
 await page.locator('#usbFlashDialog').screenshot({path:'build/screenshots/usb-flash.png'});
 await page.locator('#usbDriveOff').check();
 await page.locator('#usbFlashStart').click();
 assert(await page.locator('#usbFlashClose').isDisabled());
 await page.keyboard.press('Escape');assert(await page.locator('#usbFlashDialog').isVisible());
 await page.waitForFunction(()=>document.querySelector('#usbFlashStatus').textContent.includes('已写入并校验'));
 await page.waitForFunction(()=>!document.querySelector('#usbFlashClose').disabled);
 assert.equal(await page.locator('#usbWifiPassword').inputValue(),'');
 assert.equal(starts,1);assert.deepEqual(input,{port:'COM4',ssid:'DemoHome-2.4G',password:'demo-password-only',hostname:'',drivePowerOff:true});
 await page.locator('#usbFlashClose').click();
 await page.setViewportSize({width:390,height:650});
 await page.locator('#espUsbFlash').click();
 assert(await page.locator('#usbFlashDialog').evaluate(e=>e.getBoundingClientRect().right<=innerWidth&&e.scrollWidth<=e.clientWidth+1));
 assert.deepEqual(errors,[]);
 console.log('通过：ESP 烧录入口、Wi-Fi 列表及填密、权限不足手输、烧录状态、清除密码、窄窗口');
} finally {await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}

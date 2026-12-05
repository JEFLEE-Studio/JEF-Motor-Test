import fs from 'node:fs/promises';import path from 'node:path';import {createRequire} from 'node:module';
import {createMotorServer} from './app/server.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const root=import.meta.dirname,images=path.join(root,'build/screenshots');
await fs.mkdir(images,{recursive:true});await fs.mkdir(path.join(root,'build'),{recursive:true});
const directory=await fs.mkdtemp(path.join(root,'build/capture-data-'));
let saved=null,angle=0,command=0,scans=0;const calls=[];
const capabilities=['wifiSignal','enableSettle300','enableTiming','powerStandby','taskWatchdog','eventLogs','resourceStats','gentleSpeedCap','gentleSwing','pulseConfig','swingSettings','resetDefaults','reset','emergencyStop','fullProfile','position','rotate','calibrate','gearRatio'];
const state=()=>({device:'JEF-SWING',protocol:1,bridgeVersion:7,firmware:'panel-13',codeVersion:'1.17.3',capabilities,state:'idle',driverEnabled:false,rpm:35,maxRpm:100,commandRpm:0,angle,accelPercent:30,cruisePercent:40,decelPercent:30,gearRatio:15,pulsesPerRev:800,swingAngle:78,rampEnabled:false,rampStep:5,currentSwingAmplitude:78,gentleEnabled:false,gentlePeriod:1,gentleFade:10,gentleStart:20,gentleRpm:35,gentleAccel:1000,gentleJerk:100000,gentleReturn:1,lastCommandId:command,commandError:'',pending:null,zeroValid:true,resetPending:false,enableSettleMs:300,enableHigh:false,sleeping:false,sleepAfterSeconds:180,idleSeconds:12,watchdogReady:true,powerReady:true,watchdogTimeoutSeconds:15,resetReason:1,resources:{sampled:true,cpuReady:true,sampleAgeMs:0,cpu0:18,cpu1:6,heapTotal:327680,heapFree:197000,heapMinimum:180000,heapLargest:160000,flashSize:4194304,appSize:1020209,appSlot:1310720,psramTotal:0,psramFree:0,cpuMhz:240,motorCore:1},wifiConnected:true,wifiRssi:-52});
const server=createMotorServer({directory,store:{load:async()=>saved,save:async value=>saved=structuredClone(value),clear:async()=>saved=null},requester:async input=>{calls.push(input.operation);if(input.operation==='logs')return {device:'JEF-SWING',protocol:1,bootId:'1234abcd',firstId:1,lastId:1,nextAfter:1,more:false,lost:0,queueDropped:0,entries:input.after?[]:[{id:1,ms:1000,level:'info',text:'演示设备已连接，此图使用合成数据。'}]};return state();},discoverer:async()=>{scans++;return [{name:'JEF_DEMO',address:'192.168.1.50'}];}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.MOTOR_TEST_BROWSER,headless:true});
try{
 const page=await browser.newPage({viewport:{width:1366,height:980},deviceScaleFactor:1.5}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',route=>{if(!route.request().url().startsWith(origin+'/'))throw Error('不允许外部请求');return route.continue();});
 const frozen=new Date('2026-11-23T01:00:00Z');await page.clock.install({time:frozen});await page.clock.pauseAt(frozen);
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 if(!await page.locator('#jefStartup').count())throw Error('JEF开屏元素缺失');
 await page.evaluate(()=>{document.querySelector('#jefStartup').style.animation='none';for(const a of document.getAnimations()){a.pause();a.currentTime=1900;}});
 await page.screenshot({path:path.join(images,'startup.png')});await page.clock.runFor(2800);await page.clock.resume();
 await page.waitForFunction(()=>!document.querySelector('#jefStartup'));if(await page.locator('nav').count())throw Error('独立页面不应存在其他选项卡');
 await page.locator('#espDeviceScan').click();await page.waitForFunction(()=>document.querySelector('#espDiscoverySelect').textContent.includes('JEF_DEMO'));
 await page.locator('#espAddress').fill('192.168.1.50');await page.locator('#espKey').fill('11112222');await page.locator('#espConnect').click();await page.waitForFunction(()=>document.querySelector('#espVersionMatch')?.textContent==='已匹配');
 const bounds=await page.locator('#esp32Root').boundingBox(),bottom=await page.locator('.esp-bottom-row').boundingBox();
 await page.screenshot({path:path.join(images,'panel.png'),clip:{x:bounds.x,y:bounds.y,width:bounds.width,height:bottom.y-bounds.y-6}});
 await page.locator('.esp-connect').screenshot({path:path.join(images,'connection.png')});
 await page.locator('.esp-emergency-strip').screenshot({path:path.join(images,'controls.png')});
 await page.locator('.esp-profile').screenshot({path:path.join(images,'profile.png')});
 const widths=[];for(const width of [1366,1024,800,600,390]){await page.setViewportSize({width,height:980});await page.waitForTimeout(50);const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);if(overflow)throw Error('页面横向溢出 '+width);widths.push(width);}
 await page.setViewportSize({width:1366,height:980});for(const value of [78,-78,361,1170,0]){angle=value;await page.waitForFunction(v=>document.querySelector('#espMotionNeedle').style.transform===`rotate(${v}deg)`,value);}
 if(await page.locator('#espWifiRssi').textContent()!=='-52 dBm')throw Error('信号数值未更新');
 const style=await page.locator('#espWifiSignal rect').evaluateAll(nodes=>nodes.map(e=>({stroke:getComputedStyle(e).stroke,fill:getComputedStyle(e).fill})));if(style.some(v=>v.stroke!=='none'))throw Error('信号格存在描边');
 if(await page.locator('#espConnection').isVisible()&&await page.locator('#espConnection').evaluate(el=>el.getBoundingClientRect().width>1))throw Error('独立连接状态标签不应可见');
 await page.locator('#espConnect').click();await page.clock.pauseAt(new Date(await page.evaluate(()=>Date.now()+200)));await page.reload();await page.waitForFunction(()=>document.querySelector('#espKey')?.value==='11112222');await page.locator('#jefStartupSkip').click();await page.clock.runFor(600);await page.waitForFunction(()=>!document.querySelector('#jefStartup'));await page.clock.resume();
 if(await page.locator('#espConnect').textContent()!=='连接设备')throw Error('重开不应自动连接');
 if(errors.length||!calls.every(op=>['status','logs'].includes(op)))throw Error('存在页面错误或未授权运动请求：'+JSON.stringify(errors));
 await fs.writeFile(path.join(root,'build/browser-check.json'),JSON.stringify({ok:true,standaloneVersion:'1.4.1',panelVersion:'1.30.3',firmware:'1.17.3',startupAnimation:true,startupSkip:true,motorOnly:true,noRealMotor:true,readOnlySynthetic:true,viewportWidths:widths,scans,calls: [...new Set(calls)],signalStyles:style},null,2));
 console.log('浏览器验证通过：JEF动画、跳过、独立页面、合成扫描连接、密码恢复、旋转模拟、信号、五种宽度。');
}finally{await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}

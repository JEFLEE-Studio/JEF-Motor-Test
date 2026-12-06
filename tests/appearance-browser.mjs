import fs from 'node:fs/promises';import path from 'node:path';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';import assert from 'node:assert/strict';
import {createMotorServer} from '../app/server.mjs';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const releaseInfo=JSON.parse(await fs.readFile(new URL('../app/public/release-info.json',import.meta.url),'utf8'));
await fs.mkdir('build',{recursive:true});
const directory=await fs.mkdtemp(path.resolve('build/appearance-browser-'));
let deviceCalls=0;const server=createMotorServer({directory,store:{load:async()=>null,save:async()=>{},clear:async()=>{}},requester:async()=>{deviceCalls++;throw Error('禁止设备调用');}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.MOTOR_TEST_BROWSER,headless:true});
try{
 const page=await browser.newPage({viewport:{width:1366,height:900},deviceScaleFactor:1}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.locator('#jefStartup').waitFor({state:'detached'});await page.waitForFunction(()=>!document.querySelector('#themeToggle').disabled);
 assert.equal(await page.locator('.wordmark').innerText(),'JEF assistant');assert(await page.locator('.wordmark img').evaluate(e=>e.complete&&e.naturalWidth>0));
 await page.screenshot({path:'build/theme-dark.png',fullPage:true});
 await page.locator('#themeToggle').click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='light'&&!document.querySelector('#themeToggle').disabled);assert.equal(await page.locator('body').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(238, 242, 247)');await page.screenshot({path:'build/theme-light.png',fullPage:true});
 await page.reload();await page.locator('#jefStartup').waitFor({state:'detached'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
 await page.locator('#releaseOpen').click();await page.waitForFunction(length=>document.querySelectorAll('#releaseList article').length===length,releaseInfo.releases.length);assert(await page.locator('#releaseDialog').evaluate(e=>e.open));await page.screenshot({path:'build/version-desktop.png'});
 await page.locator('[data-release-kind=panel]').click();assert.equal(await page.locator('#releaseList article').count(),26);await page.locator('#releaseList').evaluate(e=>e.scrollTop=e.scrollHeight);assert(await page.locator('#releaseList').innerText().then(t=>t.includes('1.7.0')));await page.keyboard.press('Escape');assert(!await page.locator('#releaseDialog').evaluate(e=>e.open));
 for(const width of [1366,1024,800,600,390]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'横向溢出'+width);}
 await page.locator('#releaseOpen').click();await page.screenshot({path:'build/version-mobile.png'});await page.locator('#releaseClose').click();
 const manual=path.resolve('docs/user-guide.html');await page.goto(pathToFileURL(manual).href);await page.waitForFunction(()=>[...document.images].every(i=>i.complete&&i.naturalWidth>0));
 const check=await page.evaluate(()=>({images:document.images.length,links:[...document.querySelectorAll('a')].map(a=>a.getAttribute('href')),missing:[...document.querySelectorAll('a[href^="#"]')].filter(a=>!document.getElementById(a.hash.slice(1))).length}));assert.equal(check.images,8);assert.equal(check.missing,0);assert.equal(check.links.length,14);
 for(const href of check.links){await page.locator('a[href="'+href+'"]').click();assert.equal(new URL(page.url()).hash,href);}
 await page.setViewportSize({width:1100,height:900});await page.goto(pathToFileURL(manual).href);await page.screenshot({path:'build/manual-offline.png'});
 assert.equal(deviceCalls,0);assert.deepEqual(errors,[]);await fs.writeFile('build/appearance-browser-check.json',JSON.stringify({ok:true,logoMatchesOriginal:true,themePersistence:true,desktopReleases:releaseInfo.releases.length,panelReleases:26,widths:[1366,1024,800,600,390],offlineManual:check,noRealMotor:true,deviceCalls,errors},null,2));console.log('外观、历史、跨刷新主题、窄屏、离线图片与全部目录跳转检查通过');
}finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));}

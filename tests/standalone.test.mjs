import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createMotorServer,VERSION} from '../app/server.mjs';
import {encryptedSessionStore} from '../app/src/secret-store.mjs';

// 使用合成设备和独立临时目录，不访问真实电机。
test('独立服务仅提供电机功能，校验来源并跨端口恢复密码',{skip:process.platform!=='win32'},async()=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'jef-motor-test-'));
  let calls=[];
  const requester=async input=>{calls.push(input);return {device:'JEF-SWING',protocol:1,bridgeVersion:2,state:'idle',accepted:true};};
  const servers=[];
  async function start(){const server=createMotorServer({directory,requester,discoverer:async()=>[{name:'SYNTHETIC_MOTOR',address:'192.168.1.50'}],desktopToken:'synthetic-token'});servers.push(server);await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;return {origin,post:(route,input,headers={})=>fetch(origin+route,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(input)})};}
  try{
    const first=await start();
    assert.deepEqual((await(await fetch(first.origin+'/api/health')).json()).features,['motor']);
    const release=await(await fetch(first.origin+'/release-info.json')).json();assert.equal(release.version,VERSION);assert.equal(release.motorPanelVersion,'1.30.3');assert.equal(release.releases.length,7);
    const html=await(await fetch(first.origin)).text();assert.match(html,/esp32Root/);assert.match(html,/jefStartup/);assert.match(html,/jef-startup-mark/);assert(!/hardwareTab|mailboxTab|vaultTab|cloud\.js/.test(html));
    for(const route of ['/esp32.js','/esp32.css','/esp32-profile.js','/base.css','/startup.css','/startup.js','/manual.html'])assert.equal((await fetch(first.origin+route)).status,200);
    for(const route of ['/api/coolstart','/api/mailbox','/api/private-vault','/api/metrics','/firmware-source.zip','/server.mjs','/src/secret-store.ps1','/../package.json'])assert.equal((await fetch(first.origin+route)).status,404);
    assert.equal((await first.post('/api/esp32',{operation:'status'}, {Origin:'https://external.invalid'})).status,403);
    assert.equal((await fetch(first.origin+'/api/esp32',{method:'POST',body:'{}'})).status,403);
    const badHost=await new Promise((resolve,reject)=>{http.get(first.origin+'/api/health',{headers:{Host:'external.invalid'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});assert.equal(badHost,403);
    assert.equal((await first.post('/api/esp32/connection',{operation:'read'})).status,200);
    assert.equal(calls.length,0);
    const scan=await(await first.post('/api/esp32/connection',{operation:'scan'})).json();assert.equal(scan.devices[0].name,'SYNTHETIC_MOTOR');assert.equal(calls.length,0);
    const connection={address:'192.168.1.50',key:'only-synthetic-test-key'};
    const saved=await(await first.post('/api/esp32/connection',{operation:'save',...connection})).json();assert.equal(saved.remembered,true);
    assert.deepEqual(calls.map(c=>c.operation),['status']);
    const disk=await fs.readFile(path.join(directory,'motor-connection.encrypted'),'utf8');assert(!disk.includes(connection.key));assert(!disk.includes(connection.address));
    const second=await start();assert.notEqual(second.origin,first.origin);
    assert.deepEqual((await(await second.post('/api/esp32/connection',{operation:'read'})).json()).connection,connection);
    for(const operation of ['configure','start','stop','position','rotate','emergency','reset','release','zero','gear','standby','logs']){
      assert.equal((await first.post('/api/esp32',{operation,...connection,rpm:35,accelPercent:40,cruisePercent:20,decelPercent:40,angle:90,duration:10,direction:1,gearRatio:15})).status,200);
    }
    assert.equal((await first.post('/api/desktop/shutdown',{})).status,403);
    await second.post('/api/esp32/connection',{operation:'forget'});
    assert.equal((await(await first.post('/api/esp32/connection',{operation:'read'})).json()).connection,null);
    assert.equal((await first.post('/api/esp32',{tooLarge:'x'.repeat(5000)})).status,400);
  }finally{for(const server of servers){await new Promise(r=>server.close(r));server.closeAllConnections();}await fs.rm(directory,{recursive:true,force:true});}
});

test('独立 Windows 加密存储重新创建实例后可读取并可清除',{skip:process.platform!=='win32'},async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'jef-motor-dpapi-'));
 try{const value={kind:'JEF.esp32.connection.v1',address:'192.168.2.50',key:'synthetic-'+Date.now()};await encryptedSessionStore(directory).save(value);assert.deepEqual(await encryptedSessionStore(directory).load(),value);await encryptedSessionStore(directory).clear();assert.equal(await encryptedSessionStore(directory).load(),null);}finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('明暗主题跨服务端口保存，拒绝外部来源和额外字段且不调用设备',async()=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'jef-appearance-')),servers=[];let calls=0;
 async function start(){const s=createMotorServer({directory,store:{load:async()=>null,save:async()=>{},clear:async()=>{}},requester:async()=>{calls++;return {};}});servers.push(s);await new Promise(r=>s.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+s.address().port;}
 try{
  const first=await start(),post=(origin,body,headers={})=>fetch(origin+'/api/appearance',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  assert.deepEqual(await(await fetch(first+'/api/appearance')).json(),{theme:'dark'});
  assert.equal((await post(first,{theme:'light'})).status,200);
  const second=await start();assert.notEqual(first,second);assert.deepEqual(await(await fetch(second+'/api/appearance')).json(),{theme:'light'});
  for(const body of [{theme:'invalid'},{theme:'dark',key:'forbidden'},null,[],{theme:'x'.repeat(500)}])assert.equal((await post(second,body)).status,400);
  assert.equal((await post(second,{theme:'dark'},{Origin:'https://external.invalid'})).status,403);
  assert.equal((await fetch(second+'/api/appearance',{method:'POST',body:'{"theme":"dark"}'})).status,403);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory,'appearance.json'),'utf8')),{theme:'light'});assert.equal(calls,0);
  const info=await(await fetch(second+'/release-info.json')).json();assert.deepEqual(info.releases.map(r=>r.version),[VERSION,'1.4.1','1.4.0','1.3.0','1.2.0','1.1.0','1.0.0']);assert.equal(info.panelReleases.length,26);assert(!info.panelReleases.some(r=>/墨水屏|邮箱|微信/.test(r.title)));
 }finally{for(const server of servers){server.closeAllConnections();await new Promise(r=>server.close(r));}await fs.rm(directory,{recursive:true,force:true});}
});

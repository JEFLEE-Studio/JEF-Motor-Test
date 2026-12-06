import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createUsbFlasher, encodeNetworkConfig} from '../app/src/usb-flash.mjs';
import {createMotorServer} from '../app/server.mjs';

test('配置分区使用固件约定的字节布局并拒绝超长 UTF-8 字段', () => {
  const data = encodeNetworkConfig({ssid:'开发网络', password:'test-only-123', hostname:'JEF-DEMO'});
  assert.equal(data.length, 4096);
  assert.equal(data.subarray(0,8).toString(), 'JEFWIFI1');
  assert.equal(data.subarray(8,41).toString().split('\0')[0], '开发网络');
  assert.equal(data.subarray(41,105).toString().split('\0')[0], 'test-only-123');
  assert.equal(data.subarray(105,138).toString().split('\0')[0], 'JEF-DEMO');
  assert.equal(data[138], 255);
  assert.throws(() => encodeNetworkConfig({ssid:'网'.repeat(11),password:'',hostname:''}));
});

test('烧录只使用重新匹配的串口和内置镜像，进行中阻止重复开始与退出', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),'jef-flash-test-'));
  const root = fileURLToPath(new URL('../app',import.meta.url));
  const input = {port:'COM4',ssid:'Demo-24G',password:'test-only-123',hostname:'JEF-DEMO',drivePowerOff:true};
  let identity = 'first', calls = 0, finish;
  const wait = new Promise(resolve => {finish=resolve;});
  const flasher=createUsbFlasher({root,directory,scan:async()=>[{port:'COM4',name:'Demo',identity}],run:async(executable,args,output,cwd)=>{
    calls++;
    assert.equal(path.basename(executable),'esptool.exe');
    assert.deepEqual(args.slice(-10,-1).filter((_,i)=>i%2===0),['0x0','0x8000','0xe000','0x10000','0x3ef000']);
    assert(!args.join(' ').includes(input.password));
    assert.equal((await fs.readFile(path.join(cwd,'network.bin'))).subarray(41,105).toString().split('\0')[0],input.password);
    output(Buffer.from('Wrote demo image\nHash of data verified.'));
    await wait;
  }});
  const server = createMotorServer({root,directory,platform:'win32',flasher,desktopToken:'test-token',store:{load:async()=>null}});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const post=(url,body,headers={})=>fetch(origin+url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  const waitState=async state=>{
    for(let n=0;n<100;n++){
      const status=flasher.getStatus();if(status.state===state)return status;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    throw Error(JSON.stringify(flasher.getStatus()));
  };
  try {
    assert.equal((await post('/api/flash/start',input)).status,400);
    assert.equal((await post('/api/flash/scan',{},{Origin:'https://outside.example'})).status,403);
    assert.deepEqual((await(await post('/api/flash/scan',{})).json()).ports,[{port:'COM4',name:'Demo'}]);
    assert.equal((await post('/api/flash/start',{...input,drivePowerOff:false})).status,400);
    identity='replacement';
    assert.equal((await post('/api/flash/start',input)).status,202);
    assert.match((await waitState('failed')).message,/变化/);
    assert.equal(calls,0);
    await post('/api/flash/scan',{});
    assert.equal((await post('/api/flash/start',input)).status,202);
    assert.equal((await post('/api/flash/start',input)).status,409);
    assert.equal((await post('/api/desktop/shutdown',{}, {'X-Motor-Token':'test-token'})).status,409);
    finish();
    const status=await waitState('done');
    assert.equal(calls,1);
    assert.match(status.log,/verified/);
    assert(!JSON.stringify(status).includes(input.password));
    assert.deepEqual(await fs.readdir(directory),[]);
  } finally {
    finish();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    await fs.rm(directory,{recursive:true,force:true});
  }
});

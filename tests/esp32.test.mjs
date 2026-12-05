import test from 'node:test';import assert from 'node:assert/strict';
import {gentleSettings,deviceAddress,motionSettings,swingSettings,esp32Request,createEsp32Credentials} from '../app/src/esp32.mjs';
import {mdnsQuery,parseMdnsPacket,discoveredDevices,discoverEsp32} from '../app/src/esp32.mjs';
import {EventEmitter} from 'node:events';
const settings={rpm:35,accelPercent:40,cruisePercent:20,decelPercent:40};

const dnsName=name=>Buffer.concat([...name.split('.').flatMap(label=>[Buffer.from([Buffer.byteLength(label)]),Buffer.from(label)]),Buffer.from([0])]);
function discoveryPacket(){
 const rr=(name,type,data)=>{const header=Buffer.alloc(10);header.writeUInt16BE(type,0);header.writeUInt16BE(1,2);header.writeUInt32BE(120,4);header.writeUInt16BE(data.length,8);return Buffer.concat([dnsName(name),header,data]);};
 const service='_arduino._tcp.local',instance='JEF_TEST.'+service,host='JEF_TEST.local',srv=Buffer.alloc(6);srv.writeUInt16BE(3232,4);
 const txt=Buffer.from('board=esp32s3');const records=[rr(service,12,dnsName(instance)),rr(instance,33,Buffer.concat([srv,dnsName(host)])),rr(host,1,Buffer.from([192,168,1,51])),rr(instance,16,Buffer.concat([Buffer.from([txt.length]),txt]))];
 const header=Buffer.alloc(12);header.writeUInt16BE(0x8400,2);header.writeUInt16BE(records.length,6);return Buffer.concat([header,...records]);
}

test('发现协议解析PTR、SRV、TXT和地址，重复公告合并，公网与过期记录不显示',()=>{
 const records=parseMdnsPacket(discoveryPacket()),devices=discoveredDevices([...records,...records]);assert.equal(devices.length,1);assert.deepEqual(devices[0],{address:'192.168.1.51',name:'JEF_TEST',board:'esp32s3',source:'ArduinoOTA',verified:false});
 assert.equal(discoveredDevices(records.map(r=>r.type===1?{...r,address:'8.8.8.8'}:r)).length,0);assert.equal(discoveredDevices(records.map(r=>({...r,ttl:0}))).length,0);
 const query=mdnsQuery('_arduino._tcp.local');assert.equal(query.readUInt16BE(4),1);assert.equal(query.readUInt16BE(query.length-2),0x8001);assert.throws(()=>mdnsQuery('x'.repeat(64)+'.local'));
});

test('发现数据支持名称压缩，越界、循环指针和畸形记录被拒绝',()=>{
 const query=mdnsQuery('_arduino._tcp.local'),header=Buffer.from(query.subarray(0,12));header.writeUInt16BE(1,6);
 const rr=Buffer.alloc(10);rr.writeUInt16BE(12);rr.writeUInt16BE(1,2);rr.writeUInt32BE(120,4);const data=Buffer.concat([Buffer.from([8]),Buffer.from('JEF_TEST'),Buffer.from([0xc0,0x0c])]);rr.writeUInt16BE(data.length,8);
 const packet=Buffer.concat([header,query.subarray(12),Buffer.from([0xc0,0x0c]),rr,data]);assert.equal(parseMdnsPacket(packet)[0].target,'JEF_TEST._arduino._tcp.local');
 const cyclic=Buffer.alloc(18);cyclic.writeUInt16BE(1,4);cyclic[12]=0xc0;cyclic[13]=12;
 for(const invalid of [Buffer.alloc(2),packet.subarray(0,packet.length-1),cyclic,Buffer.alloc(9001)])assert.throws(()=>parseMdnsPacket(invalid));
});

test('扫描使用有限时长的局域网发现，合并并发扫描并关闭套接字',async()=>{
 const sent=[];let created=0,closed=0;
 const socketFactory=()=>{created++;const socket=new EventEmitter();socket.bind=(_port,_host,fn)=>queueMicrotask(fn);socket.setMulticastTTL=()=>{};socket.setMulticastInterface=()=>{};socket.close=()=>{closed++;};socket.send=(packet,port,host,cb)=>{sent.push({packet,port,host});cb();if(sent.length===1)queueMicrotask(()=>socket.emit('message',discoveryPacket()));};return socket;};
 const options={durationMs:25,socketFactory,interfaces:()=>({wifi:[{family:'IPv4',internal:false,address:'192.168.1.10'}]})};
 const first=discoverEsp32(options),second=discoverEsp32(options);assert.equal(first,second);assert.equal((await first)[0].address,'192.168.1.51');assert.equal(created,1);assert.equal(closed,1);assert(sent.every(s=>s.port===5353&&s.host==='224.0.0.251'));assert(sent.length<=5);
 await assert.rejects(discoverEsp32({...options,interfaces:()=>({})}),/局域网/);
});

test('扫描接口不读取保存的密码、不访问设备控制或写入设备记录',async()=>{
 const devices=[{name:'JEF_TEST',address:'192.168.1.51',verified:false}];const service=createEsp32Credentials({store:{load:async()=>{throw Error('不应读取');}},requester:async()=>{throw Error('不应连接');},discoverer:async()=>devices});
 assert.deepEqual(await service({operation:'scan'}),{protocol:1,devices});
});

test('扫描套接字出错时及时关闭并允许重试，不遗留挂起扫描',async()=>{
 let closed=0;const options={durationMs:10,interfaces:()=>({wifi:[{family:'IPv4',internal:false,address:'192.168.1.10'}]}),socketFactory:()=>{const socket=new EventEmitter();socket.close=()=>{closed++;};socket.bind=()=>queueMicrotask(()=>socket.emit('error',Error('synthetic denial')));return socket;}};
 await assert.rejects(discoverEsp32(options),/局域网发现失败/);await assert.rejects(discoverEsp32(options),/局域网发现失败/);assert.equal(closed,2);
});

test('摆角参数支持整组省略，完整参数须满足范围精度及类型',()=>{
 assert.deepEqual(swingSettings(settings),{});
 for(const swingAngle of [20,78,78.5,90])for(const rampStep of [1,5,10])assert.deepEqual(swingSettings({swingAngle,rampStep,rampEnabled:true}),{swingAngle,rampStep,rampEnabled:true});
 for(const bad of [{swingAngle:78},{swingAngle:19.9,rampStep:5,rampEnabled:false},{swingAngle:90.1,rampStep:5,rampEnabled:false},{swingAngle:78.55,rampStep:5,rampEnabled:false},{swingAngle:NaN,rampStep:5,rampEnabled:false},{swingAngle:78,rampStep:1.5,rampEnabled:false},{swingAngle:78,rampStep:11,rampEnabled:false},{swingAngle:78,rampStep:5,rampEnabled:'true'}])assert.throws(()=>swingSettings(bad));
});

test('代理只向摇摆启动配置转发新参数，非法组在访问设备前拒绝',async()=>{
 const base={address:'192.168.1.50',key:'synthetic-only',...settings},group={swingAngle:65,rampEnabled:true,rampStep:3};let sent,calls=0;
 const fetcher=async(_url,options)=>{calls++;sent=new URLSearchParams(options.body);return Response.json({device:'JEF-SWING',protocol:1});};
 for(const operation of ['start','configure']){await esp32Request({...base,...group,operation},{fetcher});assert.equal(sent.get('swingAngle'),'65');assert.equal(sent.get('rampEnabled'),'true');assert.equal(sent.get('rampStep'),'3');}
 const before=calls;await assert.rejects(esp32Request({...base,operation:'start',swingAngle:78},{fetcher}));assert.equal(calls,before);
 for(const [operation,extra]of [['position',{angle:90}],['rotate',{duration:10,direction:1}],['reset',{}],['stop',{}],['emergency',{}]]){await esp32Request({...base,...group,...extra,operation},{fetcher});assert(!sent.has('swingAngle'));assert(!sent.has('rampEnabled'));}
});

test('状态返回新版转发能力且保留固件的实际摆角参数',async()=>{
 const actual={device:'JEF-SWING',protocol:1,swingAngle:78,rampEnabled:true,rampStep:5,currentSwingAmplitude:40};
 const got=await esp32Request({address:'192.168.1.50',key:'synthetic-only',operation:'status'},{fetcher:async()=>Response.json(actual)});assert.deepEqual(got,{...actual,bridgeVersion:7});
});

test('单设备加密记录自动迁移，多设备各自保存并跨服务恢复，切换及改名不访问设备',async()=>{
 let saved={kind:'JEF.esp32.connection.v1',address:'192.168.1.50',key:'legacy-synthetic'},calls=[];
 const store={load:async()=>structuredClone(saved),save:async value=>{saved=structuredClone(value);},clear:async()=>{saved=null;}};
 const requester=async input=>{calls.push(input);return {device:'JEF-SWING',protocol:1};};
 const service=createEsp32Credentials({store,requester});let result=await service({operation:'read'});assert.equal(result.profiles[0].key,'legacy-synthetic');assert.equal(result.profileVersion,2);assert.equal(calls.length,0);
 result=await service({operation:'rename',deviceId:result.selectedId,name:'开发模块'});const first=result.selectedId;
 result=await service({operation:'add',name:'验证模块'});const second=result.selectedId;assert.notEqual(first,second);assert.equal(result.profiles[0].key,'legacy-synthetic');assert.equal(calls.length,0);
 await service({operation:'save',deviceId:second,address:'192.168.1.51',key:'second-synthetic'});assert.deepEqual(calls.map(c=>c.operation),['status']);
 result=await service({operation:'select',deviceId:first});assert.equal(result.connection.key,'legacy-synthetic');
 result=await createEsp32Credentials({store,requester})({operation:'read'});assert.equal(result.selectedId,first);assert.equal(result.profiles.find(p=>p.id===second).key,'second-synthetic');assert.equal(result.profiles[0].name,'开发模块');
 result=await service({operation:'forget',deviceId:first});assert.equal(result.profiles.find(p=>p.id===first).key,'');assert.equal(result.profiles.find(p=>p.id===first).address,'192.168.1.50');assert.equal(result.profiles.find(p=>p.id===second).key,'second-synthetic');
});

test('多设备验证失败不覆盖密码，取消记住优先于待完成保存且不影响另一台',async()=>{
 let saved=null,release;const store={load:async()=>structuredClone(saved),save:async value=>{saved=structuredClone(value);},clear:async()=>{saved=null;}};
 const requester=async input=>{if(input.key==='wrong')throw Error('密码错误');if(input.key==='delayed')await new Promise(resolve=>{release=resolve;});return {device:'JEF-SWING',protocol:1};};
 const service=createEsp32Credentials({store,requester});const first=(await service({operation:'add',name:'开发'})).selectedId;const second=(await service({operation:'add',name:'验证'})).selectedId;
 await service({operation:'save',deviceId:first,address:'192.168.1.50',key:'first-only'});await service({operation:'save',deviceId:second,address:'192.168.1.51',key:'second-only'});
 await assert.rejects(service({operation:'save',deviceId:first,address:'192.168.1.50',key:'wrong'}));assert.equal((await service({operation:'read'})).profiles[0].key,'first-only');
 const pending=service({operation:'save',deviceId:first,address:'192.168.1.50',key:'delayed'});while(!release)await new Promise(setImmediate);
 await service({operation:'forget',deviceId:first});release();assert.equal((await pending).remembered,false);
 const result=await service({operation:'read'});assert.equal(result.profiles[0].key,'');assert.equal(result.profiles[1].key,'second-only');
});

test('设备名称和数量受限，非法设备ID与损坏记录不能覆盖已有记录',async()=>{
 let saved=null;const store={load:async()=>structuredClone(saved),save:async value=>{saved=structuredClone(value);},clear:async()=>{saved=null;}};
 const service=createEsp32Credentials({store,requester:async()=>({})});const first=(await service({operation:'add',name:'开发模块'})).selectedId;
 for(const name of ['', '  ', 'a'.repeat(41),'坏\n名字'])await assert.rejects(service({operation:'rename',deviceId:first,name}));
 await assert.rejects(service({operation:'select',deviceId:'not-found'}));assert.equal(saved.profiles[0].name,'开发模块');
 for(let n=1;n<32;n++)await service({operation:'add',name:'模块'+n});await assert.rejects(service({operation:'add',name:'超出上限'}));assert.equal(saved.profiles.length,32);
 saved={kind:'damaged'};await assert.rejects(service({operation:'read'}));assert.deepEqual(saved,{kind:'damaged'});
});
test('设备代理仅接受局域网数字地址，不能访问本机、公网或任意网址',()=>{
 for(const address of ['192.168.1.42','10.0.0.2','172.16.1.2'])assert.equal(deviceAddress(address),address);
 for(const address of ['127.0.0.1','8.8.8.8','localhost','192.168.1.2:80','http://10.0.0.2','169.254.1.1','192.168.1.255'])assert.throws(()=>deviceAddress(address));
});
test('三段时间比例和速度边界验证，非法值不会进入设备',()=>{
 assert.deepEqual(motionSettings(settings),settings);assert.doesNotThrow(()=>motionSettings({...settings,accelPercent:50,cruisePercent:0,decelPercent:50}));
 for(const rpm of [1,1.1,45,45.1,99.9,100])assert.doesNotThrow(()=>motionSettings({...settings,rpm}));
 for(const change of [{rpm:100.1},{rpm:0},{rpm:1.01},{rpm:NaN},{accelPercent:-1},{cruisePercent:30},{rpm:'35'}])assert.throws(()=>motionSettings({...settings,...change}));
});
test('五档与自定义参数通过固定路径转发，密码只在请求头，禁止重定向',async()=>{
 for(const rpm of [25,30,35,40,45,27.5,99.9,100]){
 let seen;const data=await esp32Request({address:'192.168.1.42',key:'synthetic',operation:'start',...settings,rpm},{fetcher:async(url,options)=>{seen={url,options};return Response.json({device:'JEF-SWING',protocol:1,accepted:true,commandId:3});}});
 assert.equal(data.commandId,3);assert.equal(seen.url,'http://192.168.1.42/api/control');assert.equal(seen.options.redirect,'error');assert.equal(seen.options.headers['X-Control-Key'],'synthetic');assert.equal(Number(new URLSearchParams(seen.options.body).get('rpm')),rpm);assert(!seen.options.body.includes('synthetic'));
 }
});
test('停止不依赖表单参数；错误、超时和未知固件不能伪装成功',async()=>{
 const base={address:'10.0.0.2',key:'synthetic'};let body;
 await esp32Request({...base,operation:'stop',rpm:999},{fetcher:async(_url,opts)=>{body=opts.body;return Response.json({device:'JEF-SWING',protocol:1,accepted:true});}});assert.deepEqual(Object.fromEntries(new URLSearchParams(body)),{operation:'stop'});
 await assert.rejects(esp32Request({...base,operation:'status'},{fetcher:async()=>Response.json({}, {status:401})}),/密码/);
 await assert.rejects(esp32Request({...base,operation:'status'},{fetcher:async()=>Response.json({device:'other'})}),/协议/);
 await assert.rejects(esp32Request({...base,operation:'start',...settings},{fetcher:async()=>{throw Error('timeout');}}),/刷新状态核实/);
 await assert.rejects(esp32Request({...base,key:'x\r\ny',operation:'status'}));
});

test('指定角度、定时旋转、校准与减速比只转发白名单字段并严格验证',async()=>{
 const base={address:'192.168.1.50',key:'synthetic-only',rpm:25,accelPercent:40,cruisePercent:20,decelPercent:40};let sent;
 const fetcher=async(url,options)=>{sent=new URLSearchParams(options.body);return Response.json({device:'JEF-SWING',protocol:1,accepted:true});};
 await esp32Request({...base,operation:'position',angle:360},{fetcher});assert.equal(sent.get('angle'),'360');
 await esp32Request({...base,operation:'rotate',duration:3600,direction:-1},{fetcher});assert.equal(sent.get('direction'),'-1');
 await esp32Request({...base,operation:'gear',gearRatio:50},{fetcher});assert.equal(sent.get('gearRatio'),'50');assert.equal(sent.get('rpm'),null);
 for(const bad of [{operation:'position',angle:361},{operation:'position',angle:'90'},{operation:'rotate',duration:0,direction:1},{operation:'rotate',duration:1,direction:0},{operation:'gear',gearRatio:0},{operation:'gear',gearRatio:15.1234}])await assert.rejects(esp32Request({...base,...bad},{fetcher}));
 for(const operation of ['stop','release','zero','emergency','reset']){await esp32Request({...base,operation,angle:999},{fetcher});assert.deepEqual([...sent.keys()],['operation']);}
});

test('三段各支持0到100，只校验范围与总和；允许非对称比例',()=>{
 for(const [accelPercent,cruisePercent,decelPercent] of [[0,100,0],[100,0,0],[0,0,100],[80,10,10],[0,50,50],[50,0,50]])assert.doesNotThrow(()=>motionSettings({rpm:25,accelPercent,cruisePercent,decelPercent}));
 for(const [accelPercent,cruisePercent,decelPercent] of [[-1,101,0],[0,101,-1],[100,1,0],[0,0,0]])assert.throws(()=>motionSettings({rpm:25,accelPercent,cruisePercent,decelPercent}));
});


test('本机密码保存只校验状态，服务重建后恢复，未认证与保存失败不会假报成功',async()=>{
 let saved=null,calls=[];const store={load:async()=>saved,save:async value=>{saved=structuredClone(value);},clear:async()=>{saved=null;}};
 const requester=async input=>{calls.push(input);if(input.key==='wrong')throw Error('设备控制密码不正确');return {device:'JEF-SWING',protocol:1};};
 const credentials=createEsp32Credentials({store,requester});await credentials({operation:'save',address:'192.168.1.50',key:'synthetic-only'});assert(calls.every(c=>c.operation==='status'));
 const reopened=createEsp32Credentials({store,requester});assert.deepEqual((await reopened({operation:'read'})).connection,{address:'192.168.1.50',key:'synthetic-only'});
 await assert.rejects(reopened({operation:'save',address:'192.168.1.50',key:'wrong'}),/密码不正确/);assert.equal(saved.profiles[0].key,'synthetic-only');
 await reopened({operation:'forget'});assert.equal((await reopened({operation:'read'})).connection,null);
 const broken=createEsp32Credentials({store:{...store,save:async()=>{}},requester});await assert.rejects(broken({operation:'save',address:'192.168.1.50',key:'synthetic-only'}),/保存失败/);
});

test('取消记住优先于尚在认证的保存，非法地址和密码不持久化',async()=>{
 let saved=null,release;const store={load:async()=>saved,save:async value=>{saved=value;},clear:async()=>{saved=null;}};
 const credentials=createEsp32Credentials({store,requester:()=>new Promise(resolve=>{release=resolve;})});
 const pending=credentials({operation:'save',address:'192.168.1.50',key:'synthetic-only'});await credentials({operation:'forget'});release({device:'JEF-SWING',protocol:1});assert.equal((await pending).remembered,false);assert.equal(saved,null);
 for(const bad of [{address:'127.0.0.1',key:'synthetic-only'},{address:'192.168.1.50',key:''},{address:'192.168.1.50',key:'synthetic\r\ninvalid'}])await assert.rejects(credentials({operation:'save',...bad}));
});


test('Windows本机加密文件不含明文密码，新实例可从磁盘恢复', {skip:process.platform!=='win32'}, async()=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
 const {encryptedSessionStore}=await import('../app/src/secret-store.mjs');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'jef-esp32-credential-test-'));
 try{
  const name='connection.encrypted',requester=async input=>{assert.equal(input.operation,'status');return {device:'JEF-SWING',protocol:1};};
  const credentials=createEsp32Credentials({store:encryptedSessionStore(directory,name),requester});
  await credentials({operation:'save',address:'192.168.1.50',key:'synthetic-native-test-only'});
  const raw=await fs.readFile(path.join(directory,name),'utf8');assert(!raw.includes('synthetic-native-test-only'));assert(!raw.includes('192.168.1.50'));
  const reopened=createEsp32Credentials({store:encryptedSessionStore(directory,name),requester});assert.equal((await reopened({operation:'read'})).connection.key,'synthetic-native-test-only');
  const second=(await reopened({operation:'add',name:'验证模块'})).selectedId;await reopened({operation:'save',deviceId:second,address:'192.168.1.51',key:'second-native-only'});
  const multiRaw=await fs.readFile(path.join(directory,name),'utf8');assert(!multiRaw.includes('second-native-only'));assert(!multiRaw.includes('synthetic-native-test-only'));
  const restored=await createEsp32Credentials({store:encryptedSessionStore(directory,name),requester})({operation:'read'});assert.equal(restored.profiles.length,2);assert.equal(restored.selectedId,second);assert.equal(restored.connection.key,'second-native-only');
  await reopened({operation:'forget'});assert.equal((await reopened({operation:'read'})).connection,null);
 }finally{await fs.rmdir(directory);}
});


const gentleGroup={gentleEnabled:true,gentlePeriod:1,gentleFade:10,gentleStart:0,gentleRpm:100,gentleAccel:10000,gentleJerk:100000,gentleReturn:1};
test('柔和参数整组验证及精度，只有摇摆配置启动可以转发',async()=>{
 assert.deepEqual(gentleSettings({}),{});for(const period of [.1,.11,1,4.99,5])assert.equal(gentleSettings({...gentleGroup,gentlePeriod:period}).gentlePeriod,period);
 for(const bad of [{gentlePeriod:.09},{gentlePeriod:5.01},{gentlePeriod:1.001},{gentleEnabled:'true'},{gentleFade:0},{gentleStart:91},{gentleRpm:101},{gentleAccel:0},{gentleJerk:NaN},{gentleReturn:11}])assert.throws(()=>gentleSettings({...gentleGroup,...bad}));
 assert.throws(()=>gentleSettings({gentleEnabled:false}));assert.throws(()=>gentleSettings({...gentleGroup,gentleStart:30,swingAngle:20}));
 let sent;const fetcher=async(url,options)=>{sent=new URLSearchParams(options.body);return Response.json({device:'JEF-SWING',protocol:1});};
 const base={address:'192.168.1.50',key:'synthetic-only',...settings,...gentleGroup};
 for(const operation of ['configure','start']){await esp32Request({...base,operation},{fetcher});assert.equal(sent.get('gentlePeriod'),'1');assert.equal(sent.get('gentleRpm'),'100');}
 for(const operation of ['stop','emergency','reset','position']){await esp32Request({...base,operation,angle:20},{fetcher});assert(!sent.has('gentleEnabled'));}
});

test('脉冲参数仅传动命令转发，非法值在请求设备前拒绝',async()=>{
 let calls=0,sent;const fetcher=async(url,options)=>{calls++;sent=new URLSearchParams(options.body);return Response.json({device:'JEF-SWING',protocol:1});};const base={address:'192.168.1.50',key:'synthetic-only',operation:'gear',gearRatio:15};
 await esp32Request({...base,pulsesPerRev:800},{fetcher});assert.equal(sent.get('pulsesPerRev'),'800');
 for(const pulsesPerRev of [199,51201,400.1,'800',null,NaN])await assert.rejects(esp32Request({...base,pulsesPerRev},{fetcher}));assert.equal(calls,1);
 await esp32Request({...base,operation:'stop',pulsesPerRev:400},{fetcher});assert(!sent.has('pulsesPerRev'));
});

test('日志代理只读GET，游标与启动标识严格校验，不发送控制请求',async()=>{
 let calls=0;const fetcher=async(url,options)=>{calls++;assert.equal(url,'http://192.168.1.50/api/logs?after=12&boot=1234abcd');assert.equal(options.method,'GET');assert.equal(options.body,undefined);assert.equal(options.headers['X-Control-Key'],'synthetic');return Response.json({device:'JEF-SWING',protocol:1,entries:[]});};
 const input={address:'192.168.1.50',key:'synthetic',operation:'logs',after:12,boot:'1234abcd'};await esp32Request(input,{fetcher});
 for(const values of [{after:-1},{after:1.1},{after:4294967296},{after:'12'},{boot:'../api/control'},{boot:123},{boot:'1234ABCD'}])await assert.rejects(esp32Request({...input,...values},{fetcher}),/游标/);assert.equal(calls,1);
 await assert.rejects(esp32Request(input,{fetcher:async()=>Response.json({error:'设备控制密码不正确'},{status:401})}),/密码不正确/);
});


test('联网待机设置只转发已验证整数秒，状态保持设备真实睡眠和保护字段',async()=>{
 const requests=[],fetcher=async(url,options)=>{requests.push({url,options});return Response.json({device:'JEF-SWING',protocol:1,sleeping:true,sleepAfterSeconds:180,watchdogReady:true});};
 for(const seconds of [0,6,180,86400]){await esp32Request({address:'192.168.1.50',key:'synthetic',operation:'standby',sleepAfterSeconds:seconds},{fetcher});const body=new URLSearchParams(requests.at(-1).options.body);assert.equal(body.get('sleepAfterSeconds'),String(seconds));assert.equal(body.get('operation'),'standby');}
 for(const value of [-1,86401,1.5,NaN,Infinity,'180',null]){const before=requests.length;await assert.rejects(esp32Request({address:'192.168.1.50',key:'synthetic',operation:'standby',sleepAfterSeconds:value},{fetcher}),/待机时间/);assert.equal(requests.length,before);}
 const status=await esp32Request({address:'192.168.1.50',key:'synthetic',operation:'status'},{fetcher});assert.equal(status.bridgeVersion,7);assert.equal(status.sleeping,true);assert.equal(status.sleepAfterSeconds,180);assert.equal(status.watchdogReady,true);
});

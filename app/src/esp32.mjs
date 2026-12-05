import {isIP} from 'node:net';
import {randomUUID} from 'node:crypto';
import dgram from 'node:dgram';
import {networkInterfaces} from 'node:os';

// 只允许访问用户指定的局域网设备，不接受网址、重定向或任意代理路径。
export function deviceAddress(value){
  if(typeof value!=='string'||isIP(value)!==4)throw Error('请输入设备的局域网 IPv4 地址，例如 192.168.1.50');
  const [a,b,,d]=value.split('.').map(Number);
  if(!(a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168))||d===0||d===255)throw Error('仅支持家庭局域网中的设备地址');
  return value;
}
export function motionSettings(input){
  const {rpm,accelPercent,cruisePercent,decelPercent}=input;
  if(![rpm,accelPercent,cruisePercent,decelPercent].every(Number.isFinite))throw Error('速度和比例必须是有效数字');
  if(rpm<1||rpm>100)throw Error('输出轴速度范围为 1.0～100.0 RPM');
  if(Math.abs(rpm*10-Math.round(rpm*10))>.000001)throw Error('速度分辨率为 0.1 RPM，请最多填写一位小数');
  if(accelPercent<0||decelPercent<0||accelPercent>100||decelPercent>100||cruisePercent<0||cruisePercent>100)throw Error('每个阶段范围为 0～100%');
  if(Math.abs(accelPercent+cruisePercent+decelPercent-100)>.0001)throw Error('三个阶段的时间比例之和必须为 100%');
  return {rpm,accelPercent,cruisePercent,decelPercent};
}
// 新摆角参数可整组省略以兼容旧客户端；整组提供时严格验证。
export function swingSettings(input){
 const fields=['swingAngle','rampEnabled','rampStep'];
 if(!fields.some(name=>Object.hasOwn(input,name)))return {};
 const {swingAngle,rampEnabled,rampStep}=input;
 if(!Number.isFinite(swingAngle)||swingAngle<20||swingAngle>90||Math.abs(swingAngle*10-Math.round(swingAngle*10))>.000001)throw Error('单侧最大摆角范围为20～90°，最多一位小数');
 if(typeof rampEnabled!=='boolean')throw Error('幅度递增开关必须为布尔值');
 if(!Number.isInteger(rampStep)||rampStep<1||rampStep>10)throw Error('幅度递增步长必须为1～10°整数');
 return {swingAngle,rampEnabled,rampStep};
}
// 柔和模式参数整组提供；只有摇摆配置和启动可携带，旧客户端可省略。
export function gentleSettings(input){
 const fields=['gentleEnabled','gentlePeriod','gentleFade','gentleStart','gentleRpm','gentleAccel','gentleJerk','gentleReturn'];
 if(!fields.some(key=>Object.hasOwn(input,key)))return {};
 const {gentleEnabled,gentlePeriod,gentleFade,gentleStart,gentleRpm,gentleAccel,gentleJerk,gentleReturn}=input;
 if(typeof gentleEnabled!=='boolean'||!fields.slice(1).every(key=>Number.isFinite(input[key])))throw Error('请填写完整的柔和摇摆参数');
 if(gentlePeriod<.1||gentlePeriod>5||Math.abs(gentlePeriod*100-Math.round(gentlePeriod*100))>1e-6)throw Error('完整周期范围0.10～5.00秒，精度0.01秒');
 if(gentleFade<.1||gentleFade>120||gentleStart<0||gentleStart>90||gentleRpm<1||gentleRpm>100||gentleAccel<1||gentleAccel>100000||gentleJerk<1||gentleJerk>1000000||gentleReturn<.1||gentleReturn>10)throw Error('柔和模式参数超出允许范围');
 if(Number.isFinite(input.swingAngle)&&gentleStart>input.swingAngle)throw Error('起始幅度不能超过最大摆幅');
 return {gentleEnabled,gentlePeriod,gentleFade,gentleStart,gentleRpm,gentleAccel,gentleJerk,gentleReturn};
}
export async function esp32Request(input,{fetcher=fetch}={}){
  const address=deviceAddress(input.address),operation=input.operation;
  if(!['status','configure','start','stop','position','rotate','release','zero','gear','emergency','reset','logs','standby'].includes(operation))throw Error('不支持的设备操作');
  if(typeof input.key!=='string'||!input.key||input.key.length>128||/[\r\n\0]/.test(input.key))throw Error('请填写设备控制密码（固件中的 OTA_PASSWORD）');
  const body=['start','configure','position','rotate'].includes(operation)?{operation,...motionSettings(input)}:{operation};
  if(['configure','start'].includes(operation))Object.assign(body,swingSettings(input),gentleSettings(input));
  if(operation==='position'){
    if(!Number.isFinite(input.angle)||input.angle<0||input.angle>360)throw Error('指定角度范围为 0～360°');
    body.angle=input.angle;
  }
  if(operation==='rotate'){
    if(!Number.isFinite(input.duration)||input.duration<0.1||input.duration>3600)throw Error('持续时间范围为 0.1～3600 秒');
    if(![1,-1].includes(input.direction))throw Error('旋转方向无效');
    body.duration=input.duration;body.direction=input.direction;
  }
  if(operation==='gear'){
    if(!Number.isFinite(input.gearRatio)||input.gearRatio<1||input.gearRatio>50||Math.abs(input.gearRatio*1000-Math.round(input.gearRatio*1000))>.000001)throw Error('减速比范围为 1～50，最多三位小数');
    body.gearRatio=input.gearRatio;
    if(Object.hasOwn(input,'pulsesPerRev')){if(!Number.isInteger(input.pulsesPerRev)||input.pulsesPerRev<200||input.pulsesPerRev>51200)throw Error('每圈脉冲数须为200～51200的整数');body.pulsesPerRev=input.pulsesPerRev;}
  }
  if(operation==='standby'){
    if(!Number.isInteger(input.sleepAfterSeconds)||input.sleepAfterSeconds<0||input.sleepAfterSeconds>86400)throw Error('待机时间须为0～86400秒的整数，0表示禁用');
    body.sleepAfterSeconds=input.sleepAfterSeconds;
  }
  let logQuery='';
  if(operation==='logs'){
    const after=input.after??0,boot=input.boot??'';
    if(!Number.isInteger(after)||after<0||after>4294967295||typeof boot!=='string'||(boot&&!/^[0-9a-f]{8}$/.test(boot)))throw Error('日志游标无效');
    logQuery='?'+new URLSearchParams({after:String(after),...(boot?{boot}:{})});
  }
  const readOnly=operation==='status'||operation==='logs';
  let response;
  try{response=await fetcher(`http://${address}${operation==='logs'?'/api/logs'+logQuery:operation==='status'?'/api/status':'/api/control'}`,{method:readOnly?'GET':'POST',headers:{'X-Control-Key':input.key,...(!readOnly?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(readOnly?{}:{body:new URLSearchParams(body).toString()}),redirect:'error',signal:AbortSignal.timeout(4000)});}catch{throw Error(operation==='logs'?'设备日志暂不可用，请检查连接后重试':operation==='status'?'未连接到设备：请检查 IP、同一局域网以及是否已烧录面板版固件':'设备请求未确认，请先刷新状态核实；不要连续重复启动');}
  const reader=response.body?.getReader();let text='';
  if(reader){const decoder=new TextDecoder();let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768)throw Error('设备响应过大');text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}}
  else text=await response.text();
  if(response.status===401)throw Error('设备控制密码不正确');
  let data;try{data=JSON.parse(text);}catch{throw Error('设备响应不是面板协议，请检查 IP 或更新固件');}
  if(!response.ok)throw Error(data.error||'设备未接受请求');
  if(data.device!=='JEF-SWING'||data.protocol!==1)throw Error('设备协议不匹配，请烧录配套面板固件');
  return operation==='status'?{...data,bridgeVersion:7}:data;
}

// 发现局域网ArduinoOTA公告，不读取密码、不发送运动命令；密码连接后才确认控制协议。
export function mdnsQuery(name,type=12){
 const labels=name.replace(/\.$/,'').split('.');
 if(labels.some(label=>!label||Buffer.byteLength(label)>63)||Buffer.byteLength(name)>253)throw Error('无效的发现名称');
 const header=Buffer.alloc(12);header.writeUInt16BE(1,4);
 const tail=Buffer.alloc(5);tail.writeUInt16BE(type,1);tail.writeUInt16BE(0x8001,3);
 return Buffer.concat([header,...labels.flatMap(label=>{const data=Buffer.from(label);return [Buffer.from([data.length]),data];}),tail]);
}
export function parseMdnsPacket(packet){
 if(!Buffer.isBuffer(packet)||packet.length<12||packet.length>9000)throw Error('无效的发现数据');
 function nameAt(start,visited=new Set()){
  let offset=start,next=start,parts=[],jumped=false;
  for(let count=0;count<128;count++){
   if(offset>=packet.length||visited.has(offset))throw Error('发现名称越界或循环');visited.add(offset);
   const size=packet[offset++];
   if((size&0xc0)===0xc0){if(offset>=packet.length)throw Error('无效压缩指针');const target=((size&0x3f)<<8)|packet[offset++];if(!jumped)next=offset;jumped=true;offset=target;continue;}
   if(size&0xc0||size>63||offset+size>packet.length)throw Error('无效名称长度');
   if(!size)return {name:parts.join('.'),next:jumped?next:offset};
   parts.push(packet.subarray(offset,offset+size).toString('utf8'));offset+=size;if(!jumped)next=offset;
  }
  throw Error('发现名称过长');
 }
 const questions=packet.readUInt16BE(4),count=packet.readUInt16BE(6)+packet.readUInt16BE(8)+packet.readUInt16BE(10);if(questions>64||count>256)throw Error('发现记录过多');
 let offset=12;for(let n=0;n<questions;n++){offset=nameAt(offset).next+4;if(offset>packet.length)throw Error('问题越界');}
 const records=[];
 for(let n=0;n<count;n++){
  const label=nameAt(offset);offset=label.next;if(offset+10>packet.length)throw Error('记录越界');
  const type=packet.readUInt16BE(offset),ttl=packet.readUInt32BE(offset+4),length=packet.readUInt16BE(offset+8),start=offset+10,end=start+length;offset=end;if(end>packet.length)throw Error('记录数据越界');
  const record={name:label.name,type,ttl};
  if(type===1&&length===4)record.address=[...packet.subarray(start,end)].join('.');
  else if(type===12){const target=nameAt(start);if(target.next>end)throw Error('指针记录越界');record.target=target.name;}
  else if(type===33&&length>=7){record.port=packet.readUInt16BE(start+4);const target=nameAt(start+6);if(target.next>end)throw Error('服务记录越界');record.target=target.name;}
  else if(type===16){record.txt={};for(let cursor=start;cursor<end;){const size=packet[cursor++];if(cursor+size>end)throw Error('文本记录越界');const text=packet.subarray(cursor,cursor+size).toString('utf8');cursor+=size;const eq=text.indexOf('=');if(eq>0)record.txt[text.slice(0,eq)]=text.slice(eq+1);}}
  records.push(record);
 }
 return records;
}
export function discoveredDevices(records){
 const service='_arduino._tcp.local',lower=value=>String(value||'').toLowerCase(),instances=new Set();
 for(const record of records){if(record.ttl===0)continue;if(record.type===12&&lower(record.name)===service)instances.add(lower(record.target));if(record.type===33&&lower(record.name).endsWith('.'+service))instances.add(lower(record.name));}
 const result=new Map();
 for(const instance of instances){
  const srv=records.find(record=>record.ttl!==0&&record.type===33&&lower(record.name)===instance);if(!srv)continue;
  const txt=records.find(record=>record.ttl!==0&&record.type===16&&lower(record.name)===instance)?.txt||{};
  for(const record of records){
   if(record.ttl===0||record.type!==1||lower(record.name)!==lower(srv.target))continue;
   let address;try{address=deviceAddress(record.address);}catch{continue;}
   const label=String(srv.target||instance).replace(/\.local\.?$/i,'').replace(/[\x00-\x1f\x7f]/g,'').slice(0,64);
   result.set(address,{address,name:label||'ESP32设备',board:String(txt.board||'').slice(0,64),source:'ArduinoOTA',verified:false});
  }
 }
 return [...result.values()].slice(0,32).sort((a,b)=>a.address.localeCompare(b.address,undefined,{numeric:true}));
}
let discoveryInFlight=null;
export function discoverEsp32({durationMs=5500,socketFactory=()=>dgram.createSocket('udp4'),interfaces=networkInterfaces}={}){
 if(discoveryInFlight)return discoveryInFlight;
 discoveryInFlight=new Promise((resolve,reject)=>{
  const addresses=[...new Set(Object.values(interfaces()).flat().filter(Boolean).filter(info=>!info.internal&&(info.family==='IPv4'||info.family===4)).map(info=>info.address).filter(address=>{try{deviceAddress(address);return true;}catch{return false;}}))];
  if(!addresses.length){reject(Error('未找到家庭局域网接口，请确认电脑已连接路由器'));return;}
  const socket=socketFactory(),records=[],queried=new Set();let timer,retry,finished=false;
  const finish=error=>{if(finished)return;finished=true;clearTimeout(timer);clearTimeout(retry);try{socket.close();}catch{}if(error)reject(Error('局域网发现失败，请检查防火墙或继续手动添加IP'));else resolve(discoveredDevices(records));};
  function send(name,type=12,repeat=false){
   const id=name.toLowerCase()+'/'+type;if(queried.size>=48||(!repeat&&queried.has(id)))return;queried.add(id);
   let message;try{message=mdnsQuery(name,type);}catch{return;}
   for(const address of addresses){try{socket.setMulticastInterface(address);socket.send(message,5353,'224.0.0.251',()=>{});}catch{}}
  }
  socket.on('error',()=>finish(true));
  socket.on('message',packet=>{
   let incoming;try{incoming=parseMdnsPacket(packet);}catch{return;}
   if(records.length+incoming.length>1024)return;records.push(...incoming);
   for(const record of incoming){if(record.ttl===0)continue;if(record.type===12&&record.name.toLowerCase()==='_arduino._tcp.local'&&record.target?.toLowerCase().endsWith('._arduino._tcp.local')){send(record.target,33);send(record.target,16);}if(record.type===33&&record.name.toLowerCase().endsWith('._arduino._tcp.local')&&record.target?.toLowerCase().endsWith('.local'))send(record.target,1);}
  });
  socket.bind(0,'0.0.0.0',()=>{if(finished)return;try{socket.setMulticastTTL(1);}catch{}send('_arduino._tcp.local');retry=setTimeout(()=>send('_arduino._tcp.local',12,true),Math.min(2000,durationMs/2));timer=setTimeout(()=>finish(false),durationMs);});
 });
 discoveryInFlight=discoveryInFlight.finally(()=>{discoveryInFlight=null;});return discoveryInFlight;
}

// 所有设备共用独立的本机加密文件，切换与重命名不访问设备。
export function createEsp32Credentials({store,requester=esp32Request,discoverer=discoverEsp32}){
  let revision=0,tail=Promise.resolve();const deviceRevisions=new Map();
  const enqueue=action=>{const pending=tail.then(action);tail=pending.catch(()=>{});return pending;};
  function connection(value){
    const address=deviceAddress(value.address),key=value.key;
    if(typeof key!=='string'||!key||key.length>128||/[\r\n\0]/.test(key))throw Error('无效的设备密码');
    return {address,key};
  }
  function name(value){if(typeof value!=='string'||!value.trim()||value.trim().length>40||/[\x00-\x1f\x7f]/.test(value))throw Error('设备名称请输入1～40个字符');return value.trim();}
  async function load(){
    const value=await store.load();
    if(!value)return {kind:'JEF.esp32.devices.v2',selectedId:'',profiles:[]};
    if(value.kind==='JEF.esp32.connection.v1')return {kind:'JEF.esp32.devices.v2',selectedId:'legacy-default',profiles:[{id:'legacy-default',name:'默认设备',...connection(value)}]};
    if(value.kind!=='JEF.esp32.devices.v2'||!Array.isArray(value.profiles)||value.profiles.length>32)throw Error('设备列表格式异常');
    const ids=new Set(),profiles=value.profiles.map(profile=>{
      if(typeof profile.id!=='string'||!/^[a-zA-Z0-9-]{1,64}$/.test(profile.id)||ids.has(profile.id))throw Error('设备记录格式异常');
      ids.add(profile.id);const address=profile.address?deviceAddress(profile.address):'',key=profile.key||'';
      if(key)connection({address,key});
      return {id:profile.id,name:name(profile.name),address,key};
    });
    return {kind:'JEF.esp32.devices.v2',selectedId:ids.has(value.selectedId)?value.selectedId:profiles[0]?.id||'',profiles};
  }
  function response(value){const selected=value.profiles.find(p=>p.id===value.selectedId);return {protocol:1,profileVersion:2,discoveryVersion:1,selectedId:value.selectedId,profiles:value.profiles,connection:selected?.key?{address:selected.address,key:selected.key}:null};}
  function selected(value,id){const profile=value.profiles.find(p=>p.id===id);if(!profile)throw Error('设备不存在，请刷新列表');return profile;}
  async function persist(value){await store.save(value);const check=await load();if(JSON.stringify(check)!==JSON.stringify(value))throw Error('保存校验失败');return check;}
  return async input=>{
    if(!input||!['read','save','forget','add','rename','select','scan'].includes(input.operation))throw Error('不支持的密码保存操作');
    if(input.operation==='scan')return {protocol:1,devices:await discoverer()};
    if(input.operation==='read'){
      try{return await enqueue(async()=>response(await load()));}
      catch{throw Error('无法读取本机保存的设备密码，请重新输入后连接');}
    }
    if(input.operation==='forget'){
      if(input.deviceId)deviceRevisions.set(input.deviceId,(deviceRevisions.get(input.deviceId)||0)+1);else revision++;
      return enqueue(async()=>{try{
        if(!input.deviceId){await store.clear();return {...response(await load()),remembered:false};}
        const value=await load(),profile=selected(value,input.deviceId);profile.key='';
        return {...response(await persist(value)),remembered:false};
      }catch{throw Error('本机密码尚未清除，请稍后重试');}});
    }
    if(['add','rename','select'].includes(input.operation))return enqueue(async()=>{
      const value=await load();
      if(input.operation==='add'){
        if(value.profiles.length>=32)throw Error('最多保存32台设备');
        const profile={id:randomUUID(),name:name(input.name),address:input.address?deviceAddress(input.address):'',key:''};value.profiles.push(profile);value.selectedId=profile.id;
      }else{
        const profile=selected(value,input.deviceId);
        if(input.operation==='rename')profile.name=name(input.name);
        else value.selectedId=profile.id;
      }
      return response(await persist(value));
    });
    const candidate=connection(input),epoch=revision,deviceEpoch=deviceRevisions.get(input.deviceId)||0;
    const label=input.name===undefined?undefined:name(input.name);
    if(input.deviceId)await enqueue(async()=>selected(await load(),input.deviceId));
    await requester({...candidate,operation:'status'});
    return enqueue(async()=>{
      if(epoch!==revision||deviceEpoch!==(deviceRevisions.get(input.deviceId)||0))return {protocol:1,remembered:false};
      try{
        const value=await load();let profile;
        if(input.deviceId)profile=selected(value,input.deviceId);
        else profile=value.profiles.find(p=>p.address===candidate.address);
        if(!profile){if(value.profiles.length>=32)throw Error('设备数量超限');profile={id:randomUUID(),name:label||'默认设备',...candidate};value.profiles.push(profile);}
        Object.assign(profile,candidate);if(label!==undefined)profile.name=label;
        if(!value.selectedId)value.selectedId=profile.id;
        return {...response(await persist(value)),remembered:true,address:candidate.address,deviceId:profile.id};
      }catch{throw Error('本机密码保存失败，尚未记住；请重新连接后重试');}
    });
  };
}

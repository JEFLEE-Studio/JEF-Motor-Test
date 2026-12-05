import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import vm from 'node:vm';import {createRequire} from 'node:module';const {parseDocument}=createRequire('D:/JEF Assistant/package.json')('htmlparser2');

import {completeRatios,dragRatios,handleBounds} from '../app/public/esp32-profile.js';
import {createEsp32Credentials} from '../app/src/esp32.mjs';

const source=(await fs.readFile(new URL('../app/public/esp32.js',import.meta.url),'utf8')).replace(/^import[^\n]+\n/,'');

// 无浏览器的界面逻辑验证，使用合成设备；不访问真实模块或运行电机。

function fixture(initial={},remote={available:false,saved:null},storageOptions={}){

 const elements=new Map(),requests=[],credentialRequests=[],stored=new Map(Object.entries(initial)),handlers={},timers=[];const cleared=new Set(),storage={failWrites:false,...storageOptions};let requestError='',requestGate=null;let status={device:'JEF-SWING',protocol:1,bridgeVersion:2,firmware:'panel-2',maxRpm:100,state:'idle',rpm:25,commandRpm:0,angle:0,accelPercent:40,cruisePercent:20,decelPercent:40,driverEnabled:false,lastCommandId:0,commandError:'',pending:null};

 class Element{

  set value(v){this._value=String(v);}get value(){return this._value;}

  constructor(attrs={}){this.attrs={...attrs};this.value=attrs.value||'';this.disabled=false;this.checked='checked'in attrs;this.style={};this.dataset={};this.events={};this.textContent='';for(const [k,v]of Object.entries(attrs))if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=v;}

  set innerHTML(value){this.html=value;const walk=n=>{if(n.attribs){const e=new Element(n.attribs);if(n.attribs.id)elements.set(n.attribs.id,e);if(n.attribs['data-esp-rpm'])gears.push(e);}for(const c of n.children||[])walk(c);};walk(parseDocument(value));}

  querySelectorAll(selector){if(selector==='[data-esp-help]')return [...elements.values()].filter(e=>Object.hasOwn(e.attrs,'data-esp-help'));return gears;}setAttribute(k,v){this.attrs[k]=v;}addEventListener(k,fn){this.events[k]=fn;}

  click(){if(!this.disabled)return this.onclick?.();}

  setPointerCapture(id){this.pointerId=id;}hasPointerCapture(id){return this.pointerId===id;}releasePointerCapture(){this.pointerId=null;}

  getScreenCTM(){return {inverse:()=>({})};}

 }

 const gears=[],root=new Element(),overview=new Element();overview.dataset.view='esp32';elements.set('esp32Root',root);elements.set('overview',overview);

 const context={completeRatios,dragRatios,handleBounds,DOMPoint:class{constructor(x,y){this.x=x;this.y=y;}matrixTransform(){return this;}},document:{getElementById:id=>elements.get(id),hidden:false,addEventListener(k,fn){handlers[k]=fn;}},localStorage:{getItem:k=>{if(storage.failReads)throw Error('storage disabled');return stored.get(k)||null;},setItem:(k,v)=>{if(storage.failWrites)throw Error('storage disabled');stored.set(k,v);},removeItem:k=>{if(storage.failWrites)throw Error('storage disabled');stored.delete(k);}},confirm:()=>true,AbortController,AbortSignal,Date:class extends Date{static now(){return storage.now??Date.now();}},console,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length;},clearTimeout(id){cleared.add(id);},fetch:async(_url,options)=>{if(_url==='/release-info.json')return Response.json({version:storage.releaseVersion||'1.30.3',motorPanelVersion:storage.motorReleaseVersion||storage.releaseVersion||'1.30.3'});const input=JSON.parse(options.body);if(_url==='/api/esp32/connection'){credentialRequests.push(input);if(remote.gate)await remote.gate;if(remote.service){try{return Response.json(await remote.service(input));}catch(error){return Response.json({error:error.message},{status:400});}}if(!remote.available)return Response.json({error:'Not found'},{status:404});if(input.operation==='read')return Response.json({protocol:1,connection:remote.saved});if(input.operation==='forget'){remote.saved=null;return Response.json({protocol:1,remembered:false});}if(remote.failSave)return Response.json({error:'本机密码保存失败，尚未记住'},{status:400});remote.saved={address:input.address,key:input.key};return Response.json({protocol:1,remembered:true,address:input.address});}requests.push(input);if(input.operation!=='status'&&requestGate)await requestGate;if(requestError)return Response.json({error:requestError},{status:503});if(input.operation==='logs'){if(storage.logGate)await storage.logGate;if(storage.logError)return Response.json({error:storage.logError},{status:503});return Response.json(storage.logResponse??{device:'JEF-SWING',protocol:1,bootId:'1234abcd',firstId:0,lastId:0,nextAfter:0,more:false,lost:0,queueDropped:0,entries:[]});}if(input.operation==='status'){if(storage.statusGate)await storage.statusGate;return Response.json(status);}status={...status,lastCommandId:requests.length};return Response.json({device:'JEF-SWING',protocol:1,commandId:status.lastCommandId,message:'合成设备已接收'});},addEventListener(k,fn){handlers[k]=fn;}};context.window=context;

 vm.runInNewContext(source,context);

 const el=id=>elements.get(id),connect=async()=>{if(el('espConnect').dataset.state==='connected')el('espConnect').click();el('espAddress').value='192.168.1.50';el('espKey').value='synthetic-only';await el('espConnectForm').onsubmit({preventDefault(){}});};

 return {prompt:answer=>{context.prompt=()=>answer;},el,gears,requests,credentialRequests,stored,connect,ready:()=>new Promise(setImmediate),handlers,timers,cleared,document:context.document,storage,setRequestGate:gate=>{requestGate=gate;},setRequestError:error=>{requestError=error;},setStatus:s=>{status={...status,...s};}};

}

test('未选择记住密码时仅读取状态、不启动，五档均映射正确且密码不持久化',async()=>{

 const f=fixture();f.el('espRemember').checked=false;assert(f.el('espStart').disabled);await f.connect();assert.equal(f.el('espConnection').textContent,'设备已连接');assert.deepEqual(f.requests.map(r=>r.operation),['status']);

 for(const [i,rpm]of [25,30,35,40,45].entries()){f.gears[i].click();await new Promise(setImmediate);const command=f.requests.findLast(r=>r.operation==='configure');assert.equal(command.rpm,rpm);assert.equal(command.accelPercent,40);}

 assert.equal(f.el('espKey').value,'');assert(!JSON.stringify([...f.stored]).includes('synthetic-only'));assert.equal(f.stored.get('jef.esp32.address'),'192.168.1.50');

});

test('自定义速度与比例，错误比例阻止启动但不能阻止回零',async()=>{

 const f=fixture();await f.connect();f.el('espRpm').value='27.5';f.el('espAccel').value='45';f.el('espCruise').value='10';f.el('espDecel').value='45';f.el('espRpm').oninput();await f.el('espApply').click();assert.equal(f.requests.findLast(r=>r.operation==='configure').rpm,27.5);

 f.el('espCruise').value='80';f.el('espCruise').oninput();assert(f.el('espStart').disabled&&f.el('espApply').disabled);assert(!f.el('espStop').disabled);await f.el('espStop').click();assert.equal(f.requests.findLast(r=>r.operation!=='status').operation,'stop');

});

test('回零状态禁止选档，断开面板不会自动停机，重新连接不启动',async()=>{

 const f=fixture();await f.connect();f.setStatus({state:'returning'});await f.el('espRead').click();assert(f.el('espStart').disabled&&f.gears.every(g=>g.disabled));const before=f.requests.length;f.el('espConnect').click();assert.equal(f.requests.length,before);assert(f.el('espStop').disabled);assert.match(f.el('espNotice').textContent,/不会因此改变/);await f.connect();assert(f.requests.every(r=>r.operation==='status'));

});

test('输入两项自动补齐第三项，可切换自动计算阶段；错误输入保持可见',async()=>{

 const f=fixture();await f.connect();assert(f.el('espDecel').readOnly);

 f.el('espAccel').value='35';f.el('espCruise').value='25';f.el('espCruise').oninput();assert.equal(f.el('espDecel').value,'40');assert(!f.el('espApply').disabled);

 f.el('espAutoPhase').value='cruise';f.el('espAutoPhase').onchange();assert(f.el('espCruise').readOnly&&!f.el('espDecel').readOnly);

 f.el('espAccel').value='45';f.el('espDecel').value='45';f.el('espDecel').oninput();assert.equal(f.el('espCruise').value,'10');

 f.el('espAccel').value='';f.el('espAccel').oninput();assert.equal(f.el('espCruise').value,'');assert(f.el('espStart').disabled);

});

test('拖动曲线过程只预览，松开自动应用，停止时不自动启动',async()=>{

 const f=fixture();await f.connect();const before=f.requests.length,curve=f.el('espCurve'),event={pointerId:1,pointerType:'mouse',button:0,preventDefault(){}};

 f.el('espAccelHandle').onpointerdown(event);curve.onpointermove({...event,clientX:500,clientY:25});curve.onpointerup({...event,type:'pointerup'});await new Promise(setImmediate);

 assert.equal(f.el('espAccel').value,'50');assert.equal(f.el('espCruise').value,'10');assert.equal(f.el('espDecel').value,'40');

 f.el('espDecelHandle').onkeydown({key:'ArrowRight',shiftKey:false,preventDefault(){}});assert.equal(f.el('espDecel').value,'39');assert.equal(f.el('espCruise').value,'11');assert.equal(f.requests.filter(r=>r.operation==='configure').length,1);assert(!f.requests.some(r=>r.operation==='start'));assert(f.requests.length>before);

 assert(!source.match(/<svg id="espCurve"[\s\S]*?<\/svg>/)[0].includes('<text'),'时间曲线端点文字不再通过SVG缩放');

});

test('新固件支持1到100且只允许一位小数，旧固件明确提示升级',async()=>{

 const f=fixture();await f.connect();for(const rpm of ['1.0','1.1','99.9','100.0']){f.el('espRpm').value=rpm;f.el('espRpm').oninput();assert(!f.el('espApply').disabled);}

 for(const rpm of ['0.9','100.1','50.01']){f.el('espRpm').value=rpm;f.el('espRpm').oninput();assert(f.el('espApply').disabled);}

 f.setStatus({maxRpm:45,firmware:'panel-1'});await f.el('espRead').click();f.el('espRpm').value='50';f.el('espRpm').oninput();assert(f.el('espApply').disabled);assert.match(f.el('espValidation').textContent,/固件/);

});

test('状态轮询目标100毫秒，不重叠请求，隐藏页面不继续安排轮询',async()=>{

 const f=fixture();await f.connect();f.el('espConnectForm').events.submit();assert.equal(f.timers.at(-1).ms,100);

 await f.timers.at(-1).fn();assert(f.timers.at(-1).ms>=0&&f.timers.at(-1).ms<=100);

 const count=f.timers.length;f.document.hidden=true;f.handlers.visibilitychange();assert.equal(f.timers.length,count);

});



test('指定角度拖动实时发送与回车提交，各模式独立速度',async()=>{

 const f=fixture();f.setStatus({capabilities:['position','rotate','gearRatio'],gearRatio:15,zeroValid:true});await f.connect();

 assert(!f.el('espPositionGo').disabled);const before=f.requests.length;

 f.el('espAngleSlider').value='123.4';f.el('espAngleSlider').oninput();assert.equal(f.el('espTargetAngle').value,'123.4');assert.equal(f.requests.length,before);

 f.el('espPositionRpm').value='12.3';await f.timers.at(-1).fn();await new Promise(setImmediate);

 let cmd=f.requests.findLast(r=>r.operation!=='status');assert.equal(cmd.operation,'position');assert.equal(cmd.angle,123.4);assert.equal(cmd.rpm,12.3);

 f.el('espTargetAngle').value='360';f.el('espTargetAngle').onkeydown({key:'Enter',preventDefault(){}});await new Promise(setImmediate);assert.equal(f.requests.findLast(r=>r.operation==='position').angle,360);

 f.el('espRotateRpm').value='33.3';f.el('espDuration').value='60';f.el('espDirection').value='-1';await f.el('espRotateGo').click();cmd=f.requests.findLast(r=>r.operation==='rotate');assert.equal(cmd.rpm,33.3);assert.equal(cmd.duration,60);assert.equal(cmd.direction,-1);

});

test('减速比仅回零脱机后可设置；旧固件禁用新模式，校准未确认时禁止启动',async()=>{

 const f=fixture();await f.connect();assert(f.el('espPositionGo').disabled&&f.el('espGearApply').disabled);

 f.setStatus({capabilities:['position','rotate','gearRatio','calibrate'],gearRatio:15,zeroValid:true});await f.el('espRead').click();assert(!f.el('espGearApply').disabled);

 f.el('espGearRatio').value='20.125';await f.el('espGearApply').click();assert.equal(f.requests.findLast(r=>r.operation==='gear').gearRatio,20.125);

 for(const s of [{state:'swing',angle:20,driverEnabled:true},{state:'idle',angle:360,driverEnabled:true},{state:'idle',angle:0,driverEnabled:true}]){f.setStatus(s);await f.el('espRead').click();assert(f.el('espGearApply').disabled);}

 f.setStatus({state:'idle',angle:0,driverEnabled:false,zeroValid:false});await f.el('espRead').click();assert(f.el('espStart').disabled&&f.el('espPositionGo').disabled&&f.el('espRotateGo').disabled);assert(!f.el('espZero').disabled,f.el('espNotice').textContent+' / '+f.el('espModeNotice').textContent);

});



test('生产入口不依赖新增静态文件，旧后台资源清单也能加载曲线和面板',async()=>{

 assert(!source.includes("from './esp32-profile.js'"));

 const helpers=(await fs.readFile(new URL('../app/public/esp32-profile.js',import.meta.url),'utf8')).replaceAll('export ','');

 assert(source.replace(/\r\n/g,'\n').includes(helpers.replace(/\r\n/g,'\n')),'入口内的曲线工具必须与独立数学测试源保持一致');

 const f=fixture();await f.connect();assert.equal(f.el('espConnection').textContent,'设备已连接');

});



test('面板接受0到100的三阶段极值及非对称曲线',async()=>{

 const f=fixture();await f.connect();

 for(const [a,c,d]of [[0,100,0],[100,0,0],[0,0,100],[80,10,10]]){f.el('espAccel').value=a;f.el('espCruise').value=c;f.el('espDecel').value=d;f.el('espRpm').oninput();assert(!f.el('espApply').disabled);await f.el('espApply').click();const sent=f.requests.findLast(r=>r.operation==='configure');assert.equal(sent.accelPercent,a);assert.equal(sent.decelPercent,d);}

});



test('旋转窗口单位与方向清晰，预览按三阶段时间面积计算且改参数不自动启动',async()=>{

 const f=fixture();assert.equal(f.el('espRotationSummary').textContent,'正转 · 10 秒 · 最高 35 RPM');assert.equal(f.el('espRotationTurns').textContent,'约 4.08 圈');

 f.el('espReverse').click();assert.equal(f.el('espDirection').value,'-1');assert.equal(f.el('espReverse').attrs['aria-pressed'],'true');assert.match(f.el('espRotationSummary').textContent,/反转/);

 f.el('espDuration').value='20';f.el('espDuration').oninput();assert.equal(f.el('espRotationTurns').textContent,'约 8.17 圈');assert.equal(f.el('espRotationAccelTime').textContent,'加速 6 秒');assert.equal(f.requests.length,0);

});

test('急停不受无效表单限制，旧固件禁用，支持时只发送急停指令',async()=>{

 const f=fixture();await f.connect();assert(f.el('espEmergency').disabled);

 f.setStatus({capabilities:['position','emergencyStop'],zeroValid:true});await f.el('espRead').click();assert(!f.el('espEmergency').disabled);

 f.el('espRpm').value='';f.el('espAccel').value='bad';f.el('espRpm').oninput();assert(!f.el('espEmergency').disabled);await f.el('espEmergency').click();

 const last=f.requests.findLast(r=>r.operation!=='status');assert.equal(last.operation,'emergency');assert.equal(last.rpm,undefined);

 f.setStatus({bridgeVersion:undefined});await f.el('espRead').click();assert(f.el('espEmergency').disabled&&f.el('espRotateGo').disabled);assert.match(f.el('espModeNotice').textContent,/重启后台/);

});

test('拖动角度合并最新目标，不等松手；急停取消尚未发送的角度目标',async()=>{

 const f=fixture();f.setStatus({capabilities:['position','rotate','emergencyStop'],zeroValid:true});await f.connect();

 for(const angle of [10,20,30]){f.el('espAngleSlider').value=angle;f.el('espAngleSlider').oninput();}

 const timer=f.timers.at(-1);assert.equal(timer.ms,80);await timer.fn();assert.equal(f.requests.filter(r=>r.operation==='position').length,1);assert.equal(f.requests.findLast(r=>r.operation==='position').angle,30);

 f.el('espAngleSlider').value=45;f.el('espAngleSlider').oninput();const timerId=f.timers.length;await f.el('espEmergency').click();assert(f.cleared.has(timerId));

});



test('复位按钮不依赖当前表单，回零完成后才恢复35及30/40/30且不启动',async()=>{

 const f=fixture();f.setStatus({capabilities:['position','reset','resetDefaults','emergencyStop'],zeroValid:true});await f.connect();f.el('espRpm').value='';await f.el('espReset').click();assert.equal(f.requests.findLast(r=>r.operation!=='status').operation,'reset');

 f.setStatus({state:'returning',angle:12,resetPending:true});await f.el('espRead').click();assert.equal(f.el('espRpm').value,'25');

 f.setStatus({state:'idle',angle:0,resetPending:false,gearRatio:15,swingAngle:78,rampStep:5,rampEnabled:false,rpm:35,accelPercent:30,cruisePercent:40,decelPercent:30});await f.el('espRead').click();assert.equal(f.el('espRpm').value,'35');assert.equal(f.el('espRotateRpm').value,'35');assert.equal(f.el('espAccel').value,'30');assert(!f.requests.some(r=>r.operation==='start'));

});





test('紧凑面板三模式并排保留全部控件，回零与急停不藏在模式内',()=>{

 const f=fixture(),doc=parseDocument(f.el('esp32Root').html),parents=new Map(),ids=new Map();

 function walk(n,parent){if(n.attribs?.id){assert(!ids.has(n.attribs.id),'控件标识不能重复');ids.set(n.attribs.id,n);}parents.set(n,parent);for(const c of n.children||[])walk(c,n);}walk(doc,null);

 const within=(id,cls)=>{for(let n=ids.get(id);n;n=parents.get(n))if((n.attribs?.class||'').split(' ').includes(cls))return true;return false;};

 for(const id of ['espStart','espPositionGo','espRotateGo'])assert(within(id,'esp-modes-row'));

 for(const id of ['espStop','espEmergency','espReset'])assert(!within(id,'esp-modes-row'));

 const advanced=[...parents.keys()].find(n=>n.name==='details');assert(advanced&&!('open'in advanced.attribs));

 for(const id of ['espGearRatio','espZero'])assert(within(id,'esp-advanced'));

 assert(!source.includes('role="tablist"'),'三模式同时显示，不再使用模式标签页');

});





test('旧后台与旧固件分别说明升级原因，固件有模式能力时仍不能误报已就绪',async()=>{

 const f=fixture();f.setStatus({bridgeVersion:undefined,codeVersion:'1.8.1',capabilities:['position','rotate','calibrate','gearRatio'],zeroValid:true});await f.connect();

 assert(f.el('espPositionGo').disabled&&f.el('espRotateGo').disabled&&f.el('espReset').disabled&&f.el('espEmergency').disabled);

 assert.match(f.el('espPositionReason').textContent,/重启 JEF assistant 后台/);assert.match(f.el('espRotateReason').textContent,/重启 JEF assistant 后台/);

 assert.match(f.el('espEmergencyReason').textContent,/v1.17.3/);assert.equal(f.el('espRotateStatus').textContent,'待重启后台');assert.match(f.el('espVersions').textContent,/1.8.1.*待重启/);

 f.setStatus({bridgeVersion:2});await f.el('espRead').click();assert(!f.el('espPositionGo').disabled&&!f.el('espRotateGo').disabled);assert(f.el('espReset').disabled&&f.el('espEmergency').disabled);

 assert(f.el('espPositionReason').hidden&&f.el('espRotateReason').hidden);assert.equal(f.el('espRotateStatus').textContent,'已就绪');assert.match(f.el('espEmergencyReason').textContent,/上传 v1.17.3 固件/);

 f.setStatus({codeVersion:'1.9.0',capabilities:['position','rotate','calibrate','gearRatio','reset','resetDefaults','emergencyStop']});await f.el('espRead').click();assert(!f.el('espReset').disabled&&!f.el('espEmergency').disabled);assert(f.el('espEmergencyReason').hidden);

 assert(f.requests.every(r=>r.operation==='status'),'检查版本和就绪状态不能启动或停止真实电机');

});



test('角度与旋转各自判断能力，零点失效阻止运动和复位但不阻止急停',async()=>{

 const f=fixture();f.setStatus({capabilities:['rotate','reset','resetDefaults','emergencyStop'],zeroValid:true});await f.connect();assert(f.el('espPositionGo').disabled);assert(!f.el('espRotateGo').disabled);assert.match(f.el('espPositionReason').textContent,/上传/);

 f.setStatus({capabilities:['position','reset','resetDefaults','emergencyStop'],zeroValid:true});await f.el('espRead').click();assert(!f.el('espPositionGo').disabled);assert(f.el('espRotateGo').disabled);assert.equal(f.el('espRotateStatus').textContent,'待更新固件');

 f.setStatus({capabilities:['position','rotate','calibrate','reset','resetDefaults','emergencyStop'],zeroValid:false});await f.el('espRead').click();assert(f.el('espPositionGo').disabled&&f.el('espRotateGo').disabled&&f.el('espReset').disabled);assert(!f.el('espEmergency').disabled);assert.match(f.el('espPositionReason').textContent,/零点待校准/);

});





test('成功后记住设备密码，刷新和断开重连可复用，但不自动请求或启动',async()=>{

 const f=fixture();assert(f.el('espRemember').checked);await f.connect();

 const saved=JSON.parse(f.stored.get('jef.esp32.connection.v1'));assert.equal(saved.address,'192.168.1.50');assert.equal(saved.key,'synthetic-only');

 f.el('espConnect').click();assert.equal(f.el('espKey').value,'synthetic-only');

 await f.el('espConnectForm').onsubmit({preventDefault(){}});assert.equal(f.requests.at(-1).key,'synthetic-only');

 const reloaded=fixture(Object.fromEntries(f.stored));assert.equal(reloaded.el('espKey').value,'synthetic-only');assert.equal(reloaded.el('espAddress').value,'192.168.1.50');assert.equal(reloaded.requests.length,0);

 await reloaded.el('espConnectForm').onsubmit({preventDefault(){}});assert.equal(reloaded.requests[0].key,'synthetic-only');assert(reloaded.requests.every(r=>r.operation==='status'));

 reloaded.el('espAddress').value='192.168.1.51';reloaded.el('espAddress').oninput();assert.equal(reloaded.el('espKey').value,'');

});



test('取消记住只清除设备密码，失败认证不保存；存储失败明确提示但不影响连接',async()=>{

 const seed={'jef.esp32.connection.v1':JSON.stringify({address:'192.168.1.50',key:'synthetic-only'}),'jef.globalPreferences.v1':'{"theme":"light"}','other.credentials':'unrelated-synthetic'};

 const f=fixture(seed);f.el('espRemember').checked=false;f.el('espRemember').onchange();assert(!f.stored.has('jef.esp32.connection.v1'));assert.equal(f.stored.get('other.credentials'),'unrelated-synthetic');assert.equal(f.stored.get('jef.globalPreferences.v1'),seed['jef.globalPreferences.v1']);

 const reload=fixture(Object.fromEntries(f.stored));assert(!reload.el('espRemember').checked);assert.equal(reload.el('espKey').value,'');

 const failed=fixture();failed.setRequestError('设备控制密码不正确');await failed.connect();assert(!failed.stored.has('jef.esp32.connection.v1'));

 const unavailable=fixture();unavailable.storage.failWrites=true;await unavailable.connect();assert.equal(unavailable.el('espConnection').textContent,'设备已连接');assert.match(unavailable.el('espRememberInfo').textContent,/未能保存/);

});



test('固件不兼容时顶层提示准确版本与缺失功能；后台不兼容独立提醒',async()=>{

 const f=fixture({}, {available:true,saved:null});f.setStatus({codeVersion:'1.8.1',capabilities:['position','rotate','calibrate','gearRatio','fullProfile'],zeroValid:true});await f.connect();assert(!f.el('espFirmwareNotice').hidden);assert.match(f.el('espFirmwareNotice').textContent,/请更新 ESP32 固件至 v1.17.3/);assert.match(f.el('espFirmwareNotice').textContent,/复位、急停/);assert.match(f.el('espFirmwareNotice').textContent,/1.8.1/);assert(!f.el('espBackendNotice').hidden);

 f.setStatus({codeVersion:'1.9.0',bridgeVersion:undefined,capabilities:['position','rotate','calibrate','gearRatio','fullProfile','reset','resetDefaults','emergencyStop','swingSettings']});await f.el('espRead').click();assert(!f.el('espFirmwareNotice').hidden);assert(!f.el('espBackendNotice').hidden);assert.match(f.el('espBackendNotice').textContent,/后台需要重启/);

 f.setStatus({bridgeVersion:5});await f.el('espRead').click();assert(!f.el('espFirmwareNotice').hidden&&f.el('espBackendNotice').hidden);assert(f.requests.every(r=>r.operation==='status'));

});



test('本机密码可跨页面与浏览器存储恢复，打开页面不连接或启动',async()=>{
 const remote={available:true,saved:null},first=fixture({},remote);await first.connect();
 assert.equal(remote.saved.address,'192.168.1.50');assert.equal(remote.saved.key,'synthetic-only');assert(!first.stored.has('jef.esp32.connection.v1'));assert.match(first.el('espRememberInfo').textContent,/本机加密记住/);
 const reopened=fixture({},remote,{failReads:true,failWrites:true});await reopened.ready();
 assert.equal(reopened.el('espAddress').value,'192.168.1.50');assert.equal(reopened.el('espKey').value,'synthetic-only');assert.equal(reopened.requests.length,0);assert.match(reopened.el('espRememberInfo').textContent,/已恢复/);
 await reopened.el('espConnectForm').onsubmit({preventDefault(){}});assert.equal(reopened.requests[0].key,'synthetic-only');assert(reopened.requests.every(r=>r.operation==='status'));
});

test('先输入密码再勾选不会清空；取消记住同时清除本机记录',async()=>{
 const remote={available:true,saved:null},f=fixture({'jef.esp32.remember':'false'},remote);await f.ready();
 f.el('espAddress').value='192.168.1.50';f.el('espKey').value='synthetic-only';f.el('espKey').oninput();f.el('espRemember').checked=true;await f.el('espRemember').onchange();assert.equal(f.el('espKey').value,'synthetic-only');
 f.el('espAddress').oninput();assert.equal(f.el('espKey').value,'synthetic-only','同一IP的重复输入事件不得清空密码');
 await f.el('espConnectForm').onsubmit({preventDefault(){}});assert(remote.saved);f.el('espRemember').checked=false;await f.el('espRemember').onchange();assert.equal(remote.saved,null);
 const reopened=fixture({},remote);await reopened.ready();assert.equal(reopened.el('espKey').value,'');
 const retained=fixture({}, {available:true,saved:{address:'192.168.1.50',key:'synthetic-only'}});await retained.ready();retained.el('espAddress').value='192.168.1.60';retained.el('espAddress').oninput();retained.el('espRemember').checked=true;await retained.el('espRemember').onchange();assert.equal(retained.el('espAddress').value,'192.168.1.60');assert.equal(retained.el('espKey').value,'');
});

test('恢复不会覆盖用户新输入，保存失败不能显示已记住，页面恢复能重新填入',async()=>{
 const remote={available:true,saved:{address:'192.168.1.50',key:'synthetic-only'}},f=fixture({},remote);
 f.el('espAddress').value='192.168.1.60';f.el('espKey').value='new-synthetic';await f.ready();assert.equal(f.el('espKey').value,'new-synthetic');assert.equal(f.el('espAddress').value,'192.168.1.60');
 const failed=fixture({}, {available:true,saved:null,failSave:true});await failed.connect();assert.match(failed.el('espRememberInfo').textContent,/保存失败/);assert(!/已.*记住/.test(failed.el('espRememberInfo').textContent));
 const shown=fixture({},remote);await shown.ready();shown.el('espKey').value='';shown.handlers.pageshow();await shown.timers.at(-1).fn();assert.equal(shown.el('espKey').value,'synthetic-only');
});

const currentCapabilities=['wifiSignal','enableSettle300','enableTiming','powerStandby','taskWatchdog','eventLogs','resourceStats','gentleSpeedCap','gentleSwing','pulseConfig','position','rotate','calibrate','gearRatio','fullProfile','reset','resetDefaults','emergencyStop','swingSettings'];
function currentFixture(){const f=fixture({}, {available:true,saved:null});f.setStatus({bridgeVersion:7,sleeping:false,sleepAfterSeconds:180,idleSeconds:0,watchdogReady:true,powerReady:true,watchdogTimeoutSeconds:15,resetReason:1,gentleEnabled:false,gentlePeriod:1,gentleFade:10,gentleStart:20,gentleRpm:35,gentleAccel:1000,gentleJerk:100000,gentleReturn:1,pulsesPerRev:800,codeVersion:'1.17.3',enableSettleMs:300,enableHigh:false,capabilities:currentCapabilities,zeroValid:true,gearRatio:15,swingAngle:78,rampEnabled:false,rampStep:5,currentSwingAmplitude:78});return f;}

test('可调摆角读取实际参数，递增预览截断至上限，配置不自动启动',async()=>{
 const f=currentFixture();await f.connect();assert(!f.el('espRampEnabled').disabled);assert.equal(f.el('espSwingAngle').value,'78');assert.equal(f.el('espRampStep').value,'5');
 f.el('espRampEnabled').checked=true;f.el('espRampEnabled').onchange();await f.ready();
 let sent=f.requests.findLast(r=>r.operation==='configure');assert.deepEqual([sent.swingAngle,sent.rampEnabled,sent.rampStep],[78,true,5]);assert.match(f.el('espSwingPlan').textContent,/左30° → 右35° → 左40°/);
 f.el('espSwingAngle').value='33';f.el('espRampStep').value='10';f.el('espSwingAngle').onchange();await f.ready();assert.match(f.el('espSwingPlan').textContent,/左30° → 右33° → 左33°/);
 f.el('espSwingAngle').value='20';f.el('espSwingAngle').oninput();assert.match(f.el('espSwingPlan').textContent,/左20° → 右20°/);assert(!f.requests.some(r=>r.operation==='start'));
});

test('摆角与步长严格验证，错误表单不能阻止回零和急停',async()=>{
 const f=currentFixture();await f.connect();
 for(const [angle,step,valid]of [['20','1',true],['90','10',true],['78.5','5',true],['19.9','5',false],['90.1','5',false],['78.55','5',false],['78','1.5',false],['78','0',false],['78','11',false],['','5',false]]){
  f.el('espSwingAngle').value=angle;f.el('espRampStep').value=step;f.el('espSwingAngle').oninput();assert.equal(f.el('espStart').disabled,!valid);assert(!f.el('espStop').disabled);assert(!f.el('espEmergency').disabled);
 }
 await f.el('espStop').click();assert.equal(f.requests.findLast(r=>r.operation!=='status').operation,'stop');
});

test('启动携带摆角参数，指定角度及连续旋转保持独立',async()=>{
 const f=currentFixture();await f.connect();f.el('espSwingAngle').value='65';f.el('espRampStep').value='3';f.el('espRampEnabled').checked=true;f.el('espSwingAngle').oninput();
 await f.el('espStart').click();const sent=f.requests.findLast(r=>r.operation==='start');assert.deepEqual([sent.swingAngle,sent.rampEnabled,sent.rampStep],[65,true,3]);
 for(const id of ['espPositionGo','espRotateGo']){await f.el(id).click();const sent=f.requests.findLast(r=>r.operation!=='status');assert(!('swingAngle'in sent));assert(!('rampEnabled'in sent));}
});

test('后台或固件缺少摆角能力时仅禁用新增控件并明确提示',async()=>{
 const f=currentFixture();f.setStatus({bridgeVersion:2});await f.connect();assert(f.el('espRampEnabled').disabled);assert.match(f.el('espSwingReason').textContent,/重启/);assert(!f.el('espPositionGo').disabled);assert(!f.el('espStop').disabled);
 f.setStatus({bridgeVersion:3,capabilities:currentCapabilities.filter(c=>!['swingSettings','resetDefaults'].includes(c))});await f.el('espRead').click();assert(f.el('espSwingAngle').disabled);assert(f.el('espReset').disabled);assert(!f.el('espEmergency').disabled);assert.match(f.el('espFirmwareNotice').textContent,/v1.17.3/);
});

test('复位必须等待减速比及全部新默认值确认，轮询不覆盖未完成的表单',async()=>{
 const f=currentFixture();f.setStatus({gearRatio:20,swingAngle:65,rampEnabled:true,rampStep:3});await f.connect();await f.el('espReset').click();
 const poll=async()=>{await f.timers.findLast((t,i)=>!f.cleared.has(i+1)&&t.ms<=100).fn();};
 f.setStatus({state:'idle',angle:0,resetPending:false,rpm:35,accelPercent:30,cruisePercent:40,decelPercent:30,swingAngle:78,rampStep:5,rampEnabled:false,gearRatio:20});await poll();assert.equal(f.el('espGearRatio').value,'20');assert.equal(f.el('espSwingAngle').value,'65');
 f.setStatus({gearRatio:15});await poll();assert.equal(f.el('espGearRatio').value,'15');assert.equal(f.el('espSwingAngle').value,'78');assert.equal(f.el('espRampStep').value,'5');assert(!f.el('espRampEnabled').checked);assert.match(f.el('espNotice').textContent,/复位完成/);assert(!f.requests.some(r=>r.operation==='start'));
});

test('回零复位急停在同一行按顺序排列，保持等大圆角正方形',async()=>{
 const f=fixture(),doc=parseDocument(f.el('esp32Root').html);let controls;
 const walk=n=>{if((n.attribs?.class||'').split(' ').includes('esp-stop-controls'))controls=n;for(const c of n.children||[])walk(c);};walk(doc);
 const buttons=controls.children.filter(n=>n.name==='button');assert.deepEqual(buttons.map(n=>n.attribs.id),['espStop','espReset','espEmergency']);assert(buttons.every(n=>n.attribs.class.includes('esp-square-action')));
 const css=await fs.readFile(new URL('../app/public/esp32.css',import.meta.url),'utf8');assert.match(css,/width:78px;height:78px/);assert.match(css,/border-radius:13px/);
});

test('实际提交连接完成后自动安排轮询，无须再点击读取',async()=>{
 const f=currentFixture();await f.connect();assert.equal(f.timers.at(-1).ms,100);const before=f.requests.length;await f.timers.at(-1).fn();assert(f.requests.length>before);assert(f.requests.every(r=>r.operation==='status'));
});

function profileServiceFixture(discoverer=async()=>[]){
 let saved={kind:'JEF.esp32.connection.v1',address:'192.168.1.50',key:'first-synthetic'};const authentication=[];
 const service=createEsp32Credentials({store:{load:async()=>structuredClone(saved),save:async value=>{saved=structuredClone(value);},clear:async()=>{saved=null;}},requester:async input=>{authentication.push(input);return {device:'JEF-SWING',protocol:1};},discoverer});
 return {remote:{available:true,service},authentication};
}

test('通过扫描添加及切换分别恢复IP密码，刷新后保持当前设备且不自动连接',async()=>{
 const {remote,authentication}=profileServiceFixture(async()=>[{name:'开发模块',address:'192.168.1.50'},{name:'验证模块',address:'192.168.1.51'}]),f=fixture({},remote);await f.ready();assert.equal(f.el('espKey').value,'first-synthetic');
 for(const id of ['espDeviceSelect','espDeviceAdd','espDeviceRename'])assert.equal(f.el(id),undefined);
 await f.el('espDeviceScan').click();f.el('espDiscoverySelect').value='1';f.prompt('验证模块');await f.el('espDiscoveryUse').click();assert.equal(f.el('espAddress').value,'192.168.1.51');assert.equal(f.el('espKey').value,'');assert.equal(f.requests.length,0);
 f.el('espKey').value='second-synthetic';await f.el('espConnectForm').onsubmit({preventDefault(){}});assert.equal(authentication.at(-1).address,'192.168.1.51');
 const before=f.requests.length;f.el('espDiscoverySelect').value='0';await f.el('espDiscoveryUse').click();assert.equal(f.requests.length,before);assert.equal(f.el('espAddress').value,'192.168.1.50');assert.equal(f.el('espKey').value,'first-synthetic');assert(f.el('espStart').disabled);
 f.el('espDiscoverySelect').value='1';await f.el('espDiscoveryUse').click();assert.equal(f.el('espKey').value,'second-synthetic');
 const reopened=fixture({},remote);await reopened.ready();assert.equal(reopened.el('espAddress').value,'192.168.1.51');assert.equal(reopened.el('espKey').value,'second-synthetic');assert.equal(reopened.requests.length,0);assert(f.requests.every(r=>r.operation==='status'));
});

test('扫描切换设备取消待发角度指令，扫描结果中的广播名称按文本显示',async()=>{
 const {remote}=profileServiceFixture(async()=>[{name:'原设备',address:'192.168.1.50'},{name:'<img src=x onerror=alert(1)>',address:'192.168.1.51'}]),f=fixture({},remote);f.setStatus({bridgeVersion:3,capabilities:currentCapabilities,zeroValid:true,codeVersion:'1.16.0'});await f.ready();await f.connect();await f.el('espDeviceScan').click();
 f.el('espAngleSlider').value='45';f.el('espAngleSlider').oninput();const queuedId=f.timers.length;
 f.el('espDiscoverySelect').value='1';f.prompt('<img src=x onerror=alert(1)>');await f.el('espDiscoveryUse').click();assert(f.cleared.has(queuedId));assert.equal(f.el('espLiveRpm').textContent,'—');assert.equal(f.el('espVersions').textContent,'固件 待读取');assert.equal(f.el('espVersionMatch').textContent,'连接后核对');assert(f.el('espStart').disabled);
 await f.el('espDeviceScan').click();assert.match(f.el('espDiscoverySelect').html,/&lt;img/);assert(!f.el('espDiscoverySelect').html.includes('<img'));f.el('espDiscoverySelect').value='0';await f.el('espDiscoveryUse').click();assert(!f.requests.some(r=>r.operation==='position'));
});

test('版本同时显示网页和固件，版本号不同但能力配套仍匹配，缺少功能提示手动更新',async()=>{
 const f=currentFixture();await f.ready();assert.equal(f.el('espWebVersion').textContent,'网页 v1.30.3');assert.equal(f.el('espVersionMatch').textContent,'连接后核对');await f.connect();assert.match(f.el('espVersions').textContent,/1.17.3/);assert.equal(f.el('espVersionMatch').textContent,'已匹配');
 f.setStatus({codeVersion:'1.10.0',capabilities:currentCapabilities.filter(c=>c!=='swingSettings')});await f.el('espRead').click();assert.match(f.el('espVersionMatch').textContent,/不匹配.*v1.17.3/);assert.match(f.el('espFirmwareNotice').textContent,/重新上传/);
 f.setStatus({codeVersion:'1.17.3',enableSettleMs:300,enableHigh:false,capabilities:currentCapabilities,bridgeVersion:2});await f.el('espRead').click();assert.equal(f.el('espVersionMatch').textContent,'固件匹配 · 后台待重启');assert(f.el('espFirmwareNotice').hidden);
});

test('旧后台禁用扫描并说明重启需求，不影响手工IP连接',async()=>{
 const f=fixture({}, {available:true,saved:{address:'192.168.1.50',key:'synthetic-only'}});await f.ready();assert(f.el('espDeviceScan').disabled);assert.match(f.el('espDeviceScan').title,/重启/);await f.connect();assert.equal(f.el('espConnection').textContent,'设备已连接');
});

test('取消记住仅清除此设备密码，重开仍恢复IP',async()=>{
 const {remote}=profileServiceFixture(),f=fixture({},remote);await f.ready();
 f.el('espRemember').checked=false;await f.el('espRemember').onchange();
 const reopened=fixture({},remote);await reopened.ready();assert.equal(reopened.el('espAddress').value,'192.168.1.50');assert.equal(reopened.el('espKey').value,'');
});

test('点击扫描后才查找，选择新设备自动填入IP；已有设备直接恢复密码不重复添加',async()=>{
 let scans=0;const {remote,authentication}=profileServiceFixture(async()=>{scans++;return [{name:'开发板',address:'192.168.1.50'},{name:'新验证板',address:'192.168.1.51'}];}),f=fixture({},remote);await f.ready();assert.equal(scans,0);assert(!f.el('espDeviceScan').disabled);
 await f.el('espDeviceScan').click();assert.equal(scans,1);assert.equal(f.requests.length,0);assert.equal(authentication.length,0);assert.match(f.el('espDiscoveryInfo').textContent,/2台/);
 f.el('espDiscoverySelect').value='1';f.prompt('验证模块');await f.el('espDiscoveryUse').click();assert.equal(f.el('espAddress').value,'192.168.1.51');assert.equal(f.el('espKey').value,'');assert(f.el('espStart').disabled);
 f.el('espDiscoverySelect').value='0';await f.el('espDiscoveryUse').click();assert.equal(f.el('espKey').value,'first-synthetic');const result=await remote.service({operation:'read'});assert.equal(result.profiles.length,2);assert.equal(f.requests.length,0);
});

test('扫描没有结果或失败时提供说明，原设备及密码不被清空',async()=>{
 const {remote}=profileServiceFixture(),f=fixture({},remote);await f.ready();await f.el('espDeviceScan').click();assert(f.el('espDiscoveryUse').disabled);assert.match(f.el('espDiscoveryInfo').textContent,/未发现/);assert.equal(f.el('espKey').value,'first-synthetic');
 const failed=profileServiceFixture(async()=>{throw Error('防火墙阻止发现');}),g=fixture({},failed.remote);await g.ready();await g.el('espDeviceScan').click();assert.match(g.el('espDiscoveryInfo').textContent,/防火墙/);assert(!g.el('espDeviceScan').disabled);assert.equal(g.el('espKey').value,'first-synthetic');
});

test('直接输入另一IP连接分别保存密码，刷新恢复新设备且原设备记录保留',async()=>{
 const {remote}=profileServiceFixture(),f=fixture({},remote);await f.ready();f.el('espAddress').value='192.168.1.52';f.el('espAddress').oninput();f.el('espKey').value='manual-second-only';await f.el('espConnectForm').onsubmit({preventDefault(){}});
 const saved=await remote.service({operation:'read'});assert.equal(saved.profiles.length,2);assert.equal(saved.profiles.find(p=>p.address==='192.168.1.50').key,'first-synthetic');assert.equal(saved.connection.address,'192.168.1.52');
 const reopened=fixture({},remote);await reopened.ready();assert.equal(reopened.el('espAddress').value,'192.168.1.52');assert.equal(reopened.el('espKey').value,'manual-second-only');assert.equal(reopened.requests.length,0);
});

test('状态提示在连接框内，操作不可用说明位于按钮左侧且复位使用绿色底色',async()=>{
 const f=fixture(),doc=parseDocument(f.el('esp32Root').html),parents=new Map(),ids=new Map();const walk=(node,parent)=>{parents.set(node,parent);if(node.attribs?.id)ids.set(node.attribs.id,node);for(const child of node.children||[])walk(child,node);};walk(doc,null);
 const within=(id,cls)=>{for(let node=ids.get(id);node;node=parents.get(node))if((node.attribs?.class||'').split(' ').includes(cls))return true;return false;};
 assert(within('espNotice','esp-connect'));assert(within('espRememberInfo','esp-connect-feedback'));assert(within('espEmergencyReason','esp-emergency-strip'));assert(!within('espEmergencyReason','esp-stop-controls'));
 assert.equal(parents.get(ids.get('espEmergencyReason')),parents.get(ids.get('espEmergencyHint')));
 const css=await fs.readFile(new URL('../app/public/esp32.css',import.meta.url),'utf8');assert.match(css,/\.esp-stop-controls \.esp-reset-button\{background:var\(--mint\)/);
});

test('扫描添加并连接后可反复扫描，移除已添加设备选择区后扫描入口仍独立',async()=>{
 let scans=0;const {remote}=profileServiceFixture(async()=>{scans++;return [{name:'验证模块',address:'192.168.1.51'}];}),f=fixture({},remote);await f.ready();
 await f.el('espDeviceScan').click();f.prompt('验证模块');await f.el('espDiscoveryUse').click();f.el('espKey').value='second-synthetic';await f.el('espConnectForm').onsubmit({preventDefault(){}});
 for(let n=0;n<3;n++){assert(!f.el('espDeviceScan').disabled);await f.el('espDeviceScan').click();assert.equal(f.el('espConnection').textContent,'设备已连接');}
 assert.equal(scans,4);assert(f.requests.every(r=>r.operation==='status'));
 const doc=parseDocument(f.el('esp32Root').html),parents=new Map(),ids=new Map();const walk=(node,parent)=>{parents.set(node,parent);if(node.attribs?.id)ids.set(node.attribs.id,node);for(const child of node.children||[])walk(child,node);};walk(doc,null);
 const button=ids.get('espDeviceScan');assert((parents.get(button).attribs.class||'').includes('esp-connect-heading'));
 for(let node=button;node;node=parents.get(node))assert.notEqual(node.name,'form');
 for(const id of ['espDeviceSelect','espDeviceAdd','espDeviceRename'])assert(!ids.has(id));
});

test('服务器版本与缓存脚本不同时显示实际加载版本，优先提示刷新',async()=>{
 const build=/WEB_BUILD_VERSION='([^']+)'/.exec(source)[1],[major,minor]=build.split('.').map(Number),remoteVersion=major+'.'+(minor+1)+'.0';
 const f=fixture({}, {available:true,saved:null},{releaseVersion:remoteVersion});await f.ready();assert.equal(f.el('espWebVersion').textContent,'网页 v'+build+'（待刷新）');assert.match(f.el('espVersionMatch').textContent,/网页版本已变更/);assert(f.el('espVersionMatch').title.includes(remoteVersion));assert.match(f.el('espVersionMatch').title,/Ctrl\+F5/);assert.equal(f.requests.length,0);
});


for(const operation of ['stop','reset'])test(operation+'完成后同步清零角度控件，未确认及回零过程中保留目标',async()=>{
 const f=currentFixture();f.setStatus({angle:80});await f.connect();
 f.el('espTargetAngle').value='323.4';f.el('espTargetAngle').oninput();
 await f.el(operation==='stop'?'espStop':'espReset').click();
 const commandId=f.requests.length-1;
 const poll=async()=>{await f.timers.findLast((t,i)=>!f.cleared.has(i+1)&&t.ms<=100).fn();};
 const unchanged=()=>{assert.equal(f.el('espAngleSlider').value,'323.4');assert.equal(f.el('espTargetAngle').value,'323.4');};
 // 合成设备先返回旧零点快照，尚未执行本次指令时不能归零界面。
 f.setStatus({lastCommandId:0,angle:0,state:'idle'});await poll();unchanged();
 f.setStatus({lastCommandId:commandId,state:'returning',angle:12,commandRpm:5,resetPending:operation==='reset'});await poll();unchanged();
 f.setStatus({state:'returning',angle:0,commandRpm:5});await poll();unchanged();
 f.setStatus({state:'settling',angle:0,commandRpm:0,resetPending:false});await poll();
 assert.equal(f.el('espAngleSlider').value,'0');assert.equal(f.el('espTargetAngle').value,'0');
 assert(!f.requests.some(r=>r.operation==='position'||r.operation==='start'));
 // 完成后允许用户编辑新目标，后续零点状态不能反复覆盖它。
 f.el('espTargetAngle').value='42';f.el('espTargetAngle').oninput();await poll();assert.equal(f.el('espAngleSlider').value,'42');
});

test('平滑回零取消待发角度目标，零点失效或指令失败不伪造归零',async()=>{
 for(const failure of [{commandError:'合成回零失败'},{zeroValid:false}]){
  const f=currentFixture();f.setStatus({angle:80});await f.connect();
  f.el('espAngleSlider').value='323.4';f.el('espAngleSlider').oninput();const queued=f.timers.at(-1),timerId=f.timers.length;
  await f.el('espStop').click();assert(f.cleared.has(timerId));await queued.fn();assert(!f.requests.some(r=>r.operation==='position'));
  f.setStatus({state:'idle',angle:0,commandRpm:0,...failure});await f.el('espRead').click();
  assert.equal(f.el('espAngleSlider').value,'323.4');assert.equal(f.el('espTargetAngle').value,'323.4');
 }
});

test('新运动或断开连接取消旧回零同步，不覆盖新目标',async()=>{
 for(const interrupt of ['position','emergency','disconnect']){
  const f=currentFixture();f.setStatus({angle:80});await f.connect();
  await f.el('espStop').click();f.el('espTargetAngle').value='120';f.el('espTargetAngle').oninput();
  if(interrupt==='disconnect'){f.el('espConnect').click();await f.connect();}
  else await f.el(interrupt==='position'?'espPositionGo':'espEmergency').click();
  f.setStatus({state:'idle',angle:0,commandRpm:0});await f.el('espRead').click();
  assert.equal(f.el('espAngleSlider').value,'120');assert.equal(f.el('espTargetAngle').value,'120');
 }
});


test('回零按钮前显示实时驱动和累计角度，详细参数保留且不增加控制请求',async()=>{
 const f=currentFixture();assert.equal(f.el('espQuickDriver').textContent,'未连接');assert.equal(f.el('espQuickAngle').textContent,'—');
 f.setStatus({driverEnabled:true,angle:323.4});await f.connect();
 assert.equal(f.el('espQuickDriver').textContent,'已使能');assert.equal(f.el('espQuickDriver').dataset.state,'enabled');assert.equal(f.el('espQuickAngle').textContent,'+323.40°');
 assert.equal(f.el('espAngle').textContent,'+323.40°');assert.equal(f.el('espDriver').textContent,'已使能');
 f.setStatus({driverEnabled:false,angle:-1170.25});await f.el('espRead').click();
 assert.equal(f.el('espQuickDriver').textContent,'已脱机');assert.equal(f.el('espQuickDriver').dataset.state,'released');assert.equal(f.el('espQuickAngle').textContent,'-1170.25°');assert.equal(f.el('espAngle').textContent,'-1170.25°');
 f.setStatus({angle:0});await f.el('espRead').click();assert.equal(f.el('espQuickAngle').textContent,'0.00°');assert(f.requests.every(r=>r.operation==='status'));
 const doc=parseDocument(f.el('esp32Root').html);let controls,live;const walk=n=>{if(n.attribs?.class?.split(' ').includes('esp-stop-controls'))controls=n;if(n.attribs?.class?.split(' ').includes('esp-live'))live=n;for(const c of n.children||[])walk(c);};walk(doc);
 const children=controls.children.filter(n=>n.type==='tag');assert(children[0].attribs.class.includes('esp-quick-status'));assert.equal(children[1].attribs.id,'espStop');assert(live);
});

test('连接中断或断开后关键信息不显示旧实时值',async()=>{
 const f=currentFixture();f.setStatus({driverEnabled:true,angle:78});await f.connect();f.setRequestError('合成设备失联');await f.el('espRead').click();
 assert.equal(f.el('espQuickDriver').textContent,'状态未知');assert.equal(f.el('espQuickDriver').dataset.state,'unknown');assert.equal(f.el('espQuickAngle').textContent,'—');
 f.setRequestError('');await f.connect();assert.equal(f.el('espQuickDriver').textContent,'已使能');f.el('espConnect').click();assert.equal(f.el('espQuickDriver').textContent,'未连接');assert.equal(f.el('espQuickAngle').textContent,'—');
});


test('发送提示仅在扫描旁的固定位置显示，各模式说明不因忙碌展开',async()=>{
 const f=currentFixture();await f.connect();let release;f.setRequestGate(new Promise(resolve=>release=resolve));
 const pending=f.el('espApply').click();assert.equal(f.el('espCommandProgress').dataset.busy,'true');
 assert(f.el('espPositionReason').hidden&&f.el('espRotateReason').hidden);assert(f.el('espPositionGo').disabled&&f.el('espRotateGo').disabled);assert(!f.el('espEmergency').disabled);
 release();await pending;assert.equal(f.el('espCommandProgress').dataset.busy,'false');assert(!f.el('espPositionGo').disabled);
 assert.equal(f.el('espConnection').dataset.state,'connected');f.el('espConnect').click();assert.equal(f.el('espConnection').dataset.state,'disconnected');
});

test('扫描中显示转圈提示，结束或失败后关闭，扫描按钮图标保留',async()=>{
 for(const fail of [false,true]){
  const {remote}=profileServiceFixture(async()=>{if(fail)throw Error('合成扫描失败');return [];});const f=fixture({},remote);await f.ready();let release;remote.gate=new Promise(resolve=>release=resolve);
  const pending=f.el('espDeviceScan').click();assert.equal(f.el('espScanOverlay').hidden,false);assert.equal(f.el('espDeviceScanLabel').textContent,'扫描中…');assert(f.el('espDeviceScan').disabled);
  release();await pending;assert.equal(f.el('espScanOverlay').hidden,true);assert.equal(f.el('espDeviceScanLabel').textContent,'扫描设备');assert(!f.el('espDeviceScan').disabled);
 }
});


test('柔和共用35输出RPM，短周期自动规划延长且参数只应用不自动启动',async()=>{
 const f=currentFixture();f.setStatus({rpm:35,accelPercent:30,cruisePercent:40,decelPercent:30});await f.connect();assert.equal(f.el('espGentlePeriod').value,'1.00');assert.equal(f.el('espGentleStart').value,'20');f.el('espGentleEnabled').checked=true;f.el('espGentleEnabled').onchange();await f.ready();assert.match(f.el('espGentleSummary').textContent,/规划实际 2.13秒/);assert.match(f.el('espGentleSummary').textContent,/上限 35 输出RPM/);assert(!f.el('espRpm').disabled);assert(f.requests.some(r=>r.operation==='configure'&&r.rpm===35&&r.gentleRpm===35&&r.rampStep===5));assert(!f.requests.some(r=>r.operation==='start'));
 for(const period of ['0.10','0.11','5.00']){f.el('espGentlePeriod').value=period;f.el('espGentlePeriod').oninput();assert(!f.el('espStart').disabled);}
 f.el('espGentlePeriod').value='1.001';f.el('espGentlePeriod').oninput();assert(f.el('espStart').disabled);assert.match(f.el('espGentleValidation').textContent,/0.01/);assert(!f.el('espStop').disabled&&!f.el('espEmergency').disabled);
});
test('柔和模式选档和共用比例可以修改，速度镜像主上限且起幅可到最大摆角',async()=>{
 const f=currentFixture();f.setStatus({rpm:35});await f.connect();f.el('espGentleEnabled').checked=true;f.el('espGentleEnabled').onchange();await f.ready();f.el('espGentleStart').value='78';f.el('espGentleStart').oninput();assert(!f.el('espStart').disabled);
 f.el('espRpm').value='25';f.el('espRpm').oninput();await f.el('espApply').click();let sent=f.requests.findLast(r=>r.operation==='configure');assert.equal(sent.rpm,25);assert.equal(sent.gentleRpm,25);assert.equal(sent.gentleStart,78);
 f.el('espAccel').value='40';f.el('espCruise').value='20';f.el('espDecel').value='40';await f.el('espApply').click();sent=f.requests.findLast(r=>r.operation==='configure');assert.deepEqual([sent.accelPercent,sent.cruisePercent,sent.decelPercent],[40,20,40]);assert(!f.gears[0].disabled);assert(f.el('espRampEnabled').disabled);
});
test('旧版缺少统一限速能力时不能启动柔和模式，但回零与急停可用',async()=>{
 const f=currentFixture();f.setStatus({capabilities:currentCapabilities.filter(c=>c!=='gentleSpeedCap'),gentleEnabled:true});await f.connect();assert(f.el('espGentleEnabled').disabled&&f.el('espStart').disabled);assert.match(f.el('espGentleReason').textContent,/未统一限速/);assert(!f.el('espStop').disabled&&!f.el('espEmergency').disabled);
 f.setStatus({capabilities:currentCapabilities,bridgeVersion:4});await f.el('espRead').click();assert.match(f.el('espGentleReason').textContent,/重启/);f.setStatus({bridgeVersion:5,gentleEnabled:false});await f.el('espRead').click();assert(!f.el('espGentleEnabled').disabled);
});
test('参数名包含悬浮说明，减速比范围为1至50且越界不发送',async()=>{
 const f=currentFixture();await f.connect();for(const id of ['espGentlePeriod','espGentleStart','espRampStep','espRpm','espAccel','espCruise','espDecel','espGearRatio'])assert(f.el(id+'Label').attrs['data-esp-help']);assert(f.el('espParameterTip').attrs.role==='tooltip');assert.equal(f.el('espGearRatio').attrs.max,'50');
 f.el('espGearRatio').value='50.001';const before=f.requests.length;await f.el('espGearApply').click();assert.equal(f.requests.length,before);f.el('espGearRatio').value='50';await f.el('espGearApply').click();assert.equal(f.requests.findLast(r=>r.operation==='gear').gearRatio,50);
});
test('其他模块提升全局版本不会误报电机页面待刷新',async()=>{
 const f=fixture({}, {available:true,saved:null},{releaseVersion:'9.0.0',motorReleaseVersion:'1.30.3'});await f.ready();assert.equal(f.el('espWebVersion').textContent,'网页 v1.30.3');assert.doesNotMatch(f.el('espVersionMatch').textContent,/请刷新/);
});

test('CPU与内存仪表显示逐核心有效采样，放在当前运行内部且不发送控制命令',async()=>{
 const f=currentFixture();f.setStatus({resources:{sampled:true,cpuReady:true,sampleAgeMs:200,cpu0:25,cpu1:80,heapTotal:300000,heapFree:150000,heapMinimum:100000,heapLargest:90000,cpuMhz:240,appSize:1010405,appSlot:1310720,flashSize:4194304,psramTotal:0,motorCore:1}});await f.connect();
 assert.equal(f.el('espResourceCpu0Value').textContent,'25%');assert.equal(f.el('espResourceCpu1Value').textContent,'80%');assert.equal(f.el('espResourceRamValue').textContent,'50%');assert.match(f.el('espResourceDetail').textContent,/240 MHz/);assert.match(f.el('espResourceDetail').attrs.title,/历史最小可用/);assert(f.requests.every(r=>r.operation==='status'));
 const doc=parseDocument(f.el('esp32Root').html);let found=false;function walk(n,live=false){live=live||(n.attribs?.class||'').split(' ').includes('esp-live');if(n.attribs?.id==='espResourceCpu0')found=live;for(const c of n.children||[])walk(c,live);}walk(doc);assert(found);
});
test('资源无效、过期、旧固件和断开连接均不残留虚假百分比，保持原电机按钮可用',async()=>{
 const f=currentFixture();f.setStatus({resources:{sampled:true,cpuReady:true,sampleAgeMs:0,cpu0:101,cpu1:NaN,heapTotal:100,heapFree:101}});await f.connect();for(const id of ['Cpu0','Cpu1','Ram'])assert.equal(f.el('espResource'+id+'Value').textContent,'—');
 f.setStatus({resources:{sampled:true,cpuReady:true,sampleAgeMs:4000,cpu0:50,cpu1:50,heapTotal:100,heapFree:50}});await f.el('espRead').click();assert.match(f.el('espResourceDetail').textContent,/过期/);
 f.setStatus({resources:undefined,capabilities:currentCapabilities.filter(c=>c!=='resourceStats')});await f.el('espRead').click();assert.match(f.el('espResourceDetail').textContent,/更新固件至1.16.0/);assert(!f.el('espStop').disabled&&!f.el('espEmergency').disabled);
 f.el('espConnect').click();assert.equal(f.el('espResourceCpu0Value').textContent,'—');assert.match(f.el('espResourceDetail').textContent,/连接后/);
});
test('首次资源采样等待CPU基线但仍显示内存占用，0与100百分比可正确显示',async()=>{
 const f=currentFixture();f.setStatus({resources:{sampled:true,cpuReady:false,sampleAgeMs:0,cpu0:0,cpu1:0,heapTotal:100,heapFree:50}});await f.connect();assert.equal(f.el('espResourceCpu0Value').textContent,'—');assert.equal(f.el('espResourceRamValue').textContent,'50%');
 f.setStatus({resources:{sampled:true,cpuReady:true,sampleAgeMs:0,cpu0:0,cpu1:100,heapTotal:100,heapFree:0}});await f.el('espRead').click();assert.equal(f.el('espResourceCpu0Value').textContent,'0%');assert.equal(f.el('espResourceCpu1Value').textContent,'100%');assert.equal(f.el('espResourceRamValue').textContent,'100%');
});
test('扫描列表优先广播网络端口名称，旧默认设备名不能覆盖，不改密码记录',async()=>{
 const {remote}=profileServiceFixture(async()=>[{name:'JEF_TEST_2',address:'192.168.1.50'},{address:'192.168.1.51'}]),f=fixture({},remote);await f.ready();await f.el('espDeviceScan').click();assert.match(f.el('espDiscoverySelect').html,/JEF_TEST_2 · 192.168.1.50/);assert.match(f.el('espDiscoverySelect').html,/名称未获取 · 192.168.1.51/);assert.equal(f.el('espKey').value,'first-synthetic');assert.equal(f.requests.length,0);
});

test('合并连接按钮：连接中禁用且灰态，成功后同一按钮断开，重复提交不重复请求',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),f=currentFixture();await f.ready();f.storage.statusGate=gate;const pending=f.connect();await f.ready();assert.equal(f.el('espConnect').textContent,'连接中…');assert(f.el('espConnect').disabled);assert.equal(f.el('espConnect').dataset.state,'connecting');assert(f.el('espAddress').disabled);assert.equal(f.el('espDisconnect'),undefined);
 await f.el('espConnectForm').onsubmit({preventDefault(){}});assert.equal(f.requests.length,1);release();await pending;assert.equal(f.el('espConnect').textContent,'断开设备');assert(!f.el('espConnect').disabled);assert.equal(f.el('espConnect').type,'button');const before=f.requests.length;f.el('espConnect').click();assert.equal(f.requests.length,before);assert.equal(f.el('espConnect').textContent,'连接设备');assert.equal(f.el('espConnect').type,'submit');assert.match(f.el('espNotice').textContent,/不会因此改变/);
});
test('连接失败恢复可重试状态，密码保存未完成时断开也不会被旧连接恢复',async()=>{
 const f=currentFixture();await f.ready();f.setRequestError('合成设备拒绝');await f.connect();assert.equal(f.el('espConnect').textContent,'连接设备');assert(!f.el('espConnect').disabled);assert(!f.el('espAddress').disabled);
 let release;const remote={available:true,saved:null},g=fixture({},remote);await g.ready();remote.gate=new Promise(resolve=>release=resolve);const pending=g.connect();await g.ready();assert.equal(g.el('espConnect').textContent,'断开设备');g.el('espConnect').click();release();await pending;assert.equal(g.el('espConnect').textContent,'连接设备');assert.equal(g.el('espConnection').textContent,'尚未连接');assert.match(g.el('espNotice').textContent,/面板已断开/);
});
test('IP下方显示扫描网络端口名，切换IP不串名，刷新恢复名称且不自动连接',async()=>{
 const {remote}=profileServiceFixture(async()=>[{name:'JEF_ALPHA',address:'192.168.1.50'},{name:'JEF_BETA',address:'192.168.1.51'}]),f=fixture({},remote);await f.ready();await f.el('espDeviceScan').click();assert.equal(f.el('espDeviceName').textContent,'JEF_ALPHA');f.el('espAddress').value='192.168.1.51';f.el('espAddress').oninput();assert.equal(f.el('espDeviceName').textContent,'JEF_BETA');f.el('espAddress').value='192.168.1.99';f.el('espAddress').oninput();assert.equal(f.el('espDeviceName').textContent,'名称未获取');
 const next=fixture(Object.fromEntries(f.stored),remote);await next.ready();assert.equal(next.el('espDeviceName').textContent,'JEF_ALPHA');assert.equal(next.requests.length,0);assert(!next.stored.get('jef.esp32.deviceNames.v1').includes('synthetic'));
});
test('指针使用累计输出角度，正负、多圈、复位和断线不会产生虚假持续转动',async()=>{
 const f=currentFixture();f.setStatus({angle:0});await f.connect();assert.equal(f.el('espMotionNeedle').style.transform,'rotate(0deg)');for(const angle of [78,-78,359,361,1170,-1170,0]){f.setStatus({angle});await f.el('espRead').click();assert.equal(f.el('espMotionNeedle').style.transform,'rotate('+angle+'deg)');assert.equal(f.el('espMotionAngle').textContent,(angle>0?'+':'')+angle.toFixed(2)+'°');}
 f.setStatus({zeroValid:false});await f.el('espRead').click();assert.equal(f.el('espMotionPreview').dataset.state,'uncertain');assert.match(f.el('espMotionHint').textContent,/待校准/);f.setRequestError('合成断线');await f.el('espRead').click();assert.equal(f.el('espMotionPreview').dataset.state,'unknown');assert.equal(f.el('espMotionNeedle').style.transition,'none');assert.equal(f.el('espConnect').textContent,'断开设备');assert.equal(f.el('espConnection').textContent,'连接重试中');
});


function logBatch(entries=[],extra={}){return {device:'JEF-SWING',protocol:1,bootId:'1234abcd',firstId:entries[0]?.id||0,lastId:entries.at(-1)?.id||0,nextAfter:entries.at(-1)?.id||0,more:false,lost:0,queueDropped:0,entries,...extra};}
async function readLogTick(f,time,batch){f.storage.now=time;if(batch)f.storage.logResponse=batch;await f.el('espRead').click();await f.ready();}
test('日志每秒增量且只读，原有状态刷新保持，文本安全显示不解释为HTML',async()=>{
 const f=currentFixture();f.storage.now=1000;await f.connect();await f.el('espRead').click();assert(!f.requests.some(r=>r.operation==='logs'));await readLogTick(f,1500);assert(!f.requests.some(r=>r.operation==='logs'));
 await readLogTick(f,2000,logBatch([{id:1,ms:1234,level:'info',text:'<img src=x> 中文日志'}]));assert.match(f.el('espLogOutput').textContent,/00:00:01.234/);assert.match(f.el('espLogOutput').textContent,/<img src=x>/);assert.equal(f.el('espLogOutput').html,undefined);assert.equal(f.requests.findLast(r=>r.operation==='logs').after,0);
 await readLogTick(f,2200);assert.equal(f.requests.filter(r=>r.operation==='logs').length,1);await readLogTick(f,3000,logBatch([{id:2,ms:2000,level:'warn',text:'第二条'}]));assert.equal(f.requests.findLast(r=>r.operation==='logs').after,1);assert.equal(f.requests.findLast(r=>r.operation==='logs').boot,'1234abcd');assert.equal(f.el('espLogOutput').textContent.split('\n').length,2);assert(f.requests.every(r=>['logs','status'].includes(r.operation)));
});
test('暂停不读取，继续补齐；设备重启、缓存覆盖及队列溢出均明确显示',async()=>{
 const f=currentFixture();f.storage.now=1000;await f.connect();await f.el('espRead').click();await readLogTick(f,2000,logBatch([{id:1,ms:10,level:'info',text:'首次'}]));f.el('espLogPause').click();await readLogTick(f,5000);assert.equal(f.requests.filter(r=>r.operation==='logs').length,1);assert.match(f.el('espLogStatus').textContent,/暂停/);
 f.storage.logResponse=logBatch([{id:60,ms:6000,level:'warn',text:'最新事件'}],{lost:58,queueDropped:3});f.el('espLogPause').click();await f.ready();assert.match(f.el('espLogOutput').textContent,/覆盖 58/);assert.match(f.el('espLogOutput').textContent,/舍弃 3/);
 await readLogTick(f,6000,logBatch([{id:1,ms:0,level:'info',text:'重新上电'}],{bootId:'5678abcd'}));assert.match(f.el('espLogOutput').textContent,/设备已重启/);assert.match(f.el('espLogOutput').textContent,/重新上电/);
});
test('日志失败不让电机断线，旧固件和旧后台给出具体更新提示',async()=>{
 const f=currentFixture();f.storage.now=1000;await f.connect();await f.el('espRead').click();f.storage.logError='合成日志失败';await readLogTick(f,2000);assert.equal(f.el('espConnect').textContent,'断开设备');assert(!f.el('espEmergency').disabled);assert.match(f.el('espLogStatus').textContent,/合成日志失败/);
 f.setStatus({capabilities:currentCapabilities.filter(c=>c!=='eventLogs')});await f.el('espRead').click();assert.match(f.el('espLogStatus').textContent,/固件至v1.16.0/);assert(!f.el('espStart').disabled);f.setStatus({capabilities:currentCapabilities,bridgeVersion:5});await f.el('espRead').click();assert.match(f.el('espLogStatus').textContent,/重新启动JEF assistant后台/);
});
test('清空不重读历史，在途记录不重新填回；断开后旧结果不得恢复日志',async()=>{
 const f=currentFixture();f.storage.now=1000;await f.connect();await f.el('espRead').click();let release;f.storage.logGate=new Promise(r=>release=r);f.storage.logResponse=logBatch([{id:1,ms:0,level:'info',text:'在途旧记录'}]);await readLogTick(f,2000);f.el('espLogClear').click();release();await f.ready();f.storage.logGate=null;assert.equal(f.el('espLogOutput').textContent,'');
 await readLogTick(f,3000,logBatch([{id:2,ms:100,level:'info',text:'清空后的新记录'}]));assert.equal(f.requests.findLast(r=>r.operation==='logs').after,1);assert.match(f.el('espLogOutput').textContent,/新记录/);assert.doesNotMatch(f.el('espLogOutput').textContent,/在途旧记录/);
 f.storage.logGate=new Promise(r=>release=r);await readLogTick(f,4000,logBatch([{id:3,ms:200,level:'info',text:'断开旧响应'}]));f.el('espConnect').click();release();await f.ready();assert.doesNotMatch(f.el('espLogOutput').textContent,/断开旧响应/);assert.equal(f.el('espConnect').textContent,'连接设备');
});
test('长时间日志最多保留三百行，取消自动滚动时保持滚动位置，异常游标不推进',async()=>{
 const f=currentFixture();f.storage.now=1000;await f.connect();await f.el('espRead').click();f.el('espLogFollow').checked=false;f.el('espLogOutput').scrollTop=15;
 for(let batch=0;batch<26;batch++){const entries=Array.from({length:12},(_,n)=>({id:batch*12+n+1,ms:batch*1000,level:'info',text:'事件'+(batch*12+n+1)}));await readLogTick(f,(batch+2)*1000,logBatch(entries));}
 assert.equal(f.el('espLogOutput').textContent.split('\n').length,300);assert.equal(f.el('espLogOutput').scrollTop,15);assert.match(f.el('espLogOutput').textContent,/事件312$/);
 await readLogTick(f,28000,logBatch([{id:312,ms:0,level:'info',text:'重复'}],{nextAfter:311}));assert.match(f.el('espLogStatus').textContent,/游标不一致/);await readLogTick(f,29000,logBatch([],{lastId:312,nextAfter:312}));assert.equal(f.requests.findLast(r=>r.operation==='logs').after,312);
});


test('联网休眠显示状态但保持全部控制可用，启动仅发原始命令由设备自动唤醒',async()=>{
 const f=currentFixture();f.setStatus({sleeping:true,idleSeconds:180});await f.connect();assert.match(f.el('espPowerState').textContent,/设备休眠中/);assert.equal(f.el('espState').textContent,'设备休眠中');assert.match(f.el('espPowerDetail').textContent,/绿色常亮.*保持脱机/);for(const id of ['espStart','espPositionGo','espRotateGo','espStop','espReset','espEmergency','espSleepApply'])assert(!f.el(id).disabled,id);assert.equal(f.el('espSleepMinutes').value,'3');assert.match(f.el('espWatchdogState').textContent,/15秒.*已保护/);
 await f.el('espStart').click();assert(f.requests.some(r=>r.operation==='start'));assert(!f.requests.some(r=>r.operation==='wake'));f.setStatus({sleeping:false,state:'swing',driverEnabled:true});await f.el('espRead').click();assert.equal(f.el('espState').textContent,'正在摇摆');assert.match(f.el('espPowerDetail').textContent,/保持使能时不休眠/);
});
test('待机时间校验范围、零禁用和小数，轮询不覆盖正在编辑的数值',async()=>{
 const f=currentFixture();await f.connect();f.el('espSleepMinutes').value='1.5';const tick=f.timers.findLast(t=>t.ms===100);if(tick){await tick.fn();await f.ready();}assert.equal(f.el('espSleepMinutes').value,'1.5');await f.el('espSleepApply').click();assert.equal(f.requests.findLast(r=>r.operation==='standby').sleepAfterSeconds,90);
 for(const value of ['0','0.1','1440']){f.el('espSleepMinutes').value=value;await f.el('espSleepApply').click();assert.equal(f.requests.findLast(r=>r.operation==='standby').sleepAfterSeconds,Math.round(Number(value)*60));}
 for(const value of ['','-1','1440.1','3.01','abc']){const before=f.requests.filter(r=>r.operation==='standby').length;f.el('espSleepMinutes').value=value;await f.el('espSleepApply').click();assert.equal(f.requests.filter(r=>r.operation==='standby').length,before);assert.match(f.el('espNotice').textContent,/范围/);}
 f.setStatus({sleepAfterSeconds:0});await f.el('espRead').click();assert.equal(f.el('espSleepMinutes').value,'0');assert.match(f.el('espPowerDetail').textContent,/已关闭/);
});
test('旧固件或后台仅禁用待机设置，保护失败锁定运动但保留急停和校准',async()=>{
 const f=currentFixture();f.setStatus({bridgeVersion:6});await f.connect();assert(f.el('espSleepApply').disabled);assert(!f.el('espStart').disabled);assert.match(f.el('espBackendNotice').textContent,/重启/);f.setStatus({bridgeVersion:7,capabilities:currentCapabilities.filter(c=>c!=='powerStandby'&&c!=='taskWatchdog')});await f.el('espRead').click();assert(f.el('espSleepApply').disabled);assert.match(f.el('espPowerState').textContent,/v1.17.0/);assert(!f.el('espStart').disabled);
 for(const fault of [{watchdogReady:false,powerReady:true},{watchdogReady:true,powerReady:false}]){f.setStatus({...fault,capabilities:currentCapabilities});await f.el('espRead').click();for(const id of ['espStart','espPositionGo','espRotateGo','espAngleSlider'])assert(f.el(id).disabled,id);assert(!f.el('espEmergency').disabled&&!f.el('espRelease').disabled);assert(f.gears.every(g=>g.disabled));}
});
test('异常重启上报零点失效后仅可校准和查询，不自动恢复任何运动',async()=>{
 const f=currentFixture();f.setStatus({zeroValid:false,resetReason:6,driverEnabled:false,state:'idle'});await f.connect();assert(f.el('espStart').disabled&&f.el('espReset').disabled);assert(!f.el('espZero').disabled&&!f.el('espEmergency').disabled);assert.match(f.el('espModeNotice').textContent,/零点待校准/);assert(f.requests.every(r=>['status','logs'].includes(r.operation)));assert.match(f.el('espWatchdogState').title,/6/);
});


test('旧使能时序固件提示明确上传1.17.3，新固件匹配且不会自动发送运动指令',async()=>{
 const f=currentFixture();f.setStatus({codeVersion:'1.17.0',capabilities:currentCapabilities.filter(c=>c!=='enableTiming')});await f.connect();assert.match(f.el('espFirmwareNotice').textContent,/v1.17.3/);assert.match(f.el('espFirmwareNotice').textContent,/共用使能建立时间保护/);assert(!f.el('espStop').disabled&&!f.el('espEmergency').disabled);f.setStatus({codeVersion:'1.17.3',enableSettleMs:300,enableHigh:false,capabilities:currentCapabilities});await f.el('espRead').click();assert(f.el('espFirmwareNotice').hidden);assert(f.requests.every(r=>['status','logs'].includes(r.operation)));
});


test('旧300毫秒等待能力缺失时提示上传1.17.3，并显示设备实际使能电平和等待时间',async()=>{
 const f=currentFixture();await f.connect();assert.match(f.el('espDriver').title,/低电平使能、高电平脱机/);assert.match(f.el('espDriver').title,/300毫秒/);f.setStatus({codeVersion:'1.17.1',capabilities:currentCapabilities.filter(c=>c!=='enableSettle300'),enableSettleMs:undefined,enableHigh:undefined});await f.el('espRead').click();assert.match(f.el('espFirmwareNotice').textContent,/v1.17.3/);assert.match(f.el('espFirmwareNotice').textContent,/300毫秒/);assert(f.requests.every(r=>['status','logs'].includes(r.operation)));
});

test('四格信号根据设备RSSI分级，边界正确，悬浮与无障碍说明同步',async()=>{
 const f=currentFixture();f.setStatus({wifiConnected:true,wifiRssi:-50});await f.connect();
 for(const [rssi,bars]of [[-1,4],[-55,4],[-56,3],[-67,3],[-68,2],[-75,2],[-76,1],[-85,1],[-86,0],[-127,0]]){
  f.setStatus({wifiRssi:rssi});await f.el('espRead').click();const el=f.el('espWifiSignal');assert.equal(el.dataset.bars,String(bars));assert.equal(el.dataset.state,'live');assert.match(el.title,new RegExp(rssi+' dBm'));assert.equal(el.attrs['aria-label'],el.title);
 }
 assert(f.requests.every(r=>['status','logs'].includes(r.operation)));
});
test('未连接、断开和状态过期清空信号，重新读取自动恢复',async()=>{
 const f=currentFixture();assert.equal(f.el('espWifiSignal').dataset.bars,'0');assert.match(f.el('espWifiSignal').title,/未连接/);
 f.storage.now=10000;f.setStatus({wifiConnected:true,wifiRssi:-45});await f.connect();assert.equal(f.el('espWifiSignal').dataset.bars,'4');
 f.storage.now=17000;f.el('espRpm').oninput();assert.equal(f.el('espWifiSignal').dataset.bars,'0');assert.match(f.el('espWifiSignal').title,/过期/);
 await f.el('espRead').click();assert.equal(f.el('espWifiSignal').dataset.bars,'4');f.el('espConnect').click();assert.equal(f.el('espWifiSignal').dataset.bars,'0');assert.equal(f.el('espWifiSignal').dataset.state,'unknown');
});
test('旧固件或异常RSSI不伪造满格，不阻止原有电机操作',async()=>{
 const f=currentFixture();f.setStatus({capabilities:currentCapabilities.filter(c=>c!=='wifiSignal'),codeVersion:'1.17.2'});await f.connect();assert.equal(f.el('espWifiSignal').dataset.bars,'0');assert.match(f.el('espWifiSignal').title,/上传固件v1.17.3/);assert.match(f.el('espFirmwareNotice').textContent,/设备Wi-Fi信号强度/);assert(!f.el('espStop').disabled&&!f.el('espEmergency').disabled&&!f.el('espStart').disabled);
 for(const value of [null,undefined,'-50',0,1,-128,NaN,Infinity]){f.setStatus({wifiConnected:true,wifiRssi:value});await f.el('espRead').click();assert.equal(f.el('espWifiSignal').dataset.bars,'0');assert.equal(f.el('espWifiSignal').dataset.state,'unknown');}
 f.setStatus({wifiConnected:false,wifiRssi:-40});await f.el('espRead').click();assert.equal(f.el('espWifiSignal').dataset.bars,'0');assert.match(f.el('espWifiSignal').title,/未连接路由器/);
});

test('信号下方dBm来自实际设备，断开、过期或无效时不展示旧值',async()=>{
 const f=currentFixture();assert.equal(f.el('espWifiRssi').textContent,'— dBm');f.setStatus({wifiConnected:true,wifiRssi:-63});await f.connect();assert.equal(f.el('espWifiRssi').textContent,'-63 dBm');f.setStatus({wifiRssi:-42});await f.el('espRead').click();assert.equal(f.el('espWifiRssi').textContent,'-42 dBm');f.setStatus({wifiRssi:null});await f.el('espRead').click();assert.equal(f.el('espWifiRssi').textContent,'— dBm');f.el('espConnect').click();assert.equal(f.el('espWifiRssi').textContent,'— dBm');
});
test('一次状态丢包保留会话且冻结旧数值，恢复后不重发运动命令',async()=>{
 const f=currentFixture();f.storage.now=10000;f.setStatus({wifiConnected:true,wifiRssi:-40,angle:45});await f.connect();const before=f.requests.length;f.setRequestError('合成网络超时');await f.el('espRead').click();assert.equal(f.el('espConnection').textContent,'连接重试中');assert.equal(f.el('espConnection').dataset.state,'reconnecting');assert.equal(f.el('espWifiRssi').textContent,'— dBm');assert.equal(f.el('espQuickAngle').textContent,'—');assert(f.el('espStart').disabled&&f.el('espPositionGo').disabled&&f.el('espRotateGo').disabled);assert(!f.el('espStop').disabled&&!f.el('espEmergency').disabled);
 f.setRequestError('');f.setStatus({angle:47,wifiRssi:-41});await f.el('espRead').click();assert.equal(f.el('espConnection').textContent,'设备已连接');assert.equal(f.el('espWifiRssi').textContent,'-41 dBm');assert.equal(f.el('espQuickAngle').textContent,'+47.00°');assert(!f.el('espStart').disabled);assert(f.requests.slice(before).every(r=>r.operation==='status'));
});
test('连续失联超过六秒才确认中断，后台轮询恢复后自动重连',async()=>{
 const f=currentFixture();f.storage.now=10000;await f.connect();f.setRequestError('合成失联');for(const now of [11000,12000,17000]){f.storage.now=now;await f.el('espRead').click();}assert.equal(f.el('espConnection').textContent,'连接中断');assert(f.el('espStart').disabled);assert.equal(f.el('espWifiRssi').textContent,'— dBm');f.setRequestError('');const tick=f.timers.findLast(t=>t.ms===100);await tick.fn();assert.equal(f.el('espConnection').textContent,'设备已连接');assert(f.requests.every(r=>r.operation==='status'));
});
test('错误密码立即中断，状态失败重试退避而不高频重发',async()=>{
 const f=currentFixture();await f.connect();f.setRequestError('合成网络超时');await f.timers.findLast(t=>t.ms===100).fn();assert.equal(f.timers.at(-1).ms,500);await f.timers.at(-1).fn();assert.equal(f.timers.at(-1).ms,1000);f.setRequestError('设备控制密码不正确');await f.el('espRead').click();assert.equal(f.el('espConnection').textContent,'连接中断');const before=f.requests.length;await f.timers.at(-1).fn();assert.equal(f.requests.length,before);
});

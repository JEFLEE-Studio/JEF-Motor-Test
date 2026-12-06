// 网页面板 v1.30.3：移除独立连接状态标签，恢复版本核对标签；连接按钮继续显示当前动作。
// 记住密码使用本机工具的 Windows 用户加密存储；不加入全局偏好、导出文件或日志。
(()=>{
// 曲线工具随入口脚本加载，兼容尚未重启后台时的旧静态资源清单。
// 曲线横轴表示时间占比；分界点只调整相邻阶段，始终保持总和百分之百。
const roundRatio=value=>Math.round((value+Number.EPSILON)*10)/10;
function completeRatios(values,automatic='decel'){
  if(!['accel','cruise','decel'].includes(automatic))throw Error('未知的自动计算阶段');
  const result={...values},others=['accel','cruise','decel'].filter(k=>k!==automatic);
  result[automatic]=Math.round((100-others.reduce((sum,k)=>sum+Number(values[k]),0))*1e6)/1e6;
  return result;
}
function handleBounds(values,phase){
  const fixed=phase==='accel'?values.decel:values.accel;
  // 分界点可到达两端；唯一限制是三段合计百分之百。
  return {min:0,max:Math.max(0,100-fixed)};
}
function dragRatios(values,phase,desired){
  if(!['accel','decel'].includes(phase)||!Number.isFinite(desired))throw Error('无效的曲线分界点');
  const bounds=handleBounds(values,phase);
  if(bounds.max<bounds.min)throw Error('请先填写有效的时间比例');
  const result={...values};result[phase]=roundRatio(Math.min(bounds.max,Math.max(bounds.min,desired)));
  result.cruise=Math.round((100-result.accel-result.decel)*1e6)/1e6;
  return result;
}

 const root=document.getElementById('esp32Root');if(!root)return;
 const $=id=>document.getElementById(id),gears=[25,30,35,40,45];
 const WEB_BUILD_VERSION='1.30.3',REQUIRED_FIRMWARE='1.17.3',firmwareFeatures=[['wifiSignal','设备Wi-Fi信号强度'],['enableSettle300','300毫秒使能建立时间'],['enableTiming','共用使能建立时间保护'],['powerStandby','联网低功耗待机'],['taskWatchdog','双任务看门狗'],['eventLogs','网页运行日志'],['resourceStats','双核与内存监测'],['gentleSpeedCap','柔和摇摆统一限速'],['gentleSwing','柔和渐强摇摆'],['pulseConfig','每圈脉冲设置'],['swingSettings','可调摆角及幅度递增'],['resetDefaults','复位恢复全部默认参数'],['position','指定角度'],['rotate','连续旋转'],['calibrate','手动零点校准'],['gearRatio','减速比'],['fullProfile','完整加减速曲线'],['reset','复位'],['emergencyStop','急停']];
 const ratioFields={accel:'espAccel',cruise:'espCruise',decel:'espDecel'};let refreshSamples=[];
 let key='',address='',connected=false,connecting=false,connectionAttempt=0,busy=false,reading=false,statusFailures=0,refreshEpoch=-1,generation=0,snapshot=null,lastSeen=0,timer,awaitingCommandId=0,awaitingOperation='',resetWaiting=false;
 let zeroSyncWaiting=null,zeroSyncEpoch=0;
 let rememberedConnection=null,deviceProfiles=[],selectedProfileId='',profileBackendReady=false,discoveryReady=false,scanning=false,discovered=[],webVersion=WEB_BUILD_VERSION,latestWebVersion='';
 root.innerHTML=`<header class="esp-heading"><div><h1 class="panel-page-title">电机测试</h1><span>输出轴控制 · 三种运动模式</span></div><div class="esp-device-badges"><span id="espWebVersion" class="esp-version-badge">网页 待读取</span><span id="espVersions" class="esp-version-badge">固件 待读取</span><span id="espVersionMatch" class="esp-version-match">连接后核对</span><span id="espConnection" class="esp-connection-announcement" role="status" aria-live="polite" data-state="disconnected">尚未连接</span></div></header>
 <section class="esp-connect card"><header class="esp-connect-heading"><div><h2>设备连接</h2><p>IP 见串口；密码同 OTA。</p></div><button type="button" id="espDeviceScan" title="查找同一路由器下的ArduinoOTA设备"><svg class="esp-scan-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/></svg><span id="espDeviceScanLabel">扫描设备</span></button><span id="espCommandProgress" class="esp-command-progress" role="status" aria-live="polite" data-busy="false">正在发送上一条指令…</span></header><form id="espConnectForm"><label class="esp-address-field"><span class="esp-address-caption">设备 IP</span><span class="esp-address-stack"><input id="espAddress" placeholder="192.168.1.50" autocomplete="off" required aria-describedby="espDeviceName"><small id="espDeviceName" class="esp-device-name" aria-live="polite">设备名待获取</small></span></label><label>控制密码<input id="espKey" type="password" autocomplete="off" maxlength="128" required></label><label class="esp-remember" title="本机加密保存，取消勾选即可清除"><input id="espRemember" type="checkbox" checked>记住密码</label><button type="submit" class="esp-primary" id="espConnect">连接设备</button></form><div id="espDiscoveryPanel" class="esp-discovery-panel" hidden><label>发现的设备<select id="espDiscoverySelect" aria-label="选择扫描到的设备"></select></label><button type="button" id="espDiscoveryUse">选择并添加</button><small id="espDiscoveryInfo" role="status"></small></div><div class="esp-connect-feedback"><p id="espNotice" class="esp-notice" role="status">首次使用需要烧录配套的面板版固件。连接设备不会自动启动电机。</p><small id="espRememberInfo" class="esp-remember-info">本机加密保存，取消勾选即可清除</small></div></section>
 <div id="espScanOverlay" class="esp-scan-overlay" hidden><div class="esp-scan-popup" role="status" aria-live="polite"><span class="esp-scan-spinner" aria-hidden="true"></span><strong>正在扫描设备</strong><span>查找同一局域网设备，约需6秒…</span></div></div><section id="espFirmwareNotice" class="esp-update-notice" role="status" hidden></section>
 <p id="espBackendNotice" class="esp-update-notice" role="status" hidden></p>
 <section class="esp-emergency-strip"><div><strong>停止与复位</strong><span>急停脱机、不回零；使用后须重新校准。</span><small id="espEmergencyHint">需连接支持急停的新固件和新版后台</small><p id="espEmergencyReason" class="esp-availability" role="status"></p></div><div class="esp-stop-controls"><div class="esp-quick-status" role="group" aria-label="电机关键信息"><figure id="espWifiSignal" class="esp-wifi-signal" data-bars="0" data-state="unknown" role="img" tabindex="0" aria-label="Wi-Fi信号：未连接" title="Wi-Fi信号：未连接"><svg viewBox="0 0 28 22" aria-hidden="true"><rect class="esp-signal-bar" x="1" y="15" width="4" height="6" rx="1"/><rect class="esp-signal-bar" x="8" y="11" width="4" height="10" rx="1"/><rect class="esp-signal-bar" x="15" y="6" width="4" height="15" rx="1"/><rect class="esp-signal-bar" x="22" y="1" width="4" height="20" rx="1"/></svg><figcaption><span>Wi-Fi</span><strong id="espWifiRssi">— dBm</strong></figcaption></figure><div><span>驱动状态</span><strong id="espQuickDriver" data-state="unknown">未连接</strong></div><div><span>当前角度 · 估算</span><strong id="espQuickAngle" title="输出轴累计角度，来自脉冲指令估算，无编码器反馈">—</strong></div></div><button id="espStop" class="esp-stop esp-square-action" type="button" title="沿累计多圈位置平滑回到原始零点并停机"><span aria-hidden="true">↩</span><b>平滑回零</b><small>回零停机</small></button><button id="espReset" aria-describedby="espEmergencyReason" type="button" class="esp-reset-button esp-square-action" title="回零后恢复800脉冲、15比1、78度、5度增量和默认速度曲线，关闭递增"><span aria-hidden="true">↺</span><b>复位</b><small>恢复默认</small></button><button id="espEmergency" type="button" class="esp-emergency-button esp-square-action" aria-describedby="espEmergencyReason"><span aria-hidden="true">■</span><b>急停</b><small>立即脱机</small></button></div></section>
 <div class="esp-modes-row"><section class="card esp-control"><header><div><small>SPEED CONTROL</small><h2 id="espSwingHeading">自动摇摆 · ±78°</h2></div><button id="espRead" type="button">读取设备参数</button></header><div class="esp-gears" role="group" aria-label="速度档位">${gears.map((rpm,i)=>`<button type="button" data-esp-rpm="${rpm}" aria-pressed="false"><span>${'ABCDE'[i]} 档</span><strong>${rpm}</strong><small>RPM</small></button>`).join('')}</div><p class="esp-hint">选档会提交速度设置，但不会从停止状态启动电机。</p><div class="esp-swing-settings"><label><span id="espSwingAngleLabel" class="esp-param-label" data-esp-help="输出轴相对于原始零点的单侧摆动上限，默认±78°，可设置20～90°。左右端点间的行程是该值的两倍，请遵守实际机械行程。" tabindex="0" aria-describedby="espParameterTip">单侧最大摆角</span><span>± <input id="espSwingAngle" type="number" min="20" max="90" step="0.1" value="78" aria-describedby="espSwingReason"> °</span></label><div class="esp-ramp-row"><label class="esp-ramp-switch"><input id="espRampEnabled" type="checkbox" role="switch">传统逐级增加</label><label><span id="espRampStepLabel" class="esp-param-label" data-esp-help="每完成一次向左或向右的半程，下一端点幅度增加多少度，范围1～10°，默认5°。例如起幅20°、增幅5°：左20°、右25°、左30°，达到最大摆角后保持。柔和模式始终使用此参数。" tabindex="0" aria-describedby="espParameterTip">每次增幅 </span><input id="espRampStep" type="number" min="1" max="10" step="1" value="5"> °</label></div><p id="espSwingPlan" class="esp-hint">左右对称摆动 · ±78°</p><p id="espSwingReason" class="esp-availability" role="status"></p><small class="esp-hint">可设20～90°，请勿超过机构实际允许的摆角。</small></div><div class="esp-gentle-block"><label class="esp-gentle-toggle"><input id="espGentleEnabled" type="checkbox" role="switch">柔和逐级摇摆 · 统一限速</label><p id="espGentleReason" class="esp-availability" role="status"></p><details id="espGentleDetails"><summary>周期与起始幅度</summary><div class="esp-gentle-fields"><label><span id="espGentlePeriodLabel" class="esp-param-label" data-esp-help="设定左端点到右端点、再回到左端点的完整周期，单位秒。若最大摆幅无法在最高速度及保护上限内完成，将延长规划周期并显示实际值；所有正常周期使用同一节拍。" tabindex="0" aria-describedby="espParameterTip">设定完整周期 · 秒</span><input id="espGentlePeriod" type="number" min="0.10" max="5.00" step="0.01" value="1.00"></label><label><span id="espGentleStartLabel" class="esp-param-label" data-esp-help="首次从零点向左摆动的角度，默认20°，不得超过单侧最大摆角。设为0时，第一次实际摆动使用“每次增幅”，之后每半程继续增加。" tabindex="0" aria-describedby="espParameterTip">起始幅度 · °</span><input id="espGentleStart" type="number" min="0" max="90" step="0.1" value="20"></label></div><details class="esp-gentle-expert"><summary>更多保护参数 · 通常无需修改</summary><div class="esp-gentle-fields"><label><span id="espGentleReturnLabel" class="esp-param-label" data-esp-help="平滑回零所用时间的下限，默认1秒；为遵守最高速度及保护上限，实际回零可更长。回零沿累计位置返回原始零点，不按360°取模。" tabindex="0" aria-describedby="espParameterTip">回零时间下限 · 秒</span><input id="espGentleReturn" type="number" min="0.1" max="10" step="0.01" value="1.00"></label><label><span id="espGentleAccelLabel" class="esp-param-label" data-esp-help="输出轴速度变化快慢的保护上限，单位度每秒平方，默认1000。数值越小，加减速越柔和，规划周期可能越长。通常保留默认即可。" tabindex="0" aria-describedby="espParameterTip">加速度保护上限 · °/s²</span><input id="espGentleAccel" type="number" min="1" max="100000" step="1" value="1000"></label><label><span id="espGentleJerkLabel" class="esp-param-label" data-esp-help="加速度变化快慢的保护上限，单位度每秒立方，默认100000。数值越小，速度过渡越缓，规划周期可能越长。通常保留默认即可。" tabindex="0" aria-describedby="espParameterTip">加速度变化率保护 · °/s³</span><input id="espGentleJerk" type="number" min="1" max="1000000" step="1" value="100000"></label></div></details></details><p id="espGentleValidation" class="esp-hint" role="status"></p><p class="esp-hint">每半程按上方“每次增幅”增加，下方三阶段比例对本模式生效。最高速度统一使用下方设置；周期不足时延长规划周期，各周期保持一致。运行中调参先平滑回零再启动；停止时只应用参数。</p></div><label class="esp-rpm"><span id="espRpmLabel" class="esp-param-label" data-esp-help="经过减速箱后的最终输出轴最高速度，默认35 RPM，可设1～100 RPM，精度0.1。柔和与传统摇摆共用此上限；短行程可能达不到上限。不是电机轴转速。" tabindex="0" aria-describedby="espParameterTip">输出轴最高速度 </span><span><input id="espRpm" type="number" min="1" max="100" step="0.1" value="35" required> RPM</span></label><p class="esp-hint">范围 1.0～100.0 RPM，步进 0.1 RPM，均为减速后的输出轴速度。</p><div class="esp-actions"><button id="espApply" class="esp-secondary">应用参数</button><button id="espStart" class="esp-primary">启动 / 应用并启动</button></div></section><section class="card esp-position"><header><div><small>ANGLE CONTROL</small><h2>指定角度</h2></div></header><div class="esp-angle-entry"><input id="espAngleSlider" aria-describedby="espPositionReason" type="range" min="0" max="360" step="0.1" value="0" aria-label="指定输出轴角度"><label>目标角度<input id="espTargetAngle" type="number" min="0" max="360" step="0.1" value="0"> °</label></div><label><span id="espPositionRpmLabel" class="esp-param-label" data-esp-help="指定角度模式的输出轴最高速度，单位RPM，范围1～100，精度0.1。此模式保留独立速度设置。" tabindex="0" aria-describedby="espParameterTip">输出轴最高速度</span><input id="espPositionRpm" type="number" min="1" max="100" step="0.1" value="35"> RPM</label><div class="esp-actions"><button id="espPositionGo" class="esp-primary" aria-describedby="espPositionReason">转到指定角度</button></div><p id="espPositionReason" class="esp-availability" role="status"></p><p class="esp-hint">拖动滑块实时转动；角度输入框按回车执行；以原始零点为基准，360°保留完整一圈位移。到位保持使能。</p></section><section class="card esp-rotate"><header class="esp-rotation-heading"><div><small>连续旋转测试</small><h2>设定一次，连续转动</h2><p>设置输出轴速度、总时间和方向</p></div><span id="espRotateStatus" class="esp-rotation-status">未连接</span></header>
 <div class="esp-rotation-fields"><label for="espRotateRpm"><span id="espRotateRpmLabel" class="esp-param-label" data-esp-help="连续旋转模式的输出轴最高速度，单位RPM，范围1～100，精度0.1。此模式保留独立速度设置。" tabindex="0" aria-describedby="espParameterTip">最高转速</span><span class="esp-unit-input"><input id="espRotateRpm" type="number" min="1" max="100" step="0.1" value="35" inputmode="decimal"><span>RPM</span></span><small>减速后的输出轴</small></label><label for="espDuration">运行时长<span class="esp-unit-input"><input id="espDuration" type="number" min="0.1" max="3600" step="0.1" value="10" inputmode="decimal"><span>秒</span></span><small>包含加速、匀速和减速</small></label></div>
 <div class="esp-direction-field"><span>旋转方向</span><input id="espDirection" type="hidden" value="1"><div class="esp-direction-buttons" role="group" aria-label="连续旋转方向"><button id="espForward" type="button" aria-pressed="true"><span aria-hidden="true">↻</span> 正转</button><button id="espReverse" type="button" aria-pressed="false"><span aria-hidden="true">↺</span> 反转</button></div></div>
 <div class="esp-rotation-plan"><div class="esp-plan-heading"><span>本次计划预览</span><strong id="espRotationTurns">约 2.50 圈</strong></div><p id="espRotationSummary">正转 · 10 秒 · 最高 25 RPM</p><div class="esp-rotation-stages" aria-hidden="true"><span id="espRotationAccel"></span><span id="espRotationCruise"></span><span id="espRotationDecel"></span></div><div class="esp-rotation-stage-labels"><span id="espRotationAccelTime">加速 4 秒</span><span id="espRotationCruiseTime">匀速 2 秒</span><span id="espRotationDecelTime">减速 4 秒</span></div><small>圈数按当前三阶段曲线估算</small></div>
 <button id="espRotateGo" type="button" aria-describedby="espRotateReason" class="esp-primary esp-rotation-start"><span aria-hidden="true">▶</span> 开始连续旋转</button><p id="espRotateReason" class="esp-availability" role="status"></p><p class="esp-rotation-note">到时停在当前位置并保持使能；点击“平滑回零停机”会走回累计圈数。</p></section></div><section id="espGentlePreview" class="card esp-gentle-preview" hidden><header><h2>柔和摇摆 · 指令曲线预览</h2><label>显示<select id="espGentleView"><option value="startup">启动渐强</option><option value="cycle">稳定一周期</option></select></label></header><p id="espGentleSummary" class="esp-hint"></p><div class="esp-gentle-charts"><div><strong>角度 · °</strong><svg viewBox="0 0 360 116" role="img" aria-label="输出轴角度随时间变化"><path class="esp-gentle-grid" d="M12 55H348M12 10V100H348"/><path id="espGentleAnglePath" class="esp-gentle-line"/><text id="espGentleAngleScale" x="15" y="18"></text></svg></div><div><strong>有方向速度 · RPM</strong><svg viewBox="0 0 360 116" role="img" aria-label="输出轴速度随时间变化"><path class="esp-gentle-grid" d="M12 55H348M12 10V100H348"/><path id="espGentleSpeedPath" class="esp-gentle-line"/><text id="espGentleSpeedScale" x="15" y="18"></text></svg></div><div><strong>加速度 · °/s²</strong><svg viewBox="0 0 360 116" role="img" aria-label="输出轴加速度随时间变化"><path class="esp-gentle-grid" d="M12 55H348M12 10V100H348"/><path id="espGentleAccelPath" class="esp-gentle-line"/><text id="espGentleAccelScale" x="15" y="18"></text></svg></div></div><p id="espGentleTime" class="esp-hint"></p></section><div class="esp-bottom-row"><section class="card esp-live"><header><div><small>DEVICE STATUS</small><h2>当前运行</h2></div><span id="espState">未连接</span></header><div class="esp-motion-board"><figure id="espMotionPreview" class="esp-motion-dial" data-state="unknown"><svg viewBox="0 0 160 160" role="img" id="espMotionDial" aria-label="输出轴指令角度待读取"><circle class="esp-dial-face" cx="80" cy="80" r="64"/><g class="esp-dial-ticks"><line x1="80" y1="13" x2="80" y2="22" transform="rotate(0 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(30 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(60 80 80)"/><line x1="80" y1="13" x2="80" y2="22" transform="rotate(90 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(120 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(150 80 80)"/><line x1="80" y1="13" x2="80" y2="22" transform="rotate(180 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(210 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(240 80 80)"/><line x1="80" y1="13" x2="80" y2="22" transform="rotate(270 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(300 80 80)"/><line x1="80" y1="13" x2="80" y2="18" transform="rotate(330 80 80)"/></g><text x="80" y="9">180°</text><text x="10" y="83">+90°</text><text x="150" y="83">−90°</text><text x="80" y="157">0°</text><g id="espMotionNeedle" class="esp-motion-needle"><line x1="80" y1="80" x2="80" y2="137"/><circle cx="80" cy="137" r="3"/></g><circle class="esp-dial-pin" cx="80" cy="80" r="4"/></svg><figcaption><strong id="espMotionAngle">—</strong><small id="espMotionHint">输出轴 · 指令模拟</small></figcaption></figure><div class="esp-motion-values"><div class="esp-live-speed"><strong id="espLiveRpm">—</strong><span>RPM · 当前指令速度</span></div><div class="esp-status-grid"><div><span>已生效最高速度</span><strong id="espActiveRpm">—</strong></div><div><span>输出轴指令角度</span><strong id="espAngle">—</strong></div><div><span>已生效时间比例</span><strong id="espActiveRatios">—</strong></div><div><span>驱动状态</span><strong id="espDriver">—</strong></div></div></div></div><div class="esp-resources" aria-label="ESP32资源监测"><div class="esp-resource-heading"><strong>ESP32 资源</strong><small>每秒采样 · 无独立 GPU</small></div><div class="esp-resource-gauges"><div class="esp-resource-item"><div id="espResourceCpu0" class="esp-mini-gauge" role="meter" aria-label="CPU 0使用率" aria-valuemin="0" aria-valuemax="100"><strong id="espResourceCpu0Value">—</strong></div><span>CPU 0</span></div><div class="esp-resource-item"><div id="espResourceCpu1" class="esp-mini-gauge" role="meter" aria-label="CPU 1使用率" aria-valuemin="0" aria-valuemax="100"><strong id="espResourceCpu1Value">—</strong></div><span>CPU 1</span></div><div class="esp-resource-item"><div id="espResourceRam" class="esp-mini-gauge" role="meter" aria-label="内部堆内存使用率" aria-valuemin="0" aria-valuemax="100"><strong id="espResourceRamValue">—</strong></div><span>内部堆内存</span></div></div><p id="espResourceDetail" class="esp-hint">连接后读取；需固件1.16.0。</p><p class="esp-resource-note">CPU按空闲任务统计；脉冲轮询会占用核心，高占用不等于丢步。</p></div><section class="esp-power" aria-label="联网待机与保护"><div class="esp-power-heading"><strong id="espPowerState">待机状态待读取</strong><small id="espWatchdogState">看门狗待读取</small></div><div class="esp-power-controls"><label><span class="esp-param-label" data-esp-help="只有Wi-Fi已连接、电机停止且已脱机后才计时。默认3分钟，0关闭自动待机；范围0～1440分钟，步进0.1分钟。查询状态和日志不打断计时；控制指令先唤醒再执行，唤醒不改变电机使能。联网待机使用无线节电和CPU降频，不是断网深睡；断网时退出待机并自动重连。" tabindex="0" aria-describedby="espParameterTip">空闲后休眠</span><input id="espSleepMinutes" type="number" min="0" max="1440" step="0.1" value="3"><span>分钟</span></label><button type="button" id="espSleepApply">应用</button></div><p id="espPowerDetail" class="esp-hint" role="status">默认3分钟 · 仅联网、停机且脱机后计时</p></section><p id="espSwingActive" class="esp-hint">摆角状态待读取</p><p id="espPending" class="esp-pending">等待设备状态</p><p id="espRefreshRate" class="esp-refresh-rate">状态刷新：目标 10 次/秒</p><p id="espUpdated" class="esp-hint">速度与角度来自脉冲指令估算，没有编码器反馈。</p></section><section class="card esp-profile"><header><div><small>MOTION PROFILE</small><h2>三阶段时间分配</h2></div><strong id="espTotal">合计 100%</strong></header><div class="esp-profile-tools"><p>拖动曲线松开后自动应用；停止时不启动，运行中在下个零速端点生效。手输比例只需填两项。</p><label>自动计算<select id="espAutoPhase" aria-label="自动计算哪个阶段"><option value="decel">后段 · 减速</option><option value="cruise">中段 · 匀速</option><option value="accel">前段 · 加速</option></select></label></div><div class="esp-ratios"><label><span id="espAccelLabel" class="esp-param-label" data-esp-help="一次半程中用于从零速加速的时间占比，默认30%。柔和模式使用平滑加速。设为0%表示跳过加速，起步速度会突变，可能丢步；三个阶段合计100%。" tabindex="0" aria-describedby="espParameterTip">前段 · 加速</span><input id="espAccel" type="number" min="0" max="100" step="0.1" value="30"><span>% 时间</span></label><label><span id="espCruiseLabel" class="esp-param-label" data-esp-help="一次半程中保持该段峰值速度的时间占比，默认40%。小幅摇摆的峰值可能低于速度上限；三阶段合计100%。" tabindex="0" aria-describedby="espParameterTip">中段 · 匀速</span><input id="espCruise" type="number" min="0" max="100" step="0.1" value="40"><span>% 时间</span></label><label><span id="espDecelLabel" class="esp-param-label" data-esp-help="一次半程中用于减速至端点零速的时间占比，默认30%。设为0%表示跳过减速，换向会更突然；三个阶段合计100%。" tabindex="0" aria-describedby="espParameterTip">后段 · 减速</span><input id="espDecel" type="number" min="0" max="100" step="0.1" value="30"><span>% 时间</span></label></div><svg id="espCurve" class="esp-curve" viewBox="0 0 1000 170" role="group" aria-label="可拖动的速度曲线，使用左右方向键也可以调整分界点"><path class="esp-curve-grid" d="M40 25H960M40 135H960"/><path id="espCurveFill" class="esp-curve-fill"/><path id="espCurveLine" class="esp-curve-line"/><g id="espAccelHandle" class="esp-curve-handle" role="slider" tabindex="0" aria-label="加速时间占比" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40"><circle class="esp-handle-hit" r="23"/><circle class="esp-handle-knob" r="9"/></g><g id="espDecelHandle" class="esp-curve-handle" role="slider" tabindex="0" aria-label="减速时间占比" aria-valuemin="0" aria-valuemax="100" aria-valuenow="40"><circle class="esp-handle-hit" r="23"/><circle class="esp-handle-knob" r="9"/></g></svg><div class="esp-curve-labels"><span>起点 · 零速</span><span>终点 · 零速</span></div><div class="esp-phase-bar"><span id="espAccelBar">加速 40%</span><span id="espCruiseBar">匀速 20%</span><span id="espDecelBar">减速 40%</span></div><p id="espValidation" class="esp-hint">三段各 0～100%，合计100%。设为0%将跳过该阶段，速度会突变。</p></section></div><details class="card esp-advanced"><summary>高级设置与使用说明 <span>减速比 · 手动校准 · 运行说明</span></summary><div class="esp-advanced-grid"><section class="esp-machine"><header><h2>传动设置</h2><strong id="espGearActive">当前减速比：待读取</strong></header><div class="esp-form-row"><label><span id="espGearRatioLabel" class="esp-param-label" data-esp-help="电机轴每转多少圈，最终输出轴才转1圈。默认15，可设1～50。所有RPM与角度仍表示减速后的输出轴；修改后必须与实际减速箱一致。" tabindex="0" aria-describedby="espParameterTip">减速比 · 电机转数 : 输出轴 1 圈</span><input id="espGearRatio" type="number" min="1" max="50" step="0.001" value="15"></label><label>驱动器每圈脉冲数<input id="espPulsesPerRev" type="number" min="200" max="51200" step="1" value="800" list="espPulseChoices"></label><datalist id="espPulseChoices"><option value="200"><option value="400"><option value="800"><option value="1600"><option value="3200"><option value="6400"><option value="12800"><option value="25600"></datalist><button id="espGearApply">应用传动设置</button></div><p class="esp-hint">每圈脉冲数必须与驱动器拨码相同，网页不会改变硬件拨码。默认800脉冲/圈、15∶1。仅允许回零停机脱机后修改；重启恢复代码默认值。速度上限随脉冲频率限制调整。</p></section><section class="esp-calibrate"><h2>手动零点校准</h2><p class="esp-hint">失步或手动移轴后：先回零停机，再脱机调整，将输出轴摆正朝下，最后明确确认零点。全部模式共用三阶段时间比例；柔和模式的加减速段使用平滑曲线。切换模式先平滑制动，启动自动摇摆前自动回原始零点。</p><div class="esp-actions"><button id="espRelease">脱机，手动调整</button><button id="espZero">已摆正，确认当前位置为零点</button></div><p id="espModeNotice" role="status"></p></section></div><p class="esp-footnote">运行中的参数在下一个端点零速时生效；正常经过零点不减速。新模式切换会先平滑制动。参数重启后恢复固件默认值；断开面板或网络不会自动停机。OTA 更新请先回零停机。最高速度为指令值，较高转速是否丢步需带载验证。</p></details><section class="card esp-device-logs" aria-label="设备运行日志"><header><div><h2>设备运行日志</h2><small>每秒增量读取 · 设备最近48条 · 页面最多300行 · 重启清空</small></div><div class="esp-log-actions"><label><input id="espLogFollow" type="checkbox" checked> 自动滚动</label><button id="espLogPause" type="button">暂停读取</button><button id="espLogClear" type="button">清空显示</button></div></header><p id="espLogStatus" class="esp-hint" role="status">连接设备后读取运行日志；需固件v1.16.0。</p><pre id="espLogOutput" tabindex="0" aria-label="设备日志内容"></pre></section><div id="espParameterTip" class="esp-param-tooltip" role="tooltip" hidden></div>`;
 const visible=()=>!document.hidden&&$('overview').dataset.view==='esp32';
 const notice=(text,error=false)=>{$('espNotice').textContent=text;$('espNotice').title=text;$('espNotice').dataset.error=String(error);};
 // 仅成功认证后保存；打开页面只恢复输入框，不连接或启动电机。
 const savedConnectionKey='jef.esp32.connection.v1',rememberChoiceKey='jef.esp32.remember';
 const isMac=document.documentElement?.dataset?.platform==='macos';
 let connectionBackend='checking',rememberEpoch=0,passwordAddress='',credentialReady;
 const validConnection=saved=>saved&&typeof saved.address==='string'&&typeof saved.key==='string'&&saved.key.length>0&&saved.key.length<=128&&!/[\r\n\0]/.test(saved.key);
 function restoreSavedKey({preserveInput=false}={}){if(preserveInput&&$('espKey').value)return;if($('espRemember').checked&&rememberedConnection?.address===$('espAddress').value.trim())$('espKey').value=rememberedConnection.key;else if(!preserveInput)$('espKey').value='';passwordAddress=$('espAddress').value.trim();}
 async function requestConnection(operation,values={}){
  const response=await fetch('/api/esp32/connection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({operation,...values}),signal:AbortSignal.timeout(operation==='scan'?10000:6000)});
  if(response.status===404||response.status===405){const error=Error('请重启 JEF assistant 后台，启用本机密码保存');error.oldBackend=true;throw error;}
  const data=await response.json();if(!response.ok){const error=Error(data.error||'本机密码保存服务不可用');error.serviceAvailable=true;throw error;}
  if(data.protocol!==1||(operation==='read'&&!Object.prototype.hasOwnProperty.call(data,'connection'))){const error=Error('请重启 JEF assistant 后台，启用本机密码保存');error.oldBackend=true;throw error;}
  return data;
 }
 // 名称通过文本转义显示，设备密码只在内存和本机加密文件保存。
 const escapeDeviceText=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

 // 仅缓存IP与名称，不包含密码；显示使用文本，避免名称被当作网页内容。
 const deviceNameKey='jef.esp32.deviceNames.v1',deviceNames=new Map();let nameLookupAddress='';
 const cleanDeviceName=value=>typeof value==='string'?value.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,64):'';
 const validNameAddress=value=>typeof value==='string'&&/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)&&value.split('.').every(n=>Number(n)<=255);
 try{const entries=JSON.parse(localStorage.getItem(deviceNameKey)||'[]');if(Array.isArray(entries))for(const pair of entries.slice(-32))if(Array.isArray(pair)&&validNameAddress(pair[0])&&cleanDeviceName(pair[1]))deviceNames.set(pair[0],cleanDeviceName(pair[1]));}catch{}
 function knownDeviceName(ip){const cached=deviceNames.get(ip);if(cached)return cached;const saved=cleanDeviceName(deviceProfiles.find(p=>p.address===ip)?.name);return saved&&saved!=='默认设备'?saved:'';}
 function renderDeviceName(){const ip=$('espAddress').value.trim(),name=knownDeviceName(ip),label=$('espDeviceName');label.textContent=name||(!ip?'设备名待获取':nameLookupAddress===ip?'正在获取设备名…':'名称未获取');label.title=name||'连接后自动查找网络端口名，也可点击扫描设备获取';}
 function rememberDeviceNames(devices){let changed=false;for(const device of devices){const name=cleanDeviceName(device.name);if(!validNameAddress(device.address)||!name)continue;deviceNames.delete(device.address);deviceNames.set(device.address,name);changed=true;}while(deviceNames.size>32)deviceNames.delete(deviceNames.keys().next().value);if(changed)try{localStorage.setItem(deviceNameKey,JSON.stringify([...deviceNames]));}catch{}renderDeviceName();}
 async function resolveDeviceName(epoch){const ip=$('espAddress').value.trim();if(!discoveryReady||knownDeviceName(ip)||!validNameAddress(ip))return;nameLookupAddress=ip;renderDeviceName();try{const result=await requestConnection('scan');if(epoch===generation&&$('espAddress').value.trim()===ip)rememberDeviceNames(Array.isArray(result.devices)?result.devices:[]);}catch{}finally{if(nameLookupAddress===ip)nameLookupAddress='';renderDeviceName();}}
 function updateConnectButton(){const button=$('espConnect');button.disabled=connecting;button.type=connected?'button':'submit';button.textContent=connecting?'连接中…':connected?'断开设备':'连接设备';button.dataset.state=connecting?'connecting':connected?'connected':'disconnected';button.setAttribute('aria-busy',String(connecting));$('espAddress').disabled=connecting;$('espKey').disabled=connecting;renderDeviceName();}
 function renderDiscoveryControls(){
  $('espDeviceScan').disabled=!discoveryReady||scanning;$('espDeviceScanLabel').textContent=scanning?'扫描中…':'扫描设备';$('espScanOverlay').hidden=!scanning;$('espDeviceScan').setAttribute('aria-busy',String(scanning));$('espDeviceScan').title=discoveryReady?'查找同一路由器下的ArduinoOTA设备':'扫描设备需要重启JEF assistant后台';
 }
 function receiveProfiles(data){
  if(data.profileVersion!==2||!Array.isArray(data.profiles))return;
  profileBackendReady=true;discoveryReady=data.discoveryVersion>=1;deviceProfiles=data.profiles;selectedProfileId=data.selectedId||'';renderDiscoveryControls();
 }
 function disconnectForSelection(){connectionAttempt++;connecting=false;nameLookupAddress='';
  cancelZeroSync();cancelPositionStream();clearTimeout(timer);resetWaiting=false;generation++;connected=false;snapshot=null;key='';address='';refreshSamples=[];
  for(const [id,text]of [['espConnection','尚未连接'],['espState','未连接'],['espLiveRpm','—'],['espAngle','—'],['espDriver','未知'],['espActiveRpm','—'],['espActiveRatios','—'],['espPending','等待设备状态'],['espSwingActive','摆角状态待读取'],['espVersions','固件 待读取'],['espRotateStatus','未连接']])$(id).textContent=text;
 }
 function fillSelectedProfile(){
  const profile=deviceProfiles.find(p=>p.id===selectedProfileId);rememberEpoch++;rememberedConnection=profile?.key?{address:profile.address,key:profile.key}:null;
  $('espAddress').value=profile?.address||'';$('espKey').value=profile?.key||'';$('espRemember').checked=true;passwordAddress=$('espAddress').value;
  $('espRememberInfo').textContent=profile?.key?'已恢复此设备本机加密保存的IP和密码':'输入此设备IP和密码，连接成功后自动记住';
  notice('已切换设备，请点击连接。上一设备的运行状态不会因此改变。');updateControls();
 }
 async function manageDevice(operation,values={}){
  if(!profileBackendReady||busy)return;busy=true;updateControls();
  try{
   const data=await requestConnection(operation,values);
   disconnectForSelection();
   receiveProfiles(data);
   fillSelectedProfile();
  }catch(error){notice(error.message,true);}
  finally{busy=false;renderDiscoveryControls();updateControls();}
 }
 // 扫描只发现网络公告，不尝试密码或启动电机，选中后再人工连接。
 $('espDeviceScan').onclick=async()=>{
  if(!discoveryReady||scanning)return;scanning=true;discovered=[];$('espDiscoveryPanel').hidden=false;$('espDiscoverySelect').innerHTML='';$('espDiscoveryUse').disabled=true;$('espDiscoveryInfo').textContent='正在查找局域网设备，约需6秒…';renderDiscoveryControls();
  try{
   const result=await requestConnection('scan');discovered=Array.isArray(result.devices)?result.devices:[];rememberDeviceNames(discovered);
   $('espDiscoverySelect').innerHTML=discovered.map((device,i)=>'<option value="'+i+'">'+escapeDeviceText(device.name||'名称未获取')+' · '+escapeDeviceText(device.address)+'</option>').join('');$('espDiscoverySelect').value=discovered.length?'0':'';
   $('espDiscoveryUse').disabled=!discovered.length;
   $('espDiscoveryInfo').textContent=discovered.length?'找到'+discovered.length+'台OTA候选设备，选中后输入密码连接以确认控制协议。':'未发现设备。请确认同一路由器、设备已联网且支持ArduinoOTA；也可直接填写设备IP和密码连接。';
  }catch(error){$('espDiscoveryInfo').textContent=error.message;}
  finally{scanning=false;renderDiscoveryControls();}
 };
 $('espDiscoveryUse').onclick=async()=>{
  const device=discovered[Number($('espDiscoverySelect').value)];if(!device||busy)return;
  const existing=deviceProfiles.find(profile=>profile.address===device.address);
  if(existing){await manageDevice('select',{deviceId:existing.id});return;}
  const name=window.prompt('为此设备设置名称',device.name);if(name!==null)await manageDevice('add',{name,address:device.address});
 };
 async function loadWebVersion(){$('espWebVersion').textContent='网页 v'+webVersion;try{const response=await fetch('/release-info.json',{cache:'no-store'});const data=await response.json();if(!response.ok||!/^\d+\.\d+\.\d+$/.test(data.version))throw Error('版本不可用');latestWebVersion=/^\d+\.\d+\.\d+$/.test(data.motorPanelVersion||'')?data.motorPanelVersion:'';$('espWebVersion').textContent='网页 v'+webVersion+(latestWebVersion&&latestWebVersion!==webVersion?'（待刷新）':'');}catch{$('espWebVersion').title='当前加载版本；暂未读取到服务器最新版本';}updateVersionMatch();}
 function updateVersionMatch(){
  const missing=firmwareFeatures.some(([capability])=>!snapshot?.capabilities?.includes(capability));
  const incompatible=connected&&missing,backendOld=connected&&(snapshot?.bridgeVersion||0)<(snapshot?.capabilities?.includes('powerStandby')?7:snapshot?.capabilities?.includes('eventLogs')?6:5),webChanged=latestWebVersion&&latestWebVersion!==webVersion;
  $('espVersionMatch').textContent=webChanged?'网页版本已变更 · 请刷新':!connected?'连接后核对':incompatible?'不匹配 · 请更新固件至 v'+REQUIRED_FIRMWARE:backendOld?'固件匹配 · 后台待重启':'已匹配';
  $('espVersionMatch').dataset.state=webChanged?'warning':!connected?'unknown':incompatible||backendOld?'warning':'ok';
  $('espVersionMatch').title=webChanged?'服务器版本v'+latestWebVersion+'，请按Ctrl+F5加载更新后再核对固件':!connected?'连接设备后读取实际固件；网页与固件版本号无需相同':incompatible?'此网页需要固件v'+REQUIRED_FIRMWARE+'或支持全部功能的兼容版本，请手动上传':backendOld?'请重启JEF assistant后台加载新版接口':'网页v'+webVersion+'与当前固件功能匹配，版本号不同也可正常配套';
 }
 loadWebVersion();renderDiscoveryControls();
 async function loadConnection({allowAddressChange=true}={}){
  const epoch=rememberEpoch,gen=generation,initialAddress=$('espAddress').value,initialKey=$('espKey').value;
  try{
   const data=await requestConnection('read');connectionBackend='ready';
   if(epoch!==rememberEpoch||gen!==generation||connected)return;
   receiveProfiles(data);
   if(profileBackendReady&&!validConnection(data.connection)&&$('espAddress').value===initialAddress&&$('espKey').value===initialKey){const profile=deviceProfiles.find(p=>p.id===selectedProfileId);rememberedConnection=null;$('espAddress').value=profile?.address||'';$('espKey').value='';passwordAddress=$('espAddress').value;}
   if(validConnection(data.connection)){
    rememberedConnection=data.connection;
    if($('espRemember').checked&&$('espAddress').value===initialAddress&&$('espKey').value===initialKey&&(allowAddressChange||!initialAddress||data.connection.address===initialAddress)){$('espAddress').value=data.connection.address;restoreSavedKey();$('espRememberInfo').textContent='已恢复本机记住的密码，可直接连接';}
   }else if(!rememberedConnection)$('espRememberInfo').textContent=data.storage==='session'?'源码运行仅在此服务启动期间记住密码':data.storage==='keychain'?'成功连接后保存到 macOS 登录钥匙串，取消勾选可清除':'成功连接后本机加密保存，取消勾选可清除';
  }catch(error){connectionBackend=error.oldBackend?'legacy':error.serviceAvailable?'ready':'unavailable';if(epoch===rememberEpoch)$('espRememberInfo').textContent=error.oldBackend?'请重启助手后台以启用可靠的本机密码保存':error.message;}finally{renderDeviceName();updateCompatibility();}
 }
 async function saveConnection(){
  const saved={address,key},epoch=rememberEpoch,gen=generation;
  try{
   if(connectionBackend==='ready'){
    const targetProfile=deviceProfiles.find(profile=>profile.address===saved.address)||deviceProfiles.find(profile=>profile.id===selectedProfileId&&!profile.address);
    let result=await requestConnection('save',{...saved,...(profileBackendReady?{deviceId:targetProfile?.id}:{})});if(epoch!==rememberEpoch||gen!==generation)return;
    if(profileBackendReady&&result.remembered&&result.deviceId&&result.deviceId!==result.selectedId){const selected=await requestConnection('select',{deviceId:result.deviceId});if(epoch!==rememberEpoch||gen!==generation)return;result={...result,...selected};}
    if(!result.remembered){$('espRememberInfo').textContent='已取消记住密码';return;}
    receiveProfiles(result);rememberedConnection=saved;
    try{localStorage.removeItem(savedConnectionKey);localStorage.setItem(rememberChoiceKey,'true');}catch{}
    $('espRememberInfo').textContent=result.storage==='session'?'密码仅在此服务启动期间记住':result.storage==='keychain'?'密码已保存到 macOS 登录钥匙串':'密码已在本机加密记住，刷新或重开后会自动填入';
   }else if(!isMac){
    localStorage.setItem(savedConnectionKey,JSON.stringify(saved));localStorage.setItem(rememberChoiceKey,'true');
    const verified=JSON.parse(localStorage.getItem(savedConnectionKey)||'null');if(verified?.address!==saved.address||verified?.key!==saved.key)throw Error('保存校验失败');
    if(epoch!==rememberEpoch||gen!==generation)return;rememberedConnection=saved;
    $('espRememberInfo').textContent='暂存于此浏览器；请重启助手后台启用本机加密保存';
   }else $('espRememberInfo').textContent='钥匙串服务暂不可用，密码未保存';
  }catch(error){$('espRememberInfo').textContent=connectionBackend==='ready'?error.message:'密码未能保存；请重启助手后台后重新连接';}
 }
 async function forgetConnection(){
  rememberEpoch++;rememberedConnection=null;
  let localCleared=true;try{localStorage.removeItem(savedConnectionKey);localStorage.setItem(rememberChoiceKey,'false');}catch{localCleared=false;}
  try{if(connectionBackend!=='legacy'){const result=await requestConnection('forget',profileBackendReady&&selectedProfileId?{deviceId:selectedProfileId}:{});receiveProfiles(result);}$('espRememberInfo').textContent=localCleared?'已清除记住的密码':'本机记录已清除，但浏览器旧记录未能清除';}
  catch{$('espRememberInfo').textContent='本机密码尚未清除；请重启后台后再次取消勾选';}
 }
 try{$('espAddress').value=localStorage.getItem('jef.esp32.address')||'';$('espRemember').checked=localStorage.getItem(rememberChoiceKey)!=='false';if(isMac)localStorage.removeItem(savedConnectionKey);else{const saved=JSON.parse(localStorage.getItem(savedConnectionKey)||'null');if($('espRemember').checked&&validConnection(saved)){rememberedConnection=saved;$('espAddress').value=saved.address;restoreSavedKey();}}}catch{}
 passwordAddress=$('espAddress').value.trim();
 $('espAddress').oninput=()=>{renderDeviceName();if($('espAddress').value.trim()!==passwordAddress){$('espKey').value='';restoreSavedKey({preserveInput:true});}};
 $('espKey').oninput=()=>{passwordAddress=$('espAddress').value.trim();};
 $('espRemember').onchange=async()=>{
  if(!$('espRemember').checked){await forgetConnection();return;}
  rememberEpoch++;
  if(connected&&key&&$('espAddress').value.trim()===address){await saveConnection();restoreSavedKey({preserveInput:true});}
  else if(!$('espKey').value){restoreSavedKey({preserveInput:true});if(!$('espKey').value&&connectionBackend==='ready')await loadConnection({allowAddressChange:false});}
  if(!$('espKey').value)$('espRememberInfo').textContent='连接成功后记住密码';
 };
 credentialReady=loadConnection();
 window.addEventListener('pageshow',()=>setTimeout(()=>{if(!connected)restoreSavedKey({preserveInput:true});},0));
 function updateCompatibility(){updateVersionMatch();renderDiscoveryControls();const missing=connected?firmwareFeatures.filter(([capability])=>!snapshot?.capabilities?.includes(capability)).map(([,label])=>label):[];$('espFirmwareNotice').hidden=!missing.length;$('espFirmwareNotice').textContent=missing.length?'请更新 ESP32 固件至 v'+REQUIRED_FIRMWARE+' 或后续兼容版本。当前固件：'+(snapshot.codeVersion||snapshot.firmware||'未知')+'；缺少功能：'+missing.join('、')+'。需要在 Arduino IDE 重新上传固件，刷新网页不能代替烧录。':'';const oldBridge=connected&&(snapshot?.bridgeVersion||0)<(snapshot?.capabilities?.includes('powerStandby')?7:snapshot?.capabilities?.includes('eventLogs')?6:5),passwordBackendOld=connectionBackend==='legacy';$('espBackendNotice').hidden=!oldBridge&&!passwordBackendOld;$('espBackendNotice').textContent=oldBridge?'助手后台需要重启：网页日志及电机参数需要新版后台转发。请停止并重新启动JEF assistant后台后连接。':passwordBackendOld?'本机记住密码需要重启 JEF assistant 后台才能生效；仅刷新网页不够，本次无需重新烧录 ESP32 固件。':'';}
 const gentleFields={gentlePeriod:'espGentlePeriod',gentleStart:'espGentleStart',gentleAccel:'espGentleAccel',gentleJerk:'espGentleJerk',gentleReturn:'espGentleReturn'};
 const gentleDefaults={gentleEnabled:false,gentlePeriod:1,gentleFade:10,gentleStart:20,gentleRpm:35,gentleAccel:1000,gentleJerk:100000,gentleReturn:1};
 function gentleValues(){
  const v={gentleEnabled:$('espGentleEnabled').checked,gentleFade:10,gentleRpm:Number($('espRpm').value)};
  for(const [key,id]of Object.entries(gentleFields)){if(!$(id).value.trim())throw Error('请填写完整摇摆参数');v[key]=Number($(id).value);if(!Number.isFinite(v[key]))throw Error('参数须为有效数字');}
  if(v.gentlePeriod<.1||v.gentlePeriod>5||Math.abs(v.gentlePeriod*100-Math.round(v.gentlePeriod*100))>1e-6)throw Error('设定完整周期0.10～5.00秒，精度0.01秒');
  if(v.gentleStart<0||v.gentleStart>90||v.gentleRpm<1||v.gentleRpm>100||v.gentleAccel<1||v.gentleAccel>100000||v.gentleJerk<1||v.gentleJerk>1000000||v.gentleReturn<.1||v.gentleReturn>10)throw Error('摇摆参数超出输入框标注范围');
  const angle=Number($('espSwingAngle').value);if(!Number.isFinite(angle)||v.gentleStart>angle)throw Error('起始幅度不能超过最大摆幅');return v;
 }
 function gentleShapeAt(u,a,d){u=Math.max(0,Math.min(1,u));const area=1-.5*(a+d);if(a>0&&u<a){const x=u/a;return [a*(x**3-.5*x**4)/area,x*x*(3-2*x)/area,6*x*(1-x)/(a*area)];}if(d>0&&u>1-d){const x=(1-u)/d;return [1-d*(x**3-.5*x**4)/area,x*x*(3-2*x)/area,-6*x*(1-x)/(d*area)];}return [(u-.5*a)/area,1/area,0];}
 function gentlePlan(v){
  const base=settings(),angle=Number($('espSwingAngle').value),step=swingSettings().rampStep,a=base.accelPercent/100,d=base.decelPercent/100,area=1-.5*(a+d),first=Math.min(angle,v.gentleStart>0?v.gentleStart:step),rpm=base.rpm;
  const required=distance=>{let t=distance/(rpm*6*area);for(const ratio of [a,d])if(ratio>0)t=Math.max(t,Math.sqrt(1.5*distance/(area*ratio*v.gentleAccel)),Math.cbrt(6*distance/(area*ratio*ratio*v.gentleJerk)));return t;};
  const period=Math.ceil((Math.max(v.gentlePeriod,2*required(2*angle),4*required(first))-1e-11)*100)/100,half=period/2;
  return {period,half,first,angle,step,a,d,area,rpm,peak:2*angle/(half*area*6),fade:period/4+Math.ceil((angle-first)/step)*half,extended:period>v.gentlePeriod+1e-8};
 }
 function checkGentle(v){if(v.gentleEnabled)gentlePlan(v);}
 function fillGentle(status){if(typeof status.gentleEnabled!=='boolean')return;$('espGentleEnabled').checked=status.gentleEnabled;for(const [key,id]of Object.entries(gentleFields))$(id).value=key==='gentlePeriod'?Number(status[key]??gentleDefaults[key]).toFixed(2):status[key]??gentleDefaults[key];$('espGentleDetails').open=status.gentleEnabled;}
 function gentlePreview(){
  const enabled=$('espGentleEnabled').checked;$('espGentlePreview').hidden=!enabled;
  try{const v=gentleValues(),p=gentlePlan(v);$('espGentleValidation').textContent=enabled?(p.extended?'限速优先：设定'+v.gentlePeriod.toFixed(2)+'秒，规划实际周期'+p.period.toFixed(2)+'秒；各周期保持同一节拍。':'规划周期'+p.period.toFixed(2)+'秒，峰值约'+p.peak.toFixed(1)+' RPM。')+' 最高速度共用下方 '+p.rpm.toFixed(1)+' 输出RPM。':'开启后从起始幅度按每半程增幅，速度受下方上限约束。';$('espGentleValidation').dataset.error='false';if(!enabled)return;
   const firstTime=p.period/4,cycle=$('espGentleView').value==='cycle',start=cycle?p.fade+p.half:0,span=cycle?p.period:Math.min(p.fade+p.period,Math.max(10,p.period*8)),count=Math.min(2400,Math.max(400,Math.ceil(span/p.period*80))),data=[];
   const amplitude=n=>Math.min(p.angle,p.first+Math.max(0,n)*p.step);
   for(let i=0;i<=count;i++){const time=start+span*i/count;let duration=firstTime,u=time/firstTime,x0=0,x1=-p.first;if(time>=firstTime){const k=Math.floor((time-firstTime)/p.half);duration=p.half;u=(time-firstTime-k*p.half)/p.half;x0=(k%2?1:-1)*amplitude(k);x1=(k%2?-1:1)*amplitude(k+1);}const [x,speed,accel]=gentleShapeAt(u,p.a,p.d),distance=x1-x0;data.push([x0+distance*x,distance/duration*speed/6,distance/duration**2*accel]);}
   for(const [j,name]of ['Angle','Speed','Accel'].entries()){const max=Math.max(1,...data.map(point=>Math.abs(point[j])));$('espGentle'+name+'Path').setAttribute('d',data.map((point,i)=>(i?'L':'M')+(12+336*i/count).toFixed(2)+' '+(55-42*point[j]/max).toFixed(2)).join(''));$('espGentle'+name+'Scale').textContent='±'+max.toFixed(j===1?1:0);}
   $('espGentleSummary').textContent='设定周期 '+v.gentlePeriod.toFixed(2)+'秒 · 规划实际 '+p.period.toFixed(2)+'秒 · 起幅 '+v.gentleStart+'° · 每半程 +'+p.step+'° · 最大±'+p.angle+'° · 峰值约 '+p.peak.toFixed(1)+' / 上限 '+p.rpm+' 输出RPM';
   $('espGentleTime').textContent='横轴：'+(cycle?'稳定后一个完整周期':'启动后0～'+span.toFixed(2)+'秒')+'；预计约'+p.fade.toFixed(2)+'秒首次达到最高幅度。三阶段 '+$('espAccel').value+'/'+$('espCruise').value+'/'+$('espDecel').value+'%。曲线为指令规划，实测时间可能更长。';
  }catch(error){$('espGentleValidation').textContent=error.message;$('espGentleValidation').dataset.error='true';$('espGentleSummary').textContent=error.message;for(const name of ['Angle','Speed','Accel'])$('espGentle'+name+'Path').setAttribute('d','');}
 }

 function hasSwingSupport(){return snapshot?.bridgeVersion>=3&&snapshot?.capabilities?.includes('swingSettings');}
 function swingSettings(){const swingAngle=Number($('espSwingAngle').value),rampStep=Number($('espRampStep').value),rampEnabled=$('espRampEnabled').checked;if(!$('espSwingAngle').value.trim()||!Number.isFinite(swingAngle)||swingAngle<20||swingAngle>90||Math.abs(swingAngle*10-Math.round(swingAngle*10))>.000001)throw Error('单侧最大摆角应为20～90°，最多一位小数');if(!$('espRampStep').value.trim()||!Number.isInteger(rampStep)||rampStep<1||rampStep>10)throw Error('每次增加的角度应为1～10°整数');return {swingAngle,rampEnabled,rampStep};}
 function swingPreview(){try{const v=swingSettings(),start=Math.min(30,v.swingAngle),fmt=n=>Number(n.toFixed(1));$('espSwingHeading').textContent='自动摇摆 · ±'+fmt(v.swingAngle)+'°';$('espSwingPlan').textContent=$('espGentleEnabled').checked?'左'+fmt(Math.min(v.swingAngle,Number($('espGentleStart').value)||v.rampStep))+'°起，每半程 +'+v.rampStep+'°，直到±'+fmt(v.swingAngle)+'°':v.rampEnabled?'左'+fmt(start)+'° → 右'+fmt(Math.min(v.swingAngle,start+v.rampStep))+'° → 左'+fmt(Math.min(v.swingAngle,start+2*v.rampStep))+'° … → ±'+fmt(v.swingAngle)+'°':'左右对称摆动 · ±'+fmt(v.swingAngle)+'°';}catch(e){$('espSwingPlan').textContent=e.message;}}
 function settings(rpmId='espRpm'){const values={rpm:Number($(rpmId).value),accelPercent:Number($('espAccel').value),cruisePercent:Number($('espCruise').value),decelPercent:Number($('espDecel').value)};if([rpmId,'espAccel','espCruise','espDecel'].some(id=>$(id).value.trim()===''))throw Error('请填写完整参数');if(!Object.values(values).every(Number.isFinite)||values.rpm<1||values.rpm>100)throw Error('最高速度应为 1.0～100.0 RPM');if(Math.abs(values.rpm*10-Math.round(values.rpm*10))>.000001)throw Error('速度最多填写一位小数，分辨率为 0.1 RPM');if(connected&&values.rpm>(snapshot?.maxRpm||45))throw Error('当前减速比或设备固件允许的速度上限为 '+(snapshot?.maxRpm||45)+' RPM'+(snapshot?.capabilities?.includes('gearRatio')?'':'，请先上传本次固件'));if(values.accelPercent<0||values.decelPercent<0||values.accelPercent>100||values.decelPercent>100||values.cruisePercent<0||values.cruisePercent>100)throw Error('每个阶段范围为 0～100%');if(Math.abs(values.accelPercent+values.cruisePercent+values.decelPercent-100)>.0001)throw Error('三阶段时间比例之和必须为 100%');return values;}
 // 复用现有状态轮询，不新增设备请求；失联后清除快览，避免把旧值当成实时状态。
 // 读取现有状态轮询中的设备RSSI，不新增请求；缺失、失联和过期时不显示旧信号。
 function renderWifiSignal(fresh){
  const el=$('espWifiSignal'),rssi=snapshot?.wifiRssi;
  const valid=fresh&&snapshot.wifiConnected===true&&Number.isInteger(rssi)&&rssi>=-127&&rssi<0;
  const bars=valid?(rssi>=-55?4:rssi>=-67?3:rssi>=-75?2:rssi>=-85?1:0):0;
  const quality=['极弱','弱','一般','良好','强'][bars];
  const message=valid?'ESP32 → 路由器：'+quality+' · '+bars+'/4格 · '+rssi+' dBm（越接近0越强）':!connected?'Wi-Fi信号：未连接':!fresh?'Wi-Fi信号：状态已过期':snapshot?.wifiConnected===false?'Wi-Fi信号：设备未连接路由器':'Wi-Fi信号：暂无数据，请上传固件v1.17.3';
  $('espWifiRssi').textContent=valid?rssi+' dBm':'— dBm';
  el.dataset.bars=String(bars);el.dataset.state=valid?'live':'unknown';el.title=message;el.setAttribute('aria-label',message);
 }
 function renderQuickStatus(){
  if(!connected||statusFailures){renderResources(null);renderMotionPreview(null);}
  const fresh=connected&&statusFailures===0&&snapshot&&Date.now()-lastSeen<6000;
  renderWifiSignal(fresh);
  const state=fresh&&typeof snapshot.driverEnabled==='boolean'?(snapshot.driverEnabled?'enabled':'released'):'unknown';
  $('espQuickDriver').dataset.state=state;
  $('espQuickDriver').textContent=state==='enabled'?'已使能':state==='released'?'已脱机':connected||snapshot?'状态未知':'未连接';
  $('espQuickAngle').textContent=fresh&&Number.isFinite(snapshot.angle)?(snapshot.angle>0?'+':'')+snapshot.angle.toFixed(2)+'°':'—';
 }
 function updateControls(){updateDeviceLogControls();updateConnectButton();updateCompatibility();renderQuickStatus();$('espCommandProgress').dataset.busy=String(busy);$('espConnection').dataset.state=connected?(statusFailures?'reconnecting':'connected'):'disconnected';let valid=true;try{settings();if(hasSwingSupport())swingSettings();if($('espGentleEnabled').checked){checkGentle(gentleValues());if(connected&&((snapshot?.bridgeVersion||0)<5||!snapshot?.capabilities?.includes('gentleSpeedCap')))throw Error('柔和限速需要更新固件v1.16.0并重启后台');}}catch{valid=false;}if(snapshot?.watchdogReady===false||snapshot?.powerReady===false)valid=false;updatePowerControls();const returning=['braking','returning','settling','ota'].includes(snapshot?.state),fresh=connected&&statusFailures===0&&Date.now()-lastSeen<6000;for(const id of ['espApply','espStart'])$(id).disabled=!fresh||busy||!valid||returning;$('espStop').disabled=!connected;$('espRead').disabled=!connected||busy;const bridgeReady=snapshot?.bridgeVersion>=2;
 const gentleWhy=!connected?'请先连接设备':(snapshot?.bridgeVersion||0)<5?'请重启后台以加载柔和模式':!snapshot?.capabilities?.includes('gentleSpeedCap')?'请更新 ESP32 固件至 v1.16.0，旧版未统一限速':!fresh?'设备状态已过期':'';
 $('espGentleEnabled').disabled=!!gentleWhy||busy;$('espGentleReason').textContent=gentleWhy;$('espGentleReason').hidden=!gentleWhy;
 $('espRpm').disabled=!fresh||busy||returning;
 $('espPulsesPerRev').disabled=!snapshot?.capabilities?.includes('pulseConfig')||!fresh||busy||snapshot?.state!=='idle'||snapshot?.angle!==0||snapshot?.driverEnabled;
 const swingWhy=!connected?'请先连接设备':(snapshot?.bridgeVersion||0)<3?'请先重启 JEF assistant 后台':!snapshot?.capabilities?.includes('swingSettings')?'请更新 ESP32 固件至 v'+REQUIRED_FIRMWARE:!fresh?'设备状态已过期':returning?'回零完成后再修改':snapshot?.zeroValid===false?'请先校准零点':'';
 for(const id of ['espSwingAngle','espRampEnabled','espRampStep'])$(id).disabled=!!swingWhy||busy;
 $('espRampEnabled').disabled=$('espRampEnabled').disabled||$('espGentleEnabled').checked;
 $('espSwingReason').textContent=swingWhy;$('espSwingReason').hidden=!swingWhy;
 const supports=capability=>bridgeReady&&snapshot?.capabilities?.includes(capability);
 function reason(capability,{allowBusy=false,needsZero=true}={}){
  if(!connected)return '请先连接设备';
  const missing=[];if(!bridgeReady)missing.push('重启 JEF assistant 后台');
  if(!snapshot?.capabilities?.includes(capability))missing.push('上传 v'+REQUIRED_FIRMWARE+' 固件');
  if(missing.length)return '需要'+missing.join('，并')+'；刷新网页不能代替更新';
  if(needsZero&&(snapshot?.watchdogReady===false||snapshot?.powerReady===false))return '保护未就绪或唤醒异常，请查看设备日志';
  if(needsZero&&snapshot?.zeroValid===false)return '零点待校准：展开高级设置，手动摆正并确认零点';
  if(!fresh&&!(capability==='emergencyStop'&&statusFailures>0))return '设备状态已过期，请重新连接确认';
  // 发送中的临时提示固定在连接栏，避免撑开各模式的说明区域。
  if(snapshot?.state==='ota')return '固件正在更新，完成后再操作';
  return '';
 }
 const positionReason=reason('position'),rotateReason=reason('rotate'),resetReason=reason('resetDefaults',{allowBusy:true}),emergencyReason=reason('emergencyStop',{allowBusy:true,needsZero:false});
 for(const [id,why]of [['espPositionGo',positionReason],['espRotateGo',rotateReason],['espReset',resetReason],['espEmergency',emergencyReason]]){$(id).disabled=!!why||(busy&&['espPositionGo','espRotateGo'].includes(id));$(id).title=why;}
 $('espAngleSlider').disabled=!!reason('position',{allowBusy:true});
 for(const [id,why]of [['espPositionReason',positionReason],['espRotateReason',rotateReason]]){$(id).textContent=why;$(id).hidden=!why;}
 $('espEmergencyReason').textContent=[emergencyReason&&'急停：'+emergencyReason,resetReason&&'复位：'+resetReason].filter(Boolean).join('。');$('espEmergencyReason').hidden=!emergencyReason&&!resetReason;
 $('espEmergencyHint').textContent='使能脱机并非物理切断供电母线，机构会失去保持力';
 const rotateBlocked=rotateReason&&!busy;$('espRotateStatus').textContent=rotateBlocked?(!bridgeReady?'待重启后台':!snapshot?.capabilities?.includes('rotate')?'待更新固件':snapshot?.zeroValid===false?'待校准':'未就绪'):snapshot?.state==='rotating'?'旋转中 · 剩余约 '+Number(snapshot.remainingSeconds||0).toFixed(1)+' 秒':snapshot?.state==='idle'?'已就绪':'其他模式运行中';
 const modern=supports('calibrate');
 $('espGearApply').disabled=!fresh||busy||!snapshot?.capabilities?.includes('gearRatio')||snapshot?.state!=='idle'||Math.abs(snapshot?.angle||0)>.00001||snapshot?.driverEnabled||snapshot?.zeroValid===false;
 $('espRelease').disabled=!fresh||busy||!modern||snapshot?.state!=='idle';
 $('espZero').disabled=!fresh||busy||!modern||snapshot?.state!=='idle'||snapshot?.driverEnabled||snapshot?.zeroValid!==false;
 if(snapshot?.zeroValid===false){$('espApply').disabled=true;$('espStart').disabled=true;}
root.querySelectorAll('[data-esp-rpm]').forEach(b=>{b.disabled=!fresh||busy||returning||snapshot?.watchdogReady===false||snapshot?.powerReady===false||snapshot?.zeroValid===false||Number(b.dataset.espRpm)>(snapshot?.maxRpm||45);b.setAttribute('aria-pressed',String(Number(b.dataset.espRpm)===Number($('espRpm').value)));});}
 function preview(){rotationPreview();swingPreview();gentlePreview();const a=Number($('espAccel').value),c=Number($('espCruise').value),d=Number($('espDecel').value),sum=a+c+d;let error='';try{settings();if(hasSwingSupport())swingSettings();if($('espGentleEnabled').checked)checkGentle(gentleValues());}catch(e){error=e.message;}$('espTotal').textContent='合计 '+sum.toFixed(1).replace('.0','')+'%';$('espTotal').dataset.error=String(!!error);$('espValidation').textContent=error||'时间比例有效。0%将跳过该阶段，速度可能突变；图形不是实测速度。';$('espValidation').dataset.error=String(!!error);if(sum>0&&Number.isFinite(sum)&&[a,c,d].every(v=>v>=0)){const x1=40+920*a/sum,x2=40+920*(a+c)/sum;$('espCurveLine').setAttribute('d',`M40 135 L${x1} 25 L${x2} 25 L960 135`);$('espCurveFill').setAttribute('d',`M40 135 L${x1} 25 L${x2} 25 L960 135 Z`);for(const [id,phase,x]of [['espAccelHandle','accel',x1],['espDecelHandle','decel',x2]]){const handle=$(id),bounds=handleBounds({accel:a,cruise:c,decel:d},phase);const y=Math.abs(x1-x2)<20?(phase==='accel'?12:38):25;handle.setAttribute('transform','translate('+x+' '+y+')');handle.setAttribute('aria-valuenow',String(phase==='accel'?a:d));handle.setAttribute('aria-valuemax',String(Math.max(0,bounds.max)));}for(const [id,n,label]of [['espAccelBar',a,'加速'],['espCruiseBar',c,'匀速'],['espDecelBar',d,'减速']]){$(id).style.flex=String(n);$(id).textContent=n?label+' '+n+'%':'';}}updateControls();}
 function rotationPreview(){
  const rpm=Number($('espRotateRpm').value),seconds=Number($('espDuration').value),a=Number($('espAccel').value),c=Number($('espCruise').value),d=Number($('espDecel').value),direction=$('espDirection').value==='-1'?'反转':'正转';
  const valid=[$('espRotateRpm'),$('espDuration'),$('espAccel'),$('espCruise'),$('espDecel')].every(e=>e.value.trim()!=='')&&[rpm,seconds,a,c,d].every(Number.isFinite)&&rpm>=1&&rpm<=100&&seconds>=.1&&seconds<=3600&&[a,c,d].every(v=>v>=0&&v<=100)&&Math.abs(a+c+d-100)<.0001;
  const fmt=n=>Number(n.toFixed(2)).toLocaleString('zh-CN',{maximumFractionDigits:2});
  $('espRotationTurns').textContent=valid?'约 '+fmt(rpm*seconds/60*(a*.5+c+d*.5)/100)+' 圈':'请检查参数';
  $('espRotationSummary').textContent=valid?direction+' · '+fmt(seconds)+' 秒 · 最高 '+fmt(rpm)+' RPM':'填写有效速度、时间与合计100%的比例';
  for(const [id,p,label]of [['espRotationAccel',a,'加速'],['espRotationCruise',c,'匀速'],['espRotationDecel',d,'减速']]){const part=$(id);part.style.flex=String(valid?p:0);$(id+'Time').textContent=label+' '+(valid?fmt(seconds*p/100):'—')+' 秒';}
  $('espForward').setAttribute('aria-pressed',String(direction==='正转'));$('espReverse').setAttribute('aria-pressed',String(direction==='反转'));
 }
 function offline(message){cancelZeroSync();cancelPositionStream();$('espRotateStatus').textContent='连接中断';connected=false;$('espConnection').textContent='连接中断';$('espState').textContent='状态未知';$('espLiveRpm').textContent='—';$('espAngle').textContent='—';$('espDriver').textContent='未知';notice(message,true);updateControls();}
 async function request(operation,values={}){const epoch=generation,response=await fetch('/api/esp32',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address,key,operation,...values}),signal:AbortSignal.timeout(6000)}),data=await response.json();if(epoch!==generation)throw Error('连接已变更，本次结果已忽略');if(!response.ok)throw Error(data.error==='不支持的设备操作'?'助手后台仍在运行旧版本，请重启 JEF assistant 后台后再使用指定角度、连续旋转和急停；刷新网页不能更新后台。':data.error||'设备请求失败');return data;}
 // 仅在本次回零指令已执行且设备停在有效零点时同步；不把收到请求当成回零完成。
 function cancelZeroSync(){zeroSyncWaiting=null;zeroSyncEpoch++;}
 function syncZeroControls(s){
  if(!zeroSyncWaiting||!(s.lastCommandId>=zeroSyncWaiting.commandId))return;
  if(s.commandError||s.zeroValid===false){cancelZeroSync();return;}
  if(s.resetPending||s.angle!==0||s.commandRpm!==0||!['idle','settling'].includes(s.state))return;
  $('espAngleSlider').value='0';$('espTargetAngle').value='0';
  cancelPositionStream();zeroSyncWaiting=null;
 }


 // 指针仅跟随设备上报的累计角度，不用设定转速外推，避免停机或断线后虚假旋转。
 let previewLastAngle=null,previewLastAt=0;
 function renderMotionPreview(s){
  const valid=connected&&Number.isFinite(s?.angle),figure=$('espMotionPreview'),needle=$('espMotionNeedle');
  if(!valid){figure.dataset.state='unknown';$('espMotionHint').textContent='位置待读取';$('espMotionAngle').textContent='—';$('espMotionDial').setAttribute('aria-label','输出轴指令角度待读取');needle.style.transition='none';previewLastAngle=null;previewLastAt=0;return;}
  const now=Date.now(),elapsed=now-previewLastAt,animate=previewLastAngle!==null&&elapsed>=20&&elapsed<=400;
  // 保留完整累计角度，跨越三百六十度时不会反向绕一整圈；长时间断更后直接同步位置。
  needle.style.transition=animate?'transform '+elapsed+'ms linear':'none';needle.style.transform='rotate('+s.angle+'deg)';
  previewLastAngle=s.angle;previewLastAt=now;figure.dataset.state=s.zeroValid===false?'uncertain':'ready';
  $('espMotionAngle').textContent=(s.angle>0?'+':'')+s.angle.toFixed(2)+'°';$('espMotionHint').textContent=s.zeroValid===false?'零点待校准 · 估算':'输出轴 · 指令模拟';
  $('espMotionDial').setAttribute('aria-label','输出轴指令估算角度 '+s.angle.toFixed(2)+' 度');
 }
 // 日志以游标增量读取，不存浏览器或磁盘；连接变化时隔离缓存并取消旧请求。
 let deviceLogGeneration=-1,deviceLogCursor=0,deviceLogBoot='',deviceLogNextAt=0,deviceLogPaused=false;
 let deviceLogRequest=null,deviceLogReading=false,deviceLogClearEpoch=0,deviceLogDropped=0;
 const deviceLogLines=[];
 function deviceLogHint(text,error=false){$('espLogStatus').textContent=text;$('espLogStatus').dataset.error=String(error);}
 function paintDeviceLogs(){const output=$('espLogOutput'),top=output.scrollTop;output.textContent=deviceLogLines.join('\n');output.scrollTop=$('espLogFollow').checked?output.scrollHeight:top;}
 function appendDeviceLogLine(line){deviceLogLines.push(line);if(deviceLogLines.length>300)deviceLogLines.splice(0,deviceLogLines.length-300);}
 function cancelDeviceLogRead(){deviceLogRequest?.abort();deviceLogRequest=null;}
 function updateDeviceLogControls(){
  if(!$('espLogStatus'))return;
  $('espLogPause').textContent=deviceLogPaused?'继续读取':'暂停读取';$('espLogPause').disabled=!connected;
  if(!connected){cancelDeviceLogRead();deviceLogHint(deviceLogLines.length?'连接已断开，保留最后收到的日志。':'连接设备后读取运行日志；需固件v1.16.0。');return;}
  if(!snapshot?.capabilities?.includes('eventLogs')){cancelDeviceLogRead();deviceLogHint('日志功能需更新ESP32固件至v1.16.0；现有运动功能仍可使用。',true);return;}
  if((snapshot.bridgeVersion||0)<6){cancelDeviceLogRead();deviceLogHint('请关闭并重新启动JEF assistant后台，启用日志转发；仅刷新网页不够。',true);return;}
  if(deviceLogPaused)deviceLogHint('已暂停读取；设备缓冲只有48条，暂停过久可能覆盖旧记录。');
 }
 function validDeviceLogBatch(data){
  const integer=n=>Number.isInteger(n)&&n>=0&&n<=4294967295;
  if(data.device!=='JEF-SWING'||data.protocol!==1||!/^[0-9a-f]{8}$/.test(data.bootId)||!Array.isArray(data.entries)||data.entries.length>12||![data.firstId,data.lastId,data.nextAfter,data.lost,data.queueDropped].every(integer)||typeof data.more!=='boolean'||data.nextAfter>data.lastId)throw Error('设备日志格式不正确，请核对配套固件');
  let previous=0;for(const entry of data.entries){if(!integer(entry.id)||entry.id===0||entry.id<=previous||entry.id>data.lastId||!integer(entry.ms)||!['info','warn','error'].includes(entry.level)||typeof entry.text!=='string'||entry.text.length>160)throw Error('设备日志内容不正确');previous=entry.id;}
  if(data.entries.length&&data.nextAfter!==data.entries.at(-1).id)throw Error('设备日志游标不一致');
 }
 async function maybeReadDeviceLogs(){
  if(!connected||connecting||busy||statusFailures||!visible()||deviceLogPaused||!snapshot?.capabilities?.includes('eventLogs')||(snapshot.bridgeVersion||0)<6)return;
  if(deviceLogGeneration!==generation){cancelDeviceLogRead();deviceLogGeneration=generation;deviceLogCursor=0;deviceLogBoot='';deviceLogDropped=0;deviceLogLines.length=0;paintDeviceLogs();deviceLogNextAt=Date.now()+1000;deviceLogHint('等待设备运行日志…');}
  if(deviceLogReading||Date.now()<deviceLogNextAt)return;
  deviceLogReading=true;deviceLogNextAt=Date.now()+1000;
  const epoch=generation,clearEpoch=deviceLogClearEpoch,controller=new AbortController();deviceLogRequest=controller;
  const timeout=setTimeout(()=>controller.abort(),2500);
  try{
   const response=await fetch('/api/esp32',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address,key,operation:'logs',after:deviceLogCursor,...(deviceLogBoot?{boot:deviceLogBoot}:{})}),signal:controller.signal});
   const data=await response.json();if(epoch!==generation||!connected||controller.signal.aborted)return;
   if(!response.ok)throw Error(data.error||'日志读取失败');validDeviceLogBatch(data);
   const restarted=deviceLogBoot&&deviceLogBoot!==data.bootId;
   if(restarted){deviceLogCursor=0;deviceLogDropped=0;}
   if(data.bootId===deviceLogBoot&&data.nextAfter<deviceLogCursor)throw Error('设备日志游标回退，请重新连接');
   if(clearEpoch===deviceLogClearEpoch){
    if(restarted)appendDeviceLogLine('—— 设备已重启，以下为本次上电日志 ——');
    if(data.lost)appendDeviceLogLine('[提示] 设备旧日志已覆盖 '+data.lost+' 条。');
    if(data.queueDropped>deviceLogDropped)appendDeviceLogLine('[提示] 事件过多，设备队列累计舍弃 '+data.queueDropped+' 条。');
    for(const entry of data.entries){if(entry.id<=deviceLogCursor)continue;const seconds=Math.floor(entry.ms/1000),time=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':');appendDeviceLogLine('['+time+'.'+String(entry.ms%1000).padStart(3,'0')+'] ['+({info:'信息',warn:'提醒',error:'错误'}[entry.level])+'] '+entry.text);}
    paintDeviceLogs();
   }
   deviceLogBoot=data.bootId;deviceLogCursor=data.nextAfter;deviceLogDropped=data.queueDropped;
   deviceLogHint('已显示 '+deviceLogLines.length+' 行 · 每秒增量读取'+(data.more?' · 还有历史记录待读取':''));
  }catch(error){if(epoch===generation&&connected&&!controller.signal.aborted)deviceLogHint('日志暂不可用：'+error.message,true);else if(epoch===generation&&connected&&!deviceLogPaused&&!document.hidden)deviceLogHint('日志读取超时，下轮自动重试；运动状态继续刷新。',true);}
  finally{clearTimeout(timeout);if(deviceLogRequest===controller)deviceLogRequest=null;deviceLogReading=false;}
 }
 $('espLogPause').onclick=()=>{deviceLogPaused=!deviceLogPaused;if(deviceLogPaused)cancelDeviceLogRead();else{deviceLogNextAt=0;deviceLogHint('正在恢复日志读取…');maybeReadDeviceLogs();}updateDeviceLogControls();};
 $('espLogClear').onclick=()=>{deviceLogClearEpoch++;deviceLogLines.length=0;paintDeviceLogs();deviceLogHint('已清空页面显示，设备日志不受影响；新日志继续追加。');};
 $('espLogFollow').onchange=()=>{if($('espLogFollow').checked){const output=$('espLogOutput');output.scrollTop=output.scrollHeight;}};

 let lastResourceKey='';
 function renderResources(s){
  const r=s?.resources,fresh=connected&&r?.sampled===true&&Number.isFinite(r.sampleAgeMs)&&r.sampleAgeMs>=0&&r.sampleAgeMs<3500;
  const usableCpu=fresh&&r.cpuReady===true,heapValid=fresh&&Number.isFinite(r.heapTotal)&&r.heapTotal>0&&Number.isFinite(r.heapFree)&&r.heapFree>=0&&r.heapFree<=r.heapTotal;
  const values=[usableCpu?r.cpu0:null,usableCpu?r.cpu1:null,heapValid?(1-r.heapFree/r.heapTotal)*100:null];
  const key=JSON.stringify([connected,!!r,fresh,values,r?.heapFree,r?.heapMinimum,r?.heapLargest,r?.cpuMhz,r?.appSize,r?.appSlot]);if(key===lastResourceKey)return;lastResourceKey=key;
  for(const [i,id]of ['Cpu0','Cpu1','Ram'].entries()){
   const value=values[i],valid=Number.isFinite(value)&&value>=0&&value<=100,number=valid?value.toFixed(0):'—',g=$('espResource'+id);
   $('espResource'+id+'Value').textContent=valid?number+'%':'—';g.setAttribute('aria-valuetext',valid?number+'%':'暂无有效采样');g.setAttribute('aria-valuenow',valid?String(value):'');
   const color=value>=95?'#f27676':value>=80?'#e5b76e':'var(--mint)';g.style.background=valid?'conic-gradient('+color+' '+value+'%, var(--border) 0)':'var(--border)';
  }
  if(!fresh){$('espResourceDetail').textContent=!connected?'连接后读取；资源每秒采样。':!r?'请更新固件至1.16.0，启用资源监测。':'资源采样已过期，等待新数据。';return;}
  const kb=n=>Number.isFinite(n)?(n/1024).toFixed(1):'—';
  $('espResourceDetail').textContent=(r.cpuMhz||'—')+' MHz · 可用 '+kb(r.heapFree)+' KiB · 程序 '+(r.appSlot>0?(r.appSize/r.appSlot*100).toFixed(1)+'%':'—')+(!usableCpu?' · CPU等待采样':'');
  $('espResourceDetail').setAttribute('title','内部堆总量 '+kb(r.heapTotal)+' KiB；历史最小可用 '+kb(r.heapMinimum)+' KiB；最大连续空闲块 '+kb(r.heapLargest)+' KiB。程序 '+kb(r.appSize)+' / OTA槽 '+kb(r.appSlot)+' KiB；Flash '+kb(r.flashSize)+' KiB；外部PSRAM '+kb(r.psramTotal)+' KiB；电机任务位于核心 '+r.motorCore+'。');
 }

 function hasPowerSupport(){return snapshot?.bridgeVersion>=7&&snapshot?.capabilities?.includes('powerStandby');}
 function updatePowerControls(){const fresh=connected&&statusFailures===0&&Date.now()-lastSeen<6000;$('espSleepApply').disabled=!fresh||busy||!hasPowerSupport();$('espSleepMinutes').disabled=!fresh||!hasPowerSupport();if(!connected){$('espPowerState').textContent='待机状态待读取';$('espWatchdogState').textContent='看门狗待读取';$('espPowerDetail').textContent='默认3分钟 · 仅联网、停机且脱机后计时';}}
 function renderPowerStatus(s){
  if(!s.capabilities?.includes('powerStandby')){$('espPowerState').textContent='待机功能需固件v1.17.0';$('espPowerDetail').textContent='上传固件并重启助手后台后可设置；原有运动功能仍可使用。';}
  else {$('espPowerState').textContent=s.powerReady===false?'唤醒异常 · 运动已锁定':s.sleeping?'设备休眠中（联网待机）':'设备已唤醒';$('espPowerState').dataset.sleeping=String(!!s.sleeping);
   const timeout=s.sleepAfterSeconds,remaining=Math.max(0,timeout-(s.idleSeconds||0));$('espPowerDetail').textContent=s.powerReady===false?'无法恢复工作频率，保持脱机；请查看日志并重启检查。':s.sleeping?'绿色常亮 · Wi-Fi在线 · 电机保持脱机 · 操作自动唤醒':timeout===0?'自动休眠已关闭':s.state!=='idle'||s.driverEnabled?'运行或保持使能时不休眠 · 设置 '+Number((timeout/60).toFixed(2))+' 分钟后休眠':'脱机空闲约 '+remaining+' 秒后休眠 · 查询状态不打断计时';}
  $('espWatchdogState').textContent=s.capabilities?.includes('taskWatchdog')?(s.watchdogReady?'看门狗 '+(s.watchdogTimeoutSeconds||15)+'秒 · 已保护':'看门狗未就绪 · 运动已锁定'):'看门狗需固件v1.17.0';
  $('espWatchdogState').title='独立监测电机任务与网络任务。超时异常重启后保持脱机，必须手动摆正并确认零点；不是硬件急停。复位原因代码：'+(s.resetReason??'未知');
 }
 function render(s){statusFailures=0;syncZeroControls(s);snapshot=s;lastSeen=Date.now();refreshSamples.push(lastSeen);refreshSamples=refreshSamples.filter(t=>lastSeen-t<2000);const span=lastSeen-refreshSamples[0];$('espRefreshRate').textContent=span>500?'状态刷新：'+((refreshSamples.length-1)*1000/span).toFixed(1)+' 次/秒 · 目标 10 次/秒':'状态刷新：目标 10 次/秒';if(awaitingCommandId&&s.lastCommandId>=awaitingCommandId){if(s.commandError&&awaitingOperation==='reset')resetWaiting=false;notice(s.commandError||'设备已执行请求'+(s.pending?'，参数等待端点生效。':'。'),!!s.commandError);if(!s.commandError&&awaitingOperation==='gear')fill(s);if(!s.commandError&&awaitingOperation==='standby'&&Number.isInteger(s.sleepAfterSeconds))$('espSleepMinutes').value=Number((s.sleepAfterSeconds/60).toFixed(2));awaitingCommandId=0;awaitingOperation='';}if(resetWaiting&&(!s.capabilities?.includes('gentleSwing')||(Object.entries(gentleDefaults).every(([k,v])=>s[k]===v)&&s.pulsesPerRev===800))&&(!s.capabilities?.includes('powerStandby')||s.sleepAfterSeconds===180)&&s.gearRatio===15&&s.swingAngle===78&&s.rampStep===5&&s.rampEnabled===false&&!s.resetPending&&s.angle===0&&['idle','settling'].includes(s.state)&&s.rpm===Math.min(35,s.maxRpm||100)&&s.accelPercent===30&&s.cruisePercent===40&&s.decelPercent===30){fill(s);$('espPositionRpm').value=s.rpm;$('espRotateRpm').value=s.rpm;rotationPreview();resetWaiting=false;notice('复位完成：已回原始零点，恢复'+s.rpm+' RPM、30 / 40 / 30、15∶1、±78°和5°增量，递增和柔和已关闭，设定周期1.00秒、起幅20°、每次增幅5°、脉冲800已恢复，自动待机恢复3分钟。');}connected=true;renderPowerStatus(s);renderResources(s);renderMotionPreview(s);$('espVersions').textContent='固件 '+(s.codeVersion||s.firmware||'未知')+' · 后台 '+((s.bridgeVersion||0)>=5&&connectionBackend==='ready'?'已更新':'待重启');$('espRotateStatus').textContent=s.state==='rotating'?'旋转中 · 剩余约 '+Number(s.remainingSeconds||0).toFixed(1)+' 秒':s.zeroValid===false?'待校准':s.state==='idle'?'已就绪':'其他模式运行中';$('espRotateStatus').dataset.running=String(s.state==='rotating');$('espConnection').textContent='设备已连接';const names={idle:'已停止',waking:'启动准备',swing:'正在摇摆',braking:'正在制动',returning:'正在回零',settling:'零点保持',ota:'无线更新',positioning:'正在指定角度运动',rotating:'正在连续旋转'};$('espState').textContent=s.powerReady===false?'唤醒异常':s.sleeping?'设备休眠中':names[s.state]||'未知状态';$('espLiveRpm').textContent=Number(s.commandRpm).toFixed(1);$('espActiveRpm').textContent=Number(s.rpm).toFixed(1)+' RPM';$('espAngle').textContent=(s.angle>0?'+':'')+Number(s.angle).toFixed(2)+'°';$('espActiveRatios').textContent=[s.accelPercent,s.cruisePercent,s.decelPercent].map(v=>Number(v).toFixed(0)).join(' / ')+' %';$('espDriver').textContent=s.driverEnabled?'已使能':'已脱机';$('espDriver').title=Number.isInteger(s.enableSettleMs)?(s.enableHigh?'高电平使能、低电平脱机':'低电平使能、高电平脱机')+'；脱机转使能后等待至少'+s.enableSettleMs+'毫秒再发脉冲。':'使能时序需上传v1.17.3固件确认';$('espGearActive').textContent=(s.pulsesPerRev||800)+'脉冲/圈 · 当前减速比：'+(s.gearRatio||15)+' : 1 · 速度上限 '+(s.maxRpm||45)+' RPM';
 $('espSwingActive').textContent=s.gentleEnabled?'柔和逐级：设定'+Number(s.gentlePeriod).toFixed(2)+'秒 / 规划实际'+Number(s.gentleEffectivePeriod??s.gentlePeriod).toFixed(2)+'秒 · 当前目标±'+Number(s.currentSwingAmplitude).toFixed(2)+'° · 已生效上限'+s.rpm+' 输出RPM':s.capabilities?.includes('swingSettings')?'已生效：±'+s.swingAngle+'° · '+(s.rampEnabled?'递增开启，每次 '+s.rampStep+'°，当前目标幅度 '+s.currentSwingAmplitude+'°':'递增关闭'):'可调摆角需要上传 v'+REQUIRED_FIRMWARE+' 固件';
 $('espModeNotice').textContent=(s.bridgeVersion||0)<2?'助手后台仍是旧版：请重启后台后使用指定角度、连续旋转和急停。':s.zeroValid===false?'零点待校准：请手动摆正后确认，暂不能启动。':!s.capabilities?.includes('position')?'新模式与减速比设置需要先上传配套的新固件。':s.state==='rotating'?'剩余指令时间约 '+Number(s.remainingSeconds||0).toFixed(1)+' 秒':'原始零点保持有效（脉冲计数估算）';
 if(Array.isArray(s.presets)&&s.presets.length===5)root.querySelectorAll('[data-esp-rpm]').forEach((b,i)=>{b.dataset.espRpm=String(s.presets[i]);const label=b.querySelector?.('strong');if(label)label.textContent=s.presets[i];});
 $('espPending').textContent=s.pending?`等待端点生效：${s.pending.rpm.toFixed(1)} RPM · ${s.pending.accelPercent.toFixed(0)}/${s.pending.cruisePercent.toFixed(0)}/${s.pending.decelPercent.toFixed(0)} %${Number.isFinite(s.pending.swingAngle)?' · ±'+s.pending.swingAngle+'° · 递增'+(s.pending.rampEnabled?'开 / '+s.pending.rampStep+'°':'关'):''}`:'当前无待生效参数';$('espUpdated').textContent='更新于 '+new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · 速度和角度均为指令估算';updateControls();maybeReadDeviceLogs();}
 function fill(s){if(Number.isInteger(s.sleepAfterSeconds))$('espSleepMinutes').value=Number((s.sleepAfterSeconds/60).toFixed(2));fillGentle(s);$('espPulsesPerRev').value=s.pulsesPerRev??800;$('espSwingAngle').value=s.swingAngle??78;$('espRampEnabled').checked=s.rampEnabled===true;$('espRampStep').value=s.rampStep??5;$('espGearRatio').value=s.gearRatio||15;$('espRpm').value=s.rpm;$('espAccel').value=s.accelPercent;$('espCruise').value=s.cruisePercent;$('espDecel').value=s.decelPercent;preview();}
 let refreshPending=null;
 // 同一设备代次只保留一个状态请求，连接填表也不得绕过互斥。
 function refresh({fillForm=false}={}){
  if(!key)return;
  if(reading&&refreshEpoch===generation)return refreshPending;
  reading=true;refreshEpoch=generation;const epoch=generation;
  const pending=(async()=>{
   try{const d=await request('status');if(epoch!==generation)return;render(d);if(fillForm)fill(d);return d;}
   catch(e){
    if(epoch!==generation)return;
    statusFailures++;cancelPositionStream();cancelDeviceLogRead();
    // 密码和协议错误不能用重试掩盖；传输抖动保留会话，暂停新运动并清除旧实时值。
    const terminal=/密码不正确|设备控制密码|设备协议不匹配|设备响应不是面板协议/.test(e.message);
    if(!connected||terminal||(statusFailures>=3&&Date.now()-lastSeen>=6000)){
     if(terminal)key='';offline(e.message);return;
    }
    $('espConnection').textContent='连接重试中';$('espState').textContent='等待状态确认';
    $('espLiveRpm').textContent='—';$('espAngle').textContent='—';$('espDriver').textContent='未知';
    notice('状态读取暂时失败，正在自动重试（第'+statusFailures+'次）。暂停新运动，仍可发送回零或急停。',true);updateControls();
   }finally{if(refreshPending===pending){reading=false;refreshPending=null;}}
  })();refreshPending=pending;return pending;
 }

 async function command(operation,extra={}){if(!connected)return;if(busy&&!['stop','emergency','reset'].includes(operation))return;if(['stop','emergency','start','position','rotate'].includes(operation))resetWaiting=false;if(operation!=='position')cancelPositionStream();let values={};try{if(['configure','start','position','rotate'].includes(operation))values=settings(operation==='position'?'espPositionRpm':operation==='rotate'?'espRotateRpm':'espRpm');
 if(['configure','start'].includes(operation)&&hasSwingSupport()){Object.assign(values,swingSettings());if(snapshot?.bridgeVersion>=5&&snapshot?.capabilities?.includes('gentleSpeedCap')){const gentle=gentleValues();checkGentle(gentle);Object.assign(values,gentle);}else if($('espGentleEnabled').checked)throw Error('柔和模式需要新版后台和v1.16.0固件');}
 if(operation==='position'){const angle=Number($('espTargetAngle').value);if(!$('espTargetAngle').value.trim()||!Number.isFinite(angle)||angle<0||angle>360)throw Error('角度应为 0～360°');values.angle=angle;}
 if(operation==='rotate'){const duration=Number($('espDuration').value),direction=Number($('espDirection').value);if(!Number.isFinite(duration)||duration<0.1||duration>3600||![1,-1].includes(direction))throw Error('请填写有效的旋转时间和方向');values.duration=duration;values.direction=direction;}
 if(operation==='standby'){if(!hasPowerSupport())throw Error('请上传固件v1.17.0并重启助手后台');const text=$('espSleepMinutes').value.trim(),minutes=Number(text);if(!text||!Number.isFinite(minutes)||minutes<0||minutes>1440||Math.abs(minutes*10-Math.round(minutes*10))>1e-6)throw Error('休眠时间范围0～1440分钟，精度0.1分钟；0关闭');values.sleepAfterSeconds=Math.round(minutes*60);}
 if(operation==='gear'){const ratio=Number($('espGearRatio').value);if(!Number.isFinite(ratio)||ratio<1||ratio>50||Math.abs(ratio*1000-Math.round(ratio*1000))>.000001)throw Error('减速比范围 1～50，最多三位小数');values.gearRatio=ratio;if(snapshot?.capabilities?.includes('pulseConfig')){const pulses=Number($('espPulsesPerRev').value);if(!Number.isInteger(pulses)||pulses<200||pulses>51200)throw Error('每圈脉冲须为200～51200整数');values.pulsesPerRev=pulses;}}
 values={...values,...extra};}catch(e){notice(e.message,true);return;}if(['stop','reset','emergency','start','position','rotate','release','zero'].includes(operation))cancelZeroSync();const zeroEpoch=zeroSyncEpoch;busy=true;updateControls();try{const d=await request(operation,values);if(['stop','reset'].includes(operation)&&zeroEpoch===zeroSyncEpoch&&Number.isSafeInteger(d.commandId)&&d.commandId>0)zeroSyncWaiting={commandId:d.commandId};if(operation==='position')positionLastSent=values.angle;if(operation==='reset')resetWaiting=true;awaitingCommandId=d.commandId||0;awaitingOperation=operation;notice(d.message||'设备已接收请求，等待状态确认。');await refresh();}catch(e){notice(e.message,true);}finally{busy=false;updateControls();}}
 // 连接过程互斥，切换设备或断开后，旧请求不能恢复旧连接。
 $('espConnectForm').onsubmit=async e=>{
  e.preventDefault();if(connecting)return;if(connected){disconnectPanel();return;}
  const attempt=++connectionAttempt;connecting=true;clearTimeout(timer);updateControls();
  try{
   await credentialReady;if(attempt!==connectionAttempt)return;
   cancelZeroSync();generation++;const epoch=generation;statusFailures=0;address=$('espAddress').value.trim();key=$('espKey').value||($('espRemember').checked&&rememberedConnection?.address===address?rememberedConnection.key:'');connected=false;snapshot=null;refreshSamples=[];$('espConnection').textContent='正在连接';updateControls();notice('正在读取设备状态…');
   const d=await refresh({fillForm:true});if(!d||epoch!==generation||attempt!==connectionAttempt)return;
   connecting=false;updateControls();try{localStorage.setItem('jef.esp32.address',address);}catch{}
   if($('espRemember').checked)await saveConnection();else await forgetConnection();
   if(epoch!==generation||attempt!==connectionAttempt)return;
   restoreSavedKey();notice((d.bridgeVersion||0)<2?'已连接，但助手后台待重启；指定角度与连续旋转暂不可用。':!d.capabilities?.includes('reset')||!d.capabilities?.includes('emergencyStop')?'已连接；完整功能需要重新上传 v1.16.0 固件。':'设备已连接；参数已读取，电机不会自动启动。');resolveDeviceName(epoch);
  }catch(error){if(attempt===connectionAttempt)offline(error.message);}
  finally{if(attempt===connectionAttempt){connecting=false;updateControls();schedule();}}
 };
 function disconnectPanel(){statusFailures=0;connectionAttempt++;connecting=false;nameLookupAddress='';clearTimeout(timer);cancelZeroSync();cancelPositionStream();resetWaiting=false;generation++;$('espRotateStatus').textContent='未连接';key='';restoreSavedKey();connected=false;snapshot=null;$('espConnection').textContent='尚未连接';$('espState').textContent='未连接';$('espLiveRpm').textContent='—';$('espAngle').textContent='—';$('espDriver').textContent='未知';notice('面板已断开；电机运行状态不会因此改变。');updateControls();}
 $('espConnect').onclick=e=>{if(connected){e?.preventDefault?.();disconnectPanel();}};


 function ratioValues(){return Object.fromEntries(Object.entries(ratioFields).map(([phase,id])=>[phase,Number($(id).value)]));}
 function syncAutomatic(){for(const [phase,id]of Object.entries(ratioFields)){$(id).readOnly=phase===$('espAutoPhase').value;$(id).setAttribute('aria-label',({accel:'加速',cruise:'匀速',decel:'减速'}[phase])+'时间百分比'+($(id).readOnly?'，自动计算':''));}}
 function recalculateAutomatic(){const phase=$('espAutoPhase').value,others=Object.keys(ratioFields).filter(p=>p!==phase);if(others.some(p=>!$(ratioFields[p]).value.trim()||!Number.isFinite(Number($(ratioFields[p]).value)))){$(ratioFields[phase]).value='';preview();return;}const values=completeRatios(ratioValues(),phase);$(ratioFields[phase]).value=String(values[phase]);preview();}
 function setRatioValues(values){for(const [phase,id]of Object.entries(ratioFields))$(id).value=String(values[phase]);preview();}
 let dragPhase='',dragPointer=null;
 function moveHandle(phase,desired){try{settings();setRatioValues(dragRatios(ratioValues(),phase,desired));}catch(e){notice(e.message,true);}}
 const curve=$('espCurve');
 for(const [id,phase]of [['espAccelHandle','accel'],['espDecelHandle','decel']]){
  $(id).onpointerdown=e=>{try{settings();}catch(error){notice(error.message,true);return;}if(e.button!==0&&e.pointerType!=='touch')return;e.preventDefault();dragPhase=phase;dragPointer=e.pointerId;curve.setPointerCapture(e.pointerId);};
  $(id).onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const bounds=handleBounds(ratioValues(),phase),value=ratioValues()[phase],direction=(e.key==='ArrowRight'?1:-1)*(phase==='decel'?-1:1),desired=e.key==='Home'?bounds.min:e.key==='End'?bounds.max:value+direction*(e.shiftKey?5:1);moveHandle(phase,desired);};
 }
 curve.onpointermove=e=>{if(!dragPhase||e.pointerId!==dragPointer)return;const matrix=curve.getScreenCTM();if(!matrix)return;const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse()),percent=(point.x-40)/920*100;moveHandle(dragPhase,dragPhase==='accel'?percent:100-percent);};
 const releaseDrag=e=>{if(e.pointerId!==dragPointer)return;const apply=!!dragPhase&&e.type!=='pointercancel';if(curve.hasPointerCapture(e.pointerId))curve.releasePointerCapture(e.pointerId);dragPhase='';dragPointer=null;if(apply&&!$('espApply').disabled)command('configure');};
 curve.onpointerup=releaseDrag;curve.onpointercancel=releaseDrag;curve.onlostpointercapture=()=>{dragPhase='';dragPointer=null;};

 // 连续拖动最多每八十毫秒下发最新目标；急停、回零和模式切换会取消待发目标。
 let positionTimer=null,positionPending=null,positionLastSent=null,positionEpoch=0;
 function cancelPositionStream(){clearTimeout(positionTimer);positionTimer=null;positionPending=null;positionLastSent=null;positionEpoch++;}
 async function flushPosition(){positionTimer=null;if(positionPending===null||$('espAngleSlider').disabled)return;if(busy){positionTimer=setTimeout(flushPosition,80);return;}const angle=positionPending,epoch=positionEpoch;positionPending=null;if(angle!==positionLastSent)await command('position',{angle});if(epoch===positionEpoch&&positionPending!==null&&positionTimer===null)positionTimer=setTimeout(flushPosition,80);}
 function queuePosition(wait=80){if($('espAngleSlider').disabled)return;const angle=Number($('espTargetAngle').value);if(!Number.isFinite(angle)||angle<0||angle>360)return;positionPending=angle;if(positionTimer===null)positionTimer=setTimeout(flushPosition,wait);}
 $('espReset').onclick=()=>command('reset');$('espEmergency').onclick=()=>command('emergency');
 $('espRotateRpm').oninput=rotationPreview;$('espDuration').oninput=rotationPreview;
 $('espForward').onclick=()=>{$('espDirection').value='1';rotationPreview();};$('espReverse').onclick=()=>{$('espDirection').value='-1';rotationPreview();};
 for(const id of ['espAccelHandle','espDecelHandle'])$(id).onkeyup=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)&&!$('espApply').disabled)command('configure');};
 $('espGearApply').onclick=()=>{if(window.confirm('请确认驱动器拨码与每圈脉冲设置一致，电机已真实回零并脱机。应用后仅改变换算，不会修改硬件拨码。'))return command('gear');};
 for(const id of Object.values(gentleFields)){$(id).oninput=preview;$(id).onchange=()=>{preview();if(!$('espApply').disabled)command('configure');};}
 $('espGentleEnabled').onchange=()=>{$('espGentleDetails').open=$('espGentleEnabled').checked;preview();if(!$('espApply').disabled)command('configure');};$('espGentleView').value='startup';$('espGentleView').onchange=gentlePreview;
 $('espPositionGo').onclick=()=>command('position');$('espRotateGo').onclick=()=>command('rotate');
 $('espAngleSlider').oninput=()=>{$('espTargetAngle').value=$('espAngleSlider').value;queuePosition();};
 $('espAngleSlider').onchange=()=>queuePosition(0);
 $('espTargetAngle').oninput=()=>{const v=Number($('espTargetAngle').value);if(Number.isFinite(v)&&v>=0&&v<=360)$('espAngleSlider').value=v;};
 $('espTargetAngle').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!$('espPositionGo').disabled)command('position');}};
 $('espRelease').onclick=()=>command('release');
 $('espZero').onclick=()=>{if(window.confirm('请确认电机已脱机，且输出轴已手动摆正朝下。将把当前位置重新标定为零点，是否继续？'))command('zero');};
 $('espSleepApply').onclick=()=>command('standby');
 $('espRead').onclick=()=>refresh({fillForm:true});$('espApply').onclick=()=>command('configure');$('espStart').onclick=()=>command('start');$('espStop').onclick=()=>command('stop');
 root.querySelectorAll('[data-esp-rpm]').forEach(b=>b.onclick=()=>{$('espRpm').value=b.dataset.espRpm;preview();command('configure');});
 $('espRpm').oninput=preview;
 for(const id of ['espSwingAngle','espRampStep']){$(id).oninput=preview;$(id).onchange=()=>{preview();if(!$('espApply').disabled&&hasSwingSupport())command('configure');};}
 $('espRampEnabled').onchange=()=>{preview();if(!$('espApply').disabled&&hasSwingSupport())command('configure');};
 $('espRpm').onblur=()=>{const n=Number($('espRpm').value);if($('espRpm').value.trim()&&Number.isFinite(n)&&n>=1&&n<=100){$('espRpm').value=(Math.round(n*10)/10).toFixed(1);preview();}};
 for(const id of Object.values(ratioFields))$(id).oninput=recalculateAutomatic;
 $('espAutoPhase').value='decel';$('espAutoPhase').onchange=()=>{syncAutomatic();recalculateAutomatic();};syncAutomatic();
 function schedule(waitMs=100){clearTimeout(timer);if(visible()&&key&&!connecting)timer=setTimeout(async()=>{const started=Date.now();await refresh();schedule(statusFailures?Math.min(3000,500*2**Math.min(statusFailures-1,3)):Math.max(0,100-(Date.now()-started)));},waitMs);}
 window.addEventListener('jef:viewchange',e=>{if(e.detail?.view==='esp32'){if(key)refresh();schedule();}else clearTimeout(timer);});
 window.addEventListener('jef:tabrefresh',e=>{if(e.detail?.view==='esp32'&&key){const pending=refresh();e.detail.waitUntil?.(pending);}});document.addEventListener('visibilitychange',()=>{schedule();if(document.hidden)cancelDeviceLogRead();});
 // 参数解释跟随鼠标；键盘聚焦可查看，离开或按退出键关闭。
 const tip=$('espParameterTip');let helpTarget=null;
 function hideHelp(){tip.hidden=true;helpTarget=null;}
 function placeHelp(x,y){tip.style.left='0px';tip.style.top='0px';tip.style.left=Math.max(8,Math.min(x+14,window.innerWidth-tip.offsetWidth-8))+'px';tip.style.top=Math.max(8,Math.min(y+18,window.innerHeight-tip.offsetHeight-8))+'px';}
 for(const label of root.querySelectorAll('[data-esp-help]')){
  const show=event=>{helpTarget=label;tip.textContent=label.getAttribute('data-esp-help');tip.hidden=false;const box=label.getBoundingClientRect();placeHelp(event.clientX??box.left,event.clientY??box.bottom);};
  label.addEventListener('mouseenter',show);label.addEventListener('mousemove',event=>{if(helpTarget===label)placeHelp(event.clientX,event.clientY);});label.addEventListener('mouseleave',hideHelp);label.addEventListener('focus',show);label.addEventListener('blur',hideHelp);
 }
 document.addEventListener('keydown',event=>{if(event.key==='Escape')hideHelp();});window.addEventListener('scroll',()=>{if(helpTarget){const box=helpTarget.getBoundingClientRect();if(box.bottom<0||box.top>window.innerHeight)hideHelp();else placeHelp(box.left,box.bottom);}},true);

 $('espConnectForm').addEventListener('submit',schedule);preview();
})();

// 独立版的 USB 恢复入口。局域网电机控制仍使用原来的面板。
import './esp32.js';

const $ = id => document.getElementById(id);
const open = document.createElement('button');
open.id = 'espUsbFlash';
open.type = 'button';
open.textContent = 'ESP 烧录';
$('espDeviceScan').after(open);

document.body.insertAdjacentHTML('beforeend', `
<dialog id="usbFlashDialog" aria-labelledby="usbFlashTitle">
  <div class="release-heading"><div><h2 id="usbFlashTitle">ESP32 USB 烧录</h2><p class="flash-subtitle">ESP32-S3 Super Mini · 4 MB · 固件 v1.17.4</p></div><button id="usbFlashClose" type="button">关闭</button></div>
  <form id="usbFlashForm">
    <label for="usbFlashPort">开发板串口</label>
    <div class="flash-row"><select id="usbFlashPort" required><option value="">请选择 USB 串口</option></select><button id="usbFlashScan" type="button">扫描串口</button></div>
    <p class="flash-help">请用 USB 数据线连接。如无法进入烧录模式，按住 BOOT，按一下 RESET，再松开 BOOT 后重新扫描。</p>
    <label id="usbWifiProfileLabel" for="usbWifiProfile">电脑已保存的 Wi-Fi</label>
    <div class="flash-row"><select id="usbWifiProfile"><option value="">手动输入 Wi-Fi</option></select><button id="usbWifiRefresh" type="button">刷新列表</button></div>
    <p id="usbWifiHelp" class="flash-help" role="status"></p>
    <div class="flash-fields">
      <label>2.4 GHz Wi-Fi 名称<input id="usbWifiSsid" required maxlength="32" autocomplete="off" spellcheck="false"></label>
      <label>Wi-Fi 密码<input id="usbWifiPassword" type="password" maxlength="63" autocomplete="new-password" placeholder="开放网络留空"></label>
    </div>
    <label>设备名（选填）<input id="usbWifiHostname" maxlength="32" autocomplete="off" placeholder="留空时自动生成"></label>
    <p class="flash-help">ESP32 仅支持 2.4 GHz。烧录后，电脑和 ESP32 要在同一局域网内互通。设备控制和 OTA 默认密码均为 11112222。</p>
    <label class="flash-check"><input id="usbDriveOff" type="checkbox" required>已断开电机驱动器电源，确认覆盖所选开发板固件</label>
    <div class="flash-row"><button id="usbFlashStart" type="submit">开始烧录</button></div>
  </form>
  <progress id="usbFlashProgress" max="100" value="0" aria-label="烧录进度" hidden></progress>
  <p id="usbFlashStatus" role="status"></p>
  <details id="usbFlashDetails" hidden><summary>烧录日志</summary><pre id="usbFlashLog"></pre></details>
</dialog>`);

const dialog = $('usbFlashDialog');
const form = $('usbFlashForm');
const portBox = $('usbFlashPort');
const profileBox = $('usbWifiProfile');
const wifiHelp = $('usbWifiHelp');
const passwordBox = $('usbWifiPassword');
const webview = globalThis.chrome?.webview;
if (!webview) {
  $('usbWifiProfileLabel').hidden = true;
  profileBox.parentElement.hidden = true;
  wifiHelp.hidden = true;
}
let requestId = 0;
const pending = new Map();
let profileSelection = 0;
let running = false;

webview?.addEventListener('message', ({data}) => {
  if (data?.kind === 'wifi-response') pending.get(data.id)?.(data.data);
});
function queryWifi(kind, profile) {
  if (!webview) return Promise.resolve(null);
  return new Promise(resolve => {
    const id = ++requestId;
    const timer = setTimeout(() => { pending.delete(id); resolve(null); }, 10000);
    pending.set(id, value => { clearTimeout(timer); pending.delete(id); resolve(value); });
    webview.postMessage({kind, profile, id});
  });
}

async function request(route, body) {
  const options = body === undefined ? {} : {method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(body)};
  const response = await fetch('/api/flash/' + route, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '烧录服务暂不可用。');
  return result;
}

async function loadWifiProfiles() {
  if (!webview) return;
  ++profileSelection;
  const refresh = $('usbWifiRefresh');
  refresh.disabled = true;
  profileBox.disabled = true;
  wifiHelp.textContent = '正在读取 Windows 保存的 Wi-Fi…';
  const profiles = await queryWifi('wifi-list');
  profileBox.replaceChildren(new Option('手动输入 Wi-Fi', ''));
  if (Array.isArray(profiles)) {
    for (const profile of profiles) profileBox.add(new Option(profile.ssid, profile.id));
    wifiHelp.textContent = profiles.length ? '选中一个网络后可自动填入密码。请确认该网络提供 2.4 GHz。' : '未找到保存的网络，可手动输入。';
  } else {
    wifiHelp.textContent = webview ? 'Windows 暂无法读取已保存的 Wi-Fi，可手动输入。' : '浏览器模式请手动填写 Wi-Fi。';
  }
  refresh.disabled = !webview || running;
  profileBox.disabled = !webview || running;
}

profileBox.addEventListener('change', async () => {
  const selection = ++profileSelection;
  const profile = profileBox.value;
  passwordBox.value = '';
  if (!profile) { wifiHelp.textContent = '请输入 2.4 GHz Wi-Fi 名称和密码。'; return; }
  const ssid = $('usbWifiSsid');
  ssid.value = profileBox.selectedOptions[0].textContent;
  wifiHelp.textContent = '正在读取所选网络的密码…';
  const result = await queryWifi('wifi-select', profile);
  if (selection !== profileSelection || !dialog.open || running) return;
  if (result?.available) {
    if (!passwordBox.value && ssid.value === result.ssid) passwordBox.value = result.password;
    wifiHelp.textContent = result.password ? '已读取所选网络的密码，可手动修改。' : '所选网络为开放网络，密码留空。';
  } else wifiHelp.textContent = 'Windows 未提供该网络的密码，请手动填写。';
});

async function scanPorts() {
  const oldPort = portBox.value;
  $('usbFlashScan').disabled = true;
  $('usbFlashStart').disabled = true;
  portBox.replaceChildren(new Option('正在扫描…', ''));
  const status = $('usbFlashStatus');
  try {
    const {ports} = await request('scan', {});
    portBox.replaceChildren(new Option('请选择 USB 串口', ''));
    for (const device of ports) portBox.add(new Option(`${device.port} · ${device.name}`, device.port));
    if (ports.some(device => device.port === oldPort)) portBox.value = oldPort;
    else if (ports.length === 1) portBox.value = ports[0].port;
    status.textContent = ports.length ? `找到 ${ports.length} 个 ESP USB 串口。` : '未找到 ESP USB 串口，请检查数据线或进入 BOOT 模式后重试。';
  } catch (error) {
    portBox.replaceChildren(new Option('扫描失败', ''));
    status.textContent = error.message;
  } finally {
    $('usbFlashScan').disabled = running;
    $('usbFlashStart').disabled = running;
  }
}

function setRunning(active) {
  running = active;
  for (const control of form.elements) control.disabled = active;
  if (!active && !webview) {
    profileBox.disabled = true;
    $('usbWifiRefresh').disabled = true;
  }
  $('usbFlashClose').disabled = active;
}

function renderStatus(result) {
  const progress = $('usbFlashProgress');
  progress.hidden = result.state === 'idle';
  if (result.progress === null) progress.removeAttribute('value');
  else progress.value = result.progress;
  $('usbFlashStatus').textContent = result.message;
  $('usbFlashDetails').hidden = !result.log;
  const log = $('usbFlashLog');
  const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 15;
  log.textContent = result.log;
  if (pinned) log.scrollTop = log.scrollHeight;
}

async function followFlash() {
  setRunning(true);
  for (;;) {
    try {
      const result = await request('status');
      renderStatus(result);
      if (result.state !== 'running') {
        if (result.state === 'done') { passwordBox.value = ''; $('usbDriveOff').checked = false; }
        setRunning(false);
        return;
      }
    } catch { $('usbFlashStatus').textContent = '暂时无法读取进度，正在重试…'; }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
}

open.addEventListener('click', async () => {
  dialog.showModal();
  try {
    const result = await request('status');
    renderStatus(result);
    if (result.state === 'running') { await followFlash(); return; }
  } catch { /* 扫描时会显示服务错误。 */ }
  void scanPorts();
  void loadWifiProfiles();
});
$('usbFlashScan').addEventListener('click', scanPorts);
$('usbWifiRefresh').addEventListener('click', loadWifiProfiles);
$('usbFlashClose').addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (running) event.preventDefault(); });
dialog.addEventListener('close', () => { ++profileSelection; form.reset(); });
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (running) return;
  const input = {port: portBox.value, ssid: $('usbWifiSsid').value, password: passwordBox.value, hostname: $('usbWifiHostname').value.trim(), drivePowerOff: $('usbDriveOff').checked};
  ++profileSelection;
  setRunning(true);
  $('usbFlashStatus').textContent = '正在提交烧录请求…';
  try {
    renderStatus(await request('start', input));
    await followFlash();
  } catch (error) {
    setRunning(false);
    $('usbFlashStatus').textContent = error.message;
  }
});

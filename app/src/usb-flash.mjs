import {execFile, spawn} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash, randomBytes} from 'node:crypto';

const exec = promisify(execFile);
const portPattern = /^COM[1-9]\d{0,4}$/;
const espUsb = /^USB\\VID_303A&PID_1001(?:&|\\)/i;
const configAddress = '0x3ef000';

export async function scanUsbPorts() {
  const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); @((Get-PnpDevice -Class Ports -PresentOnly -ErrorAction Stop | Select-Object FriendlyName,InstanceId)) | ConvertTo-Json -Compress";
  let stdout;
  try {
    ({stdout} = await exec(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', script], {windowsHide: true, timeout: 15000}));
  } catch {
    throw new Error('扫描 USB 串口失败，请检查 Windows 设备管理器后重试。');
  }
  const devices = stdout.trim() ? [JSON.parse(stdout)].flat() : [];
  return devices.filter(device => espUsb.test(device.InstanceId)).flatMap(device => {
    const port = /\((COM[1-9]\d{0,4})\)$/i.exec(device.FriendlyName)?.[1]?.toUpperCase();
    return port ? [{port, name: 'Espressif USB Serial/JTAG', identity: device.InstanceId}] : [];
  }).sort((a, b) => Number(a.port.slice(3)) - Number(b.port.slice(3)));
}

export function encodeNetworkConfig({ssid, password, hostname}) {
  if (typeof ssid !== 'string' || !ssid.trim() || ssid.includes('\0') || Buffer.byteLength(ssid) > 32) {
    throw new Error('请填写有效的 2.4 GHz Wi‑Fi 名称（最多 32 字节）。');
  }
  if (typeof password !== 'string' || password.includes('\0') || (password && (Buffer.byteLength(password) < 8 || Buffer.byteLength(password) > 63))) {
    throw new Error('Wi‑Fi 密码应为 8–63 字节，开放网络可留空。');
  }
  if (typeof hostname !== 'string' || (hostname && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?$/.test(hostname))) {
    throw new Error('设备名最多 32 个字符，可用字母、数字和短横线，首尾用字母或数字。');
  }
  const result = Buffer.alloc(4096, 0xff);
  result.fill(0, 0, 138);
  result.write('JEFWIFI1', 0, 'ascii');
  result.write(ssid, 8, 32, 'utf8');
  result.write(password, 41, 63, 'utf8');
  result.write(hostname || `JEF-MOTOR-${randomBytes(3).toString('hex').toUpperCase()}`, 105, 32, 'ascii');
  return result;
}

function runEsptool(executable, args, onOutput, cwd) {
  return new Promise((resolve, reject) => {
    // 固定可执行文件和参数数组，网络凭据不会进入命令行或进度日志。
    const child = spawn(executable, args, {windowsHide: true, shell: false, cwd, env: {...process.env, TEMP: cwd, TMP: cwd}});
    const timer = setTimeout(() => child.kill(), 180000);
    child.stdout.on('data', onOutput);
    child.stderr.on('data', onOutput);
    child.once('error', reject);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) reject(new Error('烧录超时或进程中断。'));
      else if (code !== 0) reject(new Error('烧录工具返回错误，请查看日志。'));
      else resolve();
    });
  });
}

export function createUsbFlasher({root, directory, scan = scanUsbPorts, run = runEsptool}) {
  const flashDir = path.join(root, 'flash');
  let status = {state: 'idle', progress: 0, log: '', message: ''};
  let scanned = new Map();
  return {
    get busy() { return status.state === 'running'; },
    getStatus() { return {...status}; },
    async scan() {
      const devices = await scan();
      scanned = new Map(devices.map(device => [device.port, device.identity]));
      return devices.map(({port, name}) => ({port, name}));
    },
    async start(input) {
      if (this.busy) throw new Error('已有烧录正在进行。');
      if (!directory || typeof input?.port !== 'string' || !portPattern.test(input.port)) throw new Error('请先选择有效的 USB 串口。');
      if (input.drivePowerOff !== true) throw new Error('请先断开电机驱动器供电。');
      const identity = scanned.get(input.port);
      if (!identity) throw new Error('请选择本次扫描发现的 ESP32 USB 串口。');
      const provision = encodeNetworkConfig(input);
      status = {state: 'running', progress: 0, log: '', message: '正在核对串口与固件…'};
      void (async () => {
        let work;
        try {
          const matching = (await scan()).some(device => device.port === input.port && device.identity === identity);
          if (!matching) throw new Error('串口设备已变化，请重新扫描并选择。');
          const manifest = JSON.parse(await fs.readFile(path.join(flashDir, 'firmware.json'), 'utf8'));
          const images = [['0x0', 'bootloader.bin'], ['0x8000', 'partitions.bin'], ['0xe000', 'boot_app0.bin'], ['0x10000', 'motor.bin']];
          for (const [, file] of images) {
            const hash = createHash('sha256').update(await fs.readFile(path.join(flashDir, file))).digest('hex');
            if (hash !== manifest.sha256?.[file]) throw new Error('内置固件文件校验失败，请重新获取 EXE。');
          }
          await fs.mkdir(directory, {recursive:true});
          work = await fs.mkdtemp(path.join(directory, 'usb-flash-'));
          const config = path.join(work, 'network.bin');
          await fs.writeFile(config, provision, {flag: 'wx'});
          provision.fill(0);
          status.message = '正在连接 ESP32-S3 并写入固件…';
          const args = ['--chip', 'esp32s3', '--port', input.port, '--baud', '460800', '--before', 'usb-reset', '--after', 'hard-reset', '--connect-attempts', '4', 'write-flash', '--flash-mode', 'dio', '--flash-freq', '80m', '--flash-size', '4MB',
            ...images.flatMap(([address, file]) => [address, path.join(flashDir, file)]), configAddress, config];
          await run(path.join(flashDir, 'esptool.exe'), args, chunk => {
            const output = chunk.toString().replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n');
            status.log = (status.log + output).slice(-12000);
            if (/Writing at 0x|Wrote /.test(output)) status.progress = null;
          }, work);
          status.message = '固件已写入并校验。等待开发板联网后，可扫描设备。';
        } catch (error) {
          status.message = error.message;
          status.failed = true;
        } finally {
          provision.fill(0);
          if (work) {
            try {
              await fs.rm(path.join(work, 'network.bin'), {force: true});
              await fs.rm(work, {recursive: true, force: true, maxRetries: 2, retryDelay: 100});
            } catch {
              status.message += ' 临时网络配置清理失败，请重启软件后重试。';
            }
          }
          status.progress = status.failed ? 0 : 100;
          status.state = status.failed ? 'failed' : 'done';
        }
      })();
      return this.getStatus();
    }
  };
}

export async function handleUsbFlash(req, route, json, flasher, isClosing) {
  if (route === 'status' && req.method === 'GET') { json(flasher.getStatus()); return; }
  if (req.method !== 'POST' || route === 'status') { json({error:'请求方式不受支持。'}, 405); return; }
  if (req.headers.origin !== `http://${req.headers.host}`) { json({error:'Origin required'}, 403); return; }
  if (isClosing() || flasher.busy) { json({error:'服务正在退出或有烧录正在进行。'},409); return; }
  try {
    if (route === 'scan') { json({ports:await flasher.scan()}); return; }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (Buffer.byteLength(body) > 1024) throw new Error('请求过大。');
    }
    if (isClosing()) { json({error:'服务正在退出。'},409); return; }
    json(await flasher.start(JSON.parse(body)),202);
  } catch (error) { json({error:error.message},400); }
}

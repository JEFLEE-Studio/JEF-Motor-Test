import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { MOTOR_APP_ROOT, MOTOR_DATA_DIR, MOTOR_BRIDGE_TOKEN_FILE } = process.env;
const bridgeMode = process.argv[2] === 'bridge';
const loopback = '127.0.0.1';
const bridgePort = 14801;
const reversePort = 14800;
const cloudPort = 14799;
const cloudVersion = '1.0.0';
const deviceRoutes = new Set(['/api/esp32', '/api/esp32/connection']);
const token = Buffer.from((await fs.readFile(MOTOR_BRIDGE_TOKEN_FILE, 'utf8')).trim());
if (!/^[a-f0-9]{64}$/.test(token.toString())) throw Error('Invalid bridge credential');
await fs.mkdir(MOTOR_DATA_DIR, { recursive: true });

const {createMotorServer, VERSION} = await import(pathToFileURL(path.join(MOTOR_APP_ROOT, 'server.mjs')));
const {deviceAddress, discoverEsp32, esp32Request} = await import(pathToFileURL(path.join(MOTOR_APP_ROOT, 'src/esp32.mjs')));

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(body));
}

function ipNumber(address) {
  return address.split('.').reduce((value, part) => (value << 8) | Number(part), 0);
}

function onLink(value) {
  const address = ipNumber(deviceAddress(value));
  return Object.values(networkInterfaces()).flat().some(iface => {
    if (iface.internal || iface.family !== 'IPv4') return false;
    const mask = ipNumber(iface.netmask);
    const local = ipNumber(iface.address);
    return address !== local && (address & mask) === (local & mask);
  });
}

async function requestLocalDevice(input) {
  if (!onLink(input.address)) throw Error('请填写与桥接电脑在同一局域网内的 ESP32 地址');
  return esp32Request(input);
}

async function proxyDevice(req, res) {
  if (req.method !== 'POST') return json(res, 405, {error: '仅支持 POST'});
  if (req.headers.origin !== 'http://' + req.headers.host) {
    return json(res, 403, {error: 'Origin refused'});
  }
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) return json(res, 413, {error: '请求过大'});
      chunks.push(chunk);
    }
    const upstream = await fetch('http://' + loopback + ':' + reversePort + req.url, {
      method: 'POST',
      headers: {
        origin: 'http://' + loopback + ':' + reversePort,
        'content-type': 'application/json',
        authorization: 'Bearer ' + token.toString(),
      },
      body: Buffer.concat(chunks),
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });
    return json(res, upstream.status, await upstream.json());
  } catch {
    if (!res.headersSent) return json(res, 503, {error: '桥接请求未确认，请检查桥接电脑是否在线。操作超时后请先查看设备状态。'});
  }
}

const app = createMotorServer({
  root: MOTOR_APP_ROOT,
  directory: MOTOR_DATA_DIR,
  ...(bridgeMode ? {requester: requestLocalDevice, discoverer: async () => (await discoverEsp32()).filter(device => onLink(device.address))} : {}),
  flasher: {},
});
const serveApp = app.listeners('request')[0];
const server = http.createServer((req, res) => {
  const host = req.headers.host ?? '';
  if (!/^(127\.0\.0\.1|localhost):[0-9]+$/.test(host)) {
    return json(res, 403, {error: 'Host refused'});
  }
  if (bridgeMode) {
    const received = Buffer.from(req.headers.authorization ?? '');
    const expected = Buffer.from('Bearer ' + token.toString());
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      return json(res, 403, {error: 'Forbidden'});
    }
    if (!deviceRoutes.has(req.url)) return json(res, 404, {error: 'Not found'});
    return serveApp(req, res);
  }
  if (deviceRoutes.has(req.url)) return void proxyDevice(req, res);
  if (req.method === 'GET' && req.url === '/api/health') {
    return json(res, 200, {app: 'jef-motor-test', version: VERSION, cloudVersion, features: ['motor']});
  }
  let pathname;
  try { pathname = new URL(req.url, 'http://' + host).pathname; }
  catch { return json(res, 400, {error: '无效地址'}); }
  if (req.method === 'GET' && req.url === '/panel-manual.html') {
    return void fs.readFile(path.join(MOTOR_APP_ROOT, 'public/panel-manual.html')).then(html => {
      res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff'});
      res.end(html);
    }).catch(() => json(res, 404, {error: '说明文件缺失'}));
  }
  if (deviceRoutes.has(pathname) || pathname.startsWith('/api/flash/') || pathname.startsWith('/api/desktop/')) {
    return json(res, 404, {error: 'Not found'});
  }
  return serveApp(req, res);
});
server.requestTimeout = 10000;
server.headersTimeout = 10000;
server.listen(bridgeMode ? bridgePort : cloudPort, loopback, () => console.log(bridgeMode ? 'Motor bridge ready' : 'Motor cloud ready'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close());

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createMotorServer, VERSION } from '../app/server.mjs';
import { createMacStore } from '../app/src/macos-store.mjs';

test('Mac 面板可连接模拟电机，平台说明正确，Windows 烧录端点关闭', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'jef-mac-'));
  const calls = [];
  const store = createMacStore(directory, '');
  const server = createMotorServer({
    directory, platform: 'darwin', store,
    requester: async input => {
      calls.push(input.operation);
      return { device:'JEF-SWING', protocol:1, bridgeVersion:7, state:'idle' };
    },
    discoverer: async () => [{ address:'192.168.50.20', name:'SYNTHETIC' }],
  });
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const post = async (route, body) => fetch(origin + route, {
      method:'POST', headers:{ Origin:origin,'Content-Type':'application/json' }, body:JSON.stringify(body),
    });
    const html = await (await fetch(origin)).text();
    assert.match(html, /data-platform="macos"/);
    assert.ok(html.includes('macOS 预览版 v' + VERSION));
    assert.doesNotMatch(html, /usb-flash\.js/);
    const image = await fetch(origin + '/pulse-icon.png');
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(await image.arrayBuffer()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.match(await (await fetch(origin + '/manual.html')).text(), /macOS 使用说明/);
    assert.equal((await fetch(origin + '/api/flash/status')).status, 404);
    assert.equal((await fetch(origin + '/usb-flash.js')).status, 404);
    const route = '/api/esp32/connection';
    assert.equal((await (await post(route, {operation:'scan'})).json()).devices[0].name, 'SYNTHETIC');
    const credentials = {address:'192.168.50.20',key:'synthetic-test-password'};
    assert.equal((await (await post(route, {operation:'save',...credentials})).json()).storage, 'session');
    assert.deepEqual((await (await post(route, {operation:'read'})).json()).connection, credentials);
    assert.deepEqual(await readdir(directory), []);
    assert.deepEqual(calls, ['status']);
    await post(route, {operation:'forget'});
    assert.equal((await (await post(route, {operation:'read'})).json()).connection, null);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, {recursive:true,force:true});
  }
});

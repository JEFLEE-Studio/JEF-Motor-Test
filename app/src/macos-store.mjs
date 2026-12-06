import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

export function createMacStore(directory, helper = process.env.MOTOR_TEST_KEYCHAIN_HELPER) {
  if (!helper) {
    let value = null;
    return {
      kind: 'session',
      async load() { return structuredClone(value); },
      async save(next) { value = structuredClone(next); },
      async clear() { value = null; },
    };
  }
  const account = createHash('sha256').update(path.resolve(directory)).digest('hex');
  async function call(operation, input) {
    return new Promise((resolve, reject) => {
      const child = spawn(helper, ['--motor-keychain', operation, account], {
        stdio: ['pipe', 'pipe', 'ignore'], timeout: 20000,
      });
      const chunks = [];
      let total = 0;
      child.stdout.on('data', chunk => {
        total += chunk.length;
        if (total > 65536) child.kill();
        else chunks.push(chunk);
      });
      const failure = () => Error('无法访问 macOS 登录钥匙串。请确认钥匙串已解锁并允许访问。');
      child.on('error', () => reject(failure()));
      child.on('close', code => {
        if (code === 3 && operation === 'load') return resolve(null);
        if (code !== 0 || total > 65536) return reject(failure());
        if (operation !== 'load') return resolve(undefined);
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(failure()); }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    });
  }
  return {
    kind: 'keychain',
    load: () => call('load'),
    save: value => call('save', JSON.stringify(value)),
    clear: () => call('clear'),
  };
}

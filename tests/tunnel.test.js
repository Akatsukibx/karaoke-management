import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { parseQuickTunnelUrl, TunnelManager } from '../server/tunnel.js';

function createFakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.emit('close', 0);
  };
  return child;
}

test('parseQuickTunnelUrl extracts trycloudflare HTTPS URL from log lines', () => {
  assert.equal(parseQuickTunnelUrl('INF |  https://cool-party-123.trycloudflare.com  |'), 'https://cool-party-123.trycloudflare.com');
  assert.equal(parseQuickTunnelUrl('no url here'), null);
});

test('TunnelManager starts Quick Tunnel, emits URL, and stops cleanly', async () => {
  let seenCmd = '';
  let seenArgs = [];
  let child;
  const manager = new TunnelManager({
    port: 3000,
    spawnFn: (cmd, args) => {
      seenCmd = cmd;
      seenArgs = args;
      child = createFakeChild();
      setTimeout(() => {
        child.stderr.emit('data', Buffer.from('Your quick Tunnel has been created! Visit https://my-karaoke-99.trycloudflare.com\n'));
      }, 10);
      return child;
    },
  });

  const emitted = [];
  manager.on('url', (u) => emitted.push(u));
  const result = await manager.start();
  assert.equal(seenCmd, 'cloudflared');
  assert.deepEqual(seenArgs, ['tunnel', '--url', 'http://localhost:3000', '--no-autoupdate']);
  assert.equal(result.mode, 'quick');
  assert.equal(result.url, 'https://my-karaoke-99.trycloudflare.com');
  assert.deepEqual(emitted, ['https://my-karaoke-99.trycloudflare.com']);

  manager.stop();
  assert.equal(child.killed, true);
});

test('TunnelManager supports Named Tunnel with token and publicUrl', async () => {
  let seenArgs = [];
  const manager = new TunnelManager({
    port: 3000,
    token: 'secret-token-xyz',
    publicUrl: 'https://karaoke.example.com',
    spawnFn: (_cmd, args) => {
      seenArgs = args;
      return createFakeChild();
    },
  });

  const result = await manager.start();
  assert.deepEqual(seenArgs, ['tunnel', 'run', '--no-autoupdate', '--token', 'secret-token-xyz']);
  assert.equal(result.mode, 'named');
  assert.equal(result.url, 'https://karaoke.example.com');
  manager.stop();
});

test('TunnelManager degrades gracefully when cloudflared is missing (ENOENT)', async () => {
  const manager = new TunnelManager({
    port: 3000,
    spawnFn: () => {
      const child = createFakeChild();
      setTimeout(() => {
        const err = new Error('spawn cloudflared ENOENT');
        err.code = 'ENOENT';
        child.emit('error', err);
      }, 10);
      return child;
    },
  });

  const result = await manager.start();
  assert.equal(result.mode, 'unavailable');
  assert.equal(result.url, null);
  assert.ok(result.warning.includes('cloudflared'));
});

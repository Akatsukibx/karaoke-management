import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { isValidVideoId, MediaCache } from '../server/media-cache.js';

function createFakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => { child.emit('close', 143); };
  return child;
}

test('isValidVideoId rejects traversal and invalid strings', () => {
  assert.equal(isValidVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidVideoId('test_id-123'), true);
  assert.equal(isValidVideoId('../etc/passwd'), false);
  assert.equal(isValidVideoId('abc'), false);
  assert.equal(isValidVideoId('a/b/cdefgh'), false);
  assert.equal(isValidVideoId('เพลงไทย12345'), false);
});

test('MediaCache deduplicates concurrent downloads and emits progress', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'karaoke-cache-'));
  try {
    let spawnCount = 0;
    const progressEvents = [];
    const cache = new MediaCache({
      cacheDir: dir,
      maxCacheFiles: 3,
      spawnFn: (cmd, args) => {
        spawnCount += 1;
        const child = createFakeChild();
        const outIdx = args.indexOf('-o');
        const tmpFile = args[outIdx + 1];
        setTimeout(async () => {
          child.stdout.emit('data', Buffer.from('[download]  42.5% of 10.00MiB\n'));
          await fs.writeFile(tmpFile, Buffer.from('0123456789abcdefFAKE_MP4'));
          child.stdout.emit('data', Buffer.from('[download] 100% of 10.00MiB\n'));
          child.emit('close', 0);
        }, 25);
        return child;
      },
    });
    cache.on('progress', (e) => progressEvents.push(e));

    await assert.rejects(() => cache.ensureReady('../evil'), /Invalid videoId/);

    const [p1, p2] = await Promise.all([
      cache.ensureReady('dedupVid01'),
      cache.ensureReady('dedupVid01'),
    ]);
    assert.equal(spawnCount, 1);
    assert.equal(p1, p2);
    assert.equal(await cache.isCached('dedupVid01'), true);
    assert.ok(progressEvents.some((e) => e.videoId === 'dedupVid01' && e.status === 'downloading' && e.progress === 43));
    assert.ok(progressEvents.some((e) => e.videoId === 'dedupVid01' && e.status === 'ready' && e.progress === 100));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('MediaCache removes tmp file on failure and allows retry', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'karaoke-fail-'));
  try {
    let attempt = 0;
    const progressEvents = [];
    const cache = new MediaCache({
      cacheDir: dir,
      spawnFn: (_cmd, args) => {
        attempt += 1;
        const child = createFakeChild();
        const tmpFile = args[args.indexOf('-o') + 1];
        setTimeout(async () => {
          await fs.writeFile(tmpFile, Buffer.from('partial'));
          if (attempt === 1) {
            child.stderr.emit('data', Buffer.from('ERROR: Video unavailable\n'));
            child.emit('close', 1);
          } else {
            await fs.writeFile(tmpFile, Buffer.from('complete-mp4'));
            child.emit('close', 0);
          }
        }, 15);
        return child;
      },
    });
    cache.on('progress', (e) => progressEvents.push(e));

    await assert.rejects(() => cache.ensureReady('retryVid01'), /Video unavailable/);
    assert.ok(progressEvents.some((e) => e.status === 'error'));
    const filesAfterFail = await fs.readdir(dir);
    assert.equal(filesAfterFail.length, 0);

    const outPath = await cache.ensureReady('retryVid01');
    assert.equal(await fs.readFile(outPath, 'utf8'), 'complete-mp4');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('MediaCache LRU eviction keeps newest maxCacheFiles and protects active ids', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'karaoke-lru-'));
  try {
    const cache = new MediaCache({ cacheDir: dir, maxCacheFiles: 2 });
    const now = Date.now() / 1000;
    for (const [id, age] of [['lruOld0001', 300], ['lruMid0002', 200], ['lruNew0003', 100]]) {
      const f = path.join(dir, `${id}.mp4`);
      await fs.writeFile(f, 'x');
      await fs.utimes(f, now - age, now - age);
    }
    cache.setProtectedIds(['lruOld0001']);
    await cache.evictIfNeeded();
    const files = (await fs.readdir(dir)).sort();
    assert.deepEqual(files, ['lruNew0003.mp4', 'lruOld0001.mp4']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('MediaCache streamMedia returns HTTP 206 Partial Content for Range request', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'karaoke-range-'));
  try {
    const payload = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    await fs.writeFile(path.join(dir, 'rangeVid01.mp4'), payload);
    const cache = new MediaCache({ cacheDir: dir });

    let statusCode = 0;
    let headers = {};
    const chunks = [];
    const res = new Writable({
      write(chunk, _enc, cb) { chunks.push(chunk); cb(); },
    });
    res.writeHead = (code, hdrs) => { statusCode = code; headers = hdrs; };
    res.status = (code) => { statusCode = code; return res; };
    res.json = (obj) => { chunks.push(Buffer.from(JSON.stringify(obj))); res.end(); };
    res.headersSent = false;

    const done = new Promise((resolve) => res.on('finish', resolve));
    await cache.streamMedia({ headers: { range: 'bytes=5-14' } }, res, 'rangeVid01');
    await done;

    assert.equal(statusCode, 206);
    assert.equal(headers['Content-Range'], `bytes 5-14/${payload.length}`);
    assert.equal(headers['Accept-Ranges'], 'bytes');
    assert.equal(headers['Content-Type'], 'video/mp4');
    assert.equal(Buffer.concat(chunks).toString('utf8'), '56789ABCDE');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

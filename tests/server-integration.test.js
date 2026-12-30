import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { RoomStore } from '../server/room-store.js';
import { MediaCache } from '../server/media-cache.js';
import { createKaraokeServer } from '../server/app.js';

function waitForMessage(ws, predicate) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS message timeout')), 3000);
    const onMsg = (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    };
    ws.on('message', onMsg);
  });
}

test('HTTP API auth, quick-add, QR, vendor assets, and range media streaming work end-to-end', async () => {
  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'karaoke-int-'));
  const dummyBytes = Buffer.from('0123456789abcdefghijklmnopqrstuvwxyz');
  await fs.writeFile(path.join(cacheDir, 'songAAA001.mp4'), dummyBytes);

  const roomStore = new RoomStore({ roomPin: '4321' });
  roomStore.updateUrls({ localUrl: 'http://192.168.1.9:3000', tunnelUrl: null, roomPin: '4321' });

  const mediaCache = new MediaCache({ cacheDir });
  const searcher = {
    async search(query) {
      return {
        query: `${query} คาราโอเกะ`,
        items: [
          { videoId: 'short00001', title: 'shorts teaser', channel: 'X', durationText: '0:30', durationSec: 30, thumbnail: '' },
          { videoId: 'songAAA001', title: `${query} คาราโอเกะ`, channel: 'ThaiKaraoke', durationText: '4:00', durationSec: 240, thumbnail: '' },
        ],
      };
    },
  };

  const instance = createKaraokeServer({
    config: { roomPin: '4321', port: 0 },
    roomStore,
    searcher,
    mediaCache,
  });

  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health is unauthenticated
    const health = await fetch(`${baseUrl}/api/health`).then((r) => r.json());
    assert.equal(health.ok, true);

    // 2. State requires PIN
    const unauth = await fetch(`${baseUrl}/api/state`);
    assert.equal(unauth.status, 401);

    const authVerifyBad = await fetch(`${baseUrl}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '0000' }),
    });
    assert.equal(authVerifyBad.status, 401);

    const authVerifyOk = await fetch(`${baseUrl}/api/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '4321' }),
    });
    assert.equal(authVerifyOk.status, 200);

    const stateRes = await fetch(`${baseUrl}/api/state?pin=4321`);
    assert.equal(stateRes.status, 200);

    // 3. Vendor SoundTouch assets served as JS
    const workletRes = await fetch(`${baseUrl}/vendor/soundtouch-processor.js`);
    assert.equal(workletRes.status, 200);
    assert.match(workletRes.headers.get('content-type') || '', /javascript/);

    const coreRes = await fetch(`${baseUrl}/vendor/soundtouch-core/SoundTouch.js`);
    assert.equal(coreRes.status, 200);

    const lanczosRes = await fetch(`${baseUrl}/vendor/soundtouch-lanczos/index.js`);
    assert.equal(lanczosRes.status, 200);

    // 4. QR endpoint
    const qrRes = await fetch(`${baseUrl}/api/qr?target=remote&pin=4321`).then((r) => r.json());
    assert.match(qrRes.dataUrl, /^data:image\/png;base64,/);
    assert.ok(qrRes.url.includes('/remote?pin=4321'));

    // 5. Quick-add skips Short and picks songAAA001
    const quick = await fetch(`${baseUrl}/api/quick-add?pin=4321`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'ซ่อนกลิ่น', filterMode: 'karaoke' }),
    }).then((r) => r.json());
    assert.equal(quick.chosen.videoId, 'songAAA001');
    assert.equal(quick.startedImmediately, true);

    // 6. Range streaming works with ?pin=
    const mediaRes = await fetch(`${baseUrl}/api/media/songAAA001?pin=4321`, {
      headers: { Range: 'bytes=0-9' },
    });
    assert.equal(mediaRes.status, 206);
    assert.equal(await mediaRes.text(), '0123456789');

    // 7. WebSocket rejects bad PIN with 4001
    const badWs = new WebSocket(`ws://127.0.0.1:${port}/ws?pin=9999&role=remote`);
    const closeCode = await new Promise((resolve) => badWs.on('close', (code) => resolve(code)));
    assert.equal(closeCode, 4001);

    // 8. WebSocket TV & Remote sync, pitch control, and skip reset
    const tvWs = new WebSocket(`ws://127.0.0.1:${port}/ws?pin=4321&role=tv`);
    const tvInit = await waitForMessage(tvWs, (m) => m.type === 'STATE');
    assert.equal(tvInit.payload.currentSong.videoId, 'songAAA001');

    const remoteWs = new WebSocket(`ws://127.0.0.1:${port}/ws?pin=4321&role=remote`);
    await waitForMessage(remoteWs, (m) => m.type === 'STATE');

    const pitchUpdatePromise = waitForMessage(tvWs, (m) => m.type === 'STATE' && m.payload.playback.pitchSemitones === -2);
    remoteWs.send(JSON.stringify({ type: 'SET_PITCH', semitones: -2 }));
    const pitchState = await pitchUpdatePromise;
    assert.equal(pitchState.payload.playback.pitchSemitones, -2);

    const skipPromise = waitForMessage(tvWs, (m) => m.type === 'STATE' && m.payload.currentSong === null && m.payload.playback.pitchSemitones === 0);
    remoteWs.send(JSON.stringify({ type: 'SKIP' }));
    const skippedState = await skipPromise;
    assert.equal(skippedState.payload.playback.pitchSemitones, 0);

    tvWs.close();
    remoteWs.close();
  } finally {
    await instance.close();
    await mediaCache.cleanup();
    await fs.rm(cacheDir, { recursive: true, force: true });
  }
});

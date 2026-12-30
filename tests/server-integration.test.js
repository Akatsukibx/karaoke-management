import test from 'node:test';
import assert from 'node:assert/strict';
import { createKaraokeServer } from '../server/app.js';

test('Cloud Run HTTP API verifies Firebase Bearer tokens, search, quick-pick, QR, and static assets', async () => {
  const searcher = {
    async search(query, { filterMode, pitch }) {
      return {
        query: `${query} (${filterMode}:${pitch})`,
        items: [
          { videoId: 'short00001', title: 'short teaser', channel: 'X', durationText: '0:30', durationSec: 30, thumbnail: '' },
          { videoId: 'songAAA001', title: `${query} คาราโอเกะ`, channel: 'ThaiKaraoke', durationText: '4:00', durationSec: 240, thumbnail: 'https://i.ytimg.com/vi/songAAA001/hqdefault.jpg' },
        ],
      };
    },
  };

  const verifyTokenFn = async (token) => {
    if (token === 'valid-id-token') {
      return { uid: 'user-123', email: 'singer@example.com', name: 'Singer' };
    }
    throw new Error('invalid token');
  };

  const instance = createKaraokeServer({
    config: {
      projectId: 'plated-wavelet-93zd3',
      firebaseConfig: { projectId: 'plated-wavelet-93zd3', firestoreDatabaseId: 'karaoke-tube-db' },
    },
    searcher,
    verifyTokenFn,
  });

  await new Promise((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
  const { port } = instance.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Unauthenticated health & static assets
    assert.equal((await fetch(`${baseUrl}/api/health`).then((r) => r.json())).ok, true);
    assert.equal((await fetch(`${baseUrl}/pitch-bridge`)).status, 200);
    const worklet = await fetch(`${baseUrl}/vendor/soundtouch-processor.js`);
    assert.equal(worklet.status, 200);
    assert.match(worklet.headers.get('content-type') || '', /javascript/);
    const cfg = await fetch(`${baseUrl}/firebase-applet-config.json`).then((r) => r.json());
    assert.equal(cfg.firestoreDatabaseId, 'karaoke-tube-db');

    // Missing or invalid token -> 401
    assert.equal((await fetch(`${baseUrl}/api/search?q=test`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/search?q=test`, {
      headers: { Authorization: 'Bearer bad-token' },
    })).status, 401);

    // Valid token -> 200
    const searchRes = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('ซ่อนกลิ่น')}&mode=key&pitch=-2`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    }).then((r) => r.json());
    assert.equal(searchRes.items.length, 2);
    assert.match(searchRes.query, /key:-2/);

    const pickRes = await fetch(`${baseUrl}/api/quick-pick`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-id-token',
      },
      body: JSON.stringify({ query: 'ซ่อนกลิ่น', filterMode: 'karaoke' }),
    }).then((r) => r.json());
    assert.equal(pickRes.chosen.videoId, 'songAAA001');

    const badQr = await fetch(`${baseUrl}/api/qr?roomId=../bad`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    });
    assert.equal(badQr.status, 400);

    const qrRes = await fetch(`${baseUrl}/api/qr?roomId=K-AB12CD&target=remote`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    }).then((r) => r.json());
    assert.match(qrRes.dataUrl, /^data:image\/png;base64,/);
    assert.ok(qrRes.url.endsWith('/remote?room=K-AB12CD'));
  } finally {
    await instance.close();
  }
});

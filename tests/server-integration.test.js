import test from 'node:test';
import assert from 'node:assert/strict';
import { createKaraokeServer } from '../server/app.js';
import { createYoutubeSearcher } from '../server/youtube-search.js';

test('Cloud Run HTTP API verifies Firebase Bearer tokens, short routes, search, quick-pick, QR, and static assets', async () => {
  const searcher = {
    async search(query, { filterMode, pitch, strictKaraoke }) {
      if (strictKaraoke && query === 'เพลงไม่มีคาราโอเกะ') {
        return { query: `${query} คาราโอเกะ`, items: [], strictKaraoke: true, noKaraokeVersion: true };
      }
      return {
        query: `${query} (${filterMode}:${pitch}${strictKaraoke ? ':strict' : ''})`,
        items: [
          { videoId: 'short00001', title: 'short teaser', channel: 'X', durationText: '0:30', durationSec: 30, thumbnail: '' },
          { videoId: 'songAAA001', title: `${query} คาราโอเกะ`, channel: 'ThaiKaraoke', durationText: '4:00', durationSec: 240, thumbnail: 'https://i.ytimg.com/vi/songAAA001/hqdefault.jpg' },
        ],
        ...(strictKaraoke ? { strictKaraoke: true, noKaraokeVersion: false } : {}),
      };
    },
    async suggest(query) {
      return {
        query,
        items: [`${query} คาราโอเกะ`, `${query} ต้นฉบับ`],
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
    // Unauthenticated health, legacy routes, short routes & static assets
    assert.equal((await fetch(`${baseUrl}/api/health`).then((r) => r.json())).ok, true);
    for (const route of ['/', '/tv', '/remote', '/pitch-bridge', '/t/AB12CD', '/r/AB12CD', '/p/AB12CD']) {
      assert.equal((await fetch(`${baseUrl}${route}`)).status, 200, `Expected 200 for ${route}`);
    }
    const worklet = await fetch(`${baseUrl}/vendor/soundtouch-processor.js`);
    assert.equal(worklet.status, 200);
    assert.match(worklet.headers.get('content-type') || '', /javascript/);
    const extZip = await fetch(`${baseUrl}/downloads/karaoketube-extension.zip`);
    assert.equal(extZip.status, 200);
    assert.match(extZip.headers.get('content-type') || '', /zip/);
    const zipBytes = new Uint8Array(await extZip.arrayBuffer());
    assert.equal(zipBytes[0], 0x50); // 'P'
    assert.equal(zipBytes[1], 0x4b); // 'K'
    const cfg = await fetch(`${baseUrl}/firebase-applet-config.json`).then((r) => r.json());
    assert.equal(cfg.firestoreDatabaseId, 'karaoke-tube-db');

    // Missing or invalid token -> 401
    assert.equal((await fetch(`${baseUrl}/api/search?q=test`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/search?q=test`, {
      headers: { Authorization: 'Bearer bad-token' },
    })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/suggest?q=test`)).status, 401);

    // Valid token -> 200
    const searchRes = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('ซ่อนกลิ่น')}&mode=key&pitch=-2`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    }).then((r) => r.json());
    assert.equal(searchRes.items.length, 2);
    assert.match(searchRes.query, /key:-2/);

    const strictOk = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('ซ่อนกลิ่น')}&mode=karaoke&strict=1`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    }).then((r) => r.json());
    assert.equal(strictOk.strictKaraoke, true);
    assert.equal(strictOk.noKaraokeVersion, false);
    assert.match(strictOk.query, /:strict/);

    const strictEmpty = await fetch(`${baseUrl}/api/search?q=${encodeURIComponent('เพลงไม่มีคาราโอเกะ')}&mode=karaoke&strict=1`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    }).then((r) => r.json());
    assert.equal(strictEmpty.strictKaraoke, true);
    assert.equal(strictEmpty.noKaraokeVersion, true);
    assert.equal(strictEmpty.items.length, 0);

    const suggestRes = await fetch(`${baseUrl}/api/suggest?q=${encodeURIComponent('ซ่อน')}`, {
      headers: { Authorization: 'Bearer valid-id-token' },
    }).then((r) => r.json());
    assert.deepEqual(suggestRes.items, ['ซ่อน คาราโอเกะ', 'ซ่อน ต้นฉบับ']);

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
    assert.ok(qrRes.url.endsWith('/r/K-AB12CD'));
  } finally {
    await instance.close();
  }
});

test('createYoutubeSearcher caches repeated queries within TTL', async () => {
  let calls = 0;
  const searcher = createYoutubeSearcher({
    cacheTtlMs: 60000,
    ytSearchFn: async () => {
      calls++;
      return {
        videos: [
          { videoId: 'vid000001', title: 'เพลงทดสอบ คาราโอเกะ', seconds: 200, author: { name: 'Ch' } },
        ],
      };
    },
  });

  const first = await searcher.search('เพลงทดสอบ', { filterMode: 'karaoke', limit: 10 });
  const second = await searcher.search('เพลงทดสอบ', { filterMode: 'karaoke', limit: 10 });
  assert.equal(calls, 1);
  assert.equal(first.items.length, 1);
  assert.deepEqual(second, first);
});

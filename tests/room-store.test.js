import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, generatePin } from '../server/config.js';
import { extractPinFromRequest, isValidPin, createPinMiddleware } from '../server/auth.js';
import { RoomStore, MIN_PITCH, MAX_PITCH, MAX_HISTORY } from '../server/room-store.js';

function makeSong(videoId, title = `Song ${videoId}`) {
  return {
    videoId,
    title,
    channel: 'Karaoke Channel',
    durationText: '3:30',
    durationSec: 210,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

test('loadConfig and generatePin return sane defaults and respect flags', () => {
  const pin = generatePin();
  assert.match(pin, /^\d{4}$/);
  const cfg = loadConfig(['--tunnel'], {
    PORT: '4050',
    ROOM_PIN: '4321',
    ENABLE_TUNNEL: 'false',
    MAX_CACHE_FILES: '12',
  });
  assert.equal(cfg.port, 4050);
  assert.equal(cfg.roomPin, '4321');
  assert.equal(cfg.enableTunnel, true);
  assert.equal(cfg.maxCacheFiles, 12);
});

test('auth helpers validate PIN via query, header, and middleware', () => {
  assert.equal(isValidPin('1234', '1234'), true);
  assert.equal(isValidPin('1235', '1234'), false);
  assert.equal(isValidPin('', '1234'), false);
  assert.equal(isValidPin('123', '1234'), false);

  assert.equal(extractPinFromRequest({ query: { pin: '5555' }, headers: {}, url: '/api/state?pin=5555' }), '5555');
  assert.equal(extractPinFromRequest({ headers: { 'x-room-pin': '6666' }, url: '/api/state' }), '6666');
  assert.equal(extractPinFromRequest({ headers: {}, url: '/ws?pin=7777&role=tv' }), '7777');

  const mw = createPinMiddleware('1234');
  let nextCalled = false;
  let statusCode = null;
  let jsonBody = null;
  const res = {
    status(code) { statusCode = code; return this; },
    json(body) { jsonBody = body; return this; },
  };
  mw({ query: {}, headers: {}, url: '/api/state' }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 401);
  assert.deepEqual(jsonBody, { error: 'INVALID_PIN' });

  mw({ query: { pin: '1234' }, headers: {}, url: '/api/state?pin=1234' }, res, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
});

test('RoomStore starts first song immediately when idle and queues subsequent songs', () => {
  const store = new RoomStore({ roomPin: '1234' });
  const r1 = store.addSong(makeSong('vid000001'), { mode: 'queue', requestedBy: 'A' });
  assert.equal(r1.startedImmediately, true);
  assert.equal(store.getSnapshot().currentSong.videoId, 'vid000001');
  assert.equal(store.getSnapshot().playback.isPlaying, true);
  assert.equal(store.getSnapshot().playback.pitchSemitones, 0);

  const r2 = store.addSong(makeSong('vid000002'), { mode: 'queue', requestedBy: 'B' });
  assert.equal(r2.startedImmediately, false);
  assert.equal(store.getSnapshot().queue.length, 1);
  assert.equal(store.getSnapshot().queue[0].videoId, 'vid000002');
});

test('RoomStore supports play_next and play_now modes', () => {
  const store = new RoomStore({ roomPin: '1234' });
  store.addSong(makeSong('vid000001'));
  store.addSong(makeSong('vid000002'));
  store.addSong(makeSong('vid000003'), { mode: 'play_next' });
  assert.equal(store.getSnapshot().queue[0].videoId, 'vid000003');
  assert.equal(store.getSnapshot().queue[1].videoId, 'vid000002');

  store.setPitch(-3);
  store.addSong(makeSong('vid000004'), { mode: 'play_now' });
  const snap = store.getSnapshot();
  assert.equal(snap.currentSong.videoId, 'vid000004');
  assert.equal(snap.playback.pitchSemitones, 0);
  assert.equal(snap.history[0].videoId, 'vid000001');
});

test('duplicate videoId gets distinct queueIds and removing one leaves the other', () => {
  const store = new RoomStore({ roomPin: '1234' });
  store.addSong(makeSong('vid000001'));
  const a = store.addSong(makeSong('vidDup123'));
  const b = store.addSong(makeSong('vidDup123'));
  assert.notEqual(a.item.queueId, b.item.queueId);
  assert.equal(store.getSnapshot().queue.length, 2);

  const removed = store.removeQueueItem(a.item.queueId);
  assert.equal(removed, true);
  assert.equal(store.getSnapshot().queue.length, 1);
  assert.equal(store.getSnapshot().queue[0].queueId, b.item.queueId);
});

test('songEnded ignores stale queueId and does not double-skip new song', () => {
  const store = new RoomStore({ roomPin: '1234' });
  const first = store.addSong(makeSong('vid000001'));
  store.addSong(makeSong('vid000002'));
  store.addSong(makeSong('vid000003'));

  assert.equal(store.songEnded(first.item.queueId), true);
  assert.equal(store.getSnapshot().currentSong.videoId, 'vid000002');

  // Duplicate ended event for the first song must be ignored
  assert.equal(store.songEnded(first.item.queueId), false);
  assert.equal(store.getSnapshot().currentSong.videoId, 'vid000002');
});

test('pitch clamps strictly to [-6, +6] and resets to 0 on skip and songEnded', () => {
  const store = new RoomStore({ roomPin: '1234' });
  store.addSong(makeSong('vid000001'));
  store.addSong(makeSong('vid000002'));
  store.addSong(makeSong('vid000003'));

  store.setPitch(-99);
  assert.equal(store.getSnapshot().playback.pitchSemitones, MIN_PITCH);
  store.stepPitch(-1);
  assert.equal(store.getSnapshot().playback.pitchSemitones, MIN_PITCH);

  store.setPitch(99);
  assert.equal(store.getSnapshot().playback.pitchSemitones, MAX_PITCH);
  store.stepPitch(2);
  assert.equal(store.getSnapshot().playback.pitchSemitones, MAX_PITCH);

  store.setPitch(-2);
  assert.equal(store.getSnapshot().playback.pitchSemitones, -2);
  store.skip();
  assert.equal(store.getSnapshot().playback.pitchSemitones, 0);

  store.setPitch(4);
  store.songEnded(store.getSnapshot().currentSong.queueId);
  assert.equal(store.getSnapshot().playback.pitchSemitones, 0);
});

test('moveQueueItem reorders up, down, and top; history caps at MAX_HISTORY', () => {
  const store = new RoomStore({ roomPin: '1234' });
  store.addSong(makeSong('current01'));
  const a = store.addSong(makeSong('queueA001'));
  const b = store.addSong(makeSong('queueB001'));
  const c = store.addSong(makeSong('queueC001'));

  store.moveQueueItem(c.item.queueId, 'up');
  assert.deepEqual(store.getSnapshot().queue.map((x) => x.videoId), ['queueA001', 'queueC001', 'queueB001']);
  store.moveQueueItem(a.item.queueId, 'down');
  assert.deepEqual(store.getSnapshot().queue.map((x) => x.videoId), ['queueC001', 'queueA001', 'queueB001']);
  store.moveQueueItem(b.item.queueId, 'top');
  assert.deepEqual(store.getSnapshot().queue.map((x) => x.videoId), ['queueB001', 'queueC001', 'queueA001']);

  for (let i = 0; i < MAX_HISTORY + 5; i++) {
    store.addSong(makeSong(`hist${String(i).padStart(5, '0')}`), { mode: 'play_now' });
  }
  assert.equal(store.getSnapshot().history.length, MAX_HISTORY);
});

test('updateUrls prefers tunnelUrl when present and falls back to localUrl', () => {
  const store = new RoomStore({ roomPin: '2468' });
  store.updateUrls({ localUrl: 'http://192.168.1.50:3000', tunnelUrl: null, roomPin: '2468' });
  assert.equal(store.getSnapshot().remoteJoinUrl, 'http://192.168.1.50:3000/remote?pin=2468');
  assert.equal(store.getSnapshot().tvUrl, 'http://192.168.1.50:3000/tv?pin=2468');

  store.updateUrls({ localUrl: 'http://192.168.1.50:3000', tunnelUrl: 'https://demo-karaoke.trycloudflare.com', roomPin: '2468' });
  assert.equal(store.getSnapshot().remoteJoinUrl, 'https://demo-karaoke.trycloudflare.com/remote?pin=2468');
  assert.equal(store.getSnapshot().tvUrl, 'https://demo-karaoke.trycloudflare.com/tv?pin=2468');
});

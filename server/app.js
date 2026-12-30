import http from 'node:http';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer, WebSocket } from 'ws';
import { PROJECT_ROOT } from './config.js';
import { createPinMiddleware, extractPinFromRequest, isValidPin } from './auth.js';
import { isValidVideoId } from './media-cache.js';
import { pickBestKaraokeResult } from './youtube-search.js';

const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');
const VENDOR_WORKLET_FILE = path.join(
  PROJECT_ROOT,
  'node_modules/@soundtouchjs/audio-worklet/.dist/soundtouch-processor.js',
);
const VENDOR_CORE_DIR = path.join(PROJECT_ROOT, 'node_modules/@soundtouchjs/core/.dist');
const VENDOR_LANCZOS_DIR = path.join(
  PROJECT_ROOT,
  'node_modules/@soundtouchjs/interpolation-strategy-lanczos/.dist',
);

export function createKaraokeServer({ config, roomStore, searcher, mediaCache }) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const pinMiddleware = createPinMiddleware(config.roomPin);

  // Static pages & vendor SoundTouch assets (zero bundler)
  app.get('/vendor/soundtouch-processor.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(VENDOR_WORKLET_FILE);
  });
  app.use('/vendor/soundtouch-core', express.static(VENDOR_CORE_DIR, { maxAge: '1h' }));
  app.use('/vendor/soundtouch-lanczos', express.static(VENDOR_LANCZOS_DIR, { maxAge: '1h' }));

  app.get('/', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
  app.get('/tv', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'tv.html')));
  app.get('/remote', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'remote.html')));
  app.use(express.static(PUBLIC_DIR));

  // Unauthenticated health & PIN verification endpoints
  app.get('/api/health', (_req, res) => {
    const snap = roomStore.getSnapshot();
    res.json({
      ok: true,
      tvConnected: snap.tv.connected,
      tvReady: snap.tv.ready,
      tunnelUrl: snap.tunnelUrl,
      localUrl: snap.localUrl,
    });
  });

  app.post('/api/auth/verify', (req, res) => {
    const pin = String(req.body?.pin || '').trim();
    if (isValidPin(pin, config.roomPin)) {
      return res.json({ valid: true });
    }
    return res.status(401).json({ valid: false, error: 'INVALID_PIN' });
  });

  // Trigger media preparation & prefetch helpers
  const syncMediaPipeline = (currentSong, nextItems) => {
    const protectedIds = [
      ...(currentSong ? [currentSong.videoId] : []),
      ...(nextItems || []).map((x) => x.videoId),
    ];
    mediaCache.setProtectedIds(protectedIds);

    if (currentSong && isValidVideoId(currentSong.videoId)) {
      mediaCache.ensureReady(currentSong.videoId).catch(() => {
        // Error already emitted via mediaCache 'progress' event
      });
    }
    const prefetchIds = (nextItems || []).map((x) => x.videoId);
    if (prefetchIds.length > 0) {
      mediaCache.prefetchQueue(prefetchIds);
    }
  };

  const onProgress = ({ videoId, status, progress, error }) => {
    roomStore.updateSongMediaStatus(videoId, { status, progress, error });
  };
  const onSongChanged = (currentSong, nextItems) => {
    syncMediaPipeline(currentSong, nextItems);
  };
  const onQueueUpdated = (nextItems) => {
    const snap = roomStore.getSnapshot();
    const protectedIds = [
      ...(snap.currentSong ? [snap.currentSong.videoId] : []),
      ...(nextItems || []).map((x) => x.videoId),
    ];
    mediaCache.setProtectedIds(protectedIds);
    mediaCache.prefetchQueue((nextItems || []).map((x) => x.videoId));
  };

  mediaCache.on('progress', onProgress);
  roomStore.on('song-changed', onSongChanged);
  roomStore.on('queue-updated', onQueueUpdated);

  // Authenticated REST endpoints
  app.get('/api/state', pinMiddleware, (_req, res) => {
    res.json(roomStore.getSnapshot());
  });

  app.get('/api/qr', pinMiddleware, async (req, res) => {
    const target = req.query.target === 'tv' ? 'tv' : 'remote';
    const snap = roomStore.getSnapshot();
    const url = target === 'tv'
      ? (snap.tvUrl || `http://${config.localIp || 'localhost'}:${config.port}/tv?pin=${encodeURIComponent(config.roomPin)}`)
      : (snap.remoteJoinUrl || `http://${config.localIp || 'localhost'}:${config.port}/remote?pin=${encodeURIComponent(config.roomPin)}`);
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 320,
        margin: 1,
        color: { dark: '#0b0d14', light: '#ffffff' },
      });
      res.json({ url, dataUrl });
    } catch (err) {
      res.status(500).json({ error: 'QR_FAILED', message: err?.message || 'QR failed' });
    }
  });

  app.get('/api/search', pinMiddleware, async (req, res) => {
    const q = String(req.query.q || '').trim();
    const mode = String(req.query.mode || 'karaoke');
    if (!q) {
      return res.json({ query: '', items: [] });
    }
    try {
      const result = await searcher.search(q, { filterMode: mode, limit: 12 });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: 'SEARCH_FAILED', message: err?.message || 'ค้นหาเพลงไม่สำเร็จ' });
    }
  });

  app.post('/api/quick-add', pinMiddleware, async (req, res) => {
    const rawQuery = String(req.body?.query || '').trim();
    const filterMode = String(req.body?.filterMode || 'karaoke');
    const mode = ['queue', 'play_next', 'play_now'].includes(req.body?.mode) ? req.body.mode : 'queue';
    const requestedBy = String(req.body?.requestedBy || 'ผู้ร้อง').trim();

    if (!rawQuery) {
      return res.status(400).json({ error: 'EMPTY_QUERY', message: 'กรุณาพิมพ์ชื่อเพลง' });
    }
    try {
      const { items } = await searcher.search(rawQuery, { filterMode, limit: 10 });
      const chosen = pickBestKaraokeResult(items, { karaokeOnly: filterMode !== 'original' });
      if (!chosen) {
        return res.status(404).json({ error: 'NO_RESULTS', message: 'ไม่พบเพลงที่ค้นหาบน YouTube' });
      }
      const { item, startedImmediately } = roomStore.addSong(chosen, { mode, requestedBy });
      return res.json({ chosen: item, startedImmediately, state: roomStore.getSnapshot() });
    } catch (err) {
      return res.status(502).json({ error: 'QUICK_ADD_FAILED', message: err?.message || 'เพิ่มเพลงอัตโนมัติไม่สำเร็จ' });
    }
  });

  app.get('/api/media/:videoId', pinMiddleware, (req, res) => {
    const { videoId } = req.params;
    if (!isValidVideoId(videoId)) {
      return res.status(400).json({ error: 'INVALID_VIDEO_ID' });
    }
    return mediaCache.streamMedia(req, res, videoId);
  });

  // HTTP + WebSocket Hub
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const clients = new Set();

  const broadcast = (message) => {
    const raw = JSON.stringify(message);
    for (const client of clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  };

  const broadcastRoles = () => {
    let tvConnected = false;
    let remoteCount = 0;
    for (const client of clients) {
      if (client.readyState !== WebSocket.OPEN) continue;
      if (client.role === 'tv') tvConnected = true;
      else remoteCount += 1;
    }
    roomStore.setTvConnected(tvConnected);
    roomStore.setRemoteCount(remoteCount);
  };

  const onState = (snapshot) => {
    broadcast({ type: 'STATE', payload: snapshot });
  };
  const onSeek = (seconds) => {
    broadcast({ type: 'SEEK', seconds });
  };

  roomStore.on('state', onState);
  roomStore.on('seek', onSeek);

  wss.on('connection', (ws, req) => {
    const pin = extractPinFromRequest(req);
    if (!isValidPin(pin, config.roomPin)) {
      ws.close(4001, 'Invalid PIN');
      return;
    }

    let role = 'remote';
    try {
      const parsed = new URL(req.url || '/ws', 'http://localhost');
      if (parsed.searchParams.get('role') === 'tv') role = 'tv';
    } catch {
      role = 'remote';
    }

    ws.role = role;
    ws.isAlive = true;
    clients.add(ws);
    ws.send(JSON.stringify({ type: 'STATE', payload: roomStore.getSnapshot() }));
    broadcastRoles();

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'PING':
          ws.isAlive = true;
          ws.send(JSON.stringify({ type: 'PONG', ts: Date.now() }));
          break;
        case 'ADD_SONG':
          if (msg.song && isValidVideoId(msg.song.videoId)) {
            roomStore.addSong(msg.song, {
              mode: ['queue', 'play_next', 'play_now'].includes(msg.mode) ? msg.mode : 'queue',
              requestedBy: msg.requestedBy || 'ผู้ร้อง',
            });
          }
          break;
        case 'QUICK_ADD':
          if (typeof msg.query === 'string' && msg.query.trim()) {
            try {
              const filterMode = String(msg.filterMode || 'karaoke');
              const { items } = await searcher.search(msg.query.trim(), { filterMode, limit: 10 });
              const chosen = pickBestKaraokeResult(items, { karaokeOnly: filterMode !== 'original' });
              if (chosen) {
                const mode = ['queue', 'play_next', 'play_now'].includes(msg.mode) ? msg.mode : 'queue';
                const { item, startedImmediately } = roomStore.addSong(chosen, {
                  mode,
                  requestedBy: msg.requestedBy || 'ผู้ร้อง',
                });
                ws.send(JSON.stringify({ type: 'TOAST', level: 'success', text: startedImmediately ? `กำลังเปิด: ${item.title}` : `เพิ่มเข้าคิวแล้ว: ${item.title}` }));
              } else {
                ws.send(JSON.stringify({ type: 'TOAST', level: 'error', text: 'ไม่พบเพลงนี้บน YouTube' }));
              }
            } catch {
              ws.send(JSON.stringify({ type: 'TOAST', level: 'error', text: 'ค้นหาเพลงไม่สำเร็จ ลองใหม่อีกครั้ง' }));
            }
          }
          break;
        case 'REMOVE_QUEUE_ITEM':
          roomStore.removeQueueItem(String(msg.queueId || ''));
          break;
        case 'MOVE_QUEUE_ITEM':
          roomStore.moveQueueItem(String(msg.queueId || ''), String(msg.direction || 'up'));
          break;
        case 'CLEAR_QUEUE':
          roomStore.clearQueue();
          break;
        case 'SKIP':
          roomStore.skip();
          break;
        case 'TOGGLE_PLAY':
          roomStore.togglePlay();
          break;
        case 'SET_PLAYING':
          roomStore.setPlaying(Boolean(msg.isPlaying));
          break;
        case 'SET_PITCH':
          roomStore.setPitch(msg.semitones);
          break;
        case 'STEP_PITCH':
          roomStore.stepPitch(msg.delta);
          break;
        case 'RESET_PITCH':
          roomStore.resetPitch();
          break;
        case 'SET_VOLUME':
          roomStore.setVolume(msg.volume);
          break;
        case 'TOGGLE_MUTE':
          roomStore.toggleMute();
          break;
        case 'SEEK':
          roomStore.seek(msg.seconds);
          break;
        case 'REPLAY':
          roomStore.replay();
          break;
        case 'TOGGLE_TV_QR': {
          const snap = roomStore.getSnapshot();
          roomStore.setShowQrOnTv(typeof msg.show === 'boolean' ? msg.show : !snap.tv.showQr);
          break;
        }
        case 'TV_READY':
          roomStore.setTvReady(true);
          break;
        case 'TV_TIME_UPDATE':
          roomStore.updatePlaybackTime(msg.currentTime, msg.duration);
          broadcast({
            type: 'TIME',
            currentTime: roomStore.playback.currentTime,
            duration: roomStore.playback.duration,
          });
          break;
        case 'TV_SONG_ENDED':
          roomStore.songEnded(String(msg.queueId || ''));
          break;
        default:
          break;
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      broadcastRoles();
    });

    ws.on('error', () => {
      clients.delete(ws);
    });
  });

  // 25s ping/pong keepalive prevents Cloudflare Tunnel idle disconnects
  const keepaliveTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (client.isAlive === false) {
        client.terminate();
        continue;
      }
      client.isAlive = false;
      client.ping();
    }
  }, 25000);
  keepaliveTimer.unref?.();

  const close = async () => {
    clearInterval(keepaliveTimer);
    mediaCache.off('progress', onProgress);
    roomStore.off('song-changed', onSongChanged);
    roomStore.off('queue-updated', onQueueUpdated);
    roomStore.off('state', onState);
    roomStore.off('seek', onSeek);
    for (const client of clients) {
      try { client.close(); } catch { /* ignore */ }
    }
    clients.clear();
    await new Promise((resolve) => wss.close(() => resolve()));
    await new Promise((resolve) => server.close(() => resolve()));
  };

  return { app, server, wss, close };
}

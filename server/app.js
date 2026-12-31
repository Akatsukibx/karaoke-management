import http from 'node:http';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { PROJECT_ROOT } from './config.js';
import { createFirebaseAuthMiddleware } from './firebase-auth.js';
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
const FIREBASE_CFG_FILE = path.join(PROJECT_ROOT, 'firebase-applet-config.json');
const ROOM_ID_RE = /^[a-zA-Z0-9_-]{6,32}$/;

export function createKaraokeServer({ config, searcher, verifyTokenFn = null }) {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '512kb' }));

  const authMiddleware = createFirebaseAuthMiddleware({
    projectId: config.projectId,
    verifyTokenFn,
  });

  // Static pages & SoundTouch vendor scripts
  app.get('/vendor/soundtouch-processor.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(VENDOR_WORKLET_FILE);
  });
  app.use('/vendor/soundtouch-core', express.static(VENDOR_CORE_DIR, { maxAge: '1h' }));
  app.use('/vendor/soundtouch-lanczos', express.static(VENDOR_LANCZOS_DIR, { maxAge: '1h' }));

  app.get('/firebase-applet-config.json', (_req, res) => {
    if (config.firebaseConfig) {
      res.setHeader('Cache-Control', 'no-store');
      return res.json(config.firebaseConfig);
    }
    return res.sendFile(FIREBASE_CFG_FILE);
  });

  app.get('/', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
  app.get('/tv', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'tv.html')));
  app.get('/t/:roomId', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'tv.html')));
  app.get('/remote', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'remote.html')));
  app.get('/r/:roomId', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'remote.html')));
  app.get('/pitch-bridge', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'pitch-bridge.html')));
  app.get('/p/:roomId', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'pitch-bridge.html')));
  app.get('/downloads/karaoketube-extension.zip', (_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="karaoketube-extension.zip"');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(PUBLIC_DIR, 'downloads', 'karaoketube-extension.zip'));
  });
  app.use(express.static(PUBLIC_DIR));

  // Unauthenticated health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Authenticated YouTube search & QR endpoints
  app.get('/api/search', authMiddleware, async (req, res) => {
    const q = String(req.query.q || '').trim();
    const mode = String(req.query.mode || 'karaoke');
    const pitch = Number(req.query.pitch || 0);
    const strictKaraoke = req.query.strict === '1' || req.query.strict === 'true';
    if (!q) {
      return res.json(strictKaraoke ? { query: '', items: [], strictKaraoke: true, noKaraokeVersion: false } : { query: '', items: [] });
    }
    try {
      const result = await searcher.search(q, { filterMode: mode, pitch, limit: 12, strictKaraoke });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({
        error: 'SEARCH_FAILED',
        message: err?.message || 'ค้นหาเพลงไม่สำเร็จ กรุณาลองใหม่อีกครั้ง',
      });
    }
  });

  app.get('/api/suggest', authMiddleware, async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q || typeof searcher.suggest !== 'function') {
      return res.json({ query: q, items: [] });
    }
    try {
      const result = await searcher.suggest(q, { limit: 5 });
      return res.json(result);
    } catch {
      return res.json({ query: q, items: [] });
    }
  });

  app.post('/api/quick-pick', authMiddleware, async (req, res) => {
    const rawQuery = String(req.body?.query || '').trim();
    const filterMode = String(req.body?.filterMode || 'karaoke');
    const pitch = Number(req.body?.pitch || 0);
    if (!rawQuery) {
      return res.status(400).json({ error: 'EMPTY_QUERY', message: 'กรุณาพิมพ์ชื่อเพลง' });
    }
    try {
      const { items } = await searcher.search(rawQuery, { filterMode, pitch, limit: 10 });
      const chosen = pickBestKaraokeResult(items, { karaokeOnly: filterMode !== 'original' });
      if (!chosen) {
        return res.status(404).json({ error: 'NO_RESULTS', message: 'ไม่พบเพลงนี้บน YouTube' });
      }
      return res.json({ chosen });
    } catch (err) {
      return res.status(502).json({
        error: 'QUICK_PICK_FAILED',
        message: err?.message || 'เลือกเพลงอัตโนมัติไม่สำเร็จ',
      });
    }
  });

  app.get('/api/qr', authMiddleware, async (req, res) => {
    const roomId = String(req.query.roomId || '').trim();
    const target = req.query.target === 'tv' ? 'tv' : 'remote';
    if (!ROOM_ID_RE.test(roomId)) {
      return res.status(400).json({ error: 'INVALID_ROOM_ID', message: 'รหัสห้องไม่ถูกต้อง' });
    }
    const proto = req.protocol || 'https';
    const host = req.get('host');
    const prefix = target === 'tv' ? 't' : 'r';
    const url = `${proto}://${host}/${prefix}/${encodeURIComponent(roomId)}`;
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 320,
        margin: 1,
        color: { dark: '#0b0d14', light: '#ffffff' },
      });
      return res.json({ url, dataUrl });
    } catch (err) {
      return res.status(500).json({ error: 'QR_FAILED', message: err?.message || 'สร้าง QR ไม่สำเร็จ' });
    }
  });

  const server = http.createServer(app);
  const close = () => new Promise((resolve) => server.close(() => resolve()));

  return { app, server, close };
}

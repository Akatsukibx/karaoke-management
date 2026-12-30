import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { EventEmitter } from 'node:events';

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;
const PROGRESS_RE = /\[download\]\s+(\d+(?:\.\d+)?)%/;

export function isValidVideoId(videoId) {
  return typeof videoId === 'string' && VIDEO_ID_RE.test(videoId);
}

export class MediaCache extends EventEmitter {
  constructor({
    cacheDir,
    maxCacheFiles = 10,
    cookiesFromBrowser = '',
    spawnFn = spawn,
  } = {}) {
    super();
    this.cacheDir = path.resolve(cacheDir || 'cache');
    this.maxCacheFiles = Math.max(1, Number(maxCacheFiles) || 10);
    this.cookiesFromBrowser = String(cookiesFromBrowser || '').trim();
    this.spawnFn = spawnFn;
    this.inFlight = new Map();
    this.activeProcesses = new Set();
    this.protectedIds = new Set();
    this._prefetchChain = Promise.resolve();
  }

  _assertValidId(videoId) {
    if (!isValidVideoId(videoId)) {
      throw new Error(`Invalid videoId: ${String(videoId)}`);
    }
  }

  getMediaPath(videoId) {
    this._assertValidId(videoId);
    return path.join(this.cacheDir, `${videoId}.mp4`);
  }

  setProtectedIds(ids) {
    this.protectedIds = new Set((ids || []).filter(isValidVideoId));
  }

  async _ensureCacheDir() {
    await fs.mkdir(this.cacheDir, { recursive: true });
  }

  async isCached(videoId) {
    this._assertValidId(videoId);
    try {
      const stat = await fs.stat(this.getMediaPath(videoId));
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  async _removeTempFiles(videoId) {
    try {
      const entries = await fs.readdir(this.cacheDir);
      const prefix = `${videoId}.tmp`;
      await Promise.all(
        entries
          .filter((name) => name.startsWith(prefix))
          .map((name) => fs.unlink(path.join(this.cacheDir, name)).catch(() => {})),
      );
    } catch {
      // Directory may not exist yet
    }
  }

  async ensureReady(videoId) {
    this._assertValidId(videoId);
    await this._ensureCacheDir();

    const finalPath = this.getMediaPath(videoId);
    if (await this.isCached(videoId)) {
      const now = new Date();
      await fs.utimes(finalPath, now, now).catch(() => {});
      this.emit('progress', { videoId, status: 'ready', progress: 100, error: null });
      return finalPath;
    }

    if (this.inFlight.has(videoId)) {
      return this.inFlight.get(videoId);
    }

    const promise = this._download(videoId, finalPath).finally(() => {
      this.inFlight.delete(videoId);
    });
    this.inFlight.set(videoId, promise);
    return promise;
  }

  async _download(videoId, finalPath) {
    const tmpPath = path.join(this.cacheDir, `${videoId}.tmp.mp4`);
    await this._removeTempFiles(videoId);

    this.emit('progress', { videoId, status: 'downloading', progress: 0, error: null });

    const args = [
      '-f',
      'bestvideo[height<=720][vcodec^=avc1]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best',
      '--merge-output-format',
      'mp4',
      '--postprocessor-args',
      'ffmpeg:-movflags +faststart',
      '--newline',
      '--no-playlist',
      '--no-part',
      '--no-warnings',
      '-o',
      tmpPath,
    ];
    if (this.cookiesFromBrowser) {
      args.push('--cookies-from-browser', this.cookiesFromBrowser);
    }
    args.push(`https://www.youtube.com/watch?v=${videoId}`);

    let lastProgress = 0;
    let stderrBuf = '';

    await new Promise((resolve, reject) => {
      let child;
      try {
        child = this.spawnFn('yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        reject(err);
        return;
      }
      this.activeProcesses.add(child);

      const handleOutput = (chunk) => {
        const text = chunk.toString('utf8');
        const match = text.match(PROGRESS_RE);
        if (match) {
          const pct = Math.min(99, Math.round(Number.parseFloat(match[1])));
          if (pct > lastProgress) {
            lastProgress = pct;
            this.emit('progress', { videoId, status: 'downloading', progress: pct, error: null });
          }
        }
      };

      child.stdout?.on('data', handleOutput);
      child.stderr?.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
        if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
        handleOutput(chunk);
      });

      child.on('error', (err) => {
        this.activeProcesses.delete(child);
        reject(err);
      });

      child.on('close', (code) => {
        this.activeProcesses.delete(child);
        if (code === 0) {
          resolve();
        } else {
          const msg = stderrBuf.trim().split('\n').pop() || `yt-dlp exited with code ${code}`;
          reject(new Error(msg));
        }
      });
    }).catch(async (err) => {
      await this._removeTempFiles(videoId);
      const message = err?.message || 'ไม่สามารถดาวน์โหลดเพลงได้';
      this.emit('progress', { videoId, status: 'error', progress: 0, error: message });
      throw err;
    });

    try {
      await fs.rename(tmpPath, finalPath);
    } catch (err) {
      await this._removeTempFiles(videoId);
      const message = err?.message || 'ไม่สามารถบันทึกไฟล์เพลงได้';
      this.emit('progress', { videoId, status: 'error', progress: 0, error: message });
      throw err;
    }

    this.emit('progress', { videoId, status: 'ready', progress: 100, error: null });
    await this.evictIfNeeded().catch(() => {});
    return finalPath;
  }

  async evictIfNeeded() {
    await this._ensureCacheDir();
    const entries = await fs.readdir(this.cacheDir);
    const mp4Files = [];

    for (const name of entries) {
      if (!name.endsWith('.mp4') || name.includes('.tmp')) continue;
      const videoId = name.slice(0, -4);
      const fullPath = path.join(this.cacheDir, name);
      try {
        const stat = await fs.stat(fullPath);
        if (stat.isFile()) {
          mp4Files.push({ videoId, fullPath, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // Ignore disappeared files
      }
    }

    if (mp4Files.length <= this.maxCacheFiles) return;

    mp4Files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    let toRemove = mp4Files.length - this.maxCacheFiles;

    for (const file of mp4Files) {
      if (toRemove <= 0) break;
      if (this.protectedIds.has(file.videoId) || this.inFlight.has(file.videoId)) continue;
      await fs.unlink(file.fullPath).catch(() => {});
      toRemove -= 1;
    }
  }

  prefetchQueue(videoIds) {
    const targets = [...new Set((videoIds || []).filter(isValidVideoId))].slice(0, 2);
    for (const id of targets) {
      this._prefetchChain = this._prefetchChain
        .then(() => this.ensureReady(id))
        .catch(() => {
          // Prefetch failures are reported via 'progress' event and must not crash process
        });
    }
    return this._prefetchChain;
  }

  async streamMedia(req, res, videoId) {
    if (!isValidVideoId(videoId)) {
      res.status(400).json({ error: 'INVALID_VIDEO_ID' });
      return;
    }

    let filePath;
    try {
      filePath = await this.ensureReady(videoId);
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({ error: 'MEDIA_FETCH_FAILED', message: err?.message || 'Fetch failed' });
      }
      return;
    }

    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      if (!res.headersSent) res.status(404).json({ error: 'MEDIA_NOT_FOUND' });
      return;
    }

    const total = stat.size;
    const rangeHeader = req.headers?.range;
    if (rangeHeader) {
      const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Number.parseInt(match[2], 10) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || end >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': 'video/mp4',
        'Cache-Control': 'private, max-age=3600',
      });
      createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Content-Type': 'video/mp4',
      'Cache-Control': 'private, max-age=3600',
    });
    createReadStream(filePath).pipe(res);
  }

  async cleanup() {
    for (const child of this.activeProcesses) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore already-exited child
      }
    }
    this.activeProcesses.clear();
    try {
      const entries = await fs.readdir(this.cacheDir);
      await Promise.all(
        entries
          .filter((name) => name.includes('.tmp'))
          .map((name) => fs.unlink(path.join(this.cacheDir, name)).catch(() => {})),
      );
    } catch {
      // Cache dir may not exist
    }
  }
}

import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';

const QUICK_TUNNEL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

export function parseQuickTunnelUrl(chunk) {
  const text = String(chunk || '');
  const match = text.match(QUICK_TUNNEL_RE);
  return match ? match[0] : null;
}

export class TunnelManager extends EventEmitter {
  constructor({
    port = 3000,
    token = '',
    publicUrl = '',
    spawnFn = spawn,
    timeoutMs = 20000,
  } = {}) {
    super();
    this.port = port;
    this.token = String(token || '').trim();
    this.publicUrl = String(publicUrl || '').trim().replace(/\/+$/, '');
    this.spawnFn = spawnFn;
    this.timeoutMs = timeoutMs;
    this.child = null;
    this.url = null;
    this.mode = null;
  }

  start() {
    if (this.token) {
      return this._startNamedTunnel();
    }
    return this._startQuickTunnel();
  }

  _startNamedTunnel() {
    return new Promise((resolve) => {
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const args = ['tunnel', 'run', '--no-autoupdate', '--token', this.token];
      let child;
      try {
        child = this.spawnFn('cloudflared', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        done({
          url: null,
          mode: 'unavailable',
          warning: `ไม่สามารถเปิด cloudflared ได้: ${err?.message || err}`,
        });
        return;
      }

      this.child = child;
      this.mode = 'named';
      this.url = this.publicUrl || null;

      child.on('error', (err) => {
        this.child = null;
        if (err?.code === 'ENOENT') {
          done({
            url: null,
            mode: 'unavailable',
            warning: 'ไม่พบโปรแกรม cloudflared — ติดตั้งด้วยคำสั่ง: brew install cloudflared',
          });
        } else {
          done({
            url: null,
            mode: 'unavailable',
            warning: `cloudflared error: ${err?.message || err}`,
          });
        }
      });

      if (this.url) {
        this.emit('url', this.url);
      }

      // Named tunnel does not print a random trycloudflare URL; resolve quickly once spawned.
      setTimeout(() => {
        done({
          url: this.url,
          mode: 'named',
          ...(this.url ? {} : { warning: 'Named Tunnel กำลังทำงาน (ตั้ง PUBLIC_URL ใน .env เพื่อฝังลง QR Code)' }),
        });
      }, 20);
    });
  }

  _startQuickTunnel() {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const done = (result) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(result);
      };

      const args = ['tunnel', '--url', `http://localhost:${this.port}`, '--no-autoupdate'];
      let child;
      try {
        child = this.spawnFn('cloudflared', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        done({
          url: null,
          mode: 'unavailable',
          warning: `ไม่สามารถเปิด cloudflared ได้: ${err?.message || err}`,
        });
        return;
      }

      this.child = child;
      this.mode = 'quick';

      const handleChunk = (chunk) => {
        const found = parseQuickTunnelUrl(chunk.toString('utf8'));
        if (found && !this.url) {
          this.url = found;
          this.emit('url', found);
          done({ url: found, mode: 'quick' });
        }
      };

      child.stdout?.on('data', handleChunk);
      child.stderr?.on('data', handleChunk);

      child.on('error', (err) => {
        this.child = null;
        if (err?.code === 'ENOENT') {
          done({
            url: null,
            mode: 'unavailable',
            warning: 'ไม่พบโปรแกรม cloudflared — ติดตั้งด้วยคำสั่ง: brew install cloudflared',
          });
        } else {
          done({
            url: null,
            mode: 'unavailable',
            warning: `cloudflared error: ${err?.message || err}`,
          });
        }
      });

      child.on('close', (code) => {
        this.child = null;
        if (!settled) {
          done({
            url: null,
            mode: 'unavailable',
            warning: `cloudflared ปิดตัวก่อนสร้าง URL (code ${code})`,
          });
        }
      });

      timer = setTimeout(() => {
        if (!settled) {
          done({
            url: null,
            mode: 'quick',
            warning: 'ยังไม่ได้รับลิงก์ Tunnel ภายใน 20 วินาที (กำลังรอต่อในเบื้องหลัง)',
          });
        }
      }, this.timeoutMs);
      timer.unref?.();
    });
  }

  stop() {
    if (this.child) {
      const proc = this.child;
      this.child = null;
      try {
        proc.kill('SIGTERM');
      } catch {
        // Ignore already exited
      }
    }
  }
}

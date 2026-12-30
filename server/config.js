import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });

export function generatePin() {
  return String(crypto.randomInt(1000, 10000));
}

export function getLocalIpv4() {
  const interfaces = os.networkInterfaces();
  let fallback = null;
  for (const name of Object.keys(interfaces)) {
    const entries = interfaces[name] || [];
    for (const entry of entries) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)) {
        return entry.address;
      }
      if (!fallback) fallback = entry.address;
    }
  }
  return fallback || '127.0.0.1';
}

function parseBool(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
}

export function loadConfig(argv = process.argv.slice(2), env = process.env) {
  const portRaw = Number.parseInt(env.PORT || '3000', 10);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 3000;

  const pinCandidate = String(env.ROOM_PIN || '').trim();
  const roomPin = pinCandidate || generatePin();

  const tunnelFlag = argv.includes('--tunnel');
  const noTunnelFlag = argv.includes('--no-tunnel');
  let enableTunnel = parseBool(env.ENABLE_TUNNEL, false);
  if (tunnelFlag) enableTunnel = true;
  if (noTunnelFlag) enableTunnel = false;

  const maxCacheRaw = Number.parseInt(env.MAX_CACHE_FILES || '10', 10);
  const maxCacheFiles = Number.isFinite(maxCacheRaw) && maxCacheRaw > 0 ? maxCacheRaw : 10;

  return {
    port,
    roomPin,
    enableTunnel,
    cloudflareTunnelToken: String(env.CLOUDFLARE_TUNNEL_TOKEN || '').trim(),
    publicUrl: String(env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    maxCacheFiles,
    cacheDir: path.resolve(PROJECT_ROOT, env.CACHE_DIR || 'cache'),
    ytdlpCookiesFromBrowser: String(env.YTDLP_COOKIES_FROM_BROWSER || '').trim(),
    localIp: getLocalIpv4(),
  };
}

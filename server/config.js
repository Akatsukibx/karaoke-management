import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });

export function readFirebaseConfig() {
  const cfgPath = path.join(PROJECT_ROOT, 'firebase-applet-config.json');
  try {
    const raw = fs.readFileSync(cfgPath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function loadConfig(env = process.env) {
  const portRaw = Number.parseInt(env.PORT || '8080', 10);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 8080;
  const host = env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
  const firebaseConfig = readFirebaseConfig();
  const projectId = firebaseConfig?.projectId || env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || '';
  const firestoreDatabaseId = firebaseConfig?.firestoreDatabaseId || '';

  return {
    port,
    host,
    projectId,
    firestoreDatabaseId,
    firebaseConfig,
  };
}

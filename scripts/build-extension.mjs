import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WORKLET_SRC = path.join(ROOT, 'node_modules/@soundtouchjs/audio-worklet/.dist/soundtouch-processor.js');
const EXT_DIR = path.join(ROOT, 'chrome-extension');
const DOWNLOADS_DIR = path.join(ROOT, 'public/downloads');
const ZIP_OUT = path.join(DOWNLOADS_DIR, 'karaoketube-extension.zip');

const MARKER = '//#region ../worklet-base/src/SoundTouchProcessorBase.ts';

function build() {
  if (!fs.existsSync(WORKLET_SRC)) {
    throw new Error(`Missing SoundTouch worklet source: ${WORKLET_SRC}`);
  }

  fs.mkdirSync(EXT_DIR, { recursive: true });
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });

  const workletCode = fs.readFileSync(WORKLET_SRC, 'utf8');
  fs.copyFileSync(WORKLET_SRC, path.join(EXT_DIR, 'soundtouch-processor.js'));

  const markerIdx = workletCode.indexOf(MARKER);
  if (markerIdx === -1) {
    throw new Error(`Could not locate marker "${MARKER}" in soundtouch-processor.js`);
  }
  const coreCode = `${workletCode.slice(0, markerIdx)}\nglobalThis.KaraokeSoundTouch = SoundTouch;\n`;
  fs.writeFileSync(path.join(EXT_DIR, 'soundtouch-core.js'), coreCode, 'utf8');

  if (fs.existsSync(ZIP_OUT)) {
    fs.unlinkSync(ZIP_OUT);
  }

  const pythonScript = `
import os, sys, zipfile
ext_dir, zip_out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_out, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(ext_dir):
        for name in sorted(files):
            full = os.path.join(root, name)
            rel = os.path.relpath(full, ext_dir)
            zf.write(full, os.path.join('karaoketube-extension', rel))
`;
  execFileSync('python3', ['-c', pythonScript, EXT_DIR, ZIP_OUT], { stdio: 'inherit' });

  const stat = fs.statSync(ZIP_OUT);
  console.log(`Built ${path.relative(ROOT, ZIP_OUT)} (${stat.size} bytes)`);
}

build();

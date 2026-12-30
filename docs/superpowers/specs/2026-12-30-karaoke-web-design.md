# KaraokeTube Design Specification

Date: 2026-12-30

## Intent & Why
Run a self-hosted YouTube karaoke web server on a single MacBook (with built-in Cloudflare Tunnel support) so that:
- A second computer connected to a TV/speaker only opens `/tv` in a browser (zero installs, zero extensions, zero scripts).
- Guests on mobile phones scan a QR code on the TV (`/remote`) to search YouTube karaoke tracks, auto-pick the best karaoke result in one tap, manage the queue, play/pause/skip, and shift musical key (`-6` to `+6` semitones) in real time without changing tempo.
- When leaving the MacBook running at home, Cloudflare Tunnel provides an instant `HTTPS` URL so any remote TV browser and mobile phone over 4G/5G can still connect.

## Architecture
- **Backend (`Node.js` >= 20 ESM):**
  - `express` HTTP server + static zero-build frontend + `/vendor/*` SoundTouch assets.
  - `ws` WebSocket hub (`/ws`) with 25-second ping/pong keepalive (Cloudflare Tunnel stability) and 4-digit Room PIN authentication (embedded in QR codes).
  - `yt-search` YouTube search with `yt-dlp --flat-playlist` fallback, Thai karaoke query enhancement, and Shorts/compilation filtering.
  - `MediaCache` running `yt-dlp` + `ffmpeg` (`-movflags +faststart`) into `cache/<videoId>.mp4` with concurrent request deduplication, background prefetch of the next 2 queued tracks, LRU cache eviction (`MAX_CACHE_FILES`), and HTTP byte-range streaming (`206 Partial Content`) on same-origin `/api/media/:videoId`.
  - `TunnelManager` wrapping `cloudflared` (zero-config Quick Tunnel `https://*.trycloudflare.com` and optional Named Tunnel via `CLOUDFLARE_TUNNEL_TOKEN`).
- **Frontend (`public/`):**
  - `/tv`: Fullscreen 16:9 dark lounge karaoke screen with 1-click Web Audio unlock, real-time pitch shifting (`@soundtouchjs/audio-worklet` primary on HTTPS/localhost, `@soundtouchjs/core` `ScriptProcessorNode` fallback on LAN HTTP, 30ms dry/wet bypass at key `0`), auto-fading HUD, key-change toast, next-up ticker, and toggleable QR widget.
  - `/remote`: Mobile-first controller with Thai search mode pills (`คาราโอเกะ`, `ต้นฉบับ`, `คีย์ผู้หญิง`, `คีย์ผู้ชาย`), 1-tap `⚡ จัดให้เลย` auto-pick, big key deck (`-` / `+` / `0`), transport & volume controls, queue management, and replayable history.
  - `/`: Landing hub linking `/tv` and `/remote` with QR code.
- **MacBook Scripts (`scripts/`):**
  - `setup-mac.command`: Homebrew checks/installs (`node`, `yt-dlp`, `ffmpeg`, `cloudflared`), `npm install`, creates `.env` with persistent random `ROOM_PIN`.
  - `start-karaoke.command`: Runs `caffeinate -i node server/index.js --tunnel` to prevent MacBook sleep.
  - `update-ytdlp-mac.command`: Updates `yt-dlp`.

## Security & Constraints
- All `/api/*` endpoints (except `/api/health` and `/api/auth/verify`) and `/ws` require the Room PIN (`?pin=XXXX` or `x-room-pin` header).
- All cache paths validate `videoId` strictly against `/^[a-zA-Z0-9_-]{6,20}$/`.
- Pitch offset is clamped to integer `[-6, +6]` and resets to `0` on every song transition.
- `.env`, `node_modules/`, and `cache/` are never committed or archived.

## Delivery Targets
- GitHub repository: `Akatsukibx/karaoke-tube`
- Google Drive folder: `karaoke/` (`14UEIjx1t7lSjuvR4KnC2bHsoHjnRmn2q`)

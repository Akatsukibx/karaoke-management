# KaraokeTube — Self-Hosted YouTube Karaoke Web App Implementation Plan

**Goal:** Build a complete, ready-to-run self-hosted YouTube Karaoke web application (`karaoke-tube`) designed to run on the user's MacBook (with built-in Cloudflare Tunnel support), allowing any other computer to open `/tv` in a browser with zero installs and mobile phones to scan a QR code (`/remote`) to search YouTube karaoke songs, auto-pick/queue/skip/pause, and shift musical key (`-6` to `+6` semitones) in real time without changing tempo. Deliver to both a new GitHub repository (`Akatsukibx/karaoke-tube`) and the project's Google Drive folder (`karaoke/`, ID `14UEIjx1t7lSjuvR4KnC2bHsoHjnRmn2q`).

**Tech Stack:** Node.js >= 20 ESM, Express, ws, qrcode, yt-search, dotenv, @soundtouchjs/audio-worklet, @soundtouchjs/core, yt-dlp, ffmpeg, cloudflared.

**Spec:** [2026-12-30-karaoke-web-design.md](../specs/2026-12-30-karaoke-web-design.md)

## Tasks
1. Scaffold project, dependencies, spec/plan docs, and inspect SoundTouch browser artifacts.
2. Implement `server/config.js`, `server/auth.js`, and `server/room-store.js` (TDD).
3. Implement `server/youtube-search.js` with Thai karaoke query building, smart quick-pick, and `yt-dlp` fallback (TDD).
4. Implement `server/media-cache.js` with `yt-dlp` downloader, dedup, prefetch, LRU eviction, and HTTP byte-range streaming (TDD).
5. Implement `server/tunnel.js` Cloudflare Quick/Named tunnel manager (TDD).
6. Implement `server/app.js` and `server/index.js` Express + WebSocket hub + keepalive (TDD).
7. Build real-time Web Audio `PitchEngine` and `/tv`, `/remote`, `/` UIs.
8. Add MacBook 1-click `.command` scripts and bilingual `README.md`.
9. Run full unit/integration tests and real browser E2E verification with synthetic MP4 media.
10. Push to GitHub (`Akatsukibx/karaoke-tube`) and upload MacBook archive + `README.md` to Google Drive (`karaoke/`).

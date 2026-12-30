import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import yts from 'yt-search';

const execFileAsync = promisify(execFile);
const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;
const KARAOKE_RE = /คาราโอเกะ|karaoke|backing\s*track|instrumental/i;
const SHORTS_RE = /#shorts\b/i;

function formatDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function buildSearchQuery(rawQuery, filterMode = 'karaoke') {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const hasKaraokeWord = lower.includes('karaoke') || trimmed.includes('คาราโอเกะ');

  switch (filterMode) {
    case 'original':
      return trimmed;
    case 'female':
      if (trimmed.includes('คีย์ผู้หญิง')) return trimmed;
      return hasKaraokeWord ? `${trimmed} คีย์ผู้หญิง` : `${trimmed} คาราโอเกะ คีย์ผู้หญิง`;
    case 'male':
      if (trimmed.includes('คีย์ผู้ชาย')) return trimmed;
      return hasKaraokeWord ? `${trimmed} คีย์ผู้ชาย` : `${trimmed} คาราโอเกะ คีย์ผู้ชาย`;
    case 'karaoke':
    default:
      return hasKaraokeWord ? trimmed : `${trimmed} คาราโอเกะ`;
  }
}

export function pickBestKaraokeResult(results, { karaokeOnly = true } = {}) {
  if (!Array.isArray(results) || results.length === 0) return null;

  const nonLive = results.filter((item) => item && VIDEO_ID_RE.test(item.videoId));
  if (nonLive.length === 0) return null;

  let bestItem = null;
  let bestScore = -Infinity;

  nonLive.forEach((item, index) => {
    let score = 0;
    const title = String(item.title || '');
    const dur = Number(item.durationSec) || 0;

    // Slight preference for YouTube's natural ordering
    score += Math.max(0, 10 - index);

    if (dur > 0 && dur < 60) score -= 50; // Skip Shorts / teasers
    if (SHORTS_RE.test(title)) score -= 50;
    if (dur > 900) score -= 40; // Skip long compilations / 1-hour mixes
    if (dur >= 120 && dur <= 420) score += 8; // Typical song length

    if (karaokeOnly && KARAOKE_RE.test(title)) {
      score += 30;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  });

  return bestItem || nonLive[0];
}

function normalizeYtSearchItem(video) {
  const videoId = String(video?.videoId || '').trim();
  if (!VIDEO_ID_RE.test(videoId)) return null;
  const durationSec = Number(video?.seconds) || 0;
  return {
    videoId,
    title: String(video?.title || videoId),
    channel: String(video?.author?.name || ''),
    durationText: String(video?.timestamp || formatDuration(durationSec)),
    durationSec,
    thumbnail: String(video?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
  };
}

function normalizeYtDlpEntry(entry) {
  const videoId = String(entry?.id || '').trim();
  if (!VIDEO_ID_RE.test(videoId)) return null;
  const durationSec = Number(entry?.duration) || 0;
  return {
    videoId,
    title: String(entry?.title || videoId),
    channel: String(entry?.channel || entry?.uploader || ''),
    durationText: String(entry?.duration_string || formatDuration(durationSec)),
    durationSec,
    thumbnail: String(entry?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
  };
}

async function defaultYtDlpSearch(query, limit = 10) {
  const safeLimit = Math.max(1, Math.min(20, Number(limit) || 10));
  const { stdout } = await execFileAsync(
    'yt-dlp',
    ['--flat-playlist', '--dump-single-json', '--no-warnings', `ytsearch${safeLimit}:${query}`],
    { timeout: 20000, maxBuffer: 5 * 1024 * 1024 },
  );
  const parsed = JSON.parse(stdout || '{}');
  return Array.isArray(parsed.entries) ? parsed.entries : [];
}

export function createYoutubeSearcher({
  ytSearchFn = yts,
  execYtDlpSearchFn = defaultYtDlpSearch,
} = {}) {
  return {
    async search(rawQuery, { filterMode = 'karaoke', limit = 10 } = {}) {
      const query = buildSearchQuery(rawQuery, filterMode);
      if (!query) return { query: '', items: [] };

      const safeLimit = Math.max(1, Math.min(20, Number(limit) || 10));
      let items = [];

      try {
        const res = await ytSearchFn(query);
        const videos = Array.isArray(res?.videos) ? res.videos : [];
        items = videos.map(normalizeYtSearchItem).filter(Boolean).slice(0, safeLimit);
      } catch {
        items = [];
      }

      if (items.length === 0) {
        const entries = await execYtDlpSearchFn(query, safeLimit);
        items = entries.map(normalizeYtDlpEntry).filter(Boolean).slice(0, safeLimit);
      }

      return { query, items };
    },
  };
}

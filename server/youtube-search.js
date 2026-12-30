import yts from 'yt-search';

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

export function buildSearchQuery(rawQuery, filterMode = 'karaoke', pitch = 0) {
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
    case 'key': {
      const p = Math.max(-6, Math.min(6, Math.round(Number(pitch) || 0)));
      if (p === 0) return hasKaraokeWord ? trimmed : `${trimmed} คาราโอเกะ`;
      const keyLabel = p > 0 ? `+${p}` : `${p}`;
      return hasKaraokeWord ? `${trimmed} คีย์ ${keyLabel}` : `${trimmed} คาราโอเกะ คีย์ ${keyLabel}`;
    }
    case 'karaoke':
    default:
      return hasKaraokeWord ? trimmed : `${trimmed} คาราโอเกะ`;
  }
}

export function pickBestKaraokeResult(results, { karaokeOnly = true } = {}) {
  if (!Array.isArray(results) || results.length === 0) return null;

  const valid = results.filter((item) => item && VIDEO_ID_RE.test(item.videoId));
  if (valid.length === 0) return null;

  let bestItem = null;
  let bestScore = -Infinity;

  valid.forEach((item, index) => {
    let score = Math.max(0, 10 - index);
    const title = String(item.title || '');
    const dur = Number(item.durationSec) || 0;

    if (dur > 0 && dur < 60) score -= 50;
    if (SHORTS_RE.test(title)) score -= 50;
    if (dur > 900) score -= 40;
    if (dur >= 120 && dur <= 420) score += 8;

    if (karaokeOnly && KARAOKE_RE.test(title)) {
      score += 30;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  });

  return bestItem || valid[0];
}

function normalizeYtSearchItem(video) {
  const videoId = String(video?.videoId || '').trim();
  if (!VIDEO_ID_RE.test(videoId)) return null;
  const durationSec = Number(video?.seconds) || 0;
  return {
    videoId,
    title: String(video?.title || videoId).slice(0, 200),
    channel: String(video?.author?.name || '').slice(0, 120),
    durationText: String(video?.timestamp || formatDuration(durationSec)).slice(0, 20),
    durationSec: Math.max(0, Math.min(7200, durationSec)),
    thumbnail: String(video?.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`).slice(0, 500),
  };
}

export function createYoutubeSearcher({
  ytSearchFn = yts,
  cacheTtlMs = 5 * 60 * 1000,
  maxCacheEntries = 100,
} = {}) {
  const cache = new Map();

  return {
    async search(rawQuery, { filterMode = 'karaoke', pitch = 0, limit = 12 } = {}) {
      const query = buildSearchQuery(rawQuery, filterMode, pitch);
      if (!query) return { query: '', items: [] };

      const safeLimit = Math.max(1, Math.min(20, Number(limit) || 12));
      const cacheKey = `${query}|${safeLimit}`;
      const now = Date.now();
      const cached = cache.get(cacheKey);
      if (cached && now - cached.createdAt < cacheTtlMs) {
        return cached.result;
      }

      const res = await ytSearchFn(query);
      const videos = Array.isArray(res?.videos) ? res.videos : [];
      const items = videos.map(normalizeYtSearchItem).filter(Boolean).slice(0, safeLimit);
      const result = { query, items };

      if (cache.has(cacheKey)) cache.delete(cacheKey);
      cache.set(cacheKey, { createdAt: now, result });
      if (cache.size > maxCacheEntries) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
      }

      return result;
    },
  };
}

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

export function parseYoutubeSuggestions(rawText, limit = 6) {
  const safeLimit = Math.max(1, Math.min(10, Number(limit) || 6));
  const text = String(rawText || '').trim();
  if (!text) return [];

  let payload = text;
  if (!payload.startsWith('[')) {
    const start = payload.indexOf('(');
    const end = payload.lastIndexOf(')');
    if (start !== -1 && end > start) {
      payload = payload.slice(start + 1, end);
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return [];
  }

  const list = Array.isArray(parsed?.[1]) ? parsed[1] : [];
  const seen = new Set();
  const items = [];
  for (const entry of list) {
    const raw = Array.isArray(entry) ? entry[0] : entry;
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().slice(0, 120);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(clean);
    if (items.length >= safeLimit) break;
  }
  return items;
}

export function createYoutubeSearcher({
  ytSearchFn = yts,
  suggestFetchFn = fetch,
  cacheTtlMs = 5 * 60 * 1000,
  maxCacheEntries = 100,
} = {}) {
  const cache = new Map();
  const suggestCache = new Map();
  const maxSuggestEntries = 200;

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

    async suggest(rawQuery, { limit = 5 } = {}) {
      const trimmed = String(rawQuery || '').trim();
      if (!trimmed) return { query: '', items: [] };

      const safeLimit = Math.max(1, Math.min(10, Number(limit) || 5));
      const cacheKey = `${trimmed.toLowerCase()}|${safeLimit}`;
      const now = Date.now();
      const cached = suggestCache.get(cacheKey);
      if (cached && now - cached.createdAt < cacheTtlMs) {
        return cached.result;
      }

      const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=th&gl=TH&ie=utf-8&oe=utf-8&q=${encodeURIComponent(trimmed)}`;
      try {
        const res = await suggestFetchFn(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(2500),
        });
        if (!res || !res.ok) {
          return { query: trimmed, items: [] };
        }
        const items = parseYoutubeSuggestions(await res.text(), safeLimit);
        const result = { query: trimmed, items };

        if (suggestCache.has(cacheKey)) suggestCache.delete(cacheKey);
        suggestCache.set(cacheKey, { createdAt: now, result });
        if (suggestCache.size > maxSuggestEntries) {
          const oldestKey = suggestCache.keys().next().value;
          suggestCache.delete(oldestKey);
        }
        return result;
      } catch {
        return { query: trimmed, items: [] };
      }
    },
  };
}

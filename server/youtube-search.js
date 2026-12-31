import yts from 'yt-search';

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;
const KARAOKE_RE = /คาราโอเกะ|karaoke|backing\s*track|instrumental/i;
const KARAOKE_TITLE_RE = /คาราโอเกะ|karaoke|backing\s*track|instrumental|off\s*vocal|minus\s*one|no\s*vocal|ตัดเสียงร้อง|ไม่มีเสียงร้อง|ดนตรีเปล่า|ซาวด์ดนตรี|ซาวด์คาราโอเกะ|\bmidi\b|คีย์ผู้หญิง|คีย์ผู้ชาย|คีย์หญิง|คีย์ชาย|sing\s*along|\binst\b|\bktv\b/i;
const KARAOKE_CHANNEL_RE = /คาราโอเกะ|karaoke|sing\s*king|karafun|backing\s*track|instrumental|\bktv\b|\bmidi\b|ตัดเสียงร้อง/i;
const NON_KARAOKE_HARD_RE = /\bofficial\s*(?:music\s*)?video\b|\bofficial\s*mv\b|\bofficial\s*audio\b|\breaction\b/i;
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

export function stripKaraokeTerms(rawQuery) {
  return String(rawQuery || '')
    .replace(/คาราโอเกะ|karaoke|backing\s*track|instrumental|off\s*vocal|minus\s*one|no\s*vocal|ตัดเสียงร้อง|ไม่มีเสียงร้อง|คีย์ผู้หญิง|คีย์ผู้ชาย|คีย์หญิง|คีย์ชาย|คีย์|\bkey\b|\bsong\b|\bofficial\b|\bmusic\s*video\b|\bmv\b|\blyrics?\b|\baudio\b|เนื้อเพลง|ผู้หญิง|ผู้ชาย/gi, ' ')
    .replace(/[()[\]{}"'.,!?/\\|_+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesQueryForKaraoke(item, rawQuery, description = '') {
  const core = stripKaraokeTerms(rawQuery);
  if (core.length < 2) return true;

  const combined = `${item?.title || ''} ${item?.channel || ''} ${description || ''}`.toLowerCase();
  const compactHaystack = combined.replace(/[\s\-_|[\]()'".,!?/\\]+/g, '');
  const coreLower = core.toLowerCase();
  const coreCompact = coreLower.replace(/[\s\-_|[\]()'".,!?/\\]+/g, '');

  if (coreCompact.length >= 2 && compactHaystack.includes(coreCompact)) {
    return true;
  }

  const tokens = coreLower.split(/[\s\-_|[\]()'".,!?/\\]+/).filter((t) => t.length >= 2);
  if (tokens.length > 1) {
    const matched = tokens.filter((t) => combined.includes(t)).length;
    return matched >= Math.ceil(tokens.length * 0.5);
  }

  // Fallback n-gram matching for spaceless Thai/long strings
  if (coreCompact.length >= 6) {
    const grams = new Set();
    for (let i = 0; i <= coreCompact.length - 4; i++) {
      grams.add(coreCompact.slice(i, i + 4));
    }
    if (grams.size > 0) {
      let hit = 0;
      for (const g of grams) {
        if (compactHaystack.includes(g)) hit++;
      }
      return hit / grams.size >= 0.4;
    }
  }

  return false;
}

export function isVerifiedKaraokeItem(item, description = '') {
  if (!item || !VIDEO_ID_RE.test(item.videoId)) return false;
  const title = String(item.title || '');
  const dur = Number(item.durationSec) || 0;

  if (SHORTS_RE.test(title)) return false;
  if (dur > 0 && dur < 45) return false;
  if (KARAOKE_TITLE_RE.test(title)) return true;
  if (NON_KARAOKE_HARD_RE.test(title)) return false;

  const channel = String(item.channel || '');
  return KARAOKE_CHANNEL_RE.test(channel) || KARAOKE_TITLE_RE.test(String(description || ''));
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

function extractRawVideoText(video) {
  return String(video?.description || video?.snippet || '').slice(0, 500);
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
    async search(rawQuery, { filterMode = 'karaoke', pitch = 0, limit = 12, strictKaraoke = false } = {}) {
      const query = buildSearchQuery(rawQuery, filterMode, pitch);
      if (!query) {
        return strictKaraoke
          ? { query: '', items: [], strictKaraoke: true, noKaraokeVersion: true }
          : { query: '', items: [] };
      }

      const safeLimit = Math.max(1, Math.min(20, Number(limit) || 12));
      const cacheKey = `${query}|${safeLimit}|${strictKaraoke ? '1' : '0'}`;
      const now = Date.now();
      const cached = cache.get(cacheKey);
      if (cached && now - cached.createdAt < cacheTtlMs) {
        return cached.result;
      }

      let result;
      if (!strictKaraoke) {
        const res = await ytSearchFn(query);
        const videos = Array.isArray(res?.videos) ? res.videos : [];
        const items = videos.map(normalizeYtSearchItem).filter(Boolean).slice(0, safeLimit);
        result = { query, items };
      } else {
        const core = stripKaraokeTerms(rawQuery) || String(rawQuery || '').trim();
        const pass1Query = buildSearchQuery(core, 'karaoke', 0);
        const pass2Query = `${core} karaoke`;
        const pass3Query = `${core} instrumental`;

        const seenIds = new Set();
        const verified = [];
        let rank = 0;

        const collectPass = async (qStr) => {
          const res = await ytSearchFn(qStr);
          const videos = Array.isArray(res?.videos) ? res.videos : [];
          for (const video of videos) {
            const item = normalizeYtSearchItem(video);
            if (!item || seenIds.has(item.videoId)) continue;
            const desc = extractRawVideoText(video);
            if (!isVerifiedKaraokeItem(item, desc)) continue;
            if (!matchesQueryForKaraoke(item, rawQuery, desc)) continue;
            seenIds.add(item.videoId);
            const titleHit = KARAOKE_TITLE_RE.test(item.title) ? 40 : 0;
            const durBonus = item.durationSec >= 90 && item.durationSec <= 540 ? 10 : 0;
            const longPenalty = item.durationSec > 900 ? -20 : 0;
            verified.push({
              item,
              score: titleHit + durBonus + longPenalty,
              rank: rank++,
            });
          }
        };

        await collectPass(pass1Query);
        if (verified.length < 3 && pass2Query.toLowerCase() !== pass1Query.toLowerCase()) {
          await collectPass(pass2Query);
        }
        if (verified.length === 0 && pass3Query.toLowerCase() !== pass1Query.toLowerCase() && pass3Query.toLowerCase() !== pass2Query.toLowerCase()) {
          await collectPass(pass3Query);
        }

        verified.sort((a, b) => (b.score - a.score) || (a.rank - b.rank));
        const items = verified.slice(0, safeLimit).map((v) => v.item);
        result = {
          query: pass1Query,
          items,
          strictKaraoke: true,
          noKaraokeVersion: items.length === 0,
        };
      }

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

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchQuery,
  pickBestKaraokeResult,
  parseYoutubeSuggestions,
  isVerifiedKaraokeItem,
  matchesQueryForKaraoke,
  createYoutubeSearcher,
} from '../server/youtube-search.js';

test('buildSearchQuery supports karaoke, original, female, male, and key offset modes', () => {
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'karaoke'), 'ซ่อนกลิ่น คาราโอเกะ');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น คาราโอเกะ', 'karaoke'), 'ซ่อนกลิ่น คาราโอเกะ');
  assert.equal(buildSearchQuery('Shape of You Karaoke', 'karaoke'), 'Shape of You Karaoke');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'original'), 'ซ่อนกลิ่น');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'female'), 'ซ่อนกลิ่น คาราโอเกะ คีย์ผู้หญิง');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'male'), 'ซ่อนกลิ่น คาราโอเกะ คีย์ผู้ชาย');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'key', -2), 'ซ่อนกลิ่น คาราโอเกะ คีย์ -2');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'key', 3), 'ซ่อนกลิ่น คาราโอเกะ คีย์ +3');
  assert.equal(buildSearchQuery('ซ่อนกลิ่น', 'key', 0), 'ซ่อนกลิ่น คาราโอเกะ');
});

test('pickBestKaraokeResult skips Shorts and compilations and prefers karaoke titles', () => {
  const results = [
    { videoId: 'short000001', title: 'ซ่อนกลิ่น คาราโอเกะ #shorts', channel: 'A', durationText: '0:42', durationSec: 42, thumbnail: '' },
    { videoId: 'comp0000001', title: 'รวมเพลงฮิต คาราโอเกะ 1 ชั่วโมง', channel: 'B', durationText: '60:00', durationSec: 3600, thumbnail: '' },
    { videoId: 'orig0000001', title: 'ซ่อนกลิ่น - PALMY Official MV', channel: 'C', durationText: '4:10', durationSec: 250, thumbnail: '' },
    { videoId: 'kara0000001', title: 'ซ่อนกลิ่น - ปาล์มมี่ [คาราโอเกะ]', channel: 'D', durationText: '4:12', durationSec: 252, thumbnail: '' },
  ];
  assert.equal(pickBestKaraokeResult(results, { karaokeOnly: true }).videoId, 'kara0000001');
  assert.equal(pickBestKaraokeResult([results[0], results[1], results[2]], { karaokeOnly: false }).videoId, 'orig0000001');
  assert.equal(pickBestKaraokeResult([], { karaokeOnly: true }), null);
});

test('createYoutubeSearcher uses yt-search and preserves Thai UTF-8', async () => {
  let seenQuery = '';
  const searcher = createYoutubeSearcher({
    ytSearchFn: async (query) => {
      seenQuery = query;
      return {
        videos: [
          {
            videoId: 'abc123XYZ01',
            title: 'โต๊ะริม - คาราโอเกะ',
            author: { name: 'Thai Karaoke' },
            timestamp: '3:45',
            seconds: 225,
            thumbnail: 'https://i.ytimg.com/vi/abc123XYZ01/hqdefault.jpg',
          },
          { videoId: 'bad', title: 'Filtered out', seconds: 200 },
        ],
      };
    },
  });

  const res = await searcher.search('โต๊ะริม', { filterMode: 'karaoke', limit: 5 });
  assert.equal(seenQuery, 'โต๊ะริม คาราโอเกะ');
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].videoId, 'abc123XYZ01');
});

test('parseYoutubeSuggestions parses JSON, JSONP, deduplicates, and preserves Thai', () => {
  const jsonText = JSON.stringify(['ซ่อน', ['ซ่อนกลิ่น', 'ซ่อนกลิ่น คาราโอเกะ', 'ซ่อนกลิ่น', '  ซ่อนไม่หา  ']]);
  assert.deepEqual(parseYoutubeSuggestions(jsonText, 5), [
    'ซ่อนกลิ่น',
    'ซ่อนกลิ่น คาราโอเกะ',
    'ซ่อนไม่หา',
  ]);

  const jsonpText = 'window.google.ac.h(["โต๊ะ",[["โต๊ะริม",0],["โต๊ะริม คาราโอเกะ",0],["โต๊ะริม",0]]])';
  assert.deepEqual(parseYoutubeSuggestions(jsonpText, 5), [
    'โต๊ะริม',
    'โต๊ะริม คาราโอเกะ',
  ]);

  assert.deepEqual(parseYoutubeSuggestions('invalid{json', 5), []);
});

test('createYoutubeSearcher.suggest caches results and returns empty list on error', async () => {
  let calls = 0;
  let seenUrl = '';
  const searcher = createYoutubeSearcher({
    cacheTtlMs: 60000,
    suggestFetchFn: async (url) => {
      calls++;
      seenUrl = url;
      return {
        ok: true,
        text: async () => JSON.stringify(['โต๊ะ', ['โต๊ะริม', 'โต๊ะริม คาราโอเกะ']]),
      };
    },
  });

  const first = await searcher.suggest('โต๊ะ', { limit: 5 });
  const second = await searcher.suggest('โต๊ะ', { limit: 5 });
  assert.equal(calls, 1);
  assert.match(seenUrl, /q=%E0%B9%82%E0%B8%95%E0%B9%8A%E0%B8%B0/);
  assert.deepEqual(first.items, ['โต๊ะริม', 'โต๊ะริม คาราโอเกะ']);
  assert.deepEqual(second, first);

  const failing = createYoutubeSearcher({
    suggestFetchFn: async () => {
      throw new Error('network down');
    },
  });
  assert.deepEqual(await failing.suggest('ซ่อน', { limit: 5 }), { query: 'ซ่อน', items: [] });
});

test('isVerifiedKaraokeItem and matchesQueryForKaraoke filter out MV and unrelated fallbacks', () => {
  assert.equal(isVerifiedKaraokeItem({ videoId: 'kar0000001', title: 'ซ่อนกลิ่น - คาราโอเกะ', channel: 'X', durationSec: 240 }), true);
  assert.equal(isVerifiedKaraokeItem({ videoId: 'kar0000002', title: 'Fix You (Instrumental)', channel: 'Band', durationSec: 290 }), true);
  assert.equal(isVerifiedKaraokeItem({ videoId: 'kar0000003', title: 'เพลงทดสอบ', channel: 'Sing King Karaoke', durationSec: 210 }), true);
  assert.equal(isVerifiedKaraokeItem({ videoId: 'mv00000001', title: 'ซ่อนกลิ่น - PALMY Official MV', channel: 'GMM', durationSec: 250 }), false);
  assert.equal(isVerifiedKaraokeItem({ videoId: 'shrt000001', title: 'ซ่อนกลิ่น คาราโอเกะ #shorts', channel: 'A', durationSec: 30 }), false);

  assert.equal(matchesQueryForKaraoke({ title: 'ซ่อนกลิ่น - ปาล์มมี่ คาราโอเกะ', channel: 'ThaiK' }, 'ซ่อนกลิ่น'), true);
  assert.equal(matchesQueryForKaraoke({ title: 'Fix You Karaoke Version', channel: 'Sing King' }, 'fix you'), true);
  assert.equal(matchesQueryForKaraoke({ title: 'รวมเพลงลูกทุ่ง คาราโอเกะ ยอดฮิต', channel: 'KTV' }, 'เพลงอินดี้ลึกลับ999'), false);
});

test('createYoutubeSearcher strictKaraoke runs multi-pass verification and sets noKaraokeVersion when absent', async () => {
  const seen = [];
  const searcher = createYoutubeSearcher({
    ytSearchFn: async (query) => {
      seen.push(query);
      if (query === 'เพลงอังกฤษลับ คาราโอเกะ') {
        return {
          videos: [
            { videoId: 'mvOnly0001', title: 'เพลงอังกฤษลับ Official MV', author: { name: 'Label' }, seconds: 240 },
          ],
        };
      }
      if (query === 'เพลงอังกฤษลับ karaoke') {
        return { videos: [] };
      }
      if (query === 'เพลงอังกฤษลับ instrumental') {
        return {
          videos: [
            { videoId: 'instOk0001', title: 'เพลงอังกฤษลับ (Instrumental)', author: { name: 'Backing' }, seconds: 215 },
          ],
        };
      }
      if (query.startsWith('ไม่มีจริงxyz')) {
        return {
          videos: [
            { videoId: 'wrong00001', title: 'รวมเพลงฮิต คาราโอเกะ', author: { name: 'Karaoke' }, seconds: 200 },
            { videoId: 'mvOnly0002', title: 'ไม่มีจริงxyz Official Video', author: { name: 'Label' }, seconds: 220 },
          ],
        };
      }
      return { videos: [] };
    },
  });

  const found = await searcher.search('เพลงอังกฤษลับ', { filterMode: 'karaoke', strictKaraoke: true });
  assert.equal(found.strictKaraoke, true);
  assert.equal(found.noKaraokeVersion, false);
  assert.equal(found.items.length, 1);
  assert.equal(found.items[0].videoId, 'instOk0001');
  assert.deepEqual(seen, ['เพลงอังกฤษลับ คาราโอเกะ', 'เพลงอังกฤษลับ karaoke', 'เพลงอังกฤษลับ instrumental']);

  const empty = await searcher.search('ไม่มีจริงxyz', { filterMode: 'karaoke', strictKaraoke: true });
  assert.equal(empty.strictKaraoke, true);
  assert.equal(empty.noKaraokeVersion, true);
  assert.equal(empty.items.length, 0);
});

test('strictKaraoke strips mv and lyrics words from clicked suggestions', async () => {
  const seen = [];
  const searcher = createYoutubeSearcher({
    ytSearchFn: async (query) => {
      seen.push(query);
      return {
        videos: [
          { videoId: 'karMv00001', title: 'ปล่อยน้ำใส่นาน้อง - คาราโอเกะ', author: { name: 'ThaiK' }, seconds: 230 },
        ],
      };
    },
  });
  const res = await searcher.search('ปล่อยน้ำใส่นาน้อง mv เนื้อเพลง', { filterMode: 'karaoke', strictKaraoke: true });
  assert.equal(seen[0], 'ปล่อยน้ำใส่นาน้อง คาราโอเกะ');
  assert.equal(res.noKaraokeVersion, false);
  assert.equal(res.items[0].videoId, 'karMv00001');
});

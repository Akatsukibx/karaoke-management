import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSearchQuery,
  pickBestKaraokeResult,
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

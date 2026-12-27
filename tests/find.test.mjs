// Where a wanted song is looked for, and in which order. Run with: node --test tests/find.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bare, page, soon } from './page.mjs';

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const no = (status, reason) => ({ ok: false, status, json: async () => ({ error: { errors: [{ reason }], details: [{ reason }] } }) });
const track = (id, title, name, duration) => ({ id, title, user: { name }, duration });
const video = (id, title, channelTitle, duration, embeddable = true) => ({ id, snippet: { title, channelTitle }, contentDetails: { duration }, status: { embeddable } });

/** The page's search code, answered by `answers`: a function from address to answer. */
function finder(answers, tracks = []) {
  const asked = [];
  const fetch = async (url, options) => { asked.push({ url: String(url), options }); return answers(String(url)); };
  const parts = page(['core', 'catalogs', 'match', 'find'], ['findLocal', 'findAudius', 'findYoutube', 'findAll', 'isoLength'], { fetch, shelf: { tracks }, setTimeout: soon });
  return { ...parts, asked };
}
const wish = (n, title, artist, want = 0) => ({ n, title, artist, want, src: '', id: '', dur: 0, tried: '' });

test('your own files come first and need no internet', async () => {
  const mine = [{ src: 'local', id: 'f1', title: 'Heroes (2017 Remaster)', artist: 'David Bowie', dur: 371000 }, { src: 'local', id: 'f2', title: 'Heroes', artist: 'Other', dur: 1 }];
  const { findLocal } = finder(() => { throw new Error('asked the internet'); }, mine);
  assert.equal(findLocal(wish(1, 'Heroes', 'David Bowie')).id, 'f1');
  assert.equal(findLocal(wish(2, 'Heroes', 'Nobody')), null);
});

test('Audius is believed only for the artist\'s own upload or the same length', async () => {
  const { findAudius } = finder(() => ok({ data: [track('a', 'Creep', 'fan', 200), track('b', 'Creep', 'Radiohead fan', 238)] }));
  assert.equal((await findAudius(wish(1, 'Creep', 'Radiohead', 238000))).id, 'b');
  assert.equal(await findAudius(wish(1, 'Creep', 'Someone', 238000)), null);
});

test('YouTube is asked once per song, with the key in a header and never in the address', async () => {
  const { findYoutube, asked } = finder((url) => (url.includes('/search?') ? ok({ items: [{ id: { videoId: 'aaaaaaaaaaa' } }, { id: { videoId: 'bbbbbbbbbbb' } }, { id: {} }] })
    : ok({ items: [video('aaaaaaaaaaa', 'Radiohead - Creep (Live)', 'Radiohead', 'PT4M'), video('bbbbbbbbbbb', 'Creep &amp; more', 'x', 'PT4M'), video('ccccccccccc', 'Radiohead - Creep', 'Radiohead', 'PT3M57S'), video('ddddddddddd', 'Creep', 'Radiohead - Topic', 'PT3M58S', false)] })));
  const found = await findYoutube(wish(1, 'Creep', 'Radiohead', 238000), 'KEY');
  assert.deepEqual([found.src, found.id, found.dur], ['youtube', 'ccccccccccc', 237000]);
  assert.equal(asked.filter(({ url }) => url.includes('/search?')).length, 1);
  assert.ok(asked.every(({ url, options }) => !url.includes('KEY') && options.headers['X-Goog-Api-Key'] === 'KEY'));
});

test('everyone a song is by goes into the search, so no half of a duo is looked for', async () => {
  const { findYoutube, asked } = finder(() => ok({ items: [] }));
  await findYoutube(wish(1, 'The Boxer - Remastered', 'Simon & Garfunkel'), 'KEY');
  assert.equal(new URL(asked[0].url).searchParams.get('q'), 'simon and garfunkel the boxer');
});

test('lengths YouTube writes are understood', () => {
  const { isoLength } = finder(() => ok({}));
  assert.deepEqual(['PT3M57S', 'PT1H2S', 'P1DT1S', 'P0D', ''].map(isoLength), [237000, 3602000, 86401000, 0, 0]);
});

test('a whole playlist: each song from the first place that has it, and what is missing is noted', async () => {
  const songs = [wish(1, 'Mine', 'Ada'), wish(2, 'Free', 'Bo'), wish(3, 'Tube', 'Cy'), wish(4, 'Nowhere', 'Di'), { ...wish(5, 'Done', 'Ed'), src: 'audius', id: 'z' }];
  const answers = (url) => {
    if (url.includes('audius')) return ok({ data: /free/.test(url) ? [track('au', 'Free', 'Bo', 100)] : [] });
    if (url.includes('/search?')) return ok({ items: /cy%20tube/.test(url) ? [{ id: { videoId: 'ttttttttttt' } }] : [] });
    return ok({ items: [video('ttttttttttt', 'Tube', 'Cy - Topic', 'PT1M')] });
  };
  const { findAll, asked } = finder(answers, [{ src: 'local', id: 'f', title: 'Mine', artist: 'Ada', dur: 1000 }]);
  const placed = [];
  await findAll(songs, { key: 'KEY', place: (song) => placed.push(song), stopped: () => false });
  const last = new Map(placed.map((s) => [s.n, [s.src, s.id, s.tried]]));
  assert.deepEqual(bare([...last]).sort((a, b) => a[0] - b[0]), [[1, ['local', 'f', '']], [2, ['audius', 'au', '']], [3, ['youtube', 'ttttttttttt', '']], [4, ['', '', 'all']]]);
  assert.equal(asked.filter(({ url }) => /googleapis.*search/.test(url)).length, 2);
});

test('songs already looked for are not asked for again, except where a new key opens YouTube', async () => {
  const songs = [{ ...wish(1, 'A', 'Ada'), tried: 'free' }, { ...wish(2, 'B', 'Bo'), tried: 'all' }];
  const { findAll, asked } = finder(() => ok({ items: [], data: [] }));
  await findAll(songs, { key: '', place: () => {}, stopped: () => false });
  assert.equal(asked.length, 0);
  await findAll(songs, { key: 'KEY', place: () => {}, stopped: () => false });
  assert.equal(asked.length, 1);
});

test('when YouTube stops answering, the rest stays unlooked for and the reason is told', async () => {
  for (const [status, reason, words] of [[403, 'quotaExceeded', /tomorrow/], [429, 'RATE_LIMIT_EXCEEDED', /tomorrow/], [400, 'API_KEY_INVALID', /key/], [403, 'accessNotConfigured', /switch(ed)? on/i], [403, 'API_KEY_HTTP_REFERRER_BLOCKED', /restrict/i]]) {
    const placed = [];
    const { findAll } = finder((url) => (url.includes('audius') ? ok({ data: [] }) : no(status, reason)));
    await assert.rejects(findAll([wish(1, 'A', 'Ada')], { key: 'KEY', place: (s) => placed.push(s), stopped: () => false }), words);
    assert.equal(placed.at(-1).tried, 'free');
  }
});

test('one unanswered song does not end the search, but a catalog that is down does', async () => {
  const down = { ok: false, status: 500, json: async () => ({}) };
  const songs = Array.from({ length: 9 }, (_, i) => wish(i, `Song ${'abcdefghi'[i]}`, 'Ada'));
  const placed = [];
  const once = finder((url) => (/song%20c/.test(url) ? down : ok({ data: [] })));
  await once.findAll(songs, { key: '', place: (s) => placed.push(s.n), stopped: () => false });
  assert.deepEqual(bare(placed).sort(), [0, 1, 3, 4, 5, 6, 7, 8]);
  const all = finder(() => down);
  await assert.rejects(all.findAll(songs, { key: '', place: () => {}, stopped: () => false }), /not answering/);
  assert.ok(all.asked.length < 12, String(all.asked.length));
  // Your files and YouTube still work without Audius.
  const rest = finder((url) => (url.includes('audius') ? down : ok({ items: [] })), [{ src: 'local', id: 'f', title: 'Song i', artist: 'Ada', dur: 1000 }]);
  const ends = [];
  await assert.rejects(rest.findAll(songs, { key: 'KEY', place: (s) => ends.push([s.n, s.src, s.tried]), stopped: () => false }), /not answering/);
  assert.deepEqual(bare(ends[0]), [8, 'local', '']);
  assert.equal(ends.filter(([, , tried]) => tried === 'all').length, 8);
});

test('no search is spent on a song the host has settled meanwhile', async () => {
  const settled = new Set();
  const { findAll, asked } = finder((url) => { if (url.includes('audius')) settled.add(2); return ok({ data: [], items: [] }); });
  await findAll([wish(1, 'A', 'Ada'), wish(2, 'B', 'Bo')], { key: 'KEY', place: () => {}, stopped: () => false, settled: (song) => settled.has(song.n) });
  assert.deepEqual(asked.filter(({ url }) => /googleapis/.test(url)).map(({ url }) => new URL(url).searchParams.get('q')), ['ada a']);
});

test('looking stops when it is told to', async () => {
  const { findAll, asked } = finder(() => ok({ data: [] }));
  await findAll(Array.from({ length: 50 }, (_, i) => wish(i, `S${i}`, 'Ada')), { key: 'KEY', place: () => {}, stopped: () => asked.length >= 6 });
  assert.ok(asked.length < 12, String(asked.length));
});

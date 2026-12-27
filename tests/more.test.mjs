// Jamendo, hearthis.at, Wikimedia Commons and SoundCloud. Run with: node --test tests/more.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page, bare, soon } from './page.mjs';

const ID = '350990';
function shop(answers, keys = {}) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(String(url));
    const [, body] = Object.entries(answers).find(([part]) => String(url).includes(part)) ?? [];
    return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body };
  };
  const made = page(['core', 'catalogs', 'more', 'match', 'find'], ['readLink', 'jamendoSearch', 'jamendoAsk', 'hearthisSearch', 'commonsSearch', 'soundcloudSong', 'songBehind', 'streamUrl', 'artUrls'], { fetch, URLSearchParams, setTimeout: soon, lists: { keys: { youtube: '', jamendo: '', ...keys } }, shelf: { tracks: [] } });
  return { ...made, asked };
}

test('links to one song are told apart', () => {
  const { readLink } = shop({});
  assert.deepEqual(bare(readLink('https://www.jamendo.com/track/350990/summer-breeze')), { kind: 'jamendo', id: ID, name: 'summer breeze' });
  assert.deepEqual(bare(readLink('https://hearthis.at/analog-summer/dancing-160k/')), { kind: 'hearthis', id: 'analog-summer/dancing-160k' });
  assert.deepEqual(bare(readLink('https://m.soundcloud.com/forss/flickermood?si=x')), { kind: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' });
  assert.deepEqual(bare(readLink('https://on.soundcloud.com/AbC')), { kind: 'soundcloud', url: 'https://on.soundcloud.com/AbC' });
  assert.equal(readLink('https://soundcloud.com.evil.example/a/b').kind, 'closed');
  assert.equal(readLink('https://hearthis.at/').kind, 'closed');
});

test('Jamendo comes through Openverse until there is a client id', async () => {
  const free = shop({ openverse: { results: [{ title: 'Summer &amp; Sun', creator: 'Ada', duration: 143000, foreign_landing_url: 'https://www.jamendo.com/track/350990', audio_set: { foreign_landing_url: 'https://www.jamendo.com/album/45992/dignity' } }, { title: 'odd' }] } });
  const [song, ...rest] = await free.jamendoSearch('summer');
  assert.deepEqual([song.src, song.id, song.title, song.artist, song.dur, rest.length], ['jamendo', '350990/45992', 'Summer & Sun', 'Ada', 143000, 0]);
  assert.match(await free.streamUrl(song), /trackid=350990&/);
  assert.match((await free.artUrls(song))[0], /id=45992&/);
  const own = shop({ 'api.jamendo.com': { headers: { status: 'success' }, results: [{ id: ID, album_id: '45992', name: 'S', artist_name: 'Ada', duration: 143 }] } }, { jamendo: 'k&y' });
  assert.equal((await own.jamendoSearch('summer'))[0].dur, 143000);
  assert.match(own.asked[0], /client_id=k%26y/);
  await assert.rejects(shop({ 'api.jamendo.com': { headers: { status: 'failed', code: 5 } } }).jamendoAsk('limit=1', 'x'), /Client ID/);
});

test('hearthis.at songs keep only ids that are safe in an address', async () => {
  const track = (permalink, more) => ({ permalink, title: 'Dancing', duration: '224', user: { permalink: 'ada', username: 'Ada' }, ...more });
  const { hearthisSearch, streamUrl } = shop({ hearthis: [track('dancing'), track('a?b'), track('own', { private: '1' })] });
  const songs = await hearthisSearch('x');
  assert.deepEqual(bare(songs.map((s) => [s.id, s.dur])), [['ada/dancing', 224000]]);
  assert.equal(await streamUrl(songs[0]), 'https://hearthis.app/ada/dancing/listen/');
  assert.equal((await shop({ hearthis: { error: 'x' } }).hearthisSearch('x')).length, 0);
});

test('Wikimedia Commons gives whole recordings, without markup in the names', async () => {
  const file = (index, title, duration, mime = 'application/ogg') => ({ index, title, videoinfo: [{ mime, duration, extmetadata: { Artist: { value: '<a href="x">Chopin</a>' } } }] });
  const { commonsSearch } = shop({ wikimedia: { query: { pages: [file(2, 'File:B.ogg', 90), file(1, 'File:A & 1.oga', 60), file(3, 'File:word.ogg', 2), file(4, 'File:big.wav', 200, 'audio/wav')] } } });
  assert.deepEqual(bare((await commonsSearch('x')).map((s) => [s.id, s.title, s.artist])), [['A & 1.oga', 'A & 1', 'Chopin'], ['B.ogg', 'B', 'Chopin']]);
  assert.equal((await shop({ wikimedia: {} }).commonsSearch('x')).length, 0);
  const busy = shop({ wikimedia: { error: { code: 'busy' } } });
  assert.equal((await busy.commonsSearch('x')).length, 0);
  assert.equal(busy.asked.length, 4);
});

test('a SoundCloud link becomes a song, a set does not', async () => {
  const about = (path) => ({ oembed: { title: 'Flickermood by Forss', author_name: 'Forss', html: `<iframe src="https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2F${path}&x">`, thumbnail_url: 'https://i1.sndcdn.com/a.jpg' } });
  for (const path of ['tracks%2F293', 'tracks%2Fsoundcloud%3Atracks%3A293']) {
    const song = await shop(about(path)).songBehind({ kind: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood' });
    assert.deepEqual([song.id, song.title, song.artist], ['293', 'Flickermood', 'Forss']);
  }
  await assert.rejects(shop(about('playlists%2F18')).soundcloudSong('x'), /single song/);
  await assert.rejects(shop({}).soundcloudSong('x'), /no song/);
});

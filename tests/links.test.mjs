// What a pasted or dropped link turns into. Run with: node --test tests/links.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = ['core', 'catalogs', 'more'].map((name) => readFileSync(new URL(`../web/js/${name}.js`, import.meta.url), 'utf8')).join('\n');
const page = (fetch) => vm.runInNewContext(`${code};({ readLink, youtubeSong, duckSearch })`, { URL, AbortSignal, fetch });
const { readLink, duckSearch } = page();
const kindOf = (text) => { const link = readLink(text); return link && { ...link }; };
const ID = 'aqz-KE-bpKQ';
const answer = (status, body) => async () => ({ ok: status < 300, status, json: async () => body });

test('every way to write a video link gives its id', () => {
  for (const link of [
    `https://www.youtube.com/watch?v=${ID}&list=PL123&t=10s`, `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`, `https://youtu.be/${ID}?si=abc`, `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}`, `https://www.youtube-nocookie.com/embed/${ID}`, `duck://player/${ID}`,
    `https://duckduckgo.com/?q=x&ia=videos&iai=${encodeURIComponent(`https://www.youtube.com/watch?v=${ID}`)}`,
  ]) assert.deepEqual(kindOf(link), { kind: 'youtube', id: ID }, link);
});

test('YouTube pages that are not one video have no id', () => {
  for (const link of ['https://www.youtube.com/playlist?list=PL123', 'https://www.youtube.com/@LofiGirl', 'https://www.youtube.com/watch?v=short', 'https://youtu.be/../../../ab']) {
    assert.deepEqual(kindOf(link), { kind: 'youtube', id: '' }, link);
  }
});

test('other links and plain words keep their meaning', () => {
  assert.equal(readLink('big buck bunny'), null);
  assert.equal(readLink('javascript:alert(1)'), null);
  assert.deepEqual(kindOf('https://open.spotify.com/track/1'), { kind: 'closed', name: 'Spotify' });
  assert.deepEqual(kindOf('https://archive.org/details/some-album'), { kind: 'archive', id: 'some-album' });
  assert.equal(kindOf(`https://youtube.com.evil.example/watch?v=${ID}`).kind, 'closed');
  assert.equal(kindOf('https://duckduckgo.com/?q=x&iai=javascript:alert(1)'), null);
});

test('a link to a Spotify playlist is told apart from the rest of Spotify', () => {
  const id = '37i9dQZF1DXcBWIGoYBM5M';
  for (const link of [`https://open.spotify.com/playlist/${id}?si=abc`, `https://open.spotify.com/intl-de/playlist/${id}`, `spotify:playlist:${id}`]) {
    assert.deepEqual(kindOf(link), { kind: 'spotify', id }, link);
  }
  assert.equal(kindOf(`https://spotify.com.evil.example/playlist/${id}`).kind, 'closed');
  assert.equal(kindOf('https://open.spotify.com/playlist/a%22b').kind, 'closed');
});

test('words are escaped in the DuckDuckGo search', () => {
  assert.equal(new URL(duckSearch('a & b #1')).searchParams.get('q'), 'site:youtube.com a & b #1');
});

test('a video becomes a song, and YouTube refusing it is told plainly', async () => {
  const song = await page(answer(200, { title: 'Song', author_name: 'Band - Topic' })).youtubeSong(ID);
  assert.deepEqual([song.src, song.id, song.title, song.artist], ['youtube', ID, 'Song', 'Band']);
  await assert.rejects(page(answer(401)).youtubeSong(ID), /outside YouTube/);
  await assert.rejects(page(answer(404)).youtubeSong(ID), /no video/);
});

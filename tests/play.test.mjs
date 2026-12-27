// The queue and the player, with a pretend page around them. Run with: node --test tests/play.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bare, page, Part, settle, soon, Sound } from './page.mjs';

const STATION = 'https://sound.example/live';
const file = (uid, title = `song ${uid}`) => ({ uid, src: 'local', id: `f${uid}`, title, artist: 'Ada', dur: 60000 });
const radio = (uid) => ({ uid, src: 'radio', id: `r${uid}`, title: 'Station', artist: '', dur: 0 });

/** A page with the player in it. `answers` turns an address into what it says; nothing means no answer. */
function player(answers = () => undefined, stored = {}) {
  const parts = new Map([['audio', new Sound()]]);
  const asked = [];
  const store = new Map(Object.entries(stored));
  const document = { body: new Part(), hidden: false, getElementById: (id) => { if (!parts.has(id)) parts.set(id, new Part()); return parts.get(id); }, createElement: () => new Part(), createElementNS: () => new Part(), addEventListener() {} };
  const fetch = async (url, options) => {
    asked.push({ url: String(url), body: options?.body && JSON.parse(options.body) });
    const body = answers(String(url));
    return { ok: body !== undefined, status: body === undefined ? 500 : 200, json: async () => body };
  };
  const made = page(['core', 'catalogs', 'more', 'room', 'rim', 'tube', 'cloud', 'deck'],
    ['room', 'deck', 'act', 'takeJam', 'soloOps', 'storedQueue', 'follow', 'keepTime', 'skipSong', 'goBack', 'wireSound', 'showSong'], {
      document, fetch, setTimeout: soon, setInterval: () => 1, clearInterval() {}, navigator: {}, window: new EventTarget(), location: { origin: 'http://localhost', href: 'http://localhost/', hash: '' },
      matchMedia: () => ({ matches: true }), localStorage: { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) },
      lists: { keys: {} }, readable: String, mayDrive: () => true, changed: () => { made.follow(); made.keepTime(); },
    });
  made.wireSound();
  return { ...made, asked, audio: parts.get('audio'), part: (id) => document.getElementById(id), start: (items, playing) => { made.room.solo = { items, cur: items[0].uid, playing, next: 99 }; made.follow(); } };
}

test('taking out the current song keeps a paused queue paused', () => {
  const { soloOps } = player();
  const q = { items: [file(1), file(2)], cur: 1, playing: false, next: 3 };
  assert.deepEqual(bare(soloOps.remove(q, { uid: 1 })), { items: [file(2)], cur: 2, playing: false, next: 3 });
  assert.equal(soloOps.remove({ ...q, playing: true }, { uid: 1 }).playing, true);
  assert.equal(soloOps.next(q).playing, true);
});

test('a jam\'s queue is kept when an answer leaves it out, and older answers undo nothing', () => {
  const { room, takeJam } = player();
  const view = { code: 'ABC', v: 5, q: 2, items: [file(1)], cur: 1, playing: false, pos: 0, at: 0, open: true, members: [] };
  takeJam(view);
  takeJam({ ...view, v: 6, items: null, pos: 9 });
  assert.equal(room.jam.pos, 9);
  assert.equal(room.jam.items.length, 1);
  takeJam({ ...view, v: 7, q: 3, items: null });
  assert.equal(room.jam.v, 6, 'a queue this page never had is asked for again');
  takeJam({ ...view, v: 4, items: [] });
  assert.equal(room.jam.items.length, 1);
});

test('a jam is told which song is skipped and which queue is here already', async () => {
  const { asked, room, skipSong } = player();
  room.jam = { code: 'ABC', v: 5, q: 2, items: [file(7)], cur: 7, playing: false, pos: 0, at: 0, members: [] };
  await skipSong().catch(() => {});
  assert.deepEqual(asked.find(({ url }) => url === '/api/jam/do').body, { op: 'next', uid: 7, q: 2 });
});

test('a damaged queue from the last visit is left behind', () => {
  assert.equal(player(undefined, { 'sanguine.queue': '{"items":{"0":1},"cur":4,"next":5}' }).storedQueue().items.length, 0);
  assert.equal(player(undefined, { 'sanguine.queue': '{"items":[{"title":"x"}],"cur":4,"next":5}' }).storedQueue().items.length, 0);
  assert.equal(player(undefined, { 'sanguine.queue': JSON.stringify({ items: [file(1)], cur: 1, next: 5 }) }).storedQueue().cur, 1);
});

test('nothing is downloaded before play is pressed', async () => {
  const { act, audio, start } = player();
  start([file(1)], false);
  await settle();
  assert.equal(audio.src, '');
  act('play');
  await settle();
  assert.equal(audio.src, '/api/audio/f1');
  assert.equal(audio.paused, false);
});

test('paused radio stops loading, and comes back live', async () => {
  const { act, audio, start } = player(() => [{ url_resolved: STATION }]);
  start([radio(1)], true);
  await settle();
  audio.arrives();
  assert.equal(audio.src, STATION);
  act('pause');
  assert.equal(audio.src, '');
  act('play');
  await settle();
  assert.equal(audio.src, STATION);
  assert.equal(audio.paused, false);
});

test('a song that could not be looked up is tried again when play is pressed', async () => {
  let up = false;
  const { act, audio, deck, start } = player(() => (up ? [{ url_resolved: STATION }] : undefined));
  start([radio(1)], true);
  await new Promise((done) => { setTimeout(done, 150); });
  assert.equal(deck.ready, false);
  act('pause');
  up = true;
  act('play');
  await settle();
  assert.equal(audio.src, STATION);
});

test('a lost connection goes back in at the same place', async () => {
  const { audio, start, room } = player();
  start([file(1), file(2)], true);
  await settle();
  audio.arrives();
  audio.currentTime = 42;
  audio.error = { code: 2 };
  audio.dispatchEvent(new Event('error'));
  await settle();
  assert.equal(room.solo.cur, 1);
  assert.equal(audio.src, '/api/audio/f1');
  assert.equal(audio.currentTime, 42);
  assert.equal(audio.paused, false);
});

test('a picture that comes late does not land on the next song', async () => {
  const { part, start } = player();
  start([file(1)], false);
  await settle();
  const late = part('art').onload;
  assert.ok(late);
  start([{ ...radio(2), id: 'x' }], false);
  assert.equal(part('art').onload, null);
  assert.equal(part('art').hidden, true);
});

test('going back leaves a station, which has no beginning', async () => {
  const { act, audio, goBack, room, start } = player(() => [{ url_resolved: STATION }]);
  start([file(1), radio(2)], true);
  await settle();
  act('next');
  await settle();
  audio.arrives();
  audio.currentTime = 30;
  goBack();
  assert.equal(room.solo.cur, 1);
});

// Finding things in the lists. Run with: node --test tests/shelf.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page, Part } from './page.mjs';

const { fold, keep, matching, pickSong, recall, room, shelf } = page(['core', 'catalogs', 'more', 'room', 'shelf'], ['fold', 'keep', 'matching', 'pickSong', 'recall', 'room', 'shelf'], {
  document: { getElementById: () => new Part() }, IntersectionObserver: class {}, localStorage: { setItem() {} }, changed() {}, lists: { keys: {} },
});
const song = (title, artist, albumName = '') => ({ src: 'local', id: title, title, artist, albumName });

test('accents and capitals do not matter, whoever types them', () => {
  const songs = [song('Jóga', 'Björk', 'Homogenic'), song('Lille søster', 'Bo'), song('Low', 'Ada')];
  const titles = (words) => Array.from(matching(songs, words), (x) => x.title);
  assert.deepEqual(titles('bjork joga'), ['Jóga']);
  assert.deepEqual(titles('BJÖRK'), ['Jóga']);
  assert.deepEqual(titles('soster'), ['Lille søster']);
  assert.deepEqual(titles('søster'), ['Lille søster']);
  assert.deepEqual(titles('homogenic'), ['Jóga']);
  assert.equal(titles('').length, 3);
  assert.equal(fold('Straße'), 'strasse');
});

test('playing a list leaves out stations, which would never end', () => {
  shelf.shown = [song('One', 'Ada'), { src: 'radio', id: 'r', title: 'Station' }, song('Two', 'Ada')];
  pickSong(shelf.shown[2], 2);
  assert.deepEqual(Array.from(room.solo.items, (x) => x.title), ['One', 'Two']);
  assert.equal(room.solo.items.find((x) => x.uid === room.solo.cur).title, 'Two');
  pickSong(shelf.shown[1], 1);
  assert.equal(room.solo.items.length, 1);
});

test('the last few searches are remembered', () => {
  for (let i = 0; i < 8; i++) keep('search', `words ${i}`, [i]);
  assert.equal(recall('search', 'words 0'), null);
  assert.deepEqual(Array.from(recall('search', 'words 7')), [7]);
  assert.equal(recall('radio', 'words 7'), null);
});

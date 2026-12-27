// Is what was found the song that was asked for? Run with: node --test tests/match.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page } from './page.mjs';

const { judge, bestOf, plainTitle } = page(['match'], ['judge', 'bestOf', 'plainTitle']);
const song = (title, artist, want = 0) => ({ title, artist, want });
const found = (title, artist, dur = 0) => ({ title, artist, dur });

test('small differences in a title do not matter', () => {
  for (const [a, b] of [
    ['Heroes - 2017 Remaster', 'Heroes'], ['Señorita', 'Senorita'], ["Don't Stop Me Now - Remastered 2011", 'Dont Stop Me Now'],
    ['Stay (feat. Justin Bieber)', 'Stay'], ['Let It Go - From "Frozen"', 'Let It Go'], ['Song 2 (Official Video)', 'Song 2'], ['Rock & Roll', 'Rock and Roll'],
  ]) assert.equal(plainTitle(a), plainTitle(b), a);
});

test('a title is not emptied or cut by words that look like additions', () => {
  assert.equal(plainTitle('Video Killed The Radio Star'), 'video killed the radio star');
  assert.equal(plainTitle('The Buggles - Video Killed The Radio Star'), 'the buggles video killed the radio star');
  assert.equal(plainTitle('(Explicit)'), 'explicit');
  assert.notEqual(plainTitle('Love Story (Taylor’s Version)'), plainTitle('Love Story'));
});

test('the right song is taken from wherever it is', () => {
  assert.ok(judge(song('BbY WOW', 'KAROL G, Judeline', 225834), found('KAROL G, Judeline - BbY WOW (Official Video)', 'KarolGVEVO', 229000)).own);
  assert.ok(judge(song('Housewife', 'Tate McRae', 208810), found('Housewife', 'Tate McRae - Topic', 209000)).exact);
  assert.ok(judge(song('Lightning Crashes', 'Live'), found('Live - Lightning Crashes', 'LiveVEVO')));
  assert.ok(judge(song('Live and Let Die', 'Wings'), found('Live and Let Die', 'Wings')));
});

test('another version, another artist or another length is not the song', () => {
  const wanted = song('Creep', 'Radiohead', 238000);
  for (const other of [
    found('Radiohead - Creep (Live at Glastonbury)', 'Radiohead', 240000), found('Creep (Radiohead cover)', 'Somebody', 238000),
    found('Radiohead - Creep (Karaoke Version)', 'Sing King', 238000), found('Creep - Radiohead (sped up)', 'x', 238000),
    found('Radiohead - Creep (Someone Flip)', 'Someone', 238000), found('Radiohead - Creep [Bootleg]', 'x', 238000), found('Radiohead - Creep (X Club Mix)', 'x', 238000),
    found('Creep', 'TLC', 238000), found('Radiohead - Creep 1 hour', 'x', 3600000), found('Radiohead - Creeper', 'Radiohead', 238000),
  ]) assert.equal(judge(wanted, other), null, other.title);
  assert.equal(judge(song('Hurt - Acoustic', 'Ada'), found('Hurt', 'Ada')), null);
});

test('part of a band\'s name on a channel does not make it the band\'s own', () => {
  assert.equal(judge(song('Thunderstruck', 'AC/DC'), found('AC/DC Thunderstruck', 'Acoustic Corner')).own, false);
  assert.equal(judge(song('September', 'Earth, Wind & Fire'), found('Earth, Wind & Fire - September', 'Firehouse')).own, false);
  for (const [artist, channel] of [['AC/DC', 'acdcVEVO'], ['Earth, Wind & Fire', 'EarthWindandFireVEVO'], ['The Beatles', 'Beatles - Topic'], ['SZA, Doja Cat', 'SZA'], ['Queen', 'Queen Official'], ['U2', 'U2'], ['Simon & Garfunkel', 'Simon & Garfunkel - Topic']]) {
    assert.ok(judge(song('A Song', artist), found(`${artist} - A Song`, channel)).own, channel);
  }
});

test('a film or a year after the title does not hide the song', () => {
  assert.ok(judge(song('Sunflower - Spider-Man: Into the Spider-Verse', 'Post Malone', 158000), found('Sunflower', 'Post Malone', 158500)));
  assert.equal(judge(song('Sunflower - Spider-Man: Into the Spider-Verse', 'Post Malone'), found('Sunflower', 'Post Malone', 158500)), null);
  assert.equal(judge(song('Hurt - Acoustic', 'Ada', 200000), found('Hurt', 'Ada', 200000)), null);
  for (const title of ['Strobe - Original Mix', 'Help! - 2015 Mix', 'Shallow - Music From The Motion Picture']) assert.ok(judge(song(title, 'Ada'), found(title.split(' - ')[0], 'Ada')), title);
});

test('the closest one wins', () => {
  const wanted = song('Creep', 'Radiohead', 238000);
  const list = [found('Radiohead - Creep (Lyrics)', 'Lyric Channel', 250000), found('Creep', 'Radiohead - Topic', 239000), found('Radiohead - Creep', 'Radiohead', 262000)];
  assert.equal(bestOf(wanted, list, () => true).artist, 'Radiohead - Topic');
  assert.equal(bestOf(wanted, [found('Other', 'Radiohead')], () => true), null);
});

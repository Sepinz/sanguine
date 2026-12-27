// What a dropped playlist file turns into. Run with: node --test tests/files.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { bare, page } from './page.mjs';

const { listsIn, readListFile } = page(['match', 'files'], ['listsIn', 'readListFile']);
const read = (name, text) => bare(listsIn(name, text));

test('the playlists in Spotify\'s own export are read', () => {
  const text = JSON.stringify({ playlists: [
    { name: 'Road', items: [{ track: { trackName: 'A', artistName: 'Ada', albumName: 'x' }, episode: null, localTrack: null }, { track: null, episode: { episodeName: 'Talk' } },
      { track: null, localTrack: { uri: 'spotify:local:Bo+Vale:Alb:My+Song%21:184' } }] },
    { name: 'Empty', items: [] }] });
  assert.deepEqual(read('Playlist1.json', text), [{ name: 'Road', songs: [{ title: 'A', artist: 'Ada', want: 0 }, { title: 'My Song!', artist: 'Bo Vale', want: 184000 }] }]);
  const liked = JSON.stringify({ tracks: [{ artist: 'Ada', album: 'x', track: 'B', uri: 'spotify:track:1' }] });
  assert.deepEqual(read('YourLibrary.json', liked)[0].songs, [{ title: 'B', artist: 'Ada', want: 0 }]);
});

test('other tools\' JSON with artists as a list is read too', () => {
  const text = JSON.stringify([{ name: 'P', tracks: [{ track: { name: 'A', artists: [{ name: 'Ada' }, { name: 'Bo' }], duration_ms: 1000 } }] }]);
  assert.deepEqual(read('x.json', text), [{ name: 'P', songs: [{ title: 'A', artist: 'Ada, Bo', want: 1000 }] }]);
});

test('tables are read by their column names, with commas, quotes and line breaks inside', () => {
  const text = '\ufeff"Track URI","Track Name","Album Name","Artist Name(s)","Duration (ms)"\r\n"spotify:track:1","Hello, ""you""\nthere","X","Ada;Bo","200000"\r\n"","","","",""\r\n';
  assert.deepEqual(read('road_trip.csv', text), [{ name: 'road trip', songs: [{ title: 'Hello, "you"\nthere', artist: 'Ada, Bo', want: 200000 }] }]);
  const many = 'Track name;Artist name;Playlist name;Duration\nA;Ada;One;3:20\nB;Bo;Two;\n';
  assert.deepEqual(read('all.csv', many), [{ name: 'One', songs: [{ title: 'A', artist: 'Ada', want: 200000 }] }, { name: 'Two', songs: [{ title: 'B', artist: 'Bo', want: 0 }] }]);
});

test('plain lines and M3U lists are read', () => {
  assert.deepEqual(read('mix.m3u8', '#EXTM3U\n#EXTINF:210,Ada - A - Live\nC:\\Music\\a - b.mp3\n'), [{ name: 'mix', songs: [{ title: 'A - Live', artist: 'Ada', want: 210000 }] }]);
  assert.deepEqual(read('mix.txt', 'Ada - A\n\nBo – B\n'), [{ name: 'mix', songs: [{ title: 'A', artist: 'Ada', want: 0 }, { title: 'B', artist: 'Bo', want: 0 }] }]);
});

test('lists of music files give the names in the files, and remarks are skipped', () => {
  const songs = read('old.m3u', '# made by - something\nC:\\Music\\Ada - Song.mp3\n../x/01 - Bo Vale - Low.flac\n03 Cy - High.m4a\n50 Cent - In Da Club.mp3\n311 - Down.mp3\nAC/DC - Thunderstruck\nnothing.mp3\n')[0].songs;
  assert.deepEqual(songs.map((s) => [s.artist, s.title]), [['Ada', 'Song'], ['Bo Vale', 'Low'], ['Cy', 'High'], ['50 Cent', 'In Da Club'], ['311', 'Down'], ['AC/DC', 'Thunderstruck']]);
});

test('lengths in a table may be in seconds', () => {
  const wants = (head, value) => read('a.csv', `Title,Artist,${head}\nA,Ada,${value}\n`)[0].songs[0].want;
  assert.deepEqual([wants('Duration', '215'), wants('Duration', '215000'), wants('Duration (ms)', '21500'), wants('Duration', '3:35'), wants('Duration', '')], [215000, 215000, 21500, 215000, 0]);
});

test('files without songs are refused in words that help', () => {
  for (const [name, text] of [['a.json', '{"x":1}'], ['a.json', '{broken'], ['a.csv', 'a,b\n1,2'], ['a.txt', 'hello'], ['a.json', 'null'], ['a.json', '{"playlists":[null,{"items":[null,5]}]}']]) {
    assert.throws(() => listsIn(name, text), /no songs|cannot be read/i, text);
  }
});

function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text, packed] of files) {
    const data = packed ? deflateRawSync(Buffer.from(text)) : Buffer.from(text);
    const label = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(packed ? 8 : 0, 8); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(Buffer.byteLength(text), 22); head.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(packed ? 8 : 0, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(Buffer.byteLength(text), 24); entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, label, data);
    list.push(entry, label);
    at += 30 + label.length + data.length;
  }
  const size = list.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

test('Spotify\'s ZIP is read as it is, and nothing else in it is looked at', async () => {
  const lists = JSON.stringify({ playlists: [{ name: 'Road', items: [{ track: { trackName: 'Ä', artistName: 'Ada' } }] }] });
  const more = JSON.stringify({ playlists: [{ name: 'Two', items: [{ track: { trackName: 'B', artistName: 'Bo' } }] }] });
  const file = Object.assign(new Blob([zip([['Spotify Account Data/Userdata.json', '{"email":"x"', false], ['Spotify Account Data/Playlist1.json', lists, true], ['Spotify Account Data/Playlist2.json', more, false]])]), { name: 'my_spotify_data.zip' });
  assert.deepEqual(bare(await readListFile(file)).map((l) => [l.name, l.songs[0].title]), [['Road', 'Ä'], ['Two', 'B']]);
  await assert.rejects(readListFile(Object.assign(new Blob([zip([['Userdata.json', '{}', true]])]), { name: 'x.zip' })), /no playlists/i);
  await assert.rejects(readListFile(Object.assign(new Blob(['PK\x03\x04 cut off']), { name: 'x.zip' })), /damaged/i);
});

test('files made to hang or fill the page are dealt with quickly', { timeout: 20000 }, async () => {
  const quick = (run) => { const from = performance.now(); try { run(); } catch { /* refusing is fine */ } return performance.now() - from; };
  assert.ok(quick(() => listsIn('a.m3u', ' '.repeat(3000))) < 200, 'spaces');
  assert.ok(quick(() => listsIn('a.m3u', `#EXTINF:${'1'.repeat(60000)}`)) < 200, 'digits');
  assert.ok(quick(() => listsIn('a.csv', `Title,Artist\n${'Song,Ada\n'.repeat(20000)}`)) < 400, 'many rows');
  assert.ok(quick(() => listsIn('a.csv', `Title,Artist\nSong,a${' '.repeat(60000)}b\n`)) < 200, 'wide cell');
  const [{ songs }] = read('a.json', JSON.stringify([{ name: 'P', items: [{ name: '\u{1F3B5}'.repeat(5000), artist: 'x'.repeat(5000) }] }]));
  assert.ok(songs[0].title.length <= 200 && songs[0].title.isWellFormed() && songs[0].artist.length <= 200);
});

test('a ZIP that unpacks to far more than it says is refused', async () => {
  const bomb = zip([['Playlist1.json', ' '.repeat(90e6), true]]);
  bomb.writeUInt32LE(100, bomb.length - 22 - 46 - 'Playlist1.json'.length + 24);
  await assert.rejects(readListFile(Object.assign(new Blob([bomb]), { name: 'x.zip' })), /too much/);
});

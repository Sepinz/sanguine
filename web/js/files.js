/* Reads playlists out of files: Spotify's own export, as the ZIP it comes in or a file from it, and
   the tables and lists other tools write. All of it happens in this page; no file is sent anywhere. */

const FILE_LIMIT = 80e6;
const FILES_IN_ZIP = 100;
const WORDS_LIMIT = 200;
const LINE_LIMIT = 1000;
const EXPORT_FILES = /(?:^|\/)(?:Playlist\d*|YourLibrary)\.json$/i;
const TITLE_KEYS = ['trackName', 'track', 'name', 'title', 'song'];
const ARTIST_KEYS = ['artistName', 'artist', 'artists', 'creator'];
const TITLE_COLUMNS = ['track name', 'song name', 'title', 'track', 'song', 'name'];
const ARTIST_COLUMNS = ['artist name s', 'artist names', 'artist name', 'artists', 'artist'];

const NO_SONGS = 'There are no songs in that file. Use Spotify\'s export, a CSV table, or lines like “Artist - Title”.';
const MUSIC_FILE = /^(?:.*[\\/])?([^\\/]+)\.(?:mp3|flac|m4a|aac|ogg|oga|opus|wav|wma)$/i;
const isThing = (value) => value !== null && typeof value === 'object';
const firstText = (thing, keys) => keys.map((key) => thing[key]).find((value) => typeof value === 'string' && value.trim());
const nameFrom = (file) => file.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '').replace(/_+/g, ' ').trim() || 'Playlist';

/* Names no longer than Sanguine keeps, whatever a file holds. */
/* A sign made of two halves may lose one at the cut. */
const cutText = (text) => text.slice(0, WORDS_LIMIT).replace(/\p{Surrogate}/gu, '\uFFFD');
const trimSong = ({ title, artist, want }) => ({ title: cutText(title), artist: cutText(artist), want });

/* A file Spotify only knew from this computer is written as spotify:local:Artist:Album:Title:Seconds. */
function localSong(uri) {
  const [artist, , title, seconds] = uri.split(':').slice(2).map((part) => {
    try { return decodeURIComponent(part.replaceAll('+', ' ')); } catch { return part; }
  });
  return title ? { title, artist: artist ?? '', want: (Number(seconds) || 0) * 1000 } : null;
}

function songFrom(entry) {
  if (!isThing(entry)) return null;
  const thing = [entry.track, entry.localTrack, entry.item].find(isThing) ?? entry;
  if (typeof thing.uri === 'string' && thing.uri.startsWith('spotify:local:')) return localSong(thing.uri);
  const title = firstText(thing, TITLE_KEYS);
  const listed = Array.isArray(thing.artists) ? thing.artists.map((a) => a?.name ?? a).filter((a) => typeof a === 'string').join(', ') : '';
  return title ? { title, artist: listed || (firstText(thing, ARTIST_KEYS) ?? ''), want: Number(thing.duration_ms) || 0 } : null;
}

function listsInJson(name, text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file cannot be read. It may be cut off.'); }
  if (!isThing(data)) return [];
  const lists = Array.isArray(data) ? data : data.playlists ?? [{ name: Array.isArray(data.tracks) && /library/i.test(name) ? 'Liked on Spotify' : data.name, items: data.items ?? data.tracks }];
  return [lists].flat().filter(isThing).map((list) => {
    const entries = list.items ?? list.tracks;
    return { name: firstText(list, ['name']) ?? nameFrom(name), songs: (Array.isArray(entries) ? entries : []).map(songFrom).filter(Boolean) };
  });
}

/* The cells of a table. Quoted ones may hold separators, line breaks and doubled quotes. */
function tableRows(text) {
  const first = text.slice(0, text.search(/[\r\n]|$/));
  const mark = first.split(';').length > first.split(',').length ? ';' : first.includes('\t') ? '\t' : ',';
  const cell = new RegExp(`(?:"([^"]*(?:""[^"]*)*)"|([^"${mark}\\r\\n][^${mark}\\r\\n]*)?)(${mark}|\\r?\\n|$)`, 'y');
  const rows = [[]];
  while (cell.lastIndex < text.length) {
    const found = cell.exec(text);
    if (!found) throw new Error('That table cannot be read. Its quotes do not match up.');
    rows.at(-1).push(found[1]?.replaceAll('""', '"') ?? found[2] ?? '');
    if (found[3] !== mark) rows.push([]);
  }
  return rows.filter((row) => row.some(Boolean));
}

/* No song is half a minute of milliseconds, so a small number without a unit means seconds. */
function lengthIn(text, unit) {
  if (/^\d+(?::\d+)+$/.test(text)) return text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000;
  const number = Number(text) || 0;
  return number < 30000 && !/\bms\b/.test(unit) ? number * 1000 : number;
}

function listsInTable(name, text) {
  const [head = [], ...rows] = tableRows(text);
  const names = head.map(plainText);
  const column = (wanted) => names.indexOf(wanted.find((w) => names.includes(w)));
  const [title, artist, list] = [column(TITLE_COLUMNS), column(ARTIST_COLUMNS), column(['playlist name', 'playlist'])];
  const length = names.findIndex((n) => /duration/.test(n));
  if (title < 0 || artist < 0) return [];
  const lists = new Map();
  for (const row of rows) {
    if (!row[title]?.trim()) continue;
    const into = row[list]?.trim() || nameFrom(name);
    if (!lists.has(into)) lists.set(into, []);
    lists.get(into).push({ title: row[title], artist: (row[artist] ?? '').split(';').map((name) => name.trim()).join(', '), want: lengthIn(row[length] ?? '', names[length] ?? '') });
  }
  return [...lists].map(([into, songs]) => ({ name: into, songs }));
}

/* "Artist - Title", or the same as the name of a music file, which may start with its number. */
function songInLine(line) {
  const [, seconds, words] = line.match(/^#EXTINF:(-?\d{1,9})[^,]*,(.*)$/) ?? [null, 0, line.startsWith('#') ? '' : line];
  const file = words.match(MUSIC_FILE)?.[1];
  const bare = file?.replace(/^(?:\d{1,3} ?[.-] ?|0\d )/, '');
  const [, artist, title] = (/ [-–—] /.test(bare ?? '') ? bare : file ?? words).trim().match(/^(.+?)\s+[-–—]\s+(.+)$/) ?? [];
  return title ? { title, artist, want: Math.max(0, Number(seconds)) * 1000 } : null;
}

function listsInLines(name, text) {
  const lines = text.split(/\r?\n/).map((line) => line.slice(0, LINE_LIMIT).trim());
  const marked = lines.some((line) => line.startsWith('#EXTINF:'));
  const songs = lines.filter((line) => !marked || line.startsWith('#EXTINF:')).map(songInLine);
  return [{ name: nameFrom(name), songs: songs.filter(Boolean) }];
}

/* The playlists in a file's text, each with a name and songs. */
function listsIn(name, raw) {
  const text = raw.replace(/^\ufeff/, '');
  const read = /^\s*[[{]/.test(text) || /\.json$/i.test(name) ? listsInJson : /\.(?:csv|tsv)$/i.test(name) ? listsInTable : listsInLines;
  const lists = read(name, text).filter((list) => list.songs.length);
  if (!lists.length) throw new Error(NO_SONGS);
  return lists.map((list) => ({ name: cutText(list.name), songs: list.songs.map(trimSong) }));
}

/* Ends a stream that brings more than `limit` allows, because a ZIP can say anything about its sizes. */
function noMoreThan(limit) {
  return new TransformStream({
    transform(part, out) {
      limit.left -= part.byteLength;
      if (limit.left < 0) out.error(new Error('There is too much in that ZIP for it to be playlists.'));
      else out.enqueue(part);
    },
  });
}

/* The text of the files in a ZIP that `wanted` names. Only those are unpacked. */
async function unzip(blob, wanted) {
  const view = async (from, to) => new DataView(await blob.slice(from, to).arrayBuffer());
  const tail = await view(Math.max(0, blob.size - 65557), blob.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('That ZIP file is damaged. Download it again.');
  const from = tail.getUint32(end + 16, true);
  const list = await view(from, from + tail.getUint32(end + 12, true));
  const files = [];
  const limit = { left: FILE_LIMIT };
  for (let at = 0; at + 46 <= list.byteLength && files.length < FILES_IN_ZIP;) {
    const [packing, packed, start] = [list.getUint16(at + 10, true), list.getUint32(at + 20, true), list.getUint32(at + 42, true)];
    const label = list.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, label));
    at += 46 + label + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
    if (!wanted.test(name)) continue;
    const head = await view(start, start + 30);
    const body = start + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const data = blob.slice(body, body + packed).stream();
    files.push({ name, text: await new Response((packing === 8 ? data.pipeThrough(new DecompressionStream('deflate-raw')) : data).pipeThrough(noMoreThan(limit))).text() });
  }
  return files;
}

/* All playlists in one dropped or chosen file. */
async function readListFile(file) {
  if (file.size > FILE_LIMIT && !/\.zip$/i.test(file.name)) throw new Error('That file is too large to be a playlist.');
  if (!/\.zip$/i.test(file.name)) return listsIn(file.name, await file.text());
  const inside = await unzip(file, EXPORT_FILES);
  const lists = inside.flatMap(({ name, text }) => { try { return listsIn(name, text); } catch { return []; } });
  if (!lists.length) throw new Error('There are no playlists in that ZIP. In Spotify, ask for your “Account data”.');
  return lists;
}

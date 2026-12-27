/* The free catalogs. A queued song is only a source and an id; this file turns that into sound and
   pictures, always at the catalog's own address. */

const AUDIUS = 'https://api.audius.co/v1';
const APP = 'app_name=music-player';
const ARCHIVE = 'https://archive.org';
const RADIO = 'https://de1.api.radio-browser.info/json';
const ART_KEEP = 300;
const YOUTUBE = 'https://www.youtube.com';
const PICTURES = 'https://i.ytimg.com/vi';

const songKey = (item) => `${item.src}:${item.id}`;
const isLive = (item) => item?.src === 'radio';
const plain = ({ src, id, title, artist, dur }) => ({ src, id, title, artist: artist ?? '', dur: Math.round(dur) || 0 });

const artKnown = new Map();
function rememberArt(key, urls) {
  if (artKnown.size >= ART_KEEP) artKnown.delete(artKnown.keys().next().value);
  artKnown.set(key, urls);
}

async function catalog(url) {
  try {
    const answer = await fetch(url, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' });
    if (answer.ok) return await answer.json();
  } catch { /* told below, in words that help */ }
  throw new Error('That catalog is not answering. Try again in a moment.');
}

/* Audius keeps each picture on several volunteers' servers, and any of them may be down. */
function audiusArt(t, size) {
  const first = secureUrl(t.artwork?.[size]);
  if (!first) return [];
  const { pathname } = new URL(first);
  const mirrors = (t.artwork.mirrors ?? []).filter((m) => secureUrl(m) && URL.canParse(m));
  return [first, ...mirrors.map((m) => new URL(pathname, m).href)].slice(0, 4);
}

/* Tries the addresses of a picture in turn. */
function showPicture(image, urls, failed) {
  const left = [...urls];
  image.onerror = () => {
    const url = left.shift();
    if (url) image.src = url;
    else failed();
  };
  image.onerror();
}

function fromAudius(t) {
  const item = { src: 'audius', id: t.id, title: t.title, artist: t.user?.name ?? '', dur: (t.duration ?? 0) * 1000, art: audiusArt(t, '150x150') };
  rememberArt(songKey(item), audiusArt(t, '480x480'));
  return item;
}
const audiusList = (answer) => (answer.data ?? [])
  .filter((t) => t.id && t.title && t.is_streamable !== false && t.access?.stream !== false).map(fromAudius);

const audiusSearch = async (q) => audiusList(await catalog(`${AUDIUS}/tracks/search?query=${encodeURIComponent(q)}&limit=30&${APP}`));
const audiusTrending = async () => audiusList(await catalog(`${AUDIUS}/tracks/trending?limit=40&${APP}`));

async function audiusLink(url) {
  const { data } = await catalog(`${AUDIUS}/resolve?url=${encodeURIComponent(url)}&${APP}`);
  const found = Array.isArray(data) ? data[0] : data;
  if (found?.playlist_name) return audiusList(await catalog(`${AUDIUS}/playlists/${encodeURIComponent(found.id)}/tracks?${APP}`));
  if (found?.title) return audiusList({ data: [found] });
  if (found?.handle) return audiusList(await catalog(`${AUDIUS}/users/${encodeURIComponent(found.id)}/tracks?limit=50&${APP}`));
  return [];
}

/* Only the archive's collections that artists put there to be shared. */
async function archiveSearch(q) {
  const words = q.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim();
  if (!words) return [];
  const query = `(title:(${words}) OR creator:(${words})) AND collection:(netlabels OR etree) AND format:("VBR MP3" OR "MP3")`;
  const wanted = ['identifier', 'title', 'creator'].map((f) => `&fl[]=${f}`).join('');
  const { response } = await catalog(`${ARCHIVE}/advancedsearch.php?q=${encodeURIComponent(query)}${wanted}&sort[]=${encodeURIComponent('downloads desc')}&rows=20&output=json`);
  return (response?.docs ?? []).map((d) => ({
    album: true, id: d.identifier, title: [d.title].flat()[0] ?? d.identifier, artist: [d.creator].flat()[0] ?? '',
    art: [`${ARCHIVE}/services/img/${encodeURIComponent(d.identifier)}`],
  }));
}

const secondsIn = (text) => String(text ?? '').split(':').reduce((sum, part) => sum * 60 + (parseFloat(part) || 0), 0);

async function archiveAlbum(id) {
  const { metadata, files } = await catalog(`${ARCHIVE}/metadata/${encodeURIComponent(id)}`);
  if (!files) throw new Error('The Internet Archive has nothing at that address.');
  const kind = files.some((f) => /\.mp3$/i.test(f.name)) ? /\.mp3$/i : /\.og[ga]$/i;
  const best = new Map();
  for (const f of files.filter((x) => kind.test(x.name) && x.name.length + id.length < 280)) {
    const base = f.name.replace(kind, '').replace(/_(vbr|64kb|128kb)$/i, '');
    if (!best.has(base) || /_64kb\./i.test(best.get(base).name)) best.set(base, f);
  }
  const artist = [metadata?.creator].flat()[0] ?? '';
  return [...best].sort(([a, x], [b, y]) => (parseInt(x.track, 10) || 0) - (parseInt(y.track, 10) || 0) || a.localeCompare(b, undefined, { numeric: true }))
    .map(([base, f]) => ({ src: 'archive', id: `${id}/${f.name}`, title: f.title || base.split('/').pop(), artist: f.artist || f.creator || artist, dur: secondsIn(f.length) * 1000 }));
}

async function radioSearch(q) {
  const by = q ? `&name=${encodeURIComponent(q)}` : '';
  const found = await catalog(`${RADIO}/stations/search?limit=60&hidebroken=true&is_https=true&order=clickcount&reverse=true${by}`);
  return found.filter((s) => !s.hls && s.url_resolved?.startsWith('https://')).map((s) => {
    const item = { src: 'radio', id: s.stationuuid, title: s.name.trim(), artist: [s.country, (s.tags ?? '').split(',').slice(0, 3).join(', ')].filter(Boolean).join(' · '), dur: 0, art: [secureUrl(s.favicon)].filter(Boolean) };
    rememberArt(songKey(item), item.art);
    return item;
  });
}

const secureUrl = (url) => (typeof url === 'string' && url.startsWith('https://') ? url : '');
const archivePath = (id) => id.split('/').map(encodeURIComponent).join('/');

/* The smallest one there is: it is never shown large. */
const youtubeArt = (id) => [`${PICTURES}/${id}/default.jpg`];

/* One video as a song. YouTube tells the title and the channel, and whether it may be played here. */
async function youtubeSong(id) {
  const about = encodeURIComponent(`${YOUTUBE}/watch?v=${id}`);
  const answer = await fetch(`${YOUTUBE}/oembed?format=json&url=${about}`, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
    .catch(() => { throw new Error('YouTube is not answering. Try again in a moment.'); });
  if (answer.status === 401 || answer.status === 403) throw new Error('That video is private, or its owner does not let it play outside YouTube.');
  if (!answer.ok) throw new Error('YouTube has no video at that address.');
  const { title, author_name: channel } = await answer.json();
  return { src: 'youtube', id, title: title || 'YouTube video', artist: (channel ?? '').replace(/ - Topic$/, ''), dur: 0, art: youtubeArt(id) };
}

/* DuckDuckGo's video search has no way in for other programs, so it opens beside this page. */
const duckSearch = (words) => `https://duckduckgo.com/?q=${encodeURIComponent(`site:youtube.com ${words}`)}&iax=videos&ia=videos`;

/* Where the sound of `item` is. YouTube and SoundCloud songs have none: they play in their own players. */
async function streamUrl(item) {
  if (item.src === 'local') return `/api/audio/${encodeURIComponent(item.id)}`;
  if (item.src === 'audius') return `${AUDIUS}/tracks/${encodeURIComponent(item.id)}/stream?${APP}`;
  if (item.src === 'archive') return `${ARCHIVE}/download/${archivePath(item.id)}`;
  const more = moreStream(item);
  if (more) return more;
  const [station] = await catalog(`${RADIO}/stations/byuuid/${encodeURIComponent(item.id)}`);
  const url = secureUrl(station?.url_resolved);
  if (!url) throw new Error('That station is off the air.');
  rememberArt(songKey(item), [secureUrl(station.favicon)].filter(Boolean));
  return url;
}

/* Where the picture of `item` may be, best address first. */
async function artUrls(item) {
  if (item.src === 'local') return [`/api/art/${encodeURIComponent(item.id)}`];
  if (item.src === 'archive') return [`${ARCHIVE}/services/img/${encodeURIComponent(item.id.split('/')[0])}`];
  if (item.src === 'youtube') return youtubeArt(item.id);
  if (item.src === 'jamendo') return jamendoArt(item.id);
  const key = songKey(item);
  if (!artKnown.has(key) && item.src === 'audius') {
    const { data } = await catalog(`${AUDIUS}/tracks/${encodeURIComponent(item.id)}?${APP}`);
    if (data) fromAudius(data);
  }
  if (!artKnown.has(key) && item.src === 'hearthis') await hearthisSong(item.id);
  if (!artKnown.has(key) && item.src === 'soundcloud') await soundcloudSong(`https://api.soundcloud.com/tracks/${item.id}`);
  return artKnown.get(key) ?? [];
}

const CLOSED = { 'spotify.com': 'Spotify', 'apple.com': 'Apple Music', 'tidal.com': 'Tidal', 'deezer.com': 'Deezer' };

const bareHost = (url) => url.hostname.replace(/^(www|m|open|music|listen)\./, '');

/* The video a link is about, or nothing. */
function videoId(url) {
  const [, first, second] = url.pathname.split('/');
  const host = bareHost(url);
  const named = ['embed', 'shorts', 'live', 'v'].includes(first) ? second : '';
  const id = host === 'youtu.be' ? first : url.searchParams.get('v') ?? named;
  return /^[\w-]{11}$/.test(id ?? '') ? id : '';
}

/* DuckDuckGo keeps the chosen video in its own address, and its browser has duck://player links. */
function fromDuck(url) {
  if (url.protocol === 'duck:') return `${YOUTUBE}/watch?v=${url.pathname.split('/').pop()}`;
  const chosen = bareHost(url) === 'duckduckgo.com' ? url.searchParams.get('iai') : null;
  return chosen && URL.canParse(chosen) ? chosen : null;
}

/* The playlist a Spotify link or address is about, or nothing. */
function spotifyListId(url) {
  const id = url.protocol === 'spotify:' ? url.pathname.match(/^playlist:(\w+)$/) : bareHost(url) === 'spotify.com' && url.pathname.match(/\/playlist\/(\w+)\/?$/);
  return id ? id[1] : '';
}

/* What a pasted link points at, or nothing when the text is not a link. */
function readLink(text) {
  if (!URL.canParse(text)) return null;
  const pasted = new URL(text);
  const url = new URL(fromDuck(pasted) ?? pasted);
  const list = spotifyListId(url);
  if (list) return { kind: 'spotify', id: list };
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = bareHost(url);
  if (['youtube.com', 'youtube-nocookie.com', 'youtu.be'].includes(host)) return { kind: 'youtube', id: videoId(url) };
  if (host === 'audius.co') return { kind: 'audius', url: `https://audius.co${url.pathname}` };
  const album = host === 'archive.org' && url.pathname.match(/^\/(?:details|download|embed)\/([\w.-]+)/);
  if (album) return { kind: 'archive', id: album[1] };
  return readMoreLink(url, host) ?? { kind: 'closed', name: CLOSED[host] ?? host };
}

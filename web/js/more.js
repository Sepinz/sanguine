/* More free catalogs: Jamendo, hearthis.at and Wikimedia Commons play like a file of your own.
   SoundCloud plays in its own small player, see cloud.js. */

const JAMENDO = 'https://api.jamendo.com/v3.0';
const JAMENDO_SOUND = 'https://prod-1.storage.jamendo.com';
const JAMENDO_ART = 'https://usercontent.jamendo.com';
const OPENVERSE = 'https://api.openverse.org/v1/audio';
const HEARTHIS = 'https://api-v2.hearthis.at';
const COMMONS = 'https://commons.wikimedia.org';
const SOUNDCLOUD = 'https://soundcloud.com';
/* Commons is full of spoken words and single notes. */
const COMMONS_SHORTEST_S = 45;
const COMMONS_TRIES = 3;

/* A Jamendo id is "track/album", because the picture belongs to the album. */
const jamendoId = (track, album) => (album ? `${track}/${album}` : `${track}`);
function jamendoArt(id) {
  const [track, album] = id.split('/');
  return album ? [`${JAMENDO_ART}/?type=album&id=${album}&width=300&trackid=${track}`] : [];
}
function jamendoItem(track, album, title, artist, dur) {
  const id = jamendoId(track, album);
  return { src: 'jamendo', id, title: readable(title), artist: readable(artist), dur, art: jamendoArt(id) };
}

async function jamendoAsk(query, key) {
  const { headers, results = [] } = await catalog(`${JAMENDO}/tracks/?client_id=${encodeURIComponent(key)}&format=json&${query}`);
  if (headers?.status !== 'success') throw new Error(headers?.code === 5 ? 'Jamendo does not know that Client ID. Copy it again.' : 'Jamendo did not take that search.');
  return results.map((t) => jamendoItem(t.id, t.album_id, t.name, t.artist_name, t.duration * 1000));
}

/* Without an id of your own the songs come through Openverse, which allows 10 searches a day. */
async function jamendoSearch(words) {
  const q = encodeURIComponent(words);
  if (lists.keys.jamendo) return jamendoAsk(`limit=30&search=${q}`, lists.keys.jamendo);
  const { results = [] } = await catalog(`${OPENVERSE}/?q=${q}&source=jamendo&page_size=20`);
  return results.map((t) => ({ t, track: t.foreign_landing_url?.match(/\/track\/(\d+)/)?.[1], album: t.audio_set?.foreign_landing_url?.match(/\/album\/(\d+)/)?.[1] }))
    .filter(({ track }) => track).map(({ t, track, album }) => jamendoItem(track, album, t.title, t.creator, t.duration ?? 0));
}

async function jamendoSong({ id, name }) {
  const [song] = lists.keys.jamendo ? await jamendoAsk(`id=${id}`, lists.keys.jamendo) : [];
  return song ?? jamendoItem(id, '', name || 'Jamendo song', '', 0);
}

function fromHearthis(t) {
  const item = { src: 'hearthis', id: `${t.user.permalink}/${t.permalink}`, title: readable(t.title), artist: readable(t.user.username), dur: Number(t.duration) * 1000 || 0, art: [secureUrl(t.thumb)].filter(Boolean) };
  rememberArt(songKey(item), [secureUrl(t.artwork_url)].filter(Boolean));
  return item;
}
const hearthisId = (id) => /^[\w-]+\/[\w-]+$/.test(id);
async function hearthisSearch(words) {
  const found = await catalog(`${HEARTHIS}/search?t=${encodeURIComponent(words)}&page=1&count=20`);
  return (Array.isArray(found) ? found : []).filter((t) => t.user?.permalink && t.permalink && t.private !== '1').map(fromHearthis).filter((item) => hearthisId(item.id));
}
async function hearthisSong(id) {
  const found = await catalog(`${HEARTHIS}/${id}/`);
  if (!found?.permalink) throw new Error('hearthis.at has no song at that address.');
  return fromHearthis(found);
}

const bareText = (html) => readable(String(html ?? '').replace(/<[^>]*>/g, '')).trim();
async function commonsSearch(words) {
  const wanted = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, origin: '*', generator: 'search', gsrnamespace: 6, gsrlimit: 30, gsrsearch: `filetype:audio ${words}`,
    prop: 'videoinfo', viprop: 'mime|size|extmetadata', viextmetadatafilter: 'Artist',
  });
  let answer = await catalog(`${COMMONS}/w/api.php?${wanted}`);
  /* Its search is shared by all of Wikipedia and is often busy for a moment. */
  for (let again = 0; answer.error && again < COMMONS_TRIES; again++) {
    await pause(1000);
    answer = await catalog(`${COMMONS}/w/api.php?${wanted}`);
  }
  const { query } = answer;
  return (query?.pages ?? []).sort((a, b) => a.index - b.index).map(({ title, videoinfo: [about] = [] }) => ({ name: title.replace(/^File:/, ''), about }))
    .filter(({ about }) => /ogg|mpeg/.test(about?.mime) && about.duration >= COMMONS_SHORTEST_S)
    .map(({ name, about }) => ({ src: 'commons', id: name, title: name.replace(/\.\w+$/, ''), artist: bareText(about.extmetadata?.Artist?.value).slice(0, 80), dur: about.duration * 1000 }));
}

/* SoundCloud has no search for other programs, but tells what is behind a link. */
async function soundcloudSong(url) {
  const answer = await fetch(`${SOUNDCLOUD}/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
    .catch(() => { throw new Error('SoundCloud is not answering. Try again in a moment.'); });
  if (!answer.ok) throw new Error('SoundCloud has no song at that address, or its owner does not let it play elsewhere.');
  const { title = '', author_name: artist = '', html = '', thumbnail_url: picture } = await answer.json();
  const id = html.match(/%2Ftracks%2F(?:soundcloud%3Atracks%3A)?(\d+)/)?.[1];
  if (!id) throw new Error('That SoundCloud link is not a single song. Open the song itself and use its link.');
  const by = ` by ${artist}`;
  const item = { src: 'soundcloud', id, title: readable(title.endsWith(by) ? title.slice(0, -by.length) : title) || 'SoundCloud song', artist: readable(artist), dur: 0, art: [secureUrl(picture)].filter(Boolean) };
  rememberArt(songKey(item), item.art);
  return item;
}
const duckCloud = (words) => `https://duckduckgo.com/?q=${encodeURIComponent(`site:soundcloud.com ${words}`)}`;

/* Where the sound of a song from these catalogs is, or nothing. */
function moreStream({ src, id }) {
  if (src === 'jamendo') return `${JAMENDO_SOUND}/?trackid=${encodeURIComponent(id.split('/')[0])}&format=mp32`;
  if (src === 'hearthis') return `https://hearthis.app/${archivePath(id)}/listen/`;
  if (src === 'commons') return `${COMMONS}/wiki/Special:Redirect/file/${encodeURIComponent(id)}`;
  return '';
}

const pathOf = (url) => url.pathname.split('/').filter(Boolean);
/* What a link to one of these catalogs is about, or nothing. */
function readMoreLink(url, host) {
  const [first, second, third] = pathOf(url);
  if (host === 'jamendo.com' && first === 'track' && /^\d+$/.test(second ?? '')) return { kind: 'jamendo', id: second, name: (third ?? '').replaceAll('-', ' ') };
  if (host === 'hearthis.at' && second && hearthisId(`${first}/${second}`)) return { kind: 'hearthis', id: `${first}/${second}` };
  if (host === 'soundcloud.com' || host === 'on.soundcloud.com') return { kind: 'soundcloud', url: `https://${host}${url.pathname}` };
  return null;
}

/* The one song a link is about, or nothing when it is about something else. */
async function songBehind(link) {
  if (link?.kind === 'youtube' && link.id) return youtubeSong(link.id);
  if (link?.kind === 'soundcloud') return soundcloudSong(link.url);
  if (link?.kind === 'hearthis') return hearthisSong(link.id);
  if (link?.kind === 'jamendo') return jamendoSong(link);
  return null;
}

/* Looks for the songs of a playlist: in your own files, then on Audius, then on YouTube with the
   host's own Google key. YouTube allows a key 100 searches a day, so it is asked last and only once
   for each song. */

const GOOGLE = 'https://www.googleapis.com/youtube/v3';
const AT_ONCE = 3;
const OFFERED = 8;
/* A song or two may go unanswered on a weak network. This many in a row means Audius is down. */
const GIVE_UP = 3;
const YOUTUBE_FULL = 'YouTube takes no more searches for now: a key has 100 a day. Look for the rest tomorrow.';
const YOUTUBE_KEY = 'Google does not accept your YouTube key. Check it, or make a new one.';
const YOUTUBE_OFF = 'Your key works, but “YouTube Data API v3” is not switched on in its Google project yet.';
const YOUTUBE_LIMITED = 'Your key\'s restrictions keep it from working here. Restrict it to YouTube Data API v3 only, not to websites or addresses.';
const YOUTUBE_TROUBLE = {
  quotaExceeded: YOUTUBE_FULL, dailyLimitExceeded: YOUTUBE_FULL, rateLimitExceeded: YOUTUBE_FULL, RATE_LIMIT_EXCEEDED: YOUTUBE_FULL,
  API_KEY_INVALID: YOUTUBE_KEY, keyInvalid: YOUTUBE_KEY, accessNotConfigured: YOUTUBE_OFF, SERVICE_DISABLED: YOUTUBE_OFF,
  API_KEY_HTTP_REFERRER_BLOCKED: YOUTUBE_LIMITED, API_KEY_IP_ADDRESS_BLOCKED: YOUTUBE_LIMITED, API_KEY_SERVICE_BLOCKED: YOUTUBE_LIMITED, ipRefererBlocked: YOUTUBE_LIMITED,
};

const KEY_TROUBLE = [YOUTUBE_KEY, YOUTUBE_OFF, YOUTUBE_LIMITED];

const asksFor = (song, artist) => [artist, plainTitle(song.title)].map(plainText).filter(Boolean).join(' ');

/* Your files by title. Made for a search and forgotten after it, as a big library makes it big. */
const NO_TITLES = { tracks: null, map: new Map() };
let byTitle = NO_TITLES;
function titlesOf(tracks) {
  const map = new Map();
  for (const track of tracks) {
    const title = plainTitle(track.title);
    if (map.has(title)) map.get(title).push(track);
    else map.set(title, [track]);
  }
  return { tracks, map };
}
function findLocal(song) {
  const tracks = shelf.tracks ?? [];
  if (byTitle.tracks !== tracks) byTitle = titlesOf(tracks);
  const named = (title) => byTitle.map.get(title) ?? [];
  return bestOf(song, [...named(plainTitle(song.title)), ...named(shortTitle(song.title))], () => true);
}

/* Anyone can put a song on Audius, so it has to be the artist's own or exactly as long. */
async function findAudius(song) {
  return bestOf(song, await audiusSearch(asksFor(song, song.artist.split(/[,;]/)[0])), (how) => how.exact && (how.own || how.near));
}

async function askGoogle(path, key) {
  const answer = await fetch(`${GOOGLE}/${path}`, { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
    .catch(() => { throw new Error('YouTube is not answering. Try again in a moment.'); });
  const data = await answer.json().catch(() => ({}));
  if (answer.ok) return data;
  const reasons = [...data.error?.details ?? [], ...data.error?.errors ?? []].map((e) => e.reason);
  throw new Error(reasons.map((reason) => YOUTUBE_TROUBLE[reason]).find(Boolean) ?? (answer.status === 429 ? YOUTUBE_FULL : 'YouTube did not take that search. Try again later.'));
}

function isoLength(text) {
  const [, d = 0, h = 0, m = 0, s = 0] = text.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/) ?? [];
  return (((Number(d) * 24 + Number(h)) * 60 + Number(m)) * 60 + Number(s)) * 1000;
}

const SIGNS = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };
const readable = (text) => String(text ?? '').replace(/&(?:amp|quot|#39|lt|gt);/g, (sign) => SIGNS[sign]);

/* Videos for `words` that may play here, with their lengths. Costs one of the day's searches. */
async function youtubeSearch(words, key) {
  const { items = [] } = await askGoogle(`search?part=snippet&type=video&videoEmbeddable=true&maxResults=${OFFERED}&q=${encodeURIComponent(words)}`, key);
  const ids = items.map((item) => item.id?.videoId).filter((id) => /^[\w-]{11}$/.test(id ?? ''));
  if (!ids.length) return [];
  const { items: videos = [] } = await askGoogle(`videos?part=snippet,contentDetails,status&id=${ids.join(',')}`, key);
  return videos.filter((v) => v.status?.embeddable).map((v) => ({
    src: 'youtube', id: v.id, title: readable(v.snippet?.title), artist: readable(v.snippet?.channelTitle), dur: isoLength(v.contentDetails?.duration ?? ''),
  }));
}

/* With nothing but a name to go by, anybody's upload could be anything. */
async function findYoutube(song, key) {
  return bestOf(song, await youtubeSearch(asksFor(song, song.artist), key), (how) => how.own || how.near);
}

/* Weak networks lose a request now and then; the second try tells whether a place is really down. */
async function twice(run) {
  try { return await run(); } catch { await pause(1500); }
  return run();
}

/* Runs `each` over `items`, a few at a time, until done or told to stop. */
async function inTurns(items, many, stopped, each) {
  const left = [...items];
  const worker = async () => { while (left.length && !stopped()) await each(left.shift()); };
  try {
    await Promise.all(Array.from({ length: many }, worker));
  } finally {
    left.length = 0;
  }
}

/* Asks Audius for every song it was not asked for yet. When it is down, answers with the reason, and
   the rest of the search goes on without it. */
async function askAudius(songs, stopped, each) {
  let missed = 0;
  let reason = null;
  await inTurns(songs, AT_ONCE, () => stopped() || Boolean(reason), async (song) => {
    try {
      await each(song);
      missed = 0;
    } catch (e) {
      missed += 1;
      if (missed >= GIVE_UP) reason = e;
    }
  });
  return reason;
}

/* Looks for every song that has no place yet and tells `place` how each one ended. A song that is
   `settled` was chosen or removed by the host meanwhile. */
async function findAll(songs, { key, place, stopped, settled = () => false }) {
  const left = new Map(songs.filter((song) => !song.src && song.tried !== 'all').map((song) => [song.n, song]));
  const end = (song, found, tried) => {
    const now = found ? { ...song, src: found.src, id: found.id, dur: Math.round(found.dur) || 0, tried: '' } : { ...song, tried };
    if (now.src) left.delete(song.n);
    place(now);
  };
  for (const song of [...left.values()]) {
    const mine = findLocal(song);
    if (mine) end(song, mine);
  }
  byTitle = NO_TITLES;
  const reason = await askAudius([...left.values()].filter((song) => !song.tried), stopped, async (song) => {
    if (!settled(song)) end(song, await twice(() => findAudius(song)), 'free');
  });
  if (key) await inTurns([...left.values()], 1, stopped, async (song) => { if (!settled(song)) end(song, await findYoutube(song, key), 'all'); });
  if (reason && !stopped()) throw reason;
}

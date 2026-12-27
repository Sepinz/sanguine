/* The lists: your own files, the free catalogs, radio, liked songs and the queue. */

const PAGE = 80;
const shelf = { tab: '', tracks: null, likes: [], shown: [], drawn: 0, search: 0, words: {} };
/* On a small screen the lists are part of the page and scroll with it. The styles say the same. */
const SMALL_SCREEN = '(max-width: 860px), (max-height: 540px)';

const PROMPTS = {
  library: 'Find in your library',
  search: 'Search free music, or paste a link',
  radio: 'Find a station',
  lists: 'Find or paste a Spotify link',
  likes: 'Find in liked songs',
};

/* Lists that are already here, so they follow every letter that is typed. */
const AT_HAND = ['library', 'lists', 'likes'];

const note = (text, ...more) => { $('note').replaceChildren(text, ...more); };
const linkButton = (text, run) => el('button', { className: 'quiet', type: 'button', textContent: text, onclick: run });

function songRow(item, at) {
  const label = room.jam ? 'Add to the jam' : 'Play';
  const pick = el('button', { type: 'button', className: 'pick', title: `${label}: ${item.title}` },
    el('b', { textContent: item.title }), el('span', { textContent: [item.artist, item.albumName].filter(Boolean).join(', ') }));
  pick.addEventListener('click', () => pickSong(item, at));
  const cover = item.src === 'local' ? null : coverOf(item);
  const add = item.album ? null : el('button', { type: 'button', className: 'act', textContent: '+', ariaLabel: `Add ${item.title} to the queue` });
  add?.addEventListener('click', () => queueSong(item));
  return el('li', { className: cover ? 'row' : 'row bare' }, cover, pick,
    el('span', { className: 'dur', textContent: item.album ? 'Album' : item.dur ? clockText(item.dur) : '' }), add);
}

function coverOf(item) {
  if (!item.art?.length) return el('span', { className: 'cover' });
  const image = el('img', { className: 'cover', alt: '', width: 44, height: 44, loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  showPicture(image, item.art, () => image.replaceWith(el('span', { className: 'cover' })));
  return image;
}

async function queueSong(item) {
  if (await act('add', { item: plain(item) })) toast(`Added “${item.title}”.`);
}

function pickSong(item, at) {
  if (item.album) return openAlbum(item);
  if (room.jam) return queueSong(item);
  if (isLive(item)) return playList([item], 0);
  /* A station never ends, so nothing would play after it. */
  const songs = shelf.shown.filter((x) => !x.album && !x.heading && !isLive(x));
  return playList(songs, songs.indexOf(shelf.shown[at]));
}

const ROWS = { list: (item) => listRow(item), wish: (item) => wishRow(item) };
const rowFor = (item, at) => (item.heading ? el('li', { className: 'group', textContent: item.heading }) : (ROWS[item.kind] ?? songRow)(item, at));

/* Long lists are drawn a page at a time as they are scrolled, so a huge library stays light. */
function showList(items) {
  shelf.shown = items;
  shelf.drawn = 0;
  moreWatch.disconnect();
  $('rows').replaceChildren();
  $('rows').scrollTop = 0;
  drawMore();
}

function drawMore() {
  const from = shelf.drawn;
  const next = shelf.shown.slice(from, from + PAGE);
  if (!next.length) return;
  shelf.drawn += next.length;
  $('rows').append(...next.map((item, i) => rowFor(item, from + i)));
  if (shelf.drawn < shelf.shown.length) {
    const end = el('li', { className: 'more' });
    $('rows').append(end);
    moreWatch.observe(end);
  }
}
const moreWatch = new IntersectionObserver((seen) => {
  for (const { isIntersecting, target } of seen) {
    if (!isIntersecting) continue;
    moreWatch.unobserve(target);
    target.remove();
    drawMore();
  }
}, { rootMargin: '600px', scrollMargin: '600px' });

/* ---- tabs ---- */

function openTab(tab) {
  shelf.words[shelf.tab] = $('query').value;
  shelf.tab = tab;
  shelf.search += 1;
  for (const b of $('tabs').children) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  $('query').value = shelf.words[tab] ?? '';
  $('query').placeholder = PROMPTS[tab];
  $('findGo').hidden = AT_HAND.includes(tab);
  $('folders').hidden = true;
  memory.set('tab', tab);
  runTab();
}

/* Fills the list for the open tab. A slower, older search never overwrites a newer one. */
async function runTab() {
  const mine = ++shelf.search;
  const words = $('query').value.trim();
  const fresh = () => mine === shelf.search;
  if (shelf.tab === 'library') return showLibrary(words);
  if (shelf.tab === 'likes') return showLikes(words);
  if (shelf.tab === 'lists') return readLink(words)?.kind === 'spotify' ? takeSpotifyLink(words) : showLists(words);
  const found = recall(shelf.tab, words);
  if (found) return shelf.tab === 'radio' ? showStations(words, found) : showFound(words, found);
  showList([]);
  note(shelf.tab === 'radio' ? 'Tuning…' : 'Looking…');
  try {
    if (shelf.tab === 'radio') {
      const stations = await radioSearch(words);
      keep('radio', words, stations);
      return fresh() ? showStations(words, stations) : undefined;
    }
    const link = readLink(words);
    if (link) return await openLink(link, fresh);
    return await searchFree(words, fresh);
  } catch (e) {
    if (fresh()) note(e.message);
  }
  return undefined;
}

/* The last few searches, so that going back to one does not ask every catalog again. */
const KEEP_SEARCHES = 6;
const KEEP_MS = 600000;
const searches = new Map();
function keep(tab, words, items) {
  searches.delete(`${tab}/${words}`);
  searches.set(`${tab}/${words}`, { items, at: performance.now() });
  if (searches.size > KEEP_SEARCHES) searches.delete(searches.keys().next().value);
}
function recall(tab, words) {
  const kept = searches.get(`${tab}/${words}`);
  return kept && performance.now() - kept.at < KEEP_MS ? kept.items : null;
}

function showStations(words, stations) {
  note(stations.length ? (words ? '' : 'Most listened to right now') : `No station matches “${words}”.`);
  showList(stations);
}

function noteFound(words) {
  if (words) note(shelf.shown.length ? '' : `Nothing in the free catalogs matches “${words}”. `, ...elsewhere(words));
  else note('Trending on Audius. Everything here is free, with no ads.');
}

function showFound(words, items) {
  showList(items);
  noteFound(words);
}

/* Shows what the quick catalogs have and adds the slow ones below it as they answer. */
async function searchFree(words, fresh) {
  if (!words) {
    const songs = await audiusTrending();
    keep('search', words, songs);
    if (fresh()) showFound(words, songs);
    return;
  }
  const found = CATALOGS.map(() => null);
  let trouble = null;
  let begun = false;
  const asked = CATALOGS.map(async ({ search }, i) => {
    found[i] = await search(words).catch((e) => { trouble = e; return []; });
    if (begun && fresh()) showMore(bestOfEach(found, [i]));
  });
  await Promise.race([Promise.all(asked), pause(FIRST_LOOK_MS)]);
  if (fresh()) {
    begun = true;
    showList(bestOfEach(found, found.flatMap((songs, i) => (songs ? [i] : []))));
  }
  await Promise.all(asked);
  const all = [...bestOfEach(found, found.map((_, i) => i)), ...restOfEach(found)];
  if (all.length) keep('search', words, all);
  if (!fresh()) return;
  showMore(restOfEach(found));
  if (!all.length && trouble) throw trouble;
  noteFound(words);
}

/* What a search asks, in the order it is shown. */
const FIRST_LOOK_MS = 900;
const FIRST_OF_EACH = 8;
const CATALOGS = [
  { name: 'Audius', search: (words) => audiusSearch(words) },
  { name: 'Jamendo', search: (words) => jamendoSearch(words) },
  { name: 'hearthis.at', search: (words) => hearthisSearch(words) },
  { name: 'Albums and concerts, Internet Archive', search: (words) => archiveSearch(words) },
  { name: 'Classical and historic recordings, Wikimedia Commons', search: (words) => commonsSearch(words) },
];

/* The best of every catalog comes first, then what else there is. */
const underHeading = (heading, songs) => (songs.length ? [{ heading }, ...songs] : []);
const bestOfEach = (found, which) => which.flatMap((i) => underHeading(CATALOGS[i].name, found[i].slice(0, FIRST_OF_EACH)));
const restOfEach = (found) => found.flatMap((songs, i) => underHeading(`More: ${CATALOGS[i].name}`, songs.slice(FIRST_OF_EACH)));

/* Adds to the list on show without moving it. */
function showMore(items) {
  const allDrawn = shelf.drawn >= shelf.shown.length;
  shelf.shown = [...shelf.shown, ...items];
  if (allDrawn) drawMore();
}

/* Places without a search of their own for other programs open beside this page. */
function elsewhere(words) {
  const more = room.me.host && !lists.keys.jamendo ? linkButton('More from Jamendo', jamendoSheet) : '';
  return [duckLink(words, 'YouTube', duckSearch), ' ', duckLink(words, 'SoundCloud', duckCloud), ' ', more];
}

/* Opens DuckDuckGo in a new tab, and says how to bring a song back from there. */
function duckLink(words, place, address) {
  const link = el('a', { className: 'quiet', href: address(words), target: '_blank', rel: 'noopener noreferrer', textContent: `Find it on ${place} with DuckDuckGo` });
  link.addEventListener('click', () => setTimeout(() => note(`Drag a ${place === 'YouTube' ? 'video' : 'song'} from DuckDuckGo onto this page, or copy its link and paste it above. `, ...elsewhere(words))));
  return link;
}

async function openVideo(id, fresh) {
  if (!id) {
    note('That YouTube link is not a single video. Open the song itself and paste its link.');
    return;
  }
  const song = await youtubeSong(id);
  if (!fresh()) return;
  note('Plays in YouTube\'s own player. YouTube may show an ad first.');
  showList([song]);
}

/* A link dropped anywhere on the page: a video joins the queue, or becomes the song the open dialog is
   about. Anything else opens in the search. */
async function dropLink(text) {
  const link = readLink(text);
  if (!link) return;
  if (sheet.open && lists.choosing) {
    chooseSong(lists.choosing, () => linkedSong(text)).catch((e) => toast(e.message));
    return;
  }
  try {
    const song = await songBehind(link);
    if (song) {
      await queueSong(song);
      return;
    }
  } catch (e) {
    toast(e.message);
    return;
  }
  shelf.words.search = text;
  if (shelf.tab === 'search') $('query').value = text;
  openTab('search');
}

function wireDrop() {
  const carriesLink = (e) => ['text/uri-list', 'Files'].some((type) => e.dataTransfer?.types.includes(type));
  document.addEventListener('dragover', (e) => {
    if (!carriesLink(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  document.addEventListener('drop', (e) => {
    if (!carriesLink(e)) return;
    e.preventDefault();
    const link = e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find((line) => line && !line.startsWith('#'));
    if (link) dropLink(link);
    else if (e.dataTransfer.files[0]) bringFile(e.dataTransfer.files[0]);
  });
}

/* The field is emptied first, or the link would be taken again on coming back to it. */
function takeSpotifyLink(text) {
  $('query').value = '';
  dropLink(text);
}

async function openLink(link, fresh) {
  if (link.kind === 'youtube') {
    await openVideo(link.id, fresh);
    return;
  }
  const one = await songBehind(link);
  if (!fresh()) return;
  if (one) {
    note(one.src === 'soundcloud' ? 'Plays in SoundCloud\'s own player.' : '');
    showList([one]);
    return;
  }
  if (link.kind === 'spotify' && room.me.host) {
    $('query').value = '';
    note('Asking Spotify for that playlist…');
    await bringSpotifyLink(link.id);
    if (fresh()) runTab();
    return;
  }
  if (link.kind === 'closed' || link.kind === 'spotify') {
    note(`Songs from ${link.name ?? 'Spotify'} can't be played here. Search for the name instead: it may be in the free catalogs or on YouTube.`);
    return;
  }
  if (link.kind === 'archive') {
    await openAlbum({ id: link.id, title: link.id });
    return;
  }
  const songs = await audiusLink(link.url);
  if (!fresh()) return;
  note(songs.length ? '' : 'That link has no songs that can be played.');
  showList(songs);
}

async function openAlbum(album) {
  const mine = ++shelf.search;
  const back = linkButton('Back to results', runTab);
  note('Opening… ');
  try {
    const songs = await archiveAlbum(album.id);
    if (mine !== shelf.search) return;
    note(`${album.title} `, back);
    if (!songs.length) note('That album has no songs that can be played. ', back);
    showList(songs);
  } catch (e) {
    if (mine === shelf.search) note(`${e.message} `, back);
  }
}

/* ---- your own files ---- */

/* A name that many songs share is kept once. */
async function loadLibrary() {
  const rows = await api('/api/library');
  const names = new Map();
  const once = (name) => names.get(name) ?? (names.set(name, name), name);
  shelf.tracks = rows.map(([id, title, artist, album, dur]) => ({ src: 'local', id, title, artist: once(artist), albumName: once(album), dur }));
}

/* What a list is searched by. It is made at the first letter and forgotten when the field is empty, as
   for a big library it is as big as the names themselves. */
let folded = { items: null, texts: [] };
function matching(items, words) {
  const parts = fold(words).split(/\s+/).filter(Boolean);
  if (!parts.length) {
    folded = { items: null, texts: [] };
    return items;
  }
  if (folded.items !== items) folded = { items, texts: items.map((x) => fold(`${x.title} ${x.artist} ${x.albumName ?? ''}`)) };
  return items.filter((_, i) => parts.every((part) => folded.texts[i].includes(part)));
}

function showLibrary(words) {
  const tracks = shelf.tracks ?? [];
  const found = matching(tracks, words);
  $('folders').hidden = tracks.length > 0;
  if (!tracks.length) {
    showFolders();
    note(room.me.folders.length ? 'No music found in these folders yet.' : 'Which folder is your music in?');
  } else {
    note(words ? `${found.length} of ${tracks.length} songs ` : `${tracks.length} songs `,
      linkButton('Shuffle', () => shuffleAll(found)), ' ', linkButton('Folders', () => { $('folders').hidden = !$('folders').hidden; showFolders(); }));
  }
  showList(found);
}

async function shuffleAll(items) {
  if (!items.length) return;
  const mixed = [...items];
  const count = Math.min(mixed.length, room.jam ? 20 : 200);
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(Math.random() * (mixed.length - i));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  if (!room.jam) return playList(mixed.slice(0, count), 0);
  for (const item of mixed.slice(0, count)) if (!await act('add', { item: plain(item) })) return;
  toast(`Added ${count} songs to the jam.`);
}

function showFolders() {
  const path = el('input', { className: 'field', name: 'path', value: room.me.folders.length ? '' : room.me.music, placeholder: 'C:\\Music', ariaLabel: 'Folder to add', spellcheck: false });
  const form = el('form', {}, path, el('button', { className: 'solid', textContent: 'Add folder' }));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (path.value.trim()) setFolders([...room.me.folders, path.value.trim()]);
  });
  $('folders').replaceChildren(el('ul', {}, ...room.me.folders.map((f) => el('li', {}, el('span', { textContent: f }), linkButton('Remove', () => setFolders(room.me.folders.filter((x) => x !== f)))))),
    form, room.me.folders.length ? linkButton('Look for new music', () => setFolders(room.me.folders)) : '');
}

async function setFolders(folders) {
  try {
    await api('/api/folders', { folders });
    room.me = await api('/api/me');
    showFolders();
    await scanFolders();
  } catch (e) {
    toast(e.message);
  }
}

async function scanFolders() {
  let step = { active: true, done: 0, total: 0 };
  while (step.active) {
    if (shelf.tab === 'library') note(step.total ? `Reading ${step.done} of ${step.total} files…` : 'Looking through your folders…');
    step = await api('/api/scan', {});
  }
  await loadLibrary();
  if (shelf.tab === 'library') showLibrary($('query').value.trim());
}

/* ---- liked songs ---- */

function showLikes(words) {
  const found = matching(shelf.likes, words);
  note(shelf.likes.length ? `${found.length} liked songs` : 'Press the heart under the record to keep a song here.');
  showList(found);
}

const isLiked = (song) => Boolean(song) && shelf.likes.some((x) => songKey(x) === songKey(song));

async function toggleLike() {
  const song = songNow();
  if (!song) return;
  try {
    const { liked } = await api('/api/likes', plain(song));
    shelf.likes = liked ? [plain(song), ...shelf.likes] : shelf.likes.filter((x) => songKey(x) !== songKey(song));
    showLikeKey();
    if (shelf.tab === 'likes') showLikes($('query').value.trim());
  } catch (e) {
    toast(e.message);
  }
}

function showLikeKey() {
  const song = songNow();
  $('like').disabled = !song;
  $('like').setAttribute('aria-pressed', String(isLiked(song)));
}

function wireShelf() {
  wireDrop();
  $('tabs').addEventListener('click', (e) => {
    if (!e.target.dataset.tab) return;
    if (e.target.dataset.tab === 'lists' && shelf.tab === 'lists') closeList();
    else openTab(e.target.dataset.tab);
    if (matchMedia(SMALL_SCREEN).matches) $('find').scrollIntoView({ block: 'start' });
  });
  $('find').addEventListener('submit', (e) => {
    e.preventDefault();
    searches.delete(`${shelf.tab}/${$('query').value.trim()}`);
    runTab();
  });
  $('query').addEventListener('input', () => {
    if (AT_HAND.includes(shelf.tab) || !$('query').value) runTab();
  });
  $('like').addEventListener('click', toggleLike);
}

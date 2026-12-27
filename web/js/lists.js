/* Saved playlists, which only the host has. A song in one is a title and an artist first, and plays
   once it was found somewhere. */

const PLACES = { local: 'Your files', audius: 'Audius', archive: 'Internet Archive', youtube: 'YouTube', soundcloud: 'SoundCloud', jamendo: 'Jamendo', hearthis: 'hearthis.at', commons: 'Wikimedia Commons' };
const LIST_LIMIT = 3000;
const SEND_AT_ONCE = 100;
const JAM_AT_ONCE = 100;
const SAVE_AFTER_MS = 2500;
/* `open`: the playlist on show. `finder`: the search that is going on, if any. `trouble`: why the last
   one ended early, and for which playlist. `choosing`: the song the open dialog is about. */
const lists = { all: [], open: null, finder: null, trouble: null, choosing: null, count: null, jam: false, keys: { youtube: '', spotify: '', jamendo: '' } };

const changeList = (id, op, more = {}) => api(`/api/lists/${encodeURIComponent(id)}`, { op, ...more });
const readList = (id) => api(`/api/lists/${encodeURIComponent(id)}`);
const wireWish = ({ n, title, artist, want, src, id, dur, tried }) => ({ n: n ?? 0, title, artist: artist ?? '', want: Math.round(want) || 0, src: src ?? '', id: id ?? '', dur: Math.round(dur) || 0, tried: tried ?? '' });
/* Enough of the names to know a song again, although Sanguine cuts very long ones short. */
const wishKey = (song) => `${plainText(song.title).slice(0, 60)}/${plainText(song.artist).slice(0, 60)}`;
const countText = (have, all, what = 'song') => (have === all ? `${all} ${what}${all === 1 ? '' : 's'}` : `${have} of ${all} songs found`);

async function loadLists() {
  [lists.all, lists.keys] = await Promise.all([api('/api/lists'), api('/api/keys')]);
}

function showLists(words) {
  if (lists.open) return showOpenList(words);
  note(lists.all.length ? countText(lists.all.length, lists.all.length, 'playlist') : 'No playlists yet.', linkButton('Bring in from Spotify', () => bringSheet()), queueNow().items.length ? linkButton('Save the queue', saveQueueSheet) : '', lists.keys.youtube ? linkButton('YouTube key', youtubeSheet) : '');
  return showList(matching(lists.all.map(listItem), words));
}

const listItem = (list) => ({ ...list, kind: 'list', title: list.name, artist: '' });

function listRow(list) {
  const pick = el('button', { type: 'button', className: 'pick', title: `Open ${list.name}` },
    el('b', { textContent: list.name }), el('span', { textContent: `${lists.finder?.id === list.id ? 'Looking… ' : ''}${countText(list.found, list.songs)}` }));
  pick.addEventListener('click', () => openList(list.id));
  return el('li', { className: 'row bare' }, pick);
}

async function openList(id) {
  const mine = ++shelf.search;
  try {
    const list = await readList(id);
    if (mine !== shelf.search) return;
    lists.open = list;
    $('query').value = '';
    showOpenList('');
  } catch (e) {
    if (mine === shelf.search) note(e.message);
  }
}

function showOpenList(words) {
  noteOpenList();
  showList(matching(lists.open.songs.map((song) => ({ ...song, kind: 'wish' })), words));
}

/* Puts a changed `item` in the list on show without drawing the rest again. */
function redraw(at, item) {
  if (at < 0) return;
  shelf.shown[at] = item;
  if (at >= shelf.drawn) return;
  const old = $('rows').children[at];
  const row = rowFor(item, at);
  const focused = old.contains(document.activeElement);
  old.replaceWith(row);
  if (focused) row.querySelector('.pick').focus();
}

const shownAt = (kind, test) => (shelf.tab === 'lists' ? shelf.shown.findIndex((item) => item.kind === kind && test(item)) : -1);

/* What can still be done for the songs without a place. */
function findButton(list) {
  if (lists.finder?.id === list.id) return linkButton('Stop looking', () => Object.assign(lists.finder ?? {}, { stop: true, calledOff: true }));
  const left = list.songs.filter((song) => !song.src);
  if (!left.length) return '';
  if (left.some((song) => !song.tried || (song.tried === 'free' && lists.keys.youtube))) return linkButton(`Find the other ${left.length}`, () => lookFor([list.id]));
  if (!lists.keys.youtube) return linkButton(`Look for the other ${left.length} on YouTube`, youtubeSheet);
  return linkButton('Look again', () => lookFor([list.id], true));
}

function noteOpenList() {
  const list = lists.open;
  if (!list || shelf.tab !== 'lists') return;
  const have = playable(list.songs);
  const find = findButton(list);
  const text = `${lists.finder?.id === list.id ? 'Looking… ' : ''}${countText(have.length, list.songs.length)}`;
  const shape = JSON.stringify([list.id, list.name, Math.min(have.length, 2), find && find.textContent, Boolean(room.jam), lists.trouble]);
  if (lists.count?.node.isConnected && lists.count.shape === shape) {
    lists.count.node.textContent = text;
    return;
  }
  const held = $('note').contains(document.activeElement) ? document.activeElement.textContent : null;
  lists.count = { shape, node: el('span', { textContent: text }) };
  note(el('b', { textContent: list.name }), lists.count.node,
    have.length ? linkButton(room.jam ? 'Add all to the jam' : 'Play', () => (room.jam ? addToJam(have) : playList(have, 0))) : '',
    have.length > 1 ? linkButton('Shuffle', () => shuffleAll(have)) : '',
    find, linkButton('Edit', editSheet), list.from ? outLink('On Spotify', list.from) : '', linkButton('All playlists', closeList),
    lists.trouble?.id === list.id ? el('span', { className: 'trouble' }, `${lists.trouble.text} `, KEY_TROUBLE.includes(lists.trouble.text) ? linkButton('Change the key', youtubeSheet) : '') : '');
  const buttons = [...$('note').querySelectorAll('button')];
  if (held !== null) (buttons.find((button) => button.textContent === held) ?? buttons[0]).focus();
}

/* The buttons say what they do, which is not the same alone and in a jam. */
function noteJam() {
  if (lists.jam === Boolean(room.jam)) return;
  lists.jam = Boolean(room.jam);
  noteOpenList();
}

function closeList() {
  lists.open = null;
  $('query').value = '';
  runTab();
}

const playable = (songs) => songs.filter((song) => song.src).map(plain);

function wishRow(song) {
  const place = PLACES[song.src] ?? (song.tried ? 'Not found' : 'Not looked for yet');
  const pick = el('button', { type: 'button', className: 'pick', title: song.src ? `${room.jam ? 'Add to the jam' : 'Play'}: ${song.title}` : `Find ${song.title}` },
    el('b', { textContent: song.title }), el('span', { textContent: [song.artist, place].filter(Boolean).join(' · ') }));
  pick.addEventListener('click', () => (song.src ? playWish(song) : chooseSheet(song)));
  const length = el('span', { className: 'dur', textContent: song.dur || song.want ? clockText(song.dur || song.want) : '' });
  if (!song.src) return el('li', { className: 'row listed missing' }, pick, length, el('button', { type: 'button', className: 'quiet find-it', textContent: 'Find', ariaLabel: `Find ${song.title}`, onclick: () => chooseSheet(song) }));
  return el('li', { className: 'row listed' }, pick, length,
    el('button', { type: 'button', className: 'act', textContent: '⋯', ariaLabel: `Another version of ${song.title}, or remove it`, onclick: () => chooseSheet(song) }),
    el('button', { type: 'button', className: 'act', textContent: '+', ariaLabel: `Add ${song.title} to the queue`, onclick: () => queueSong(song) }));
}

function playWish(song) {
  if (room.jam) return queueSong(song);
  const songs = shelf.shown.filter((x) => x.src);
  return playList(songs, songs.findIndex((x) => x.n === song.n));
}

async function addToJam(items) {
  let added = 0;
  for (const item of items.slice(0, JAM_AT_ONCE)) {
    if (!await act('add', { item: plain(item) })) break;
    added += 1;
  }
  if (added) toast(`Added ${countText(added, added)} to the jam.`);
}

/* Shows that a song has, or has lost, its place, without redrawing the list. */
function showWish(id, song) {
  if (lists.open?.id !== id) return;
  lists.open = { ...lists.open, songs: lists.open.songs.map((old) => (old.n === song.n ? song : old)) };
  redraw(shownAt('wish', (old) => old.n === song.n), { ...song, kind: 'wish' });
}

function showProgress(id) {
  if (lists.open?.id === id) noteOpenList();
  const list = lists.all.find((one) => one.id === id);
  if (list) redraw(shownAt('list', (one) => one.id === id), listItem(list));
}

/* One playlist after another, so that no catalog is asked for too much at once. `again` also looks for
   songs that were not found before. */
const turns = { waiting: [], busy: false };
async function lookFor(ids, again = false) {
  const known = new Set(turns.waiting.map((turn) => turn.id));
  turns.waiting.push(...ids.filter((id) => !known.has(id)).map((id) => ({ id, again })));
  if (turns.busy) {
    toast('Sanguine looks for these after the playlist it is at now.');
    return;
  }
  turns.busy = true;
  while (turns.waiting.length) {
    const turn = turns.waiting.shift();
    const list = await readList(turn.id).catch(() => null);
    if (!list) continue;
    const songs = turn.again ? list.songs.map((song) => (song.src ? song : { ...song, tried: '' })) : list.songs;
    if (await findSongs({ id: list.id, songs })) turns.waiting.length = 0;
  }
  turns.busy = false;
}

/* Looks for the songs of one playlist and keeps what it finds as it goes. Answers whether the host
   called it off, which goes for the playlists still waiting too. */
async function findSongs({ id, songs }) {
  const finder = { id, stop: false, calledOff: false, chosen: new Set(), batch: [], savedAt: performance.now() };
  lists.finder = finder;
  lists.trouble = null;
  showProgress(id);
  const save = async () => {
    finder.savedAt = performance.now();
    const songs = finder.batch.splice(0).filter((song) => !finder.chosen.has(song.n)).map(wireWish);
    if (songs.length) await changeList(id, 'set', { songs });
    noteOpenList();
  };
  const failed = (e) => {
    lists.trouble = { id, text: e.message };
    finder.stop = true;
  };
  const place = (song) => {
    if (finder.chosen.has(song.n)) return;
    finder.batch.push(song);
    showWish(id, song);
    if (finder.batch.length >= SEND_AT_ONCE || performance.now() - finder.savedAt > SAVE_AFTER_MS) save().catch(failed);
  };
  await findAll(songs, { key: lists.keys.youtube, place, stopped: () => finder.stop, settled: (song) => finder.chosen.has(song.n) }).catch(failed);
  await save().catch(failed);
  lists.finder = null;
  await loadLists().catch(() => {});
  showProgress(id);
  return finder.calledOff;
}

/* Saves songs as a new playlist, all of them or none. One that came from the same Spotify page before only gets what is
   new, so bringing it in again brings it up to date. */
async function saveList({ name, from = '', songs }) {
  const old = from ? lists.all.find((list) => list.from === from) : null;
  const known = new Set(old ? (await readList(old.id)).songs.map(wishKey) : []);
  const wanted = songs.filter((song) => !known.has(wishKey(song)));
  const fresh = wanted.slice(0, LIST_LIMIT - (old?.songs ?? 0));
  const { id } = old ?? await api('/api/lists', { op: 'new', name, from });
  try {
    for (let at = 0; at < fresh.length; at += SEND_AT_ONCE) await changeList(id, 'add', { songs: fresh.slice(at, at + SEND_AT_ONCE).map(wireWish) });
  } catch (e) {
    if (!old) await changeList(id, 'delete').catch(() => {});
    throw e;
  }
  return { id, added: fresh.length, cut: wanted.length > fresh.length };
}

/* ---- dialogs ---- */

function saveQueueSheet() {
  const name = el('input', { className: 'field', name: 'title', maxLength: 100, autocomplete: 'off', required: true });
  const songs = queueNow().items.filter((item) => !isLive(item)).map((item) => ({ ...plain(item), want: item.dur }));
  openSheet('Save the queue as a playlist', sheetForm('Save', [el('label', {}, `Name for these ${countText(songs.length, songs.length)}`, name)], async () => {
    const { id } = await saveList({ name: name.value, songs });
    await loadLists();
    closeSheet();
    openList(id);
  }));
}

function editSheet() {
  const list = lists.open;
  const name = el('input', { className: 'field', name: 'title', value: list.name, maxLength: 100, autocomplete: 'off', required: true });
  const drop = linkButton('Delete this playlist', async () => {
    if (!drop.dataset.sure) {
      drop.dataset.sure = 'yes';
      drop.textContent = 'Press again to delete it for good';
      return;
    }
    if (lists.finder?.id === list.id) lists.finder.stop = true;
    try {
      await changeList(list.id, 'delete');
      await loadLists();
      closeSheet();
      closeList();
    } catch (e) { toast(e.message); }
  });
  openSheet('Edit playlist', sheetForm('Save', [el('label', {}, 'Name', name)], async () => {
    await changeList(list.id, 'rename', { name: name.value });
    await loadLists();
    closeSheet();
    openList(list.id);
  }), el('p', { className: 'side' }, drop));
}

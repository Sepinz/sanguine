/* Brings playlists in: from a file, or from the host's own Spotify account. */

const LIST_FILES = '.zip,.json,.csv,.tsv,.txt,.m3u,.m3u8';
const step = (...kids) => el('li', {}, ...kids);
const code = (text) => el('span', { className: 'link', textContent: text });

/* The first of the two dialogs. `why` says what brought the host here, when they did not ask for it. */
function bringSheet(why = '') {
  const file = el('input', { type: 'file', accept: LIST_FILES, className: 'sr' });
  file.addEventListener('change', () => { if (file.files[0]) bringFile(file.files[0]); });
  openSheet('Bring in a playlist', el('div', { className: 'stack' }, why ? el('p', { className: 'trouble', role: 'alert', textContent: why }) : null,
    el('p', { textContent: 'Sanguine takes the song names from Spotify and finds each song in your files, on Audius or on YouTube.' }),
    el('h3', { textContent: 'From a file' }),
    el('p', { className: 'hint' }, 'Ask for your “Account data” on Spotify\'s ', outLink('privacy page', 'https://www.spotify.com/account/privacy/'),
      '. They email you a ZIP. Drop it on this page as it is. It is read on this computer and sent nowhere. CSV tables from other tools work too.'),
    el('label', { className: 'solid choose' }, 'Choose a file', file),
    el('h3', { textContent: 'From your Spotify account' }), spotifyPart()));
}

function spotifyPart() {
  if (memory.get('spotify', '')) {
    return el('p', { className: 'side' }, el('button', { type: 'button', className: 'solid', textContent: 'Show my playlists', onclick: mySpotifySheet }), linkButton('Disconnect Spotify', () => { forgetSpotify(); bringSheet(); }));
  }
  const id = el('input', { className: 'field', name: 'client', value: lists.keys.spotify, autocomplete: 'off', spellcheck: false, required: true });
  return el('div', { className: 'stack' }, el('p', { className: 'hint', textContent: 'Needs Spotify Premium, because Spotify only gives Premium accounts an app of their own. You set this up once.' }),
    el('ol', { className: 'steps' },
      step('Open ', outLink('Spotify\'s developer dashboard', 'https://developer.spotify.com/dashboard'), ' and create an app. Any name will do. Tick “Web API”.'),
      step('Give it this redirect URI: ', code(spotifyBack())),
      step('Copy its Client ID and paste it here. Connect then opens Spotify\'s own window. If that shows an error, close it and this dialog, and start again.')),
    sheetForm('Connect', [el('label', {}, 'Client ID', id)], async () => {
      await connectSpotify(id.value.trim());
      await mySpotifySheet();
    }));
}

async function mySpotifySheet() {
  openSheet('Your Spotify playlists', el('p', { className: 'note', role: 'status', textContent: 'Asking Spotify…' }));
  try {
    pickSheet('Your Spotify playlists', await mySpotifyLists());
  } catch (e) {
    bringSheet(e.message);
  }
}

/* Lets the host tick the playlists they want. Each has a name, a count, and `songs` that gets them. */
function pickSheet(title, found) {
  if (!found.length) {
    bringSheet('There are no playlists of your own there.');
    return;
  }
  const boxes = found.map(() => el('input', { type: 'checkbox' }));
  const all = linkButton('Tick all', () => { for (const box of boxes) box.checked = !box.disabled; });
  openSheet(title, all, sheetForm('Bring in', [el('ul', { className: 'ticks' }, ...found.map((list, i) => el('li', {}, el('label', { className: 'check' }, boxes[i], el('span', { textContent: list.name }), el('span', { className: 'dur', textContent: list.count })))))],
    async () => {
      const chosen = found.filter((_, i) => boxes[i].checked);
      if (!chosen.length) throw new Error('Tick at least one playlist.');
      await bringLists(chosen, (list) => Object.assign(boxes[found.indexOf(list)], { checked: false, disabled: true }));
    }));
}

async function bringFile(file) {
  try {
    if (!room.me.host) throw new Error('Only the host can bring in playlists.');
    if (!LIST_FILES.split(',').some((end) => file.name.toLowerCase().endsWith(end))) throw new Error('That is not a playlist file. To add music, add its folder under Library.');
    const found = (await readListFile(file)).map((list) => ({ name: list.name, count: list.songs.length, from: '', songs: async () => list.songs }));
    if (found.length === 1) await bringLists(found);
    else pickSheet('Which playlists?', found);
  } catch (e) {
    if (sheet.open) bringSheet(e.message);
    else toast(e.message);
  }
}

/* Saves the chosen playlists, shows them, and then looks for their songs. When one fails, the ones
   before it stay, and `done` has been told about each. */
async function bringLists(chosen, done = () => {}) {
  const saved = [];
  try {
    for (const list of chosen) {
      saved.push(await saveList({ name: list.name, from: list.from, songs: await list.songs() }));
      done(list);
    }
  } finally {
    await loadLists().catch(() => {});
    if (saved.length) lookFor(saved.map((list) => list.id));
  }
  if (sheet.open) closeSheet();
  lists.open = null;
  openTab('lists');
  if (saved.length === 1) await openList(saved[0].id);
  const added = saved.reduce((sum, list) => sum + list.added, 0);
  const full = saved.some((list) => list.cut) ? ` A playlist holds at most ${LIST_LIMIT}, so the rest was left out.` : '';
  toast(`${added ? `Brought in ${countText(added, added)}.` : 'Nothing new to bring in.'}${full}`);
}

/* A Spotify link that was dropped or pasted. */
async function bringSpotifyLink(id) {
  if (!memory.get('spotify', '')) {
    bringSheet('To bring in a playlist by its link, connect Spotify first. A file works without that.');
    return;
  }
  await bringLists([await spotifyList(id)]);
}

async function forgetKey() {
  try {
    lists.keys = await api('/api/keys', { youtube: '' });
    closeSheet();
    runTab();
  } catch (e) { toast(e.message); }
}

/* Asks for the host's own Google key, tries it, and goes on looking. */
function youtubeSheet() {
  const key = el('input', { className: 'field', name: 'key', value: lists.keys.youtube, autocomplete: 'off', spellcheck: false, required: true });
  openSheet('Search YouTube for songs', el('div', { className: 'stack' }, el('p', { textContent: 'With a free Google key of your own, Sanguine finds missing songs on YouTube by itself, up to 100 a day. Most well-known songs are only there. Without a key you can still look for each one with DuckDuckGo.' }),
    el('ol', { className: 'steps' },
      step('Switch on ', outLink('YouTube Data API v3', 'https://console.cloud.google.com/apis/library/youtube.googleapis.com'), '. Google may ask you to create a project first.'),
      step('Under ', outLink('Credentials', 'https://console.cloud.google.com/apis/credentials'), ', create an API key and restrict it to YouTube Data API v3.'),
      step('Paste the key here. It stays on this computer.')),
    sheetForm('Save and look', [el('label', {}, 'API key', key)], async () => {
      const text = key.value.trim();
      await askGoogle('videos?part=id&id=aqz-KE-bpKQ', text);
      lists.keys = await api('/api/keys', { youtube: text });
      closeSheet();
      runTab();
      if (lists.open) lookFor([lists.open.id]);
    }), lists.keys.youtube ? linkButton('Forget this key', forgetKey) : ''));
}

/* Songs from Jamendo come without an id too, but only for a few searches a day. */
function jamendoSheet() {
  const key = el('input', { className: 'field', name: 'key', autocomplete: 'off', spellcheck: false, required: true });
  openSheet('More from Jamendo', el('div', { className: 'stack' }, el('p', { textContent: 'Without a Client ID, Jamendo answers about 10 searches a day. With a free one of your own there is plenty.' }),
    el('ol', { className: 'steps' },
      step('Sign up at ', outLink('Jamendo for developers', 'https://devportal.jamendo.com/'), ' and create an app.'),
      step('Paste its Client ID here. It stays on this computer.')),
    sheetForm('Save', [el('label', {}, 'Client ID', key)], async () => {
      const text = key.value.trim();
      await jamendoAsk('limit=1', text);
      lists.keys = await api('/api/keys', { jamendo: text });
      searches.clear();
      closeSheet();
      runTab();
    })));
}

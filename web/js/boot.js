/* Puts the page together. */

function changed() {
  showQueue();
  showPeople();
  showKeys();
  showLikeKey();
  noteJam();
  showSync(deck.blocked);
  $('next').disabled = !mayDrive();
  $('prev').disabled = !mayDrive();
  follow();
  keepTime();
}

function wireShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (sheet.open || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input:not([type=range])')) return;
    if (e.key === ' ' && !e.target.closest('button, a')) { e.preventDefault(); togglePlay(); }
    if (e.key === '/') { e.preventDefault(); $('query').focus(); }
  });
  /* A button pressed with the mouse lets go of the keyboard, or Space would press it again. */
  document.addEventListener('click', (e) => { if (e.detail && !sheet.open) e.target.closest('button')?.blur(); });
}

/* A friend may open the link of a new jam in the tab that still shows the old one. */
function wireLink() {
  window.addEventListener('hashchange', () => {
    const code = location.hash.slice(1).toUpperCase();
    if (code && !room.me.host && room.jam?.code !== code) joinSheet();
  });
}

async function returnToJam() {
  try {
    await syncClock();
    const view = await api('/api/jam/wait?v=0');
    if (!view) return;
    takeJam(view);
    listenToJam();
  } catch { /* the jam ended while this page was closed */ }
}

/* A search through the folders goes on where it was when the page was closed. */
function resumeScan() {
  const { scanning, folders } = room.me;
  if (scanning) scanFolders().catch((e) => toast(e.message));
  else if (folders.length && !shelf.tracks?.length) setFolders(folders);
}

async function loadHost() {
  const [likes] = await Promise.all([api('/api/likes').catch(() => []), ...[loadLibrary, loadLists].map((load) => load().catch((e) => toast(e.message)))]);
  /* Sanguine keeps the newest last. */
  shelf.likes = likes.reverse();
  showLikeKey();
}

async function boot() {
  if (location.pathname === '/spotify') {
    spotifyReturn();
    return;
  }
  for (const wire of [wireDeck, wireShelf, wireQueue, wireSheets, wireShortcuts, wireLink]) wire();
  try {
    room.me = await api('/api/me');
  } catch (e) {
    note(e.message);
    return;
  }
  const { host, num } = room.me;
  document.body.classList.toggle('host', host);
  room.solo = storedQueue();
  changed();
  const back = num ? returnToJam() : null;
  if (host) await loadHost();
  const tab = memory.get('tab', '');
  openTab(tab in PROMPTS && (host || !AT_HAND.includes(tab)) ? tab : host ? 'library' : 'search');
  if (host) resumeScan();
  await back;
  if (!host && !room.jam) joinSheet();
}

boot();

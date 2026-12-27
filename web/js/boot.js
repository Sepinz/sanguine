/* Puts the page together. */

function changed() {
  showQueue();
  showPeople();
  showBeads();
  showKeys();
  showLikeKey();
  noteJam();
  showSync(deck.blocked);
  $('next').disabled = !mayDrive();
  $('prev').disabled = !mayDrive();
  follow();
}

function wireShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (sheet.open || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, button, [role=slider]') && e.key !== 'Escape') return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    if (e.key === '/') { e.preventDefault(); $('query').focus(); }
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

async function boot() {
  if (location.pathname === '/spotify') {
    spotifyReturn();
    return;
  }
  for (const wire of [wireDeck, wireShelf, wireQueue, wireSheets, wireShortcuts]) wire();
  try {
    room.me = await api('/api/me');
  } catch (e) {
    note(e.message);
    return;
  }
  const { host, num } = room.me;
  document.body.classList.toggle('host', host);
  room.solo = { ...emptyQueue, ...memory.get('queue', {}), playing: false };
  changed();
  if (num) await returnToJam();
  if (host) {
    const [likes] = await Promise.all([api('/api/likes').catch(() => []), ...[loadLibrary, loadLists].map((load) => load().catch((e) => toast(e.message)))]);
    shelf.likes = likes;
    showLikeKey();
  }
  const tab = memory.get('tab', host ? 'library' : 'search');
  openTab(host || !AT_HAND.includes(tab) ? tab : 'search');
  if (!host && !room.jam) joinSheet();
}

boot();

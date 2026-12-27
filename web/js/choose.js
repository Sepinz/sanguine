/* The dialog for one song of a playlist: pick where it plays from when it was not found, or when the
   wrong version was. */

const outLink = (text, href) => el('a', { className: 'quiet', href, target: '_blank', rel: 'noopener noreferrer', textContent: text });

function chooseSheet(song) {
  const wish = { list: lists.open.id, song };
  const offers = el('ol', { className: 'rows offers' });
  const state = el('p', { className: 'note', role: 'status' });
  const link = el('input', { className: 'field', name: 'link', autocomplete: 'off', spellcheck: false, required: true });
  const add = (found) => offers.append(...found.map((one) => offerRow(wish, one)));
  const more = lists.keys.youtube ? linkButton('Search YouTube', async () => {
    more.disabled = true;
    try {
      const found = await youtubeSearch(asksFor(song, song.artist), lists.keys.youtube);
      add(found);
      state.textContent = found.length ? '' : 'Nothing on YouTube either.';
    } catch (e) {
      state.textContent = e.message;
      more.disabled = false;
    }
  }) : '';
  openSheet(song.src ? 'Another version' : 'Find this song',
    el('p', { className: 'wanted', textContent: [song.title, song.artist, song.want ? clockText(song.want) : ''].filter(Boolean).join(' · ') }),
    offers, state,
    sheetForm('Use this link', [el('label', {}, 'Paste a YouTube, SoundCloud or Audius link, or drag one here', link)], () => chooseSong(wish, () => linkedSong(link.value.trim()))),
    el('p', { className: 'side' }, outLink('Look on YouTube with DuckDuckGo', duckSearch(asksFor(song, song.artist))), outLink('Look on SoundCloud', duckCloud(asksFor(song, song.artist))), more, linkButton('Remove from the playlist', () => removeWish(wish))));
  lists.choosing = wish;
  offerFree(song, add, state);
}

function offerRow(wish, found) {
  const pick = el('button', { type: 'button', className: 'pick', title: `Use ${found.title}` },
    el('b', { textContent: found.title }), el('span', { textContent: [found.artist, PLACES[found.src]].filter(Boolean).join(' · ') }));
  pick.addEventListener('click', () => chooseSong(wish, () => found).catch((e) => toast(e.message)));
  return el('li', { className: 'row bare' }, pick, el('span', { className: 'dur', textContent: found.dur ? clockText(found.dur) : '' }));
}

async function offerFree(song, add, state) {
  const title = plainTitle(song.title);
  const mine = (shelf.tracks ?? []).filter((track) => plainText(track.title).includes(title)).slice(0, 4);
  add(mine);
  state.textContent = 'Looking on Audius…';
  const free = await audiusSearch(asksFor(song, song.artist.split(/[,;]/)[0])).catch(() => []);
  add(free.slice(0, 6));
  if (state.textContent === 'Looking on Audius…') state.textContent = mine.length || free.length ? '' : 'Nothing in your files or on Audius.';
}

/* The song a pasted or dropped link is about. */
async function linkedSong(text) {
  const link = readLink(text);
  const one = await songBehind(link);
  if (one) return one;
  const [song] = link?.kind === 'audius' ? await audiusLink(link.url) : [];
  if (!song) throw new Error('Use a link to one song on YouTube, SoundCloud or Audius.');
  return song;
}

/* From now on the host's own choice counts, whatever a search that is still going on finds. */
function decided({ list, song }) {
  if (lists.finder?.id === list) lists.finder.chosen.add(song.n);
}

async function chooseSong(wish, find) {
  const { list, song } = wish;
  const found = await find();
  const now = wireWish({ ...song, src: found.src, id: found.id, dur: found.dur, tried: '' });
  decided(wish);
  await changeList(list, 'set', { songs: [now] });
  showWish(list, now);
  noteOpenList();
  closeChoice(wish);
  loadLists().catch(() => {});
}

/* Another dialog may have been opened while a link was looked up. */
function closeChoice(wish) {
  if (lists.choosing === wish) closeSheet();
}

async function removeWish(wish) {
  const { list, song } = wish;
  decided(wish);
  try {
    await changeList(list, 'remove', { songs: [wireWish(song)] });
    await loadLists();
    closeChoice(wish);
    if (lists.open?.id === list) openList(list);
  } catch (e) { toast(e.message); }
}

/* What is queued and playing. Alone, the page keeps the queue itself; in a jam the server does, and
   both have the same shape so the rest of the page need not care. */

const emptyQueue = { items: [], cur: 0, playing: false, next: 1 };
const room = { me: { host: false, num: 0, name: '', folders: [], music: '' }, jam: null, solo: emptyQueue };

const queueNow = () => room.jam ?? room.solo;
const songNow = () => queueNow().items.find((item) => item.uid === queueNow().cur) ?? null;

function soloStep(q, by) {
  const at = q.items.findIndex((item) => item.uid === q.cur) + by;
  const item = q.items[at];
  return { ...q, cur: item?.uid ?? 0, playing: Boolean(item) };
}

/* The same commands the server knows, for listening alone. */
const soloOps = {
  add(q, { item }) {
    const added = { ...item, uid: q.next };
    const items = [...q.items, added];
    return q.cur ? { ...q, items, next: q.next + 1 } : { items, cur: added.uid, playing: true, next: q.next + 1 };
  },
  remove(q, { uid }) {
    const kept = uid === q.cur ? soloStep(q, 1) : q;
    return { ...kept, items: q.items.filter((item) => item.uid !== uid) };
  },
  play: (q) => (q.cur || !q.items.length ? { ...q, playing: Boolean(q.cur) } : { ...q, cur: q.items[0].uid, playing: true }),
  pause: (q) => ({ ...q, playing: false }),
  jump: (q, { uid }) => ({ ...q, cur: uid, playing: true }),
  next: (q) => soloStep(q, 1),
  length: (q, { uid, pos }) => ({ ...q, items: q.items.map((item) => (item.uid === uid ? { ...item, dur: pos } : item)) }),
  ended: (q) => soloStep(q, 1),
  clear: (q) => ({ ...q, items: q.items.filter((item) => item.uid === q.cur) }),
  move(q, { uid, to }) {
    const rest = q.items.filter((item) => item.uid !== uid);
    return { ...q, items: [...rest.slice(0, to), q.items.find((item) => item.uid === uid), ...rest.slice(to)] };
  },
};

function setSolo(queue) {
  room.solo = queue;
  memory.set('queue', { items: queue.items, cur: queue.cur, next: queue.next });
  changed();
}

/* Plays `items` from place `at`, replacing the queue. Only for listening alone. */
function playList(items, at) {
  const from = Math.max(0, Math.min(at - 20, items.length - 200));
  const next = room.solo.next;
  const picked = items.slice(from, from + 200).map((item, i) => ({ ...plain(item), uid: next + i }));
  setSolo({ items: picked, cur: picked[at - from].uid, playing: true, next: next + picked.length });
}

/* Asks for a change. In a jam everybody hears it, so the server decides. */
async function act(op, extra = {}) {
  if (!room.jam) {
    if (op === 'jump' && extra.uid === room.solo.cur) sound.currentTime = 0;
    setSolo(soloOps[op](room.solo, extra));
    return true;
  }
  try {
    takeJam(await api('/api/jam/do', { op, ...extra }));
    return true;
  } catch (e) {
    if (e.status === 410) lostSeat();
    else if (!['ended', 'length'].includes(op)) toast(e.message);
    return false;
  }
}

/* Answers can cross on the way; an older one must not undo a newer one. */
function takeJam(view) {
  if (room.jam && room.jam.code === view.code && view.v < room.jam.v) return;
  const same = room.jam?.code === view.code && room.jam.v === view.v;
  room.jam = view;
  if (!same) changed();
}

let listening = null;
async function listenToJam() {
  listening?.abort();
  const mine = new AbortController();
  listening = mine;
  let failures = 0;
  while (room.jam && !mine.signal.aborted) {
    try {
      const view = await api(`/api/jam/wait?v=${failures ? 0 : room.jam.v}`, undefined, mine.signal);
      if (mine.signal.aborted) return;
      if (!view) return endJam('The jam has ended.');
      if (failures) {
        await syncClock(3);
        showSync(deck.blocked);
      }
      failures = 0;
      takeJam(view);
    } catch (e) {
      if (mine.signal.aborted) return;
      if (e.status === 410) return lostSeat();
      failures += 1;
      showSync('Reconnecting to the jam…');
      await pause(Math.min(8000, 500 * 2 ** failures));
    }
  }
}

async function enterJam(path, body, wanted = () => true) {
  await syncClock();
  const view = await api(path, body);
  if (!wanted()) {
    await api('/api/jam/leave', {});
    return;
  }
  room.jam = view;
  room.me = await api('/api/me');
  memory.set('name', body.name);
  changed();
  listenToJam();
}

/* A phone that slept too long loses its seat; take a new one quietly while the jam goes on. Only
   the server saying so ends a jam: a weak network just means trying again. */
let retaking = false;
async function lostSeat() {
  if (retaking || !room.jam) return;
  retaking = true;
  const { code } = room.jam;
  const wanted = () => room.jam?.code === code;
  for (let tries = 0; wanted(); tries++) {
    try {
      await enterJam('/api/jam/join', { name: memory.get('name', 'Guest'), code }, wanted);
      break;
    } catch (e) {
      if (!wanted()) break;
      if (e.status === 404) endJam('The jam has ended.');
      else if (e.status === 409) endJam(e.message);
      else {
        showSync('Reconnecting to the jam…');
        await pause(Math.min(10000, 500 * 2 ** tries));
      }
    }
  }
  retaking = false;
}

function endJam(text) {
  listening?.abort();
  room.jam = null;
  room.me = { ...room.me, num: 0, code: '' };
  room.solo = { ...room.solo, playing: false };
  if (sheet.open) closeSheet();
  if (text) toast(text);
  changed();
}

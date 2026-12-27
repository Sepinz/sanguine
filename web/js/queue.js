/* The queue under the lists. Rows are kept between changes, so only what moved is touched. */

const queueRows = new Map();
let shownSong = '';

function mayDrive() { return !room.jam || room.me.host || room.jam.open; }

const lengthText = (item) => (isLive(item) ? 'Live' : item.dur ? clockText(item.dur) : '');

function queueRow(item) {
  const by = room.jam ? `Added by ${item.by}` : '';
  const pick = el('button', { type: 'button', className: 'pick', title: 'Play now. Alt and the arrow keys move it.' },
    el('b', { textContent: item.title }), el('span', { textContent: [item.artist, by].filter(Boolean).join(' · ') }));
  pick.addEventListener('click', () => act('jump', { uid: item.uid }));
  pick.addEventListener('keydown', (e) => {
    const step = e.altKey ? { ArrowUp: -1, ArrowDown: 1 }[e.key] : 0;
    if (!step) return;
    e.preventDefault();
    moveSong(item.uid, step);
  });
  const row = el('li', { className: 'row', draggable: true }, pick,
    el('span', { className: 'dur', textContent: lengthText(item) }));
  const drop = el('button', { type: 'button', className: 'act', textContent: '×', ariaLabel: `Remove ${item.title}` });
  drop.addEventListener('click', () => act('remove', { uid: item.uid }));
  row.append(drop);
  row.dataset.uid = item.uid;
  return row;
}

function placeOf(uid) { return queueNow().items.findIndex((item) => item.uid === uid); }

async function moveSong(uid, step) {
  const to = placeOf(uid) + step;
  if (to < 0 || to >= queueNow().items.length) return;
  await act('move', { uid, to });
  queueRows.get(queueId(uid))?.querySelector('.pick').focus();
}

const queueId = (uid) => `${room.jam?.code ?? 'solo'}/${uid}`;

function showQueue() {
  const { items, cur } = queueNow();
  const wanted = new Set(items.map((item) => queueId(item.uid)));
  for (const [id, row] of queueRows) {
    if (wanted.has(id)) continue;
    row.remove();
    queueRows.delete(id);
  }
  const list = $('queue');
  const at = items.findIndex((item) => item.uid === cur);
  items.forEach((item, i) => {
    const id = queueId(item.uid);
    if (!queueRows.has(id)) queueRows.set(id, queueRow(item));
    const row = queueRows.get(id);
    const length = row.querySelector('.dur');
    if (length.textContent !== lengthText(item)) length.textContent = lengthText(item);
    row.classList.toggle('current', i === at);
    row.classList.toggle('played', i < at);
    if (item.uid === cur) row.setAttribute('aria-current', 'true');
    else row.removeAttribute('aria-current');
    if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
  });
  if (at >= 0 && queueId(cur) !== shownSong) list.scrollTop = list.children[at].offsetTop - list.offsetTop;
  shownSong = queueId(cur);
  $('queueEmpty').hidden = items.length > 0;
  $('clear').hidden = items.length < 2 || !mayDrive();
}

function showPeople() {
  const members = room.jam?.members ?? [];
  $('people').replaceChildren(...members.map((m) => el('li', { className: m.num === room.me.num ? 'me' : '', textContent: m.num === room.me.num ? `${m.name} (you)` : m.name })));
  $('people').hidden = !room.jam;
  $('jamButton').textContent = room.jam ? `Jam ${room.jam.code}` : room.me.host ? 'Start a jam' : 'Join a jam';
}

function wireQueue() {
  let held = 0;
  const list = $('queue');
  list.addEventListener('dragstart', (e) => {
    held = Number(e.target.closest?.('.row')?.dataset.uid ?? 0);
    e.dataTransfer.effectAllowed = 'move';
  });
  list.addEventListener('dragover', (e) => { if (held) e.preventDefault(); });
  list.addEventListener('drop', (e) => {
    e.preventDefault();
    const over = Number(e.target.closest('.row')?.dataset.uid ?? 0);
    if (held && over && held !== over) act('move', { uid: held, to: placeOf(over) });
    held = 0;
  });
  list.addEventListener('dragend', () => { held = 0; });
  $('clear').addEventListener('click', () => act('clear'));
}

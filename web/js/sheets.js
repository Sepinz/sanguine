/* The jam dialogs: start one, join one, and look after one. */

const sheet = $('sheet');

/* Whatever song the last dialog was about, a new one is not about it any more. */
function openSheet(title, ...body) {
  lists.choosing = null;
  $('sheetTitle').textContent = title;
  $('sheetBody').replaceChildren(...body);
  if (!sheet.open) sheet.showModal();
}
const closeSheet = () => sheet.close();

function nameField() {
  return el('input', { className: 'field', name: 'name', value: memory.get('name', ''), maxLength: 24, autocomplete: 'nickname', required: true });
}

function sheetForm(button, fields, run) {
  const go = el('button', { className: 'solid', textContent: button });
  const wrong = el('p', { className: 'note', role: 'alert' });
  const form = el('form', {}, ...fields, go, wrong);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true;
    wrong.textContent = '';
    try { await run(); } catch (problem) { wrong.textContent = problem.message; } finally { go.disabled = false; }
  });
  return form;
}

function startSheet() {
  const name = nameField();
  const online = el('input', { type: 'checkbox', checked: true });
  openSheet('Start a jam', sheetForm('Start', [
    el('p', { textContent: 'Everyone hears the same song at the same moment, and anyone can add to the queue.' }),
    el('label', {}, 'Your name', name),
    el('label', { className: 'check' }, online, 'Make a link that works over the internet'),
    el('p', { className: 'hint', textContent: 'The link is temporary and runs through Cloudflare. Friends can only hear what is in the queue, and it closes when the jam ends.' }),
  ], async () => {
    const { items, cur, playing } = room.solo;
    const at = Math.max(0, items.findIndex((item) => item.uid === cur));
    const pos = isLive(songNow()) ? 0 : Math.round(playhead());
    await enterJam('/api/jam/new', { name: name.value, items: cur ? items.slice(at, at + 100).map(plain) : [], pos, playing });
    if (online.checked) await api('/api/share', { on: true }).catch((e) => toast(e.message));
    jamSheet();
  }));
}

function joinSheet() {
  const name = nameField();
  const fromLink = location.hash.slice(1).toUpperCase();
  const code = el('input', { className: 'field', name: 'code', value: fromLink, maxLength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, required: true });
  openSheet('Join the jam', sheetForm('Join', [
    el('label', {}, 'Your name', name),
    el('label', {}, 'Jam code', code),
  ], async () => {
    deck.blocked = '';
    await enterJam('/api/jam/join', { name: name.value, code: code.value.trim() });
    closeSheet();
  }));
  (memory.get('name', '') ? code : name).focus();
}

const jamLink = (share) => {
  const base = share.url || share.lan || (room.me.host ? '' : location.origin);
  return base ? `${base}/#${room.jam.code}` : '';
};

/* What the host sees while the jam runs. The link takes a few seconds, so it fills in by itself. */
async function jamSheet() {
  const place = el('div', { className: 'stack' });
  const open = el('input', { type: 'checkbox', checked: room.jam.open, disabled: !room.me.host });
  open.addEventListener('change', () => act('open', { open: open.checked }));
  openSheet(room.me.host ? 'Your jam' : 'This jam', el('div', { className: 'stack' },
    el('p', { className: 'code', textContent: room.jam.code }), place,
    el('label', { className: 'check' }, open, 'Everyone can pause, skip and reorder'),
    el('button', { className: 'quiet leave', type: 'button', textContent: room.me.host ? 'End the jam for everyone' : 'Leave the jam', onclick: leaveJam })));
  if (!room.me.host) return showLink(place, { url: '', lan: '', error: '', wanted: false });
  while (sheet.open && room.jam && place.isConnected) {
    const share = await api('/api/share').catch(() => null);
    if (share) showLink(place, share);
    if (!share?.wanted || share.url) return undefined;
    await pause(800);
  }
  return undefined;
}

function showLink(place, share) {
  const link = jamLink(share);
  const online = linkButton(share.error ? 'Try again' : 'Make a link for the internet', async () => {
    await api('/api/share', { on: true }).catch((e) => toast(e.message));
    jamSheet();
  });
  if (share.wanted && !share.url) return place.replaceChildren(el('p', { className: 'hint', textContent: 'Making the link. This takes a few seconds…' }));
  if (!link) return place.replaceChildren(el('p', { className: 'hint', textContent: share.error || 'Only this computer can join right now.' }), online);
  const copy = el('button', { className: 'solid', type: 'button', textContent: 'Copy link' });
  copy.addEventListener('click', async () => {
    const done = await navigator.clipboard?.writeText(link).then(() => true, () => false);
    toast(done ? 'Link copied. Send it to your friends.' : 'Select the link and copy it.');
  });
  return place.replaceChildren(el('p', { className: 'link', textContent: link }), copy,
    ...(share.url || !room.me.host ? [] : [el('p', { className: 'hint', textContent: share.error || 'This link works on your home network.' }), online]));
}

async function leaveJam() {
  const host = room.me.host;
  try {
    await api('/api/jam/leave', {});
    closeSheet();
    endJam(host ? 'The jam has ended.' : 'You left the jam.');
  } catch (e) {
    toast(e.message);
  }
}

function wireSheets() {
  $('sheetClose').addEventListener('click', closeSheet);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
  $('jamButton').addEventListener('click', () => {
    if (room.jam) jamSheet();
    else if (room.me.host) startSheet();
    else joinSheet();
  });
}

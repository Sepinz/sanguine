/* The rim: the line around the record that shows and moves the playhead. */

/* Everybody in the jam rides the playhead as a bead, you first. */
function showBeads() {
  const others = (room.jam?.members ?? []).filter((m) => m.num !== room.me.num);
  const riders = [{ name: room.me.name || 'You', me: true }, ...others].slice(0, 24);
  $('beads').replaceChildren(...riders.map((rider, i) => {
    const bead = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    const name = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    name.textContent = rider.name;
    bead.append(name);
    for (const [k, v] of Object.entries({ cx: 200, cy: 12, r: rider.me ? 10 : 8, transform: `rotate(${-i * 7} 200 200)`, class: rider.me ? 'bead me' : 'bead' })) bead.setAttribute(k, v);
    return bead;
  }));
}

function rimPart(event) {
  const box = $('rim').getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  return ((Math.atan2(x, -y) / (2 * Math.PI)) + 1) % 1;
}

function wireRim() {
  const slider = $('rim');
  const usable = () => songLength(songNow()) > 0 && mayDrive();
  const drag = (e) => {
    deck.preview = rimPart(e) * songLength(songNow());
    showTime(deck.preview);
  };
  slider.addEventListener('pointerdown', (e) => {
    if (!usable() || !e.target.matches('circle')) return;
    slider.setPointerCapture(e.pointerId);
    deck.held = true;
    drag(e);
  });
  slider.addEventListener('pointermove', (e) => { if (deck.held) drag(e); });
  slider.addEventListener('pointerup', () => {
    if (!deck.held) return;
    deck.held = false;
    seekTo(deck.preview);
  });
  slider.addEventListener('pointercancel', () => { deck.held = false; deck.preview = null; });
  slider.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 5000, ArrowUp: 5000, ArrowLeft: -5000, ArrowDown: -5000, PageUp: 30000, PageDown: -30000, Home: -Infinity, End: Infinity }[e.key];
    if (!step || !usable()) return;
    e.preventDefault();
    nudge(step);
  });
}

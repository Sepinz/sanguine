'use strict';
/* Small helpers shared by the rest of the page. Text always goes in as text, never as HTML. */

const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter((kid) => kid !== null && kid !== undefined));
  return node;
}

function clockText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/* Shown again each time, so that it lands above a dialog that opened after it. */
let toastTimer = 0;
function toast(text) {
  const box = $('toast');
  box.textContent = text;
  box.hidePopover();
  box.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.hidePopover(), 4200);
}

/* One request to Sanguine itself. Failures carry the server's own words and the status. */
async function api(path, body, signal) {
  const options = body === undefined ? { signal } : {
    method: 'POST', signal, body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Sanguine': '1' },
  };
  const answer = await fetch(path, options).catch((e) => {
    if (e.name === 'AbortError') throw e;
    throw Object.assign(new Error('Sanguine is not answering. Is it still running?'), { status: 0 });
  });
  if (answer.status === 204) return null;
  const data = await answer.json().catch(() => undefined);
  if (answer.ok && data === undefined) throw Object.assign(new Error('The answer was cut off. Try again.'), { status: 0 });
  if (!answer.ok) {
    throw Object.assign(new Error(data?.message ?? 'That did not work.'), { status: answer.status });
  }
  return data;
}

/* The host's clock, estimated from the quickest of a few round trips. */
let clockOffset = 0;
const serverNow = () => performance.now() + clockOffset;
async function syncClock(rounds = 6) {
  let best = Infinity;
  let found = clockOffset;
  for (let i = 0; i < rounds; i++) {
    const from = performance.now();
    const { now } = await api('/api/time');
    const to = performance.now();
    if (to - from < best) {
      best = to - from;
      found = now + best / 2 - to;
    }
  }
  clockOffset = found;
}

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/* Remembers small things between visits. Private windows may refuse, which is fine. */
const memory = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`sanguine.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`sanguine.${key}`, JSON.stringify(value)); } catch { /* storage is off */ }
  },
};

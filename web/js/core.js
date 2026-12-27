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

/* Leaves the page alone when nothing would change. Answers whether it did. */
function setText(node, text) {
  if (node.textContent === text) return false;
  node.textContent = text;
  return true;
}

/* An address, or nothing when `text` is not one. */
function asUrl(text) {
  try { return new URL(text); } catch { return null; }
}

/* Letters that stay apart from the plain ones even without their accents. */
const ODD_LETTERS = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th' };
/* For searching: small letters without accents, so that "bjork" finds "Björk". */
function fold(text) {
  const low = text.toLowerCase();
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\x7f]/.test(low)) return low;
  return low.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[øæœßłđðþ]/g, (letter) => ODD_LETTERS[letter]);
}

/* Shown again each time, so that it lands above a dialog that opened after it. Older browsers have no
   popovers and show it in its place on the page. */
let toastTimer = 0;
function toast(text) {
  const box = $('toast');
  box.textContent = text;
  box.hidden = false;
  box.hidePopover?.();
  box.showPopover?.();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidePopover?.();
    box.hidden = true;
  }, 4200);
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

/* The host's clock, estimated from the quickest of a few round trips. Two clocks drift apart by a few
   milliseconds a minute, so it is asked for again now and then. */
const CLOCK_KEEP_MS = 300000;
const CLOCK_CLOSE_MS = 4;
let clockOffset = 0;
let clockAt = -Infinity;
const serverNow = () => performance.now() + clockOffset;
async function syncClock(rounds = 6) {
  let best = Infinity;
  let found = clockOffset;
  clockAt = performance.now();
  for (let i = 0; i < rounds && best > CLOCK_CLOSE_MS; i++) {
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

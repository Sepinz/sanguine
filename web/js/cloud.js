/* SoundCloud songs play in SoundCloud's own player, steered by messages like YouTube's. To the deck it
   behaves like an <audio>. It is built only when a SoundCloud song is about to play, and put away
   after a rest. */

const CLOUD = 'https://w.soundcloud.com';
const CLOUD_READY_MS = 15000;
const CLOUD_REST_MS = 120000;
/* Reports of an old state may still be on their way when a new one was asked for. */
const CLOUD_SETTLE_MS = 600;
const CLOUD_START_MS = 6000;
const CLOUD_SEEK_MS = 3000;

class Cloud extends EventTarget {
  #frame = null;
  #ready = false;
  #started = false;
  #wanted = false;
  #ended = false;
  #id = '';
  /* Whether this is the player in use, although it is not built or was put away. */
  #idle = false;
  #startAt = 0;
  #seen = { time: 0, stamp: 0 };
  #movedAt = -Infinity;
  #toldAt = -Infinity;
  #seekEnd = 0;
  #level = 100;
  #timers = {};
  duration = NaN;
  live = false;
  error = null;
  /* The player has one speed only, so this is taken and ignored. */
  playbackRate = 1;

  constructor(box) {
    super();
    this.box = box;
    window.addEventListener('message', (e) => this.#hear(e));
  }

  open(id) {
    this.close();
    Object.assign(this, { duration: NaN, error: null });
    this.#id = id;
    this.#idle = true;
    this.#startAt = 0;
    this.#seen = { time: 0, stamp: 0 };
    this.#ended = false;
    this.#showStill();
  }

  prepare() {
    clearTimeout(this.#timers.rest);
    if (!this.#frame) this.#build();
  }

  /* The song's picture, while there is no player. */
  async #showStill() {
    const id = this.#id;
    const [picture] = await artUrls({ src: 'soundcloud', id }).catch(() => []);
    if (picture && id === this.#id && this.#idle && !this.#frame) this.box.replaceChildren(el('img', { alt: '', src: picture, referrerPolicy: 'no-referrer' }));
  }

  close() {
    if (this.#idle && !this.#frame) this.box.replaceChildren();
    this.#idle = false;
    for (const timer of Object.values(this.#timers)) clearTimeout(timer);
    this.#frame?.remove();
    this.#frame = null;
    this.#ready = false;
    this.#started = false;
    this.#wanted = false;
    this.#movedAt = -Infinity;
  }

  load() { this.open(this.#id); }

  async play() {
    if (this.#ended) this.currentTime = 0;
    this.#wanted = true;
    this.#ended = false;
    this.#toldAt = performance.now();
    this.prepare();
    if (!this.#ready) return;
    this.#ask('play');
    clearTimeout(this.#timers.start);
    this.#timers.start = setTimeout(() => { if (this.#wanted && !this.#started) this.dispatchEvent(new Event('blocked')); }, CLOUD_START_MS);
  }

  pause() {
    this.#wanted = false;
    this.#toldAt = performance.now();
    if (this.#ready) this.#ask('pause');
    clearTimeout(this.#timers.rest);
    if (this.#frame) this.#timers.rest = setTimeout(() => this.#putAway(), CLOUD_REST_MS);
  }

  /* Gives the memory back, keeping the place in the song. */
  #putAway() {
    this.#startAt = this.#seen.time;
    this.close();
    this.#idle = true;
    this.#showStill();
  }

  get paused() { return !this.#wanted; }
  get ended() { return this.#ended; }
  get seeking() { return performance.now() < this.#seekEnd; }
  get readyState() { return this.#started && performance.now() - this.#movedAt < 1200 ? 4 : 1; }

  get currentTime() {
    if (this.readyState < 4 || this.seeking || !this.#wanted) return this.#seen.time;
    return this.#seen.time + (performance.now() - this.#seen.stamp) / 1000;
  }

  /* The player only seeks in a song that has begun. */
  set currentTime(seconds) {
    this.#seen = { time: seconds, stamp: performance.now() };
    this.#ended = false;
    if (!this.#started) {
      this.#startAt = seconds;
      return;
    }
    this.#seekEnd = performance.now() + CLOUD_SEEK_MS;
    this.#ask('seekTo', Math.round(seconds * 1000));
  }

  set volume(part) {
    this.#level = Math.round(part * 100);
    if (this.#ready) this.#ask('setVolume', this.#level);
  }

  #build() {
    const settings = new URLSearchParams({ url: `https://api.soundcloud.com/tracks/${this.#id}`, visual: true, auto_play: false, show_comments: false, hide_related: true, show_reposts: false, show_teaser: false });
    this.#frame = el('iframe', { title: 'SoundCloud song', allow: 'autoplay; encrypted-media', src: `${CLOUD}/player/?${settings}` });
    this.box.replaceChildren(this.#frame);
    this.#timers.ready = setTimeout(() => this.#fail('SoundCloud is not answering.'), CLOUD_READY_MS);
  }

  #ask(method, value) { this.#frame?.contentWindow?.postMessage(JSON.stringify({ method, value }), CLOUD); }

  #hear(e) {
    if (!this.#frame || e.source !== this.#frame.contentWindow || e.origin !== CLOUD) return;
    let news;
    try { news = JSON.parse(e.data); } catch { return; }
    if (news.method === 'ready') this.#begin();
    else if (news.method === 'getDuration') this.#learnLength(news.value);
    else if (news.method === 'playProgress') this.#noteTime(news.value?.currentPosition / 1000);
    else if (news.method === 'play') this.#heardPlay();
    else if (news.method === 'pause') this.#heardPause();
    else if (news.method === 'finish') this.#finish();
    else if (news.method === 'error') this.#fail('SoundCloud could not play that song.');
  }

  #begin() {
    if (this.#ready) return;
    this.#ready = true;
    clearTimeout(this.#timers.ready);
    for (const name of ['play', 'pause', 'finish', 'playProgress', 'error']) this.#ask('addEventListener', name);
    this.#ask('setVolume', this.#level);
    this.#ask('getDuration');
    if (this.#wanted) this.play();
  }

  #learnLength(ms) {
    if (!(ms > 0)) return;
    this.duration = ms / 1000;
    this.dispatchEvent(new Event('loadedmetadata'));
  }

  #noteTime(time) {
    if (!Number.isFinite(time)) return;
    if (!this.#started) this.#start();
    if (this.seeking) {
      if (Math.abs(time - this.#seen.time) > 2) return;
      this.#seekEnd = 0;
    }
    const now = performance.now();
    if (time > this.#seen.time) this.#movedAt = now;
    this.#seen = { time, stamp: now };
  }

  #start() {
    this.#started = true;
    clearTimeout(this.#timers.start);
    this.#ask('setVolume', this.#level);
    if (!(this.duration > 0)) this.#ask('getDuration');
    if (this.#startAt > 0) this.currentTime = this.#startAt;
    this.#startAt = 0;
    this.dispatchEvent(new Event('playing'));
  }

  /* Play or pause was pressed in the player itself, unless it only answers what was just asked. */
  #heardPlay() {
    if (this.#wanted) return;
    if (performance.now() - this.#toldAt < CLOUD_SETTLE_MS) this.#ask('pause');
    else this.dispatchEvent(new Event('pressed'));
  }

  #heardPause() {
    clearTimeout(this.#timers.settle);
    const from = performance.now();
    this.#timers.settle = setTimeout(() => {
      if (!this.#wanted || this.#ended || this.seeking || this.#movedAt > from) return;
      this.#wanted = false;
      this.dispatchEvent(new Event('pause'));
    }, CLOUD_SETTLE_MS);
  }

  #finish() {
    this.#ended = true;
    this.#wanted = false;
    this.dispatchEvent(new Event('ended'));
  }

  #fail(text) {
    this.close();
    this.error = { message: text };
    this.dispatchEvent(new Event('error'));
  }
}

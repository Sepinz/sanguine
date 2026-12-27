/* YouTube songs play in YouTube's own no-cookie player, the one behind DuckDuckGo's Duck Player. It
   is steered by messages, so none of YouTube's code runs in this page. To the deck it behaves like
   an <audio>: the same names, the same events. Ads, when YouTube shows one, are left alone.

   YouTube has no sound without its picture and allows no player under 200 by 200, so it gets exactly
   that. It is by far the heaviest thing here: it is built only when a YouTube song is about to play,
   and put away after a rest. */

const TUBE = 'https://www.youtube-nocookie.com';
const TUBE_ENDED = 0;
const TUBE_PLAYING = 1;
const TUBE_PAUSED = 2;
const TUBE_BUFFERING = 3;
const TUBE_NEW = -1;
/* Reports of an old state may still be on their way when a new one was asked for. */
const TUBE_SETTLE_MS = 500;
const TUBE_READY_MS = 15000;
const TUBE_REST_MS = 120000;
/* A video that was turned to but not asked to play soon is not going to. */
const TUBE_IDLE_MS = 2000;
const TUBE_LIVE_EDGE_S = 1e9;
const TUBE_SEEK_MS = 4000;
/* The smallest change of speed the player takes. */
const TUBE_RATE_STEP = 0.05;
const TUBE_TROUBLE = {
  100: 'That video was removed or is private.',
  101: 'That video cannot be played outside YouTube.',
  150: 'That video cannot be played outside YouTube.',
};

class Tube extends EventTarget {
  #frame = null;
  #ready = false;
  #loaded = false;
  /* Whether the player has begun to speak of this video, and no longer of the one before. */
  #known = false;
  /* Whether it was told to stop and has not done so yet. */
  #stopping = false;
  #id = '';
  #state = TUBE_NEW;
  #wanted = false;
  #startAt = 0;
  #seen = { time: 0, stamp: 0 };
  #movedAt = -Infinity;
  #seekEnd = 0;
  #level = 100;
  #rate = 1;
  #timers = {};
  duration = NaN;
  live = false;
  error = null;

  constructor(box) {
    super();
    this.box = box;
    window.addEventListener('message', (e) => this.#hear(e));
  }

  /* Turns to the video `id`. Nothing of YouTube but a small still is loaded until it is to play. */
  open(id) {
    clearTimeout(this.#timers.settle);
    Object.assign(this, { duration: NaN, live: false, error: null });
    this.#id = id;
    this.#state = TUBE_NEW;
    this.#wanted = false;
    this.#loaded = false;
    this.#known = false;
    this.#stopping = false;
    this.#startAt = 0;
    this.#seen = { time: 0, stamp: 0 };
    this.#movedAt = -Infinity;
    this.#seekEnd = 0;
    this.playbackRate = 1;
    if (this.#ready) this.#ask('stopVideo');
    if (!this.#frame) this.#showStill();
    this.#rest(TUBE_IDLE_MS);
  }

  /* Gets the player ready for a song that starts in a moment. */
  prepare() {
    clearTimeout(this.#timers.rest);
    if (!this.#frame) this.#build();
  }

  close() {
    for (const timer of Object.values(this.#timers)) clearTimeout(timer);
    this.box.replaceChildren();
    this.#frame = null;
    this.#loaded = false;
    this.#known = false;
    this.#stopping = false;
    this.#ready = false;
    this.#wanted = false;
    this.#rate = 1;
  }

  async play() {
    this.#wanted = true;
    this.#stopping = false;
    this.prepare();
    if (!this.#ready) return;
    if (this.#loaded) this.#ask('playVideo');
    else this.#ask('loadVideoById', { videoId: this.#id, startSeconds: this.#startAt });
    this.#loaded = true;
  }

  pause() {
    if (this.#ready && this.#loaded && (this.#wanted || this.#state !== TUBE_PAUSED)) {
      this.#stopping = true;
      this.#ask('pauseVideo');
    }
    this.#wanted = false;
    this.#rest(TUBE_REST_MS);
  }

  #rest(after) {
    clearTimeout(this.#timers.rest);
    if (this.#frame) this.#timers.rest = setTimeout(() => this.#putAway(), after);
  }

  /* Gives the memory back, keeping the place in the song. */
  #putAway() {
    this.#startAt = this.live ? 0 : this.#seen.time;
    this.#state = TUBE_NEW;
    this.close();
    this.#showStill();
  }

  #showStill() {
    this.box.replaceChildren(el('img', { alt: '', src: youtubeArt(this.#id)[0], referrerPolicy: 'no-referrer' }));
  }

  load() {
    this.open(this.#id);
  }

  get paused() { return !this.#wanted; }
  get ended() { return this.#state === TUBE_ENDED; }
  get seeking() { return performance.now() < this.#seekEnd; }
  /* An ad or a slow connection holds the video still; only a moving one can be compared to the jam. */
  get readyState() { return this.#state === TUBE_PLAYING && performance.now() - this.#movedAt < 1200 ? 4 : 1; }

  get currentTime() {
    if (this.readyState < 4 || this.seeking) return this.#seen.time;
    return this.#seen.time + ((performance.now() - this.#seen.stamp) / 1000) * this.#rate;
  }

  /* Seeking a video that has not begun would start it, so that waits for the first play. */
  set currentTime(seconds) {
    this.#seen = { time: seconds, stamp: performance.now() };
    if (!this.#loaded) {
      this.#startAt = seconds;
      return;
    }
    this.#seekEnd = performance.now() + TUBE_SEEK_MS;
    if (this.ended && !this.#wanted) this.#stopping = true;
    this.#ask('seekTo', seconds, true);
  }

  get playbackRate() { return this.#rate; }
  set playbackRate(wanted) {
    const rate = 1 + Math.sign(wanted - 1) * TUBE_RATE_STEP;
    if (rate === this.#rate) return;
    this.#rate = rate;
    if (this.#ready) this.#ask('setPlaybackRate', rate);
  }

  set volume(part) {
    this.#level = Math.round(part * 100);
    if (this.#ready) this.#ask('setVolume', this.#level);
  }

  #build() {
    const settings = new URLSearchParams({ enablejsapi: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin });
    this.#frame = el('iframe', { title: 'YouTube video', allow: 'autoplay; encrypted-media; picture-in-picture', referrerPolicy: 'strict-origin-when-cross-origin', src: `${TUBE}/embed/${encodeURIComponent(this.#id)}?${settings}` });
    this.#frame.addEventListener('load', () => this.#greet());
    this.box.append(this.#frame);
    this.#timers.ready = setTimeout(() => this.#fail('YouTube is not answering.'), TUBE_READY_MS);
  }

  #post(message) {
    this.#frame?.contentWindow?.postMessage(JSON.stringify({ id: 'tube', channel: 'widget', ...message }), TUBE);
  }

  #ask(func, ...args) { this.#post({ event: 'command', func, args }); }

  /* The player answers only once it is listening, so say hello until it does. */
  #greet() {
    clearTimeout(this.#timers.greet);
    if (this.#ready || !this.#frame) return;
    this.#post({ event: 'listening' });
    this.#timers.greet = setTimeout(() => this.#greet(), 200);
  }

  #hear(e) {
    if (!this.#frame || e.source !== this.#frame.contentWindow || e.origin !== TUBE) return;
    let news;
    try { news = JSON.parse(e.data); } catch { return; }
    if (news.event === 'onReady') this.#begin();
    else if (news.event === 'onError') this.#fail(TUBE_TROUBLE[news.info] ?? 'YouTube could not play that video.');
    else if (news.event === 'onAutoplayBlocked') this.dispatchEvent(new Event('blocked'));
    else if (news.info && typeof news.info === 'object') this.#learn(news.info);
  }

  #begin() {
    if (this.#ready) return;
    this.#ready = true;
    clearTimeout(this.#timers.ready);
    for (const name of ['onError', 'onAutoplayBlocked']) this.#ask('addEventListener', name);
    this.#ask('setVolume', this.#level);
    if (this.#wanted) this.play();
  }

  /* A player that never answered is taken away, so the next song gets a new one. */
  #fail(text) {
    if (!this.#ready) {
      this.close();
      this.#showStill();
    }
    this.error = { message: text };
    this.#wanted = false;
    this.dispatchEvent(new Event('error'));
  }

  #learn(info) {
    if (info.videoData?.video_id) this.#known = info.videoData.video_id === this.#id;
    if (!this.#known) return;
    if (info.videoData) this.live = info.videoData.isLive === true;
    if (info.duration > 0 && info.duration !== this.duration) {
      this.duration = info.duration;
      this.dispatchEvent(new Event('loadedmetadata'));
    }
    if (!this.#loaded) return;
    if (this.live && this.#startAt > 0) this.#joinLive();
    if (Number.isFinite(info.currentTime)) this.#noteTime(info.currentTime, info.currentTimeLastUpdated_);
    if (Number.isInteger(info.playerState) && info.playerState !== this.#state) this.#enter(info.playerState);
  }

  /* A place in a live video means nothing later on: go to what is on now. */
  #joinLive() {
    this.#startAt = 0;
    this.#ask('seekTo', TUBE_LIVE_EDGE_S, true);
  }

  #noteTime(time, updated) {
    const now = performance.now();
    const age = Number.isFinite(updated) ? Math.max(0, Math.min(1000, Date.now() - updated * 1000)) : 0;
    if (this.seeking) {
      if (Math.abs(time - this.#seen.time) > 2 || this.#state !== TUBE_PLAYING) return;
      this.#seekEnd = 0;
    }
    if (time > this.#seen.time) this.#movedAt = now;
    this.#seen = { time, stamp: now - age };
  }

  #enter(state) {
    this.#state = state;
    clearTimeout(this.#timers.settle);
    if (state === TUBE_PAUSED) this.#stopping = false;
    if (state === TUBE_ENDED) {
      this.#wanted = false;
      this.dispatchEvent(new Event('ended'));
      return;
    }
    if (state === TUBE_PLAYING) this.dispatchEvent(new Event('playing'));
    if (state === TUBE_BUFFERING) return;
    this.#timers.settle = setTimeout(() => this.#settle(), TUBE_SETTLE_MS);
  }

  /* Somebody pressed pause or play on the video itself, unless it is still catching up with us. */
  #settle() {
    if (this.#state === TUBE_PAUSED && this.#wanted) {
      this.#wanted = false;
      this.dispatchEvent(new Event('pause'));
    } else if (this.#state === TUBE_PLAYING && !this.#wanted && this.#stopping) {
      this.#ask('pauseVideo');
    } else if (this.#state === TUBE_PLAYING && !this.#wanted) {
      this.#wanted = true;
      this.dispatchEvent(new Event('pressed'));
    }
  }
}

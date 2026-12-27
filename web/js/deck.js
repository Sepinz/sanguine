/* The record: what sounds, the rim that shows and moves the playhead, and keeping in step with a jam. */

const audio = $('audio');
const tube = new Tube($('screen'));
const cloud = new Cloud($('screen'));
const PLAYERS = { youtube: tube, soundcloud: cloud };
/* What plays the current song: the <audio>, or the player of the place it is from. */
let sound = audio;
const START_EARLY_MS = 30;
/* A jump back into step is made over this difference. Each jump doubles it for the current song, so
   a slow connection settles down instead of jumping forever. YouTube's player is slow to jump, so it
   gets a few tries first, each aimed better by what the last one missed. */
const JUMP_OVER_MS = 200;
const JUMP_OVER_MAX_MS = 1600;
const NUDGE_OVER_MS = 35;
/* YouTube's player has one fixed nudge, so it is held until the difference is really gone. */
const TUBE_NUDGE_UNTIL_MS = 12;
const JUMP_REST_MS = 1500;
const TUBE_JUMP_REST_MS = 2500;
const TUBE_TRIES = 3;
const TUBE_LEAD_MAX_MS = 3000;
const PLAY_SHAPE = 'M8 5v14l11-7z';
const PAUSE_SHAPE = 'M7 5h4v14H7zM13 5h4v14h-4z';

/* `ready`: the sound belongs to the current song. `blocked`: why this device is silent although the
   queue plays, or ''. `preview`: where the rim is being moved to, or null. */
const deck = { key: '', load: 0, ready: false, failed: false, blocked: '', waiting: false, jumps: 0, tubeLead: 0, lastJump: 0, lastEnd: 0, told: '', startTimer: 0, preview: null, held: false, seekTimer: 0, badInRow: 0, retries: 0 };

const deckKey = (song) => (song ? `${room.jam?.code ?? 'solo'}/${song.uid}` : '');
/* Radio and live videos have no end and no place to go back to. */
const endless = (song) => isLive(song) || sound.live === true;
const songLength = (song) => (endless(song) ? 0 : song?.dur || (Number.isFinite(sound.duration) ? sound.duration * 1000 : 0));

/* Where the song should be, in milliseconds: the jam's playhead, or simply where the sound is. */
function playhead() {
  const jam = room.jam;
  if (!jam) return sound.currentTime * 1000;
  return jam.playing ? jam.pos + Math.max(0, serverNow() - jam.at) : jam.pos;
}

/* Brings the sound in line with the queue. Safe to call at any time. */
async function follow() {
  const song = songNow();
  if (deckKey(song) !== deck.key) await loadSong(song);
  else steer();
}

async function loadSong(song, retries = 0) {
  const mine = ++deck.load;
  Object.assign(deck, { key: deckKey(song), ready: false, failed: false, preview: null, held: false, jumps: 0, retries });
  clearTimeout(deck.seekTimer);
  clearTimeout(deck.startTimer);
  audio.pause();
  audio.playbackRate = 1;
  sound = PLAYERS[song?.src] ?? audio;
  for (const player of [tube, cloud]) if (player !== sound) player.close();
  if (!song || sound !== audio) {
    audio.removeAttribute('src');
    audio.load();
  }
  showSong(song);
  if (!song) return;
  if (sound !== audio) {
    sound.open(song.id);
    deck.ready = true;
    steer();
    return;
  }
  try {
    const url = await streamUrl(song);
    if (mine !== deck.load) return;
    if (audio.src === new URL(url, location.href).href && !audio.error) audio.currentTime = 0;
    else audio.src = url;
    deck.ready = true;
    steer();
  } catch (e) {
    if (mine === deck.load) songFailed(song, e.message);
  }
}

function hold(why) {
  deck.blocked = why;
  sound.pause();
  showSync(why);
  showKeys();
}

function startSound() {
  if (!sound.paused || deck.blocked || deck.failed) return;
  if (sound.error) sound.load();
  sound.play().catch((e) => { if (e.name === 'NotAllowedError') hold('Press play to hear this.'); });
}

function steer() {
  const song = songNow();
  if (!song || !deck.ready || deckKey(song) !== deck.key) return;
  if (!queueNow().playing) {
    clearTimeout(deck.startTimer);
    deck.failed = false;
    sound.pause();
    if (room.jam && !endless(song)) moveSound(room.jam.pos);
    if (deck.preview === null) showTime(playhead());
    return;
  }
  if (room.jam) keepInStep(room.jam, song);
  else startSound();
}

function moveSound(ms) {
  if (Math.abs(sound.currentTime * 1000 - ms) < 60) return;
  sound.currentTime = ms / 1000;
}

/* The sound has run out but the jam has not moved on: say so again now and then, or go back in if
   somebody moved the playhead. */
function afterEnd(song) {
  if (playhead() < sound.duration * 1000 - 1500) {
    sound.currentTime = playhead() / 1000;
    return;
  }
  if (performance.now() - deck.lastEnd < 3000) return;
  deck.lastEnd = performance.now();
  act('ended', { uid: song.uid });
}

/* Small differences are played away a little faster or slower; only large ones are jumped. */
function keepInStep(jam, song) {
  clearTimeout(deck.startTimer);
  const wait = jam.at - serverNow();
  deck.waiting = wait > START_EARLY_MS;
  if (deck.waiting) {
    sound.pause();
    sound.prepare?.();
    if (!endless(song)) moveSound(jam.pos);
    deck.startTimer = setTimeout(steer, wait - START_EARLY_MS / 2);
    return;
  }
  if (sound.ended && !endless(song)) return afterEnd(song);
  startSound();
  if (endless(song) || sound.paused || sound.seeking || sound.readyState < 3) return;
  const ahead = sound.currentTime * 1000 - playhead();
  const isTube = sound !== audio;
  const tries = Math.max(0, deck.jumps - (isTube ? TUBE_TRIES : 0));
  const jumpOver = Math.min(JUMP_OVER_MAX_MS, JUMP_OVER_MS * 2 ** tries);
  if (Math.abs(ahead) > jumpOver && performance.now() - deck.lastJump > (isTube ? TUBE_JUMP_REST_MS : JUMP_REST_MS)) {
    if (isTube && deck.jumps) deck.tubeLead = Math.max(0, Math.min(TUBE_LEAD_MAX_MS, deck.tubeLead - ahead));
    deck.lastJump = performance.now();
    deck.jumps += 1;
    sound.playbackRate = 1;
    sound.currentTime = (playhead() + (isTube ? deck.tubeLead : 0)) / 1000;
  } else {
    const nudgeOver = isTube && sound.playbackRate !== 1 ? TUBE_NUDGE_UNTIL_MS : NUDGE_OVER_MS;
    sound.playbackRate = Math.abs(ahead) > nudgeOver ? 1 - Math.max(-0.04, Math.min(0.04, ahead / 5000)) : 1;
  }
}

/* One bad song should not end the evening, but a row of them means something is wrong. */
async function songFailed(song, text) {
  const { key, retries } = deck;
  if (isLive(song) && retries < 4) {
    await pause(1500 * (retries + 1));
    if (deck.key === key && queueNow().playing) loadSong(song, retries + 1);
    return;
  }
  toast(text || `“${song.title}” could not be played.`);
  if (!queueNow().playing || deck.failed) return;
  deck.failed = true;
  deck.badInRow += 1;
  if (room.jam && !room.me.host) return;
  if (deck.badInRow > 3) {
    act('pause');
    return;
  }
  await pause(1800);
  if (deck.key === key && queueNow().playing) act('ended', { uid: song.uid });
}

const currentSound = () => {
  const song = songNow();
  return song && deck.ready && deckKey(song) === deck.key ? song : null;
};

/* Listens to all players and ignores the ones that are not in use. */
function onSound(name, run) {
  for (const source of [audio, tube, cloud]) source.addEventListener(name, () => { if (source === sound) run(); });
}

function wireSound() {
  onSound('canplay', steer);
  onSound('loadedmetadata', () => { if (deck.preview === null) showTime(playhead()); });
  onSound('playing', () => { deck.badInRow = 0; deck.retries = 0; });
  onSound('ended', () => {
    const song = currentSound();
    if (!song) return;
    if (isLive(song)) songFailed(song, '');
    else if (room.jam) afterEnd(song);
    else act('ended', { uid: song.uid });
  });
  onSound('error', () => {
    const song = currentSound();
    if (song && sound.error) songFailed(song, sound === audio ? '' : sound.error.message);
  });
  /* A phone call or unplugged headphones pause the sound without asking us, and so does a press on a
     video. */
  onSound('pause', () => {
    if (!currentSound() || !sound.paused || sound.ended || sound.error || deck.blocked || deck.waiting || !queueNow().playing) return;
    if (room.jam) hold('Paused on this device. Press play to come back in.');
    else act('pause');
  });
  onSound('blocked', () => hold('Press play to hear this.'));
  onSound('pressed', videoPressed);
}

/* YouTube and SoundCloud tell how long a song is only once it plays. The host, or whoever added it, passes that on:
   the queue can show it, and the jam can move on when the host's own device is silent. */
function tellLength() {
  const song = currentSound();
  if (sound === audio || !song || song.dur || deck.told === deck.key || sound.live || sound.readyState < 4 || !(sound.duration > 0)) return;
  if (room.jam && !room.me.host && song.who !== room.me.num) return;
  deck.told = deck.key;
  act('length', { uid: song.uid, pos: Math.round(sound.duration * 1000) });
}

/* Play was pressed on the video itself, which counts as our own play key. */
function videoPressed() {
  if (sound === audio || (queueNow().playing && !deck.blocked)) return;
  if (queueNow().playing || mayDrive()) togglePlay();
  else sound.pause();
}

/* Those who may not steer the jam can still silence their own device. */
function togglePlay() {
  const { playing } = queueNow();
  if (deck.blocked) {
    deck.blocked = '';
    deck.jumps = 0;
    showSync('');
    showKeys();
    if (playing) return steer();
  }
  if (playing && !mayDrive()) return hold('Paused on this device only.');
  return act(playing ? 'pause' : 'play');
}

async function seekTo(ms) {
  const length = songLength(songNow());
  if (!length || !mayDrive()) return;
  const pos = Math.round(Math.max(0, Math.min(ms, length - 500)));
  deck.preview = pos;
  showTime(pos);
  if (room.jam) await act('seek', { pos });
  else sound.currentTime = pos / 1000;
  if (!deck.held) deck.preview = null;
}

/* Held arrow keys add up first and are sent once. */
function nudge(ms) {
  const length = songLength(songNow());
  deck.preview = Math.max(0, Math.min((deck.preview ?? playhead()) + ms, length));
  showTime(deck.preview);
  clearTimeout(deck.seekTimer);
  deck.seekTimer = setTimeout(() => seekTo(deck.preview), 250);
}

function goBack() {
  const { items, cur } = queueNow();
  const at = items.findIndex((item) => item.uid === cur);
  if (at < 0) return;
  if (playhead() > 4000 || at === 0) seekTo(0);
  else act('jump', { uid: items[at - 1].uid });
}

/* ---- what the record shows ---- */

/* The record turns once for a new song and then rests: turning all the time would keep the graphics
   card busy for as long as the music plays. */
function turnRecord() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  $('plate').animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: 1600, easing: 'cubic-bezier(.16, 1, .3, 1)' });
}

function showSong(song) {
  $('nowTitle').textContent = song?.title ?? 'Nothing playing';
  $('nowArtist').textContent = song ? song.artist || (isLive(song) ? 'Live radio' : 'Unknown artist') : 'Pick a song to begin.';
  document.title = song ? `${song.title} · Sanguine` : 'Sanguine';
  $('art').hidden = true;
  $('disc').classList.toggle('video', song?.src in PLAYERS);
  $('screen').hidden = !(song?.src in PLAYERS);
  showTime(0);
  if (song) {
    showArt(song);
    turnRecord();
  }
  showSystemControls(song, '');
}

async function showArt(song) {
  const urls = await artUrls(song).catch(() => []);
  if (!urls.length || songNow()?.uid !== song.uid) return;
  const art = $('art');
  art.onload = () => { art.hidden = false; showSystemControls(song, art.src); };
  showPicture(art, urls, () => { art.hidden = true; });
}

function showSystemControls(song, art) {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = song ? new MediaMetadata({ title: song.title, artist: song.artist, artwork: art ? [{ src: art }] : [] }) : null;
}

function showTime(ms) {
  const song = songNow();
  const length = songLength(song);
  const at = length ? Math.min(ms, length) : ms;
  const part = length ? at / length : 0;
  $('timeNow').textContent = sound.live ? '' : clockText(at);
  $('timeAll').textContent = endless(song) ? 'Live' : clockText(length);
  $('rimFill').style.strokeDasharray = `${part * 1000} 1000`;
  $('beads').setAttribute('transform', `rotate(${part * 360} 200 200)`);
  const slider = $('rim');
  slider.classList.toggle('idle', !length);
  slider.setAttribute('aria-valuemax', Math.round(length / 1000));
  slider.setAttribute('aria-valuenow', Math.round(at / 1000));
  slider.setAttribute('aria-valuetext', `${clockText(at)} of ${clockText(length)}`);
}

function showKeys() {
  const playing = queueNow().playing && !deck.blocked;
  document.body.classList.toggle('playing', playing);
  $('playShape').setAttribute('d', playing ? PAUSE_SHAPE : PLAY_SHAPE);
  $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('play').disabled = !mayDrive() && !queueNow().playing;
  $('rim').setAttribute('aria-disabled', String(!mayDrive()));
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}

function showSync(text) {
  $('sync').textContent = text;
  $('sync').hidden = !text;
}

/* ---- hands ---- */

function wireDeck() {
  wireRim();
  wireSound();
  $('play').addEventListener('click', togglePlay);
  $('next').addEventListener('click', () => act('next'));
  $('prev').addEventListener('click', goBack);
  const volume = $('volume');
  const setVolume = () => { audio.volume = tube.volume = cloud.volume = (volume.value / 100) ** 2; };
  volume.value = memory.get('volume', 80);
  setVolume();
  volume.addEventListener('input', () => { setVolume(); memory.set('volume', Number(volume.value)); });
  if ('mediaSession' in navigator) {
    const sounding = () => queueNow().playing && !deck.blocked;
    const hands = { play: () => { if (!sounding()) togglePlay(); }, pause: () => { if (sounding()) togglePlay(); }, nexttrack: () => act('next'), previoustrack: goBack };
    for (const [name, run] of Object.entries(hands)) navigator.mediaSession.setActionHandler(name, run);
  }
  setInterval(() => {
    if (!queueNow().playing) return;
    if (room.jam) steer();
    tellLength();
    if (!document.hidden && deck.preview === null) showTime(playhead());
  }, 250);
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !room.jam) return;
    await syncClock(3).catch(() => {});
    steer();
  });
}

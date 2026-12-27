/* The host's own Spotify account, for the names of the songs in their playlists and nothing more. The
   page signs in with Spotify's way for apps without a secret (PKCE), in a window of Spotify's own. */

const SPOTIFY_LOGIN = 'https://accounts.spotify.com';
const SPOTIFY_API = 'https://api.spotify.com/v1';
const SPOTIFY_SCOPE = 'playlist-read-private';
const SIGN_IN_MS = 300000;
const spotify = { token: '', until: 0 };

const spotifyBack = () => `http://127.0.0.1:${location.port}/spotify`;
const spotifyPage = (id) => `https://open.spotify.com/playlist/${id}`;
const inUrl = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const randomWord = (size) => inUrl(crypto.getRandomValues(new Uint8Array(size)));

function forgetSpotify() {
  memory.set('spotify', '');
  Object.assign(spotify, { token: '', until: 0 });
}

async function askToken(fields) {
  const answer = await fetch(`${SPOTIFY_LOGIN}/api/token`, { method: 'POST', body: new URLSearchParams({ client_id: lists.keys.spotify, ...fields }), signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
    .catch(() => { throw new Error('Spotify is not answering. Try again in a moment.'); });
  const data = await answer.json().catch(() => ({}));
  if (!answer.ok || !data.access_token) {
    if (answer.status < 500) forgetSpotify();
    throw new Error(answer.status < 500 ? 'Spotify wants you to connect again.' : 'Spotify is not answering. Try again in a moment.');
  }
  Object.assign(spotify, { token: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 });
  if (data.refresh_token) memory.set('spotify', data.refresh_token);
}

/* Waits for the window that comes back from Spotify, or for the host to close the dialog. */
function signedIn(state) {
  return new Promise((done, failed) => {
    const line = new BroadcastChannel('sanguine.spotify');
    const end = (finish, value) => {
      line.close();
      clearTimeout(timer);
      sheet.removeEventListener('close', given);
      finish(value);
    };
    // Browsers tell late that a dialog closed, and by then another one may be open.
    const given = () => { if (!sheet.open) end(failed, new Error('Not connected.')); };
    const timer = setTimeout(() => end(failed, new Error('Spotify took too long. Try again.')), SIGN_IN_MS);
    sheet.addEventListener('close', given);
    line.addEventListener('message', ({ data }) => {
      if (data?.state !== state) return;
      if (data.code) end(done, data.code);
      else end(failed, new Error('Spotify did not connect. Press Connect to try again.'));
    });
  });
}

/* The window has to open right away, while the browser still counts it as the host's own click. What is
   shown in it gets no hold of this page. */
async function connectSpotify(client) {
  if (location.hostname !== '127.0.0.1') throw new Error(`Spotify only connects when you open Sanguine at http://127.0.0.1:${location.port}`);
  const shown = window.open('', '_blank', 'width=520,height=780');
  if (!shown) throw new Error('Your browser blocked Spotify\'s window. Allow pop-ups for this page and try again.');
  shown.opener = null;
  try {
    lists.keys = await api('/api/keys', { spotify: client });
    const [verifier, state] = [randomWord(48), randomWord(18)];
    const challenge = inUrl(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const answer = signedIn(state);
    shown.location.replace(`${SPOTIFY_LOGIN}/authorize?${new URLSearchParams({ response_type: 'code', client_id: client, scope: SPOTIFY_SCOPE, redirect_uri: spotifyBack(), state, code_challenge_method: 'S256', code_challenge: challenge })}`);
    await askToken({ grant_type: 'authorization_code', code: await answer, redirect_uri: spotifyBack(), code_verifier: verifier });
  } catch (e) {
    shown.close();
    throw e;
  }
}

/* What the window itself does when Spotify sends it back here. */
function spotifyReturn() {
  const given = new URLSearchParams(location.search);
  const line = new BroadcastChannel('sanguine.spotify');
  line.postMessage({ code: given.get('code') ?? '', state: given.get('state') ?? '' });
  line.close();
  history.replaceState(null, '', '/spotify');
  document.body.replaceChildren(el('p', { className: 'returned', textContent: 'Back to Sanguine. You can close this window.' }));
  window.close();
}

async function spotifyAsk(path, tries = 3) {
  if (Date.now() > spotify.until) await askToken({ grant_type: 'refresh_token', refresh_token: memory.get('spotify', '') });
  const answer = await fetch(`${SPOTIFY_API}/${path}`, { headers: { Authorization: `Bearer ${spotify.token}` }, signal: AbortSignal.timeout(15000), referrerPolicy: 'no-referrer' })
    .catch(() => { throw new Error('Spotify is not answering. Try again in a moment.'); });
  if (answer.ok) return answer.json();
  if (answer.status === 401 && tries) {
    spotify.until = 0;
    return spotifyAsk(path, 0);
  }
  if (answer.status === 429 && tries) {
    await pause(3000);
    return spotifyAsk(path, tries - 1);
  }
  if (answer.status === 404) throw new Error('Spotify does not show that playlist to other apps. Playlists made by Spotify itself cannot be read.');
  if (answer.status === 403) throw new Error('Spotify refused. Your app needs a Premium account, and anyone but its owner must be added under “User Management” in the dashboard.');
  throw new Error(answer.status === 429 ? 'Spotify asks for a break. Try again in a minute.' : 'Spotify is not answering. Try again in a moment.');
}

/* Every page of an answer that comes in pages. */
async function spotifyAll(path, size, limit) {
  const all = [];
  for (let more = true; more && all.length <= limit;) {
    const { items = [], next } = await spotifyAsk(`${path}?limit=${size}&offset=${all.length}`);
    all.push(...items);
    more = Boolean(next) && items.length > 0;
  }
  return all;
}

/* Local files have no length or artist page, but their names are as good as any. Podcasts are left out. */
async function spotifySongs(id) {
  const entries = await spotifyAll(`playlists/${id}/items`, 100, LIST_LIMIT);
  return entries.map((entry) => entry?.item ?? entry?.track).filter((song) => isThing(song) && song.name && song.type !== 'episode')
    .map((song) => ({ title: song.name, artist: (song.artists ?? []).map((a) => a.name).filter(Boolean).join(', '), want: song.duration_ms ?? 0 }));
}

const spotifyEntry = (list) => ({ name: list.name || 'Spotify playlist', count: list.items?.total ?? list.tracks?.total ?? '', from: spotifyPage(list.id), songs: () => spotifySongs(list.id) });

/* Spotify lets people move the playlists they made themselves, not those of others. */
const isOwn = (list, me) => isThing(list) && /^\w+$/.test(list.id ?? '') && (list.owner?.id === me.id || list.collaborative === true);

async function mySpotifyLists() {
  const me = await spotifyAsk('me');
  return (await spotifyAll('me/playlists', 50, 1000)).filter((list) => isOwn(list, me)).map(spotifyEntry);
}

async function spotifyList(id) {
  const [me, list] = [await spotifyAsk('me'), await spotifyAsk(`playlists/${id}`)];
  if (!isOwn(list, me)) throw new Error('That playlist belongs to someone else, and Spotify only lets you move your own. In Spotify, add its songs to a playlist you made, then bring in that one.');
  return spotifyEntry(list);
}

/* Decides whether something that was found is the song that was asked for. The same song is written a
   little differently everywhere, so both are made plain first. What still differs is another song. */

/* Said of other recordings: a song is only taken when both say it, or neither does. */
const VERSIONS = ['live', 'cover', 'covered', 'karaoke', 'instrumental', 'remix', 'rmx', 'flip', 'bootleg', 'remake', 'club mix', 'medley', 'acoustic', 'unplugged', 'sped up', 'speed up', 'slowed', 'nightcore', '8d', 'reverb', 'tribute',
  'demo', 'mashup', 'reaction', 'tutorial', 'lesson', 'bass boosted', '1 hour', '10 hours', 'loop', 'orchestral', 'rehearsal', 'parody', 'teaser', 'trailer', 'type beat', 'taylors version'];
const EXTRA = /\b(?:feat|ft|featuring|with|remaster|remastered|official|video|audio|lyrics?|lyric|visuali[sz]er|explicit|hd|hq|4k|mv|mono|stereo|deluxe|bonus|edit|version|from|soundtrack|prod)\b/;
const EXTRA_END = /(?:^| )(?:remaster(?:ed)?(?: \d{4})?|edit|version|mono|stereo|bonus track|original mix|\d{4} mix)$|^(?:music )?from /;
/* What channels add to an artist's name. */
const CHANNEL_END = /(?:topic|vevo|official|music|channel|tv)$/;
/* Films and shorts around a song can be longer than the song, but not by more than this. */
const FAR_MS = 45000;
const NEAR_MS = 3000;

const plainText = (text) => String(text ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '')
  .replace(/&/g, ' and ').replace(/['’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const closeUp = (text) => plainText(text).replaceAll(' ', '');

function versionsIn(text) {
  const words = ` ${plainText(text)} `;
  return VERSIONS.filter((v) => words.includes(` ${v} `));
}

/* A title without what only describes the release: guests, remasters, "official video". */
function plainTitle(text) {
  const only = (part, extra) => extra.test(plainText(part)) && !versionsIn(part).length;
  const kept = String(text ?? '')
    .replace(/[([]([^)\]]*)[)\]]/g, (_, inside) => (only(inside, EXTRA) ? ' ' : ` ${inside} `))
    .replace(/\s[-–]\s+from\s+["“].*$/i, '')
    .replace(/\s[-–]\s+((?:(?!\s[-–]\s).)+)$/, (all, end) => (only(end, EXTRA_END) ? '' : all))
    .replace(/\s(?:feat|ft)\.?\s.*$/i, '');
  return plainText(kept) || plainText(text);
}

/* What comes before a last " - ", for songs that carry the name of a film. It says less than the whole
   title, so it only counts together with the right length. */
function shortTitle(text) {
  const [, start, end] = String(text ?? '').match(/^(.+)\s[-–]\s(.+)$/) ?? [];
  return start && !versionsIn(end).length ? plainTitle(start) : '';
}

/* Everyone a song is by: the names one by one, and as they are written together. */
function namesOf(artist) {
  const parts = String(artist ?? '').split(/,|;|&|\/|\s(?:feat\.?|ft\.?|x|and|with)\s/i);
  return [...new Set([artist, ...parts].map(plainText).filter(Boolean))];
}

function sameArtist(names, found) {
  const words = ` ${plainText(`${found.artist} ${found.title}`)} `;
  const channel = closeUp(found.artist);
  return !names.length || names.some((name) => words.includes(` ${name} `) || (name.length > 3 && channel.includes(closeUp(name))));
}

/* Whether the place it was found at is the artist's own: their name and nothing else. */
function ownPlace(names, found) {
  const bareName = (text) => closeUp(text).replace(/^(?:the|official)(?=.)/, '');
  const channel = bareName(found.artist);
  const short = channel.replace(CHANNEL_END, '');
  return names.some((name, i) => (i === 0 || name.length > 2) && [channel, short].includes(bareName(name)));
}

/* How well `found` is the wanted `song`, or nothing when it is not that song. */
function judge(song, found) {
  const names = namesOf(song.artist);
  const known = versionsIn(`${song.title} ${song.artist}`);
  const apart = song.want && found.dur ? Math.abs(song.want - found.dur) : null;
  const near = apart !== null && apart <= NEAR_MS;
  const said = ` ${plainText(found.title)} `;
  const title = [plainTitle(song.title), near ? shortTitle(song.title) : ''].find((words) => words && said.includes(` ${words} `));
  if (!title || !sameArtist(names, found)) return null;
  if (apart > FAR_MS || versionsIn(found.title).some((v) => !known.includes(v))) return null;
  const exact = plainTitle(found.title) === title;
  const own = ownPlace(names, found);
  return { exact, own, near, points: exact + own * 2 + near * 3 - (apart ?? FAR_MS / 3) / FAR_MS };
}

/* The best of `list` that is the song at all and that `accept` agrees with. */
function bestOf(song, list, accept) {
  const good = list.map((found) => ({ found, how: judge(song, found) })).filter(({ how }) => how && accept(how));
  return good.sort((a, b) => b.how.points - a.how.points)[0]?.found ?? null;
}

<p align="center">
  <img src="docs/banner.webp" width="100%" alt="Sanguine. A small music player in one file. Friends join and hear the same moment.">
</p>

<p align="center">
  <a href="https://github.com/Sepinz/sanguine/releases/latest"><img src="https://img.shields.io/github/v/release/Sepinz/sanguine?label=download&labelColor=170b0d&color=c42219" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-c42219?labelColor=170b0d" alt="Windows 10 and 11">
  <a href="https://github.com/anomalyco/blood"><img src="https://img.shields.io/badge/server-Blood%200.0.25-c42219?labelColor=170b0d" alt="Server written in Blood 0.0.25"></a>
  <img src="https://img.shields.io/badge/page-plain%20JavaScript-c42219?labelColor=170b0d" alt="Page written in plain JavaScript">
</p>

<p align="center">
  <b><a href="https://github.com/Sepinz/sanguine/releases/latest/download/sanguine.exe">Download for Windows</a></b>
  &nbsp;·&nbsp; <a href="#jams">Jams</a>
  &nbsp;·&nbsp; <a href="#where-the-music-comes-from">Music</a>
  &nbsp;·&nbsp; <a href="#playlists">Playlists</a>
  &nbsp;·&nbsp; <a href="#build-it-yourself">Build it</a>
</p>

Sanguine plays the music on your computer and songs from free catalogs around the web. Start a jam, send the link, and everyone hears the same second of the same song.

It is one 1.7 MB program that uses about 11 MB of memory, and the player opens in the browser you already have. No account and no installer.

![Sanguine playing a song in a jam with four people: the record on the left, the library and the shared queue on the right](docs/jam.webp)

## Get started

1. Download [`sanguine.exe`](https://github.com/Sepinz/sanguine/releases/latest/download/sanguine.exe) and open it. The player opens in your browser.
2. Tell it which folder your music is in, or go straight to **Search**.
3. Close the program's window when you are done.

> [!NOTE]
> The program is not signed, so Windows may warn you the first time. If Windows says `VCRUNTIME140.dll` is missing, install Microsoft's [Visual C++ runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe).

## Jams

<img src="docs/phone.webp" align="right" width="250" alt="A friend in the same jam on a phone">

Press **Start a jam** and send the link. Friends need only a browser, on a computer or a phone.

**In step.** Everyone is a bead on the rim of the record, and pausing, skipping and seeking happen for everybody.

**One queue.** Anyone can add songs, and each song shows who added it. Untick **Everyone can pause, skip and reorder** to keep the controls to yourself.

**Private.** Friends can play only those of your files that are in the queue at that moment. They cannot see your library, your folders or your playlists.

**Temporary.** The internet link runs through Cloudflare's free `cloudflared`, without an account, and closes when the jam ends. Install it once:

```powershell
winget install --id Cloudflare.cloudflared
```

At home you can skip it: start Sanguine with `--lan` and devices on your network can join directly.

<br clear="right">

## Where the music comes from

| Source | What is there |
| --- | --- |
| **Your files** | MP3, FLAC, M4A, Ogg, Opus and WAV |
| **Audius** | Independent artists |
| **Jamendo** | Independent artists. About 10 searches a day, or plenty with a free Client ID of your own |
| **hearthis.at** | DJ sets, remixes and podcasts |
| **Internet Archive** | Concert recordings and albums shared by their artists |
| **Wikimedia Commons** | Classical and historic recordings |
| **Radio Browser** | Internet radio stations. A station may carry its own ads |
| **SoundCloud** | Drag in a song or paste its link. Some songs are previews only |
| **YouTube** | Drag in a video or paste its link |

One search looks through all the catalogs at once. For SoundCloud and YouTube, press **Find it on … with DuckDuckGo** and drag a result onto the page.

<details>
<summary><b>How SoundCloud and YouTube play</b></summary>
<br>

Both play in their own official players, which sit on the record. YouTube uses its no-cookie player, the one behind DuckDuckGo's Duck Player. It may show an ad, some owners do not allow their videos outside YouTube, and it has to stay visible, so it is shown at the smallest size YouTube allows.

These players are the heaviest part of the page by far. They are loaded only while one of their songs plays, and put away two minutes after you pause.

</details>

## Playlists

Open **Playlists** and press **Bring in from Spotify**, or drop a file on the page. Sanguine takes only the song names, then looks for each song in your files, on Audius and on YouTube.

| Bring in | How |
| --- | --- |
| **A Spotify export** | Ask for your "Account data" on Spotify's [privacy page](https://www.spotify.com/account/privacy/) and drop the ZIP on the page |
| **Your Spotify account** | Connect it with a Client ID of your own (steps below) |
| **Any other list** | CSV tables, M3U lists, or text with lines like `Artist - Title` |

Files are read in your browser and sent nowhere.

<details>
<summary><b>Connect your Spotify account</b></summary>
<br>

Create an app on Spotify's [developer dashboard](https://developer.spotify.com/dashboard) with the redirect URI `http://127.0.0.1:7070/spotify`, and paste its Client ID in Sanguine. Spotify asks for Premium for this.

After that you can also paste or drop a link to a playlist. Only your own playlists work; copy the songs of someone else's into one of yours first. Sanguine does not play from Spotify, because its music is licensed for its own player.

</details>

<details>
<summary><b>Find the songs that are missing</b></summary>
<br>

Most well-known songs are not on Audius, so for those you want YouTube.

- **By itself:** with a free Google key of your own, Sanguine looks on YouTube for what is missing. Google allows 100 searches a day for a key, one for each song, and a long playlist can go on the next day. The steps are behind **Look for the other … on YouTube**.
- **By hand:** press **Find** beside a song, then pick an offer, paste a YouTube or SoundCloud link, or drag one in from DuckDuckGo. The **⋯** button does the same for a song that was matched wrongly.

</details>

## Options

| Option | What it does |
| --- | --- |
| `--port 7071` | Uses another port (7070 is the default) |
| `--lan` | Lets devices on your home network join without the internet link. Windows may ask about the firewall |
| `--no-open` | Does not open the browser |
| `--home DIR` | Keeps settings somewhere other than `%USERPROFILE%\.sanguine` |

Settings and playlists stay on your computer, in that folder. A Google key is kept there as plain text, so restrict it to YouTube Data API v3 when you make it. The Spotify sign-in stays in your browser.

## Build it yourself

You need [Blood](https://github.com/anomalyco/blood) 0.0.25, and [Node](https://nodejs.org) for the page's tests. The server is in `src/`, the page is in `web/`, and `build.ps1` puts the page inside the program.

```powershell
./build.ps1
```

```powershell
blood test
```

```powershell
node --test "tests/*.test.mjs"
```

After a fresh checkout, run `./build.ps1 -AssetsOnly` before `blood check` or `blood test`.

<br>

<p align="center"><sub>The songs, artists and covers in the screenshots are made up.</sub></p>

# NNES - Nether NFS Entertainment System (v1.14)

Windows desktop explorer for an NFS media library. Nether-themed, with login, roles (admin / user), multiple servers, filters, posters, IMDb scores and the Rotten Tomatoes audience score (Popcornmeter), real video/audio codecs, subtitle flags and genre colours.

## Coming soon, missing episodes and cast (TMDB, optional)
Add a free TMDB key under Settings to get **Coming soon** (in cinemas, series premieres, release calendar), **Missing episodes** (series on the server compared with what has aired, using SxxEyy numbers in file names) and cast and director. Set your two-letter country for cinema dates (default HR).
This product uses the TMDB API but is not endorsed or certified by TMDB.

## Accounts and security
- Passwords need at least 12 characters; common ones are refused. There is no forced expiry.
- **2FA** (Google Authenticator or similar) and **recovery codes**: click your name at the top right. "Forgot the password" on the sign-in screen uses a recovery code; an admin can also reset another user's password.
- Five wrong tries start a growing wait.
- The sign-in protects the app, not the files: anyone with your Windows account can delete `%APPDATA%\NNES\users.json` (that is also the way back in if every admin is locked out), and the server decides by IP address who may read it.

## Help and bug reports
The **Help** tab holds a short manual and opens pre-filled GitHub issues in your browser.

## NNES score, trailers and Pick me something
- **NNES score** (0-100): 60% IMDb rating (times 10) + 40% Popcornmeter. If only one is known it is used alone and marked `*`. Netherite 85+, Diamond 75+, Gold 65+, Iron 55+, Stone 40+, Wood below. It can be used for sorting and is included in exports.
- **Play trailer** opens the trailer in your web browser: the one MDBList lists, otherwise a YouTube search. NNES plays nothing itself.
- **Pick me something** chooses a random title from what the Library filters show. Higher scores come up more often, and nothing repeats until every title had its turn.

## Audience score (Popcornmeter)
The audience score comes from [MDBList](https://mdblist.com/). Get a free API key there (Preferences, API) and enter it under Settings, Online services. Each score is kept for 7 days and uses your own key only (free: 1000 requests a day, the header chip shows how many are used). Data via MDBList.

## Build the .exe (Windows)
Double-click `build.bat`. It needs Node.js and internet, and produces `dist\NNES-1.9.4.exe` (portable, with MediaInfo inside).

## Run from source
```
npm install
npm start          # fetches MediaInfo first (needs internet), then launches
npm run dist       # builds a portable Windows .exe with MediaInfo included
```
First launch asks you to create the admin account.

## Connecting to the server
**Direct NFS (default)** - NNES talks NFSv3 itself. Nothing to mount, no admin rights, no SSH.
- NFS has no passwords. The server decides by your PC's IP (the export list) and by the UID/GID NNES claims. Leave both at 0 unless the files are not world-readable; `id username` on the server shows a user's IDs.
- The export needs `insecure`, because NNES uses an unprivileged port.
- Kerberos exports (`sec=krb5`) are not supported; NNES says so clearly.

**Windows mount** - alternative that uses Windows "Client for NFS" (drive letter or UNC path).

## Codec detection
NNES reads only the start of each file (or the MP4 header) over NFS and runs **MediaInfo** on that, so no whole files are downloaded. Results are cached.
MediaInfo CLI is BSD-2-Clause licensed and is bundled in the built app (keep its licence file next to the exe). If it is missing, Settings has a "Download MediaInfo" button. ffprobe is used only if found on PATH or set manually (FFmpeg is LGPL/GPL, so it is not bundled).

## Assist
Wrong poster or title (e.g. "300")? As admin, press **Assist** on the card, search, click the right entry. The choice is saved and survives rescans. Each search or pick uses MDBList requests.

## Data
Stored in your user profile: users, servers, metadata cache (poster URLs, not images), probe cache, Assist overrides.

## Title menu (click a title)
Details, Play, and for admins: Find subtitles, Assist and Show in Files. File changes happen only in the Files tab.

## File Manager (v1.14, admins only)
The **Files** tab shows folders, videos and subtitles of the library root: New folder, Rename, Copy, Move, Delete.
- Other files (.nfo, posters, ...) are never listed or picked on their own. They travel with their folder, and Delete names them before you confirm.
- Nothing is overwritten. The extension of a file cannot be changed. Subtitles named like a video can follow it (ticked by default).
- **Recycle bin (v1.15):** Delete moves items to a hidden `.nnes-trash` folder at the library root, with where they came from and who removed them.
  Restore, delete forever or empty it from the Files tab. Nothing is emptied automatically, so it uses space until you do. "Delete permanently"
  skips the bin and asks twice.
- Copying over NFS streams the data through your PC (NFSv3 cannot copy inside the server), so large files take a while. Progress is shown and the copy
  can be stopped. It is written to a hidden `.nnespart` name and renamed only when complete.

### Upload, download and transfers (v1.16)
- **Upload files / Upload folder**, or drag from Windows Explorer onto the list: goes into the open folder. **Download** saves the selection (with subtitles) to a folder on the PC.
- Copies, uploads and downloads run one at a time in the Transfers list, with speed and time left. Nothing is overwritten.
- A stopped or dropped upload or download can be **resumed**, also after restarting NNES. A copy starts again from the beginning.
- Each file is written as `.nnespart` and renamed when complete. In a folder upload, the files finished before a stop stay there.
- Remove an unfinished transfer to delete its half-written file.

### Activity, batch rename, tidy up (v1.17)
- **Activity** lists what was done on this server, by whom (kept in a hidden `.nnes-log` folder, last 300 entries). Renames, moves, new folders, recycled items, batch renames and tidy-ups can be undone; undo never overwrites.
- **Batch rename** proposes "Title (Year)" for the movies in the open folder; edit or untick rows before applying. Video, subtitles and the movie's own folder change together.
- **Tidy up** can put loose movies into their own folders, remove empty folders and move folders without a video to the Recycle bin.

### EAC3 conversion and torrents (v1.18)
Both run on this PC. The helper program is downloaded on first use (FFmpeg LGPL build by BtbN, about 180 MB; aria2, GPL), only when you press Download.
- **Convert to EAC3:** DTS, TrueHD, FLAC and PCM tracks become EAC3 (640 kbps for multichannel); everything else is copied. Atmos/DTS:X effects are lost and 7.1 becomes 5.1.
  Keeps the original by default; "Replace" moves it to the Recycle bin. Needs free space on the PC of about twice the file size.
- **Torrent (off by default, v1.19):** an admin turns it on in Settings after accepting a legal warning. The publisher of NNES provides no content and, to the
  extent the law allows, is not responsible for how the feature is used.
- **Torrent:** magnet links or `.torrent` files that you provide (no search). Downloads to the PC, then uploads only videos and subtitles; no seeding after completion.
  Only download what you have the right to. Peers can see your IP address.


## Themes
Nether, Overworld (light), End, Warden. Pick them in Settings (read-only users see just this Appearance panel).

## Daily limit
Matching a title costs one search (up to four for a hard one); posters and ratings are then fetched 25 titles to a request, and weekly score updates up to 200 to a request. When the limit is reached, loading stops and the rest loads on a later Rescan. Titles that already have data are not requested again.

## Title details
Clicking a title shows plot, director, cast, writers and runtime. With a TMDB key, cast, director and writers are fetched once when you open the title.


## Play button (v1.5)

Click a title, then **Play**. Movies start straight away; for a series you pick the episode.

- **Direct NFS servers:** NNES reads the file over NFS itself and hands your player a private link on `127.0.0.1`
  (only reachable from this PC, random per play, restricted to files of that title). Seeking works. VLC's own NFS plugin and a
  Windows NFS client are not needed, so any player that can open a URL works.
- **Windows mount servers:** the player opens the file on the mapped drive.
- **Player:** VLC is found automatically. Admins can pick another player in Settings > Video player. External subtitle files of the title are passed to VLC.
- **No player installed:** NNES says so and offers *Get VLC*, *Copy stream link* (paste it into any player's "Open network stream"),
  *Choose another player* (admins) and, for mount servers, *Open with the Windows default app*.

**Play troubleshooting.** If your player cannot open the stream link, edit the server and set *Play mode* to *mapped drive* in Settings and fill in *Mapped drive* on the server (for example `Z:`, the drive
where the same share is mounted in Windows). With that mode Play opens the file from that drive, exactly like double-clicking it in Explorer.
The stream server writes a small log to `stream.log` in NNES's data folder (`%APPDATA%\NNES`).

## Free space and export (v1.6)

- **Free space:** a small bar in the header shows how much room is left on the server (NFS FSSTAT, or the drive in mount mode). It turns red under 10% free.
  Some servers cannot report it; the bar is then hidden.
- **Export CSV / HTML:** buttons next to the title count in the Library. They export exactly the titles the current filters show.
  CSV opens in Excel with correct accents. HTML is a single themed page with a filter box and sortable columns, easy to share.
  Both are available to every role, because they only contain what the person can already see.

## SMB shares (v1.7)

Besides direct NFS, a server can be an **SMB share** (Samba or a Windows share). NNES reads it through Windows' own SMB client, so
everything works the same: library, probing, file management, free space, export and Play (the player opens the file from `\\host\share`).

Add a server, choose *SMB (Windows share, Samba)* and fill in host, share name and an optional sub-folder. Press **Connect** in the server list to sign in
(user name and password go straight to Windows' `net use`; NNES never stores the password, and Windows remembers the connection). For a share without login, leave
the user empty. If Windows says it already has a connection to that server with other credentials, run `net use \\host\share /delete` once and connect again.

## Cleanup report (v1.8)

The **Cleanup** tab lists candidates; it never changes anything by itself. Click a row to open the title menu, where admins can jump to the file with Show in Files.

- **Duplicates:** the same title and year more than once (for example 720p and 1080p). Matches by IMDb id when the match is confident, otherwise by name and year.
  The best version is the highest resolution, then the biggest file. The tile shows how much space removing the lesser versions would free.
- **Missing subtitles:** no subtitles at all, no English, or no Croatian. Biggest first. This is the list a future subtitle finder will work from.
- **Biggest titles:** the 25 largest (movies, series or both).
- **Below Full HD:** SD and 720p titles, for upgrades. Titles with no detected quality are not listed.

## Subtitle finder (v1.9)

Admins: open a title and press **Find subtitles**. NNES searches OpenSubtitles.com (searching is free), shows the best English and Croatian candidates, and saves the one you pick next to the video as `<video name>.en.srt` / `.hr.srt` (UTF-8). Works on direct NFS (NNES writes the file over NFS), SMB and mounted drives, wherever this PC has write access.

- **Setup:** Settings > Metadata and tools: paste your OpenSubtitles API key (opensubtitles.com > API consumers). The key stays in NNES's data folder on this PC, never in the code or in git.
- **Quota:** only the Download button spends one of the day's downloads. NNES keeps a counter per identity (the API key on its own, or your account) and trusts OpenSubtitles' own "remaining" figure when it has one. When the limit is used up it stops before calling the server. The limit setting defaults to 5 (API key only) or 20 (signed in).
- **Account limit:** sign in with your OpenSubtitles user name and password (Settings) to use your account's daily limit instead of the API key's. The password goes only to OpenSubtitles. Tick *Remember* to keep it encrypted with your Windows account (so the daily login renews itself); otherwise the login lasts about a day.
- **Matching:** the file's fingerprint (OpenSubtitles hash, read from the start and end of the video) finds subtitles made for your exact release. Results are ranked: exact file, similar release name, trusted uploader, popularity. Machine translations are marked and ranked last.
- **Series:** episodes are searched one by one (season and episode are read from the file name). Each downloaded episode costs one download.
- **Safety:** a subtitle is never overwritten; if the name exists NNES stops before spending a download. If saving fails after a counted download, the retry reuses the downloaded file instead of spending another.

**Subtitle finder troubleshooting.** In Settings, **Test** runs a real (free) search with your API key and checks your account, so it fails exactly when a search would. It shows the stored key's length and first and last two characters so you can compare it with your consumer page. Pasted keys are cleaned of quotes, spaces and invisible characters. If OpenSubtitles rejects a request, NNES says which step it was and writes the server's reply to `opensubs.log` in the data folder (`%APPDATA%\NNES`); the API key is never written to it.

**Saving subtitles on NFS.** Creating a file needs write permission in that movie's folder, which can differ from the library's top folder. NNES checks the folder before spending a download and says so if it cannot write there (fix: set the server's *Access as user ID / group ID* to the folder's owner, see `ls -ln` on the server). A downloaded subtitle is always kept in `subs-cache` on this PC: if saving to the server fails, trying again costs no download, and *Save to this PC...* puts the file anywhere you choose.

**Access identity.** When *Access as user ID / group ID* is left blank, NNES now identifies itself as 4294967294 (-2), the same anonymous identity a Windows NFS drive uses, instead of root (which `root_squash` turns into `nobody`). Set a number there only if your server needs a specific user.

**Languages (v1.11).** NNES knows about 40 languages (`renderer/langs.js`): each has a flag (languages used in many countries show one of them: Spain, Portugal, the Arab League, Israel, Iran). In Settings you tick *Subtitle languages I want* (default English and Croatian/Serbian/Bosnian) and *Audio languages I understand without subtitles*. The first list drives the subtitle search, the flags on cards, the Library filter and the Cleanup filter; the second makes Cleanup and the "no subs" filter skip titles whose audio you understand. Audio language is read from the file (MediaInfo/ffprobe); for untagged files admins can pick it per title (*Audio is ...* in the title menu). Subtitle files are recognised by words like `English`/`Deutsch` anywhere in the name, or by a code (`.de.srt`, `.pt-BR.srt`) at the end. Settings from older versions are converted automatically. Titles scanned before 1.10 are re-read once.


## Install and update (v1.12)

**Installing.** Run `NNES-Setup-<version>.exe` from the Releases page of this repository. A short wizard shows where NNES will be installed (by default in your own user folder, `%LOCALAPPDATA%\Programs\NNES`; the folder can be changed), needs no administrator rights, adds a desktop and Start menu shortcut, and on the last page offers *Run NNES* (untick it to not start the app). Your settings and library cache live in `%APPDATA%\NNES` and are kept when you update or uninstall, and a portable build uses the same folder. The installer is not code-signed, so Windows SmartScreen may say "unknown publisher" the first time: choose *More info*, then *Run anyway*.

**Updating.** NNES looks for a newer release when it starts (Settings: *Updates* can turn that off, and *Update channel* can include pre-releases). If there is one, a green **Update x.y.z** button appears in the header (admins only). Clicking it shows the release notes; *Download the update* fetches it, then *Restart and install* closes NNES, installs silently and starts it again. Nothing is downloaded or installed without that click. The portable `.exe` cannot replace itself, so its button opens the download page instead.

**Releasing (for the maintainer).**
1. Change `version` in `package.json` (for example `1.12.1`), commit and push.
2. `git tag v1.12.1` then `git push origin v1.12.1`.
3. GitHub Actions (`.github/workflows/release.yml`) builds on Windows and publishes the Release with `NNES-Setup-1.12.1.exe`, the portable exe and the update files (`latest.yml`, `.blockmap`). Edit the Release text afterwards: it is what people see as release notes in NNES. A tag with a dash (`v1.13.0-beta.1`) is published as a pre-release, which only people on the beta channel receive.

To build on your own PC instead, run `build.bat`; the files appear in `dist`. A local build does not publish anything.

## Terms of use and disclaimer
NNES manages files on your own server. It contains no content and no torrent search or site lists. Use it only with material you have the right to use;
using it to infringe copyright is not permitted. It is provided "as is". The full terms, also shown by the installer, are in [build/license.txt](build/license.txt).

## Data sources
NNES needs one free key, from [MDBList](https://mdblist.com): posters, matching, ratings, trailers and backdrops. Data via MDBList.
A [TMDB](https://www.themoviedb.org) key is optional and adds cast and director, posters in Assist, Coming soon and missing episodes.
This product uses the TMDB API but is not endorsed or certified by TMDB.

## Platforms, collections and translation
- **Platform filter** and **Collections** use TMDB (your own key). Streaming availability data is provided by **JustWatch**.
- **Translate subtitle** (Files) uses Microsoft Translator with your own Azure key and region. The free F0 tier allows 2 million characters a month.

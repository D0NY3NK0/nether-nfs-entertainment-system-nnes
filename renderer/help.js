'use strict';
/* Help tab (manual, suggestions, bug reports) and the "What's new" window. */
const HELP = [
  ['Getting started', 'An admin adds a server under <b>Settings</b> (direct NFS needs only the address and the export path), then presses <b>Rescan</b>. Titles, sizes and formats come from the files; posters and ratings need a free MDBList key under Settings, Online services.'],
  ['Library', 'Search and filter at the top. Click a title for details, <b>Play</b> and <b>Play trailer</b>. <b>Pick me something</b> chooses from what the filters show. <b>Export</b> saves that list.'],
  ['Platforms and collections', 'The Library <b>Platform</b> filter has two groups: <b>Made by</b> (the series network, or a platform that produced the film) and <b>Streaming in</b> your country. <b>Collections</b> groups film series and adds up the running time of the films you have. Both need a TMDB key.'],
  ['Ratings', '<b>IMDb</b> is the IMDb rating. The popcorn bucket is the Rotten Tomatoes audience score (click "Audience –" to see why one is missing). <b>NNES</b> is 60% IMDb + 40% audience; <b>*</b> means only one of them is known. Its icon shows the tier: Netherite 85+, Diamond 75+, Gold 65+, Iron 55+, Stone 40+, Wood below.'],
  ['Suggestions', 'Titles from your library that suit the time of year (Halloween, Christmas, Easter, summer and so on), and what is popular this week (needs a TMDB key). Season decorations can be changed or turned off under Settings, Appearance.'],
  ['Subtitles and languages', 'Flags show subtitle languages. Set your languages in Settings. Audio you understand counts as not needing subtitles. Admins can search OpenSubtitles from a title\'s details.'],
  ['Files (admins)', 'Move, copy, rename, delete and upload. Deleted items go to the Recycle Bin first. The activity log can undo renames and moves.'],
  ['Coming soon', 'With a TMDB key: films in cinemas, series premieres, a release calendar, and the episodes missing from series on your server. ' + 'This product uses the TMDB API but is not endorsed or certified by TMDB.'],
  ['Playing', 'NNES opens your video player (for example MPC-HC or VLC). Choose it under Settings.'],
  ['Accounts and security', 'Click your name at the top right to change your password, turn on 2FA and make recovery codes. <b>Admins</b> can do everything; <b>users</b> can only browse and play. The sign-in protects this app, not the files on your server: who can reach those is set on the server itself.'],
  ['When something is wrong', 'Check that the PC can reach the server, press <b>Test</b> in the server list, then <b>Rescan</b>. Still stuck? Report a bug below.']
];
function helpView() {
  const v = $('#view');
  v.onclick = null;
  v.innerHTML = `<div class="cols"><section class="panel"><h2>Data sources</h2><p class="brands">${brand('mdblist')} Posters, ratings and trailers: data via MDBList.</p><p class="brands">${brand('tmdb')} Cast, Coming soon and posters. This product uses the TMDB API but is not endorsed or certified by TMDB.</p><p>Streaming availability: JustWatch.</p><p>Subtitles: OpenSubtitles.com. IMDb and Rotten Tomatoes are trademarks of their owners.</p></section>
    <section class="panel"><h2>Manual</h2>${HELP.map(([t, x], i) => `<details${i ? '' : ' open'}><summary><b>${t}</b></summary><p>${x}</p></details>`).join('')}</section>
    <section class="panel"><h2>Suggest or report a bug</h2><form class="form" id="rep">
      <label class="wide">What is it<select name="kind"><option value="bug">Something is broken</option><option value="idea">A suggestion</option></select></label>
      <label class="wide">Short title<input name="title" maxlength="100" required></label>
      <label class="wide">Details<textarea name="text" rows="7" maxlength="3000" required placeholder="What did you do, what did you expect, what happened instead?"></textarea></label>
      <p class="note wide">This opens a filled-in issue on GitHub in your browser. Nothing is sent until you press Submit there, and you need a free GitHub account. <b>Issues are public:</b> leave out names, addresses, passwords and keys.</p>
      <div class="acts wide"><button class="btn primary">Open on GitHub</button><button type="button" class="btn" id="wn">What's new</button></div></form></section></div>`;
  $('#wn').onclick = () => whatsNew(window.NNES_CHANGES);
  $('#rep').onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try { await api.help.report(d.kind, d.title, d.text); toast('Opening GitHub in your browser'); } catch (err) { toast(err.message, true); }
  };
}
function whatsNew(entries) {
  const M = openModal();
  M.set(`${head("What's new")}${entries.map(c => `<h3>Version ${esc(c.v)}</h3><ul>${c.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}`);
}
// after an update: the entries the person has not seen yet, once
async function showNews() {
  try {
    const r = await api.help.seen();
    const num = v => String(v || '0').split('.').reduce((a, n) => a * 1000 + (parseInt(n, 10) || 0), 0);
    if (r.seen === r.version) return;
    const fresh = window.NNES_CHANGES.filter(c => num(c.v) <= num(r.version) && num(c.v) > num(r.seen));
    if (fresh.length) whatsNew(fresh);
    await api.help.markSeen();
  } catch { /* not worth bothering anyone */ }
}

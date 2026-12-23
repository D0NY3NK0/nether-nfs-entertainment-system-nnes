'use strict';
/* What the "What's new" window shows. Newest first; add an entry with every release. */
window.NNES_CHANGES = [
  { v: '1.29.0', items: ['Collections: search, filters, sorting and "Pick me something" for a marathon. Series with a single film are no longer listed, and spin-offs such as Alien: Romulus join their main series.',
    'New Suggestions tab: films for the season or holiday from your library, and what is popular this week.',
    'Season decorations (Settings, Appearance: choose a season or turn them off).', 'The NNES score now sits on the poster.'] },
  { v: '1.28.1', items: ['Removed subtitle translation.'] },
  { v: '1.28.0', items: ['Platform filter in the Library: who made a title and where it streams in your country (needs a TMDB key).',
    'Collections tab: film series with what you have, what is missing and the marathon length.'] },
  { v: '1.27.0', items: ['Installs for all users into Program Files, with DonYenko as publisher.',
    'Windows no longer close when you click beside them: use Close, Cancel or Esc.',
    'Rename and New folder say which characters are not allowed, and stay open.',
    'Text size setting (Settings, Appearance).', 'Flags beside the language headings in the subtitle search.',
    'NNES score: new Wood tier, an icon for every tier, and new limits.'] },
  { v: '1.26.0', items: ['Better matching when the file name leaves out a colon, has a dash instead, or drops the subtitle.', 'Press Rescan once: titles that were not found, or only guessed, are tried again.'] },
  { v: '1.25.1', items: ['Fixed: loading stopped with "MDBList limit reached" when requests came too fast. Requests are now spaced out, and NNES waits and continues by itself.'] },
  { v: '1.25.0', items: ['Loading posters and ratings now uses about half as many MDBList requests.', 'Weekly score updates are fetched up to 200 titles at a time.'] },
  { v: '1.24.1', items: ['Fixed: the Library button opened nothing.'] },
  { v: '1.24.0', items: ['One key is enough: posters, matching and ratings now come from MDBList. The OMDb key is no longer needed.',
    'Coming soon: "On TV" is now "Series premieres" (new series and new seasons).', 'Data source credits and logos under Settings, Coming soon and Help.'] },
  { v: '1.23.0', items: ['Coming soon tab: in cinemas, on TV, a release calendar and missing episodes (needs a free TMDB key).',
    'Cast and director can come from TMDB.', 'The version number is shown on the sign-in and main screens.'] },
  { v: '1.22.0', items: ['Stronger passwords (12+ characters), two-factor sign-in with an authenticator app, recovery codes and "Forgot the password". Click your name at the top right.',
    'The title\'s backdrop picture behind its details window.',
    'Help tab with a manual, suggestions and a bug reporter.', 'This "What\'s new" window after updates.'] },
  { v: '1.21.0', items: ['NNES score (60% IMDb + 40% audience), Play trailer and Pick me something.'] },
  { v: '1.20.0', items: ['Rotten Tomatoes audience score (Popcornmeter) instead of the critics\' Tomatometer. Needs a free MDBList key.'] }
];

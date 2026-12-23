'use strict';
/* Which platform a title belongs to. "made": the series network, or a platform that produced the film.
   "streams": where it can be streamed by subscription or free in the chosen country (JustWatch data, through TMDB). */
const BRANDS = [[/netflix/i, 'Netflix'], [/amazon|prime video/i, 'Prime Video'], [/apple ?(tv|original|studios)/i, 'Apple TV+'], [/\bhbo\b|^max( originals)?$/i, 'HBO'],
  [/disney ?(\+|plus)/i, 'Disney+'], [/\bhulu\b/i, 'Hulu'], [/paramount ?(\+|plus)/i, 'Paramount+'], [/peacock/i, 'Peacock'], [/sky ?showtime/i, 'SkyShowtime'], [/voyo/i, 'Voyo']];
const brand = n => (BRANDS.find(([re]) => re.test(n)) || [])[1] || null;
const uniq = a => [...new Set(a.filter(Boolean))];
// d: TMDB details with watch/providers appended
function platforms(d, show, region) {
  const made = show ? uniq((d.networks || []).map(n => brand(n.name) || n.name)) : uniq((d.production_companies || []).map(c => brand(c.name)));
  const here = (((d['watch/providers'] || {}).results || {})[region]) || {};
  const streams = uniq([...(here.flatrate || []), ...(here.free || []), ...(here.ads || [])].map(p => String(p.provider_name || ''))
    .filter(n => !/ channel$/i.test(n)).map(n => (/^hbo max|^max$/i.test(n) ? 'HBO Max' : brand(n) || n)));
  return { made, streams };
}
module.exports = { platforms, brand };

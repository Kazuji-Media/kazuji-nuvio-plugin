'use strict';

function requestIdentity(rawId, type, season, episode) {
  const series = type === 'tv' || type === 'series';
  if (!series && type !== 'movie') return null;
  const parts = String(rawId).trim().replace(/^tmdb[:/]/, '').split(':');
  const id = parts[0];
  if (!/^(?:[1-9]\d{0,10}|tt\d{5,12})$/.test(id)) return null;
  if (series) {
    if (!/^\d{1,4}$/.test(season) || !/^[1-9]\d{0,4}$/.test(episode)) return null;
    if (parts.length !== 1 &&
        !(parts.length === 3 && parts[1] === String(season) && parts[2] === String(episode))) return null;
  } else if (parts.length !== 1 || season != null || episode != null) return null;
  return {id, type: series ? 'tv' : 'movie', series, season: Number(season), episode: Number(episode)};
}

function normalized(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

async function metadata(request) {
  const key = String(globalThis.TMDB_API_KEY || '').trim();
  if (!key) return null;
  async function lookup(path, query, locale = 'pt-BR') {
    const base = 'https://api.themoviedb.org/3/';
    const response = await fetch(base + path + '?api_key=' + encodeURIComponent(key) +
      '&language=' + locale + '&' + query, {redirect: 'manual'});
    return response.status === 200 ? response.json() : null;
  }

  let tmdb = request.id;
  if (tmdb.startsWith('tt')) {
    const matches = await lookup('find/' + tmdb, 'external_source=imdb_id');
    const hits = matches && matches[request.type + '_results'];
    if (!Array.isArray(hits) || hits.length !== 1 || !Number.isSafeInteger(hits[0].id)) return null;
    tmdb = String(hits[0].id);
  }
  const row = await lookup(request.type + '/' + tmdb, 'append_to_response=external_ids,alternative_titles');
  if (!row || String(row.id) !== tmdb) return null;
  const imdb = row.imdb_id || row.external_ids?.imdb_id;
  if (request.id.startsWith('tt') && imdb !== request.id) return null;
  const year = (request.series ? row.first_air_date : row.release_date)?.slice(0, 4);
  const alt = row.alternative_titles;
  const extra = Array.isArray(alt?.results) ? alt.results : Array.isArray(alt?.titles) ? alt.titles : [];
  const countries = new Set(['BR', 'US', 'GB', ...(row.origin_country || [])]);
  if (row.original_language === 'ja') countries.add('JP');
  const titles = [row.name, row.title, row.original_name, row.original_title,
    ...extra.filter(x => countries.has(x.iso_3166_1)).map(x => x.title)]
    .filter(t => typeof t === 'string' && normalized(t));
  if (!titles.length || !/^(?:18|19|20)\d{2}$/.test(year)) return null;
  const titleChecks = new Map();
  const episodePath = 'tv/' + tmdb + '/season/' + request.season + '/episode/' + request.episode;
  let episodeLookup;
  async function episodeTitle() {
    const episode = await lookup(episodePath, '').catch(() => null);
    if (episode?.season_number !== request.season || episode.episode_number !== request.episode ||
        typeof episode.name !== 'string') return '';
    return episode.name.replace(/\s+/g, ' ').trim();
  }
  async function confirmSeries(title, suffix) {
    if (!titleChecks.has(title)) {
      const query = 'query=' + encodeURIComponent(title);
      titleChecks.set(title, lookup('search/tv', query).then(data => {
        if (data?.total_pages !== 1 || !Array.isArray(data.results)) return false;
        const exact = data.results.filter(show => show.id === row.id ||
          [show.name, show.original_name].some(t => normalized(t) === title));
        return exact.length === 1 && exact[0].id === row.id && exact[0].first_air_date?.slice(0, 4) === year;
      }).catch(() => false));
    }
    if (await titleChecks.get(title)) return true;
    if (!episodeLookup) {
      episodeLookup = lookup(episodePath, '', 'en-US').catch(() => null);
    }
    const episode = await episodeLookup;
    const name = normalized(episode?.name);
    return episode?.season_number === request.season && episode.episode_number === request.episode &&
      name.length >= 5 && !/^(?:episode|chapter|part) [0-9]+$/.test(name) &&
      (suffix === name || suffix.startsWith(name + ' '));
  }
  return {...request, tmdb, titles, year, imdb, original: row.original_language, countries: row.origin_country || [], confirmSeries, episodeTitle};
}

const releaseInfo = /^(?:2k|4k|8k|uhd|720p?|1080[pi]?|1440p?|2160p?|3840x\d+|2560x\d+|1920x\d+|1280x\d+|remaster(?:ed)?|restored|web|webdl|webrip|bluray|blu ray|bdrip|hdtv|dvdrip|hdr|hdr10|dv|dual|multi|hevc|av1|h26[45]|x26[45]|remux|imax|extended|director(?: ?s)? cut|final cut|versao (?:do diretor|estendida)|theatrical|uncut|amzn|nf|ds4k|eng|fre|ger|ita|por|ptbr|pt br|dublado|legendado)\b/;

function movieEdition(work, basename) {
  const name = normalized(basename.replace(/^(?:\[[^\]]{1,45}\]\s*){1,2}/, '').replace(/\.[^.]+$/, ''));
  const prefix = work.titles.map(t => normalized(t) + ' ' + work.year + ' ').find(t => name.startsWith(t));
  if (!prefix) return '';
  const suffix = name.slice(prefix.length);
  return [
    [/\b(?:director(?: ?s)? cut|versao do diretor)\b/, 'Versão do diretor'],
    [/\b(?:extended|versao estendida)\b/, 'Versão estendida'],
    [/\bfinal cut\b/, 'Corte final'],
    [/\btheatrical\b/, 'Versão de cinema'],
    [/\buncut\b/, 'Sem cortes'],
    [/\bimax\b/, 'IMAX'],
    [/\bremaster(?:ed)?\b/, 'Remasterizada'],
    [/\brestored\b/, 'Restaurada'],
  ].filter(([pattern]) => pattern.test(suffix)).map(([,title]) => title).join(' · ');
}

function packMatches(work, file, expected, parent) {
  const folders = file.name.split('/').slice(0, -1).map(normalized);
  const matches = text => {
    if (text === expected) return true;
    if (!text.startsWith(expected + ' ')) return false;
    const suffix = text.slice(expected.length + 1);
    const marker = /^(?:s|season |temporada )(\d+)(?:e\d+)?\b/.exec(suffix);
    return marker ? Number(marker[1]) === work.season : releaseInfo.test(suffix);
  };
  if (!folders.length || !matches(folders[0]) || !matches(parent)) return false;
  return folders.slice(1).every(folder => {
    const m = /^(?:s|season |temporada )(\d+)$/.exec(folder);
    return m && Number(m[1]) === work.season;
  });
}

async function eligibleFile(work, download, file) {
  const name = String(file.short_name || file.name || '').split(/[\\/]/).pop();
  if (!/\.(?:mkv|mp4|m4v)$/i.test(name) || /\b(?:sample|trailer|extras?|teaser|featurette)\b/.test(normalized(name))) return false;
  const episode = /(?:^|[^a-z0-9])(?:s(\d+)e(\d+)|(\d{1,2})x(\d{1,3})|(\d+)(?:st|nd|rd|th)[ ._-]+season[ ._-]+(\d+))(?![a-z0-9])/i.exec(name);
  if (work.series) {
    if (!episode || Number(episode[1] || episode[3] || episode[5]) !== work.season ||
        Number(episode[2] || episode[4] || episode[6]) !== work.episode) return false;
    const suffix = name.slice(episode.index + episode[0].length);
    if (/^\s*[-+&]\s*e?\d{1,3}\b/i.test(suffix) ||
        /(?:^|[^a-z0-9])(?:s\d+e|e)\d+|(?:^|\W)\d{1,3}x\d{1,3}\b/i.test(suffix)) return false;
  } else if (episode || /(?:^|[^a-z0-9])s\d+e\d+/i.test(name)) return false;

  // The folder can supply a missing year, never override a conflicting file.
  const parent = normalized(download.name);
  const prefix = episode ? name.slice(0, episode.index) : name.replace(/\.[^.]+$/, '');
  const base = normalized(prefix.replace(/^(?:\[[^\]]{1,45}\]\s*){1,2}/, ''));
  for (const value of work.titles) {
    const title = normalized(value);
    const expected = title + ' ' + work.year;
    const withYear = text => text === expected || text.startsWith(expected + ' ');
    if (parent.startsWith(title + ' ') && /^(?:18|19|20)\d{2}\b/.test(parent.slice(title.length + 1)) &&
        !withYear(parent)) return false;
    if (base === expected) return true;
    if (withYear(base) && releaseInfo.test(base.slice(expected.length + 1))) return true;
    if (work.series && !base && packMatches(work, file, expected, parent)) return true;
    if (!work.series || base !== title) continue;
    if (withYear(parent)) return true;
    return work.confirmSeries(title, normalized(name.slice(episode.index + episode[0].length)));
  }
  return false;
}

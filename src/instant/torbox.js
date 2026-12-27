'use strict';

async function torbox(key, route) {
  const response = await fetch('https://api.torbox.app/v1/api/' + route, {
    headers: {Authorization: 'Bearer ' + key}, redirect: 'manual',
  });
  if (response.status !== 200) return null;
  const body = await response.json();
  return body?.success === true ? body.data : null;
}

async function library(key, work) {
  const words = [...new Set(work.titles.map(t => normalized(t).split(' ').slice(0, 10).join(' ').slice(0, 200)))];
  // Prefer both the localized and original titles. Include Latin aliases for non-Latin scripts.
  const queries = [...new Set([...words.slice(0, 2), ...words.filter(t => /^[a-z0-9 ]+$/.test(t))])].slice(0, 4);
  const pages = await Promise.all(queries.map(async query => {
    try {
      const data = await torbox(key, 'downloads/search?files=true&cached=true&query=' + encodeURIComponent(query));
      return Array.isArray(data) ? data : [];
    } catch (_) { return []; }
  }));
  const candidates = [];
  const seen = new Set();
  for (const download of pages.flat()) {
    if (download.download_type !== 'torrent' || !Number.isSafeInteger(download.id) ||
        download.download_finished === false || download.download_present === false ||
        download.cached === false || !Array.isArray(download.files)) continue;
    for (const file of download.files) {
      if (!Number.isSafeInteger(file.id) || file.id < 0 || !Number.isSafeInteger(file.size) ||
          file.size < 65536 || file.infected || file.zipped || !await eligibleFile(work, download, file)) continue;
      const identity = download.id + ':' + file.id;
      if (seen.has(identity)) continue;
      seen.add(identity);
      candidates.push({id: download.id, file});
    }
  }
  return candidates;
}

// The ordinary requestdl CDN URL can contain the full account key. Use the
// official, read-only WebDAV media path and authenticate via headers instead.
function webdavUrl(file, key) {
  if (!file.name || file.name.includes(key) || /[\\\x00-\x1f\x7f]/.test(file.name)) return null;
  const parts = file.name.split('/');
  if (parts.some(p => !p || p === '.' || p === '..')) return null;
  if (file.short_name && parts[parts.length - 1] !== file.short_name) return null;
  return 'https://webdav.torbox.app/' + parts.map(encodeURIComponent).join('/');
}

async function probe(key, candidate) {
  const {file} = candidate;
  const url = webdavUrl(file, key);
  if (!url) return null;
  const headers = {Authorization: 'Basic ' + btoa('torbox:' + key)};
  const response = await fetch(url, {
    redirect: 'manual', headers: {...headers, Range: 'bytes=0-65535', 'Accept-Encoding': 'identity'},
  });
  if (response.status !== 206 || response.headers.get('content-range') !== 'bytes 0-65535/' + file.size) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== 65536) return null;
  return {url, headers, size: file.size, tracks: matroska(bytes)};
}

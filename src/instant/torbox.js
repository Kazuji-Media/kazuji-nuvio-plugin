'use strict';

async function searchDownloads(key, query) {
  const url = 'https://api.torbox.app/v1/api/downloads/search?files=true&cached=true&query=' + encodeURIComponent(query);
  const results = [];
  let limit = 64;
  // Large season packs can hit the Mobile runtime's response cap. Retry
  // smaller pages only for truncated JSON, never on auth or rate-limit errors.
  for (let attempt = 0; attempt < 8; attempt++) {
    const response = await fetch(url + '&limit=' + limit + '&offset=' + results.length, {
      headers: {Authorization: 'Bearer ' + key}, redirect: 'manual',
    });
    if (response.status !== 200) break;
    let body;
    try {
      body = await response.json();
    } catch (_) {
      if (limit <= 4) break;
      limit /= 4;
      continue;
    }
    if (body?.success !== true || !Array.isArray(body.data) || body.data.length > limit) break;
    results.push(...body.data);
    if (body.data.length < limit) break;
  }
  return results;
}

async function library(key, work) {
  const queryFor = title => title.split(' ').slice(0, 10).join(' ').slice(0, 200).trim();
  const words = [...new Set(work.titles.map(t => queryFor(normalized(t))))];
  // TorBox matches literal substrings. Keep accents as well as ASCII release names.
  const localized = queryFor(work.titles[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
  const aliases = words.filter(t => /^[a-z0-9 ]+$/.test(t));
  const queries = [...new Set([localized, ...words.slice(0, 2), ...aliases])].slice(0, 5);
  const pages = await Promise.all(queries.map(query => searchDownloads(key, query).catch(() => [])));
  const candidates = [];
  const seen = new Set();
  const paths = new Set();
  const basenameCounts = new Map();
  for (const download of pages.flat()) {
    if (!['torrent', 'usenet', 'webdl'].includes(download?.download_type) ||
        !Number.isSafeInteger(download.id) || download.id < 0 || download.infected || download.zipped ||
        download.download_finished === false || download.download_present === false ||
        download.cached === false || !Array.isArray(download.files)) continue;
    for (const file of download.files) {
      if (!Number.isSafeInteger(file?.id) || file.id < 0 || typeof file.name !== 'string' ||
          !Number.isSafeInteger(file.size) || file.size < firstRead || file.infected || file.zipped) continue;
      const identity = download.download_type + ':' + download.id + ':' + file.id;
      if (seen.has(identity)) continue;
      seen.add(identity);
      if (paths.has(file.name)) continue;
      paths.add(file.name);
      const basename = file.name.split('/').pop();
      basenameCounts.set(basename, (basenameCounts.get(basename) || 0) + 1);
      if (await eligibleFile(work, download, file)) candidates.push({file, basename});
    }
  }
  for (const entry of candidates) {
    entry.canFlatten = entry.file.name !== entry.basename && basenameCounts.get(entry.basename) === 1;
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

const firstRead = 65536;
const maxRead = 262144;

const missingPath = Symbol('missing');

async function readRange(url, headers, size, first, last) {
  if (first < 0 || last >= size || last < first || last - first >= maxRead) return null;
  const response = await fetch(url, {
    redirect: 'manual', headers: {...headers, Range: 'bytes=' + first + '-' + last, 'Accept-Encoding': 'identity'},
  });
  if (first === 0 && response.status === 404) return missingPath;
  const range = response.headers.get('content-range') || '';
  if (response.status !== 206 || range.toLowerCase() !== 'bytes ' + first + '-' + last + '/' + size) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes.length === last - first + 1 ? bytes : null;
}

async function readMatroska(head, size, read) {
  let tracks;
  try {
    tracks = matroska(head);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  if (tracks?.length || size <= firstRead) return tracks;
  const end = Math.min(maxRead, size);
  const next = await read(firstRead, end - 1);
  if (!next) return [];
  const prefix = new Uint8Array(end);
  prefix.set(head);
  prefix.set(next, firstRead);
  return matroska(prefix);
}

async function probe(key, candidate) {
  const {file} = candidate;
  let url = webdavUrl(file, key);
  if (!url) return null;
  const headers = {Authorization: 'Basic ' + btoa('torbox:' + key)};
  const read = (first, last) => readRange(url, headers, file.size, first, last);
  let head = await read(0, firstRead - 1);
  if (head === missingPath && candidate.canFlatten) {
    url = webdavUrl({...file, name: candidate.basename}, key);
    if (!url) return null;
    head = await read(0, firstRead - 1);
  }
  if (!head || head === missingPath) return null;
  const tracks = uint(head.subarray(0, 4)) === 0x1a45dfa3
    ? await readMatroska(head, file.size, read) : await mp4Tracks(head, file.size, read);
  return tracks?.length ? {url, headers, size: file.size, tracks} : null;
}

'use strict';

// Pure JavaScript: shared by Node and Nuvio QuickJS. No Node/browser imports.
const DEFAULTS = {
  manifests: [], qualities: [2160, 1080, 720, 480], languages: ['pt-BR'],
  languageMode: 'prefer', allowUnknownLanguage: true,
  resultMode: 'per_language', resultsPerGroup: 1,
  allowedCodecs: [], hdrMode: 'any', allowUnknownCompatibility: true,
  country: 'BR', allowedRatings: [], unknownRating: 'block',
  totalTimeoutMs: 6500, settleMs: 650, requestTimeoutMs: 2200, probeTimeoutMs: 1400,
  sourceConcurrency: 8, probeConcurrency: 4, maxCandidates: 48, maxProbes: 24,
  sampleBytes: 262144, probeMode: 'sample', allowUnverified: false,
  minMbps: {2160: 20, 1080: 6, 720: 3, 480: 1, 0: 1},
  torrentMode: 'off', tmdbApiKey: '',
};

function list(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  if (value.trim()[0] === '[') {
    try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) return parsed; } catch (_) {}
    throw new Error('Lista JSON inválida');
  }
  return value.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
}
function manifestList(value) {
  if(typeof value!=='string' || value.trim().startsWith('['))return list(value);
  // Commas/semicolons are legal inside configured addon URLs (e.g. Torrentio
  // qualityfilter). Only split them when the next item starts a new HTTP URL.
  return value.split(/[\r\n]+|[,;](?=\s*https?:\/\/)/i).map(x=>x.trim()).filter(Boolean);
}
function number(value, fallback, min, max) {
  const n = value === '' || value == null ? NaN : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
}
function bool(value, fallback) { return value == null ? fallback : value === true || value === 'true'; }
function enumValue(value, values, fallback) {
  if (value == null || value === '') return fallback;
  if (!values.includes(value)) throw new Error('Opção inválida: ' + value);
  return value;
}
// Nuvio's URL polyfill does not synchronize pathname/search edits with href.
// Assemble URLs explicitly and resolve HLS relatives without browser URL semantics.
function parseHttpUrl(raw) {
  const value=String(raw).trim();
  const match=/^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(?:#.*)?$/i.exec(value);
  if(!match || /[\s\\\x00-\x1f]/.test(value) || match[2].includes('@'))throw new Error('URL HTTP(S) inválida');
  return {protocol:match[1].toLowerCase()+':',origin:match[1].toLowerCase()+'://'+match[2],pathname:match[3]||'/',search:match[4]||''};
}
function pathWithoutDots(path) {
  const parts=path.split('/'),out=[];
  for(const part of parts){if(part==='..'){if(out.length>1)out.pop();}else if(part!=='.')out.push(part);}
  if(['.','..'].includes(parts[parts.length-1]))out.push('');
  return out.join('/')||'/';
}
function resolveHttpUrl(raw,base) {
  raw=String(raw).trim();
  if(/^https?:\/\//i.test(raw)){const u=parseHttpUrl(raw);return u.origin+pathWithoutDots(u.pathname)+u.search;}
  const b=parseHttpUrl(base);
  if(raw.startsWith('//'))return resolveHttpUrl(b.protocol+raw);
  if(/^[a-z][a-z0-9+.-]*:/i.test(raw))throw new Error('Protocolo não permitido');
  raw=raw.split('#')[0];
  if(!raw)return b.origin+b.pathname+b.search;
  if(raw.startsWith('?'))return b.origin+b.pathname+raw;
  const query=raw.indexOf('?'),path=query<0?raw:raw.slice(0,query),search=query<0?'':raw.slice(query);
  return b.origin+pathWithoutDots(path.startsWith('/')?path:b.pathname.replace(/[^/]*$/,'')+path)+search;
}
function normalizeConfig(input) {
  input = input || {};
  const config = Object.assign({}, DEFAULTS, input);
  config.manifests = [...new Set(manifestList(input.manifests).map(raw => {
    const url = parseHttpUrl(raw);
    if (!url.pathname.endsWith('/manifest.json')) url.pathname = url.pathname.replace(/\/$/, '') + '/manifest.json';
    return url.origin+url.pathname+url.search;
  }))];
  if (config.manifests.length > 64) throw new Error('Máximo de 64 manifestos');
  config.qualities = [...new Set(list(input.qualities == null || input.qualities === '' ? DEFAULTS.qualities : input.qualities).map(x => {
    const q = /^(4k|uhd)$/i.test(String(x)) ? 2160 : Number(String(x).replace(/p$/i, ''));
    if (![2160,1080,720,480,0].includes(q)) throw new Error('Qualidade inválida');
    return q;
  }))].sort((a,b) => b-a);
  if (!config.qualities.length) throw new Error('Selecione ao menos uma qualidade');
  config.languages = list(input.languages == null || input.languages === '' ? DEFAULTS.languages : input.languages).map(language).filter(Boolean);
  config.resultMode = enumValue(input.resultMode, ['per_language','per_quality','all'], 'per_language');
  config.resultsPerGroup = number(input.resultsPerGroup, 1, 1, 20);
  config.allowedCodecs = [...new Set(list(input.allowedCodecs).map(codec))];
  if (config.allowedCodecs.some(x=>!x)) throw new Error('Codec inválido: use h264, hevc ou av1');
  config.hdrMode = enumValue(input.hdrMode, ['any','sdr','no_dolby_vision'], 'any');
  config.allowUnknownCompatibility = bool(input.allowUnknownCompatibility, true);
  config.allowedRatings = [...new Set(list(input.allowedRatings).map(x => String(x).trim().toUpperCase()))];
  config.country = String(input.country || 'BR').toUpperCase();
  if (!/^[A-Z]{2}$/.test(config.country)) throw new Error('País deve usar ISO de duas letras');
  config.languageMode = enumValue(input.languageMode, ['prefer','strict','any'], 'prefer');
  config.unknownRating = enumValue(input.unknownRating, ['block','allow'], 'block');
  config.probeMode = enumValue(input.probeMode, ['sample','head','off'], 'sample');
  config.torrentMode = enumValue(input.torrentMode, ['off','native'], 'off');
  config.allowUnknownLanguage = bool(input.allowUnknownLanguage, true);
  config.allowUnverified = bool(input.allowUnverified, false);
  for (const [key,min,max] of [
    ['totalTimeoutMs',500,20000],['settleMs',0,3000],['requestTimeoutMs',100,8000],
    ['probeTimeoutMs',100,5000],['sourceConcurrency',1,12],['probeConcurrency',1,8],
    ['maxCandidates',1,200],['maxProbes',1,100],['sampleBytes',32768,524288],
  ]) config[key] = number(input[key], DEFAULTS[key], min, max);
  config.minMbps = Object.assign({}, DEFAULTS.minMbps);
  if (input.minMbps && typeof input.minMbps === 'object') for (const q of config.qualities) {
    const n = Number(input.minMbps[q]);
    if (Number.isFinite(n) && n >= 0 && n <= 500) config.minMbps[q] = n;
  }
  config.tmdbApiKey = String(input.tmdbApiKey || '').trim();
  return config;
}

function language(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/_/g,'-');
  const aliases = {por:'pt',portuguese:'pt',portugues:'pt',eng:'en',english:'en',spa:'es',spanish:'es',jpn:'ja',japanese:'ja',fra:'fr',fre:'fr',french:'fr',deu:'de',ger:'de',german:'de',ita:'it',rus:'ru',hin:'hi',pob:'pt-BR',ptbr:'pt-BR',brazilian:'pt-BR','pt-br':'pt-BR'};
  return aliases[s] || (/^[a-z]{2,3}(-[a-z]{2})?$/.test(s) ? s : '');
}
function audioLanguages(stream) {
  const parsed = parsedStream(stream);
  const explicit = list(stream.languages || stream.language || stream.audioLanguages || parsed.languages || []);
  const result = explicit.map(language).filter(Boolean);
  const text = releaseText(stream).toLowerCase();
  for (const [regex,code] of [
    [/\b(pt[ ._-]?br|pob|brazilian|portugu[eê]s brasileiro|dublado)\b/, 'pt-BR'],
    [/\b(portugu[eê]s|portuguese|por|pt)\b/,'pt'], [/\b(english|eng|en)\b/,'en'],
    [/\b(spanish|espa[nñ]ol|spa|es)\b/,'es'], [/\b(japanese|jpn|ja)\b/,'ja'],
    [/\b(french|fra|fre|fr)\b/,'fr'], [/\b(german|ger|deu|de)\b/,'de'],
    [/\b(italian|ita|it)\b/,'it'], [/\b(russian|rus|ru)\b/,'ru'],
  ]) if (regex.test(text)) result.push(code);
  // Subtitles and original_language are intentionally not evidence of audio tracks.
  return [...new Set(result)].filter(x=>x!=='pt' || !result.includes('pt-BR'));
}
function codec(raw) {
  const s=String(raw||'').toLowerCase().replace(/[ ._-]/g,'');
  return /^(h264|x264|avc|avc1)$/.test(s)?'h264':/^(h265|x265|hevc|hev1|hvc1)$/.test(s)?'hevc':/^(av1|av01)$/.test(s)?'av1':'';
}
function compatibility(stream) {
  const parsed=parsedStream(stream);
  const text=[stream.codec,stream.videoCodec,stream.hdr,stream.dynamicRange,parsed.codec,parsed.hdr,releaseText(stream)].filter(Boolean).join(' ');
  const videoCodec=codec(stream.videoCodec||stream.codec) || (/\b(h[ ._-]?264|x264|avc)\b/i.test(text)?'h264':/\b(h[ ._-]?265|x265|hevc)\b/i.test(text)?'hevc':/\bav1\b/i.test(text)?'av1':'');
  const range=/\b(dolby[ ._-]?vision|dovi|dv)\b/i.test(text)?'dv':stream.hdr===true || /\b(hdr(?:10\+?)?|hlg)\b/i.test(text)?'hdr':stream.hdr===false || /\bsdr\b/i.test(text)?'sdr':'';
  return {codec:videoCodec,range};
}
function compatibilityAllowed(info,config) {
  if (config.allowedCodecs.length && (info.codec ? !config.allowedCodecs.includes(info.codec) : !config.allowUnknownCompatibility)) return false;
  if (config.hdrMode!=='any') {
    if (!info.range) return config.allowUnknownCompatibility;
    if (config.hdrMode==='sdr' && info.range!=='sdr' || config.hdrMode==='no_dolby_vision' && info.range==='dv') return false;
  }
  return true;
}
function reportedSpeed(stream) {
  // Only fields with explicit Mbps units; arbitrary "speed" values are ambiguous.
  const value=stream.speedMbps ?? stream.downloadSpeedMbps;
  const n=typeof value==='number'?value:NaN;
  return Number.isFinite(n) && n>0 && n<=10000?n:0;
}
function quality(stream) {
  if (stream.quality != null) {
    const declared=String(stream.quality).trim();
    if (/^(2160p?|4k|uhd)$/i.test(declared)) return 2160;
    if (/^(1080|720|480)p?$/i.test(declared)) return Number(declared.replace(/p$/i,''));
  }
  const parsed=parsedStream(stream);
  const s = [stream.quality,parsed.resolution,releaseText(stream)].filter(Boolean).join(' ');
  if (/\b(2160p?|4k|uhd)\b/i.test(s)) return 2160;
  for (const q of [1080,720,480]) if (new RegExp('\\b'+q+'p?\\b','i').test(s)) return q;
  return 0;
}
function httpUrl(raw) { try {parseHttpUrl(raw);return true;} catch (_) {return false;} }
function safeHeaders(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const value = String(raw[key]);
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) || /[\r\n]/.test(value)) continue;
    if (/^(range|host|connection|content-length|transfer-encoding)$/i.test(key)) continue;
    out[key] = value;
  }
  return out;
}
function streamResourceForType(manifest,type) {
  const resources = Array.isArray(manifest.resources) ? manifest.resources : [];
  const stream = resources.find(x => x === 'stream' || (x && x.name === 'stream'));
  if (!stream) return null;
  const types = typeof stream === 'object' && stream.types || manifest.types || [];
  return types.includes(type) ? stream : null;
}
function supports(manifest,type,id) {
  const stream=streamResourceForType(manifest,type);
  if (!stream) return false;
  const prefixes = typeof stream === 'object' && stream.idPrefixes || manifest.idPrefixes || [];
  return !prefixes.length || prefixes.some(p => id.startsWith(p));
}
function resourceUrl(manifestUrl,type,id) {
  const url = parseHttpUrl(manifestUrl);
  url.pathname = url.pathname.replace(/manifest\.json$/, 'stream/'+encodeURIComponent(type)+'/'+encodeURIComponent(id)+'.json');
  return url.origin+url.pathname+url.search;
}
function parseInput(raw,type,season,episode) {
  type = type === 'series' || type === 'tv' ? 'series' : type === 'movie' ? 'movie' : '';
  if (!type) throw new Error('Tipo não suportado');
  const parts = String(raw).replace(/^tmdb[/:]/,'').split(':');
  const base = parts[0];
  if (!/^(tt\d+|\d+)$/.test(base)) throw new Error('ID deve ser TMDB ou IMDb');
  if (type === 'series') {
    season = season == null ? parts[1] : season;
    episode = episode == null ? parts[2] : episode;
    if (!/^\d+$/.test(String(season)) || !/^\d+$/.test(String(episode)) || Number(episode)<1) throw new Error('Temporada/episódio inválido');
  }
  return {base,type,tmdbId: /^\d+$/.test(base) ? base : null,imdbId: /^tt/.test(base) ? base : null,season:Number(season),episode:Number(episode)};
}
function streamId(ctx,prefix) {
  const base = prefix === 'tmdb:' ? ctx.tmdbId && 'tmdb:'+ctx.tmdbId : ctx.imdbId;
  return base && base + (ctx.type === 'series' ? ':'+ctx.season+':'+ctx.episode : '');
}
function ratingValues(meta,ctx,country) {
  if (ctx.type === 'movie') {
    const row = meta.release_dates && meta.release_dates.results && meta.release_dates.results.find(x=>x.iso_3166_1===country);
    return [...new Set((row && row.release_dates || []).map(x=>String(x.certification||'').trim().toUpperCase()).filter(Boolean))];
  }
  return (meta.content_ratings && meta.content_ratings.results || []).filter(x=>x.iso_3166_1===country).map(x=>String(x.rating||'').trim().toUpperCase()).filter(Boolean);
}
function ratingAllowed(values,config) {
  if (!config.allowedRatings.length) return true;
  if (!values.length) return config.unknownRating === 'allow';
  // Multiple conflicting certifications: require every one to be allowed.
  return values.every(x=>config.allowedRatings.includes(x));
}
function languageRank(langs,config) {
  if (config.languageMode === 'any' || !config.languages.length) return 0;
  let best = 1000;
  config.languages.forEach((want,i)=>langs.forEach(have=>{
    if (have === want) best = Math.min(best,i*2);
    else if (!want.includes('-') && have.split('-')[0] === want) best = Math.min(best,i*2+1);
  }));
  return best;
}
function candidate(stream,source,config,output) {
  if (!stream || typeof stream !== 'object') return null;
  const q = quality(stream);
  if (!config.qualities.includes(q)) return null;
  const langs = audioLanguages(stream), rank = languageRank(langs,config);
  const media=compatibility(stream);
  if (!compatibilityAllowed(media,config)) return null;
  if ((!langs.length && !config.allowUnknownLanguage) || (config.languageMode === 'strict' && rank===1000 && (langs.length || !config.allowUnknownLanguage))) return null;
  const hash = String(stream.infoHash || '').trim();
  const torrentUrl=/^magnet:|^torrent:\/\/|\.torrent(?:[?#]|$)/i.test(stream.url || '');
  const torrent = /^(?:[a-fA-F0-9]{40}|[A-Za-z2-7]{32})$/.test(hash) || torrentUrl;
  const direct = httpUrl(stream.url) && !torrentUrl;
  // Native output accepts HTTP video only; debrid conversion belongs to upstream addons.
  const deferred = !direct && (torrent || stream.clientResolve);
  if (deferred && (output !== 'stremio' || config.torrentMode !== 'native')) return null;
  if (!direct && !deferred) return null;
  const headers = safeHeaders(Object.assign({},stream.behaviorHints && stream.behaviorHints.proxyHeaders && stream.behaviorHints.proxyHeaders.request,stream.headers));
  const key = direct ? stream.url+'|'+JSON.stringify(Object.keys(headers).sort().map(k=>[k,headers[k]])) : hash+'|'+(stream.fileIdx ?? '')+'|'+(stream.url || '')+'|'+JSON.stringify(stream.clientResolve || {});
  const groupLanguage=langs.slice().sort((a,b)=>languageRank([a],config)-languageRank([b],config)||a.localeCompare(b))[0]||'und';
  return {raw:stream,source,q,langs,rank:langs.length?rank:1001,groupLanguage,media,reportedMbps:reportedSpeed(stream),headers,key,deferred,health:null};
}

function metadata(meta,ctx,config) {
  const clean=value=>String(value||'').replace(/[\r\n]+/g,' ').trim();
  const date=String(meta.release_date||meta.first_air_date||'');
  const directors=ctx.type==='series'?(meta.created_by||[]):(meta.credits && meta.credits.crew||[]).filter(x=>x.job==='Director');
  return {title:clean(meta.title||meta.name||meta.original_title||meta.original_name)||'Título não informado · '+ctx.base,
    year:/^\d{4}-/.test(date)?date.slice(0,4):'',
    creators:[...new Set(directors.map(x=>clean(x.name)).filter(Boolean))].join(', '),
    studios:[...new Set((meta.production_companies||[]).map(x=>clean(x.name)).filter(Boolean))].join(', '),
    ratings:ratingValues(meta,ctx,config.country),country:config.country,originalLanguage:language(meta.original_language)};
}
function selectResults(candidates,config) {
  const sorted=candidates.slice().sort((a,b)=>b.q-a.q || compare(a,b) || a.key.localeCompare(b.key));
  if(config.resultMode==='all')return sorted;
  const counts=new Map();
  return sorted.filter(c=>{
    const group=c.q+(config.resultMode==='per_language'?'|'+c.groupLanguage:'');
    const count=counts.get(group)||0;
    if(count>=config.resultsPerGroup)return false;
    counts.set(group,count+1);return true;
  });
}

// Only release metadata is evidence of technical properties. TMDB credits,
// subtitle languages, URL tokens and successful probes do not imply codec/HDR/audio.
function parsedStream(stream) {
  const resolve=stream.clientResolve || {};
  const raw=resolve.stream && resolve.stream.raw || {};
  return raw.parsed || {};
}
function releaseFilename(stream) {
  const resolve=stream.clientResolve || {},raw=resolve.stream && resolve.stream.raw || {};
  return [stream.behaviorHints && stream.behaviorHints.filename,stream.filename,raw.filename,resolve.filename]
    .find(x=>typeof x==='string' && x.trim()) || '';
}
function releaseText(stream) {
  const resolve=stream.clientResolve || {},raw=resolve.stream && resolve.stream.raw || {},parsed=parsedStream(stream);
  return [releaseFilename(stream),raw.torrentName,resolve.torrentName,parsed.rawTitle,parsed.parsedTitle,
    stream.name,stream.title,stream.description].filter(x=>typeof x==='string').join(' ');
}
function positiveBytes(value) {
  const n=typeof value==='number'?value:typeof value==='string' && /^\d+$/.test(value.trim())?Number(value):NaN;
  return Number.isSafeInteger(n) && n>0?n:undefined;
}
function streamSize(stream) {
  const resolve=stream.clientResolve || {},raw=resolve.stream && resolve.stream.raw || {};
  for(const value of [stream.behaviorHints && stream.behaviorHints.videoSize,stream.size,stream.fileSize,raw.size]) {
    const bytes=positiveBytes(value);if(bytes)return bytes;
  }
  // A formatted size is an approximate declaration, with explicit SI/IEC units.
  const text=[typeof stream.size==='string'?stream.size:'',stream.description,stream.title].filter(Boolean).join(' ');
  const match=/\b(\d+(?:[.,]\d+)?)\s*(KiB|MiB|GiB|TiB|KB|MB|GB|TB)\b/i.exec(text);
  if(!match)return undefined;
  const unit=match[2].toUpperCase(),power={K:1,M:2,G:3,T:4}[unit[0]];
  return positiveBytes(Math.round(Number(match[1].replace(',','.'))*Math.pow(unit.includes('I')?1024:1000,power)));
}
function sizeLabel(bytes) {
  const units=['B','KB','MB','GB','TB'];let value=bytes,i=0;
  while(value>=1000 && i<units.length-1){value/=1000;i++;}
  return (i?value.toFixed(2).replace(/\.?0+$/,''):String(value))+' '+units[i];
}
function fusionTags(c) {
  const s=c.raw,p=parsedStream(s);
  const text=[releaseText(s),s.source,p.quality,s.videoCodec,s.codec,p.codec,s.hdr,s.dynamicRange,p.hdr,
    s.audioCodec,s.audio,p.audio,s.channels,p.channels,s.edition,p.edition,s.bitDepth].filter(Boolean).join(' ');
  const tags=[];
  function first(patterns){for(const [pattern,label]of patterns)if(pattern.test(text)){tags.push(label);break;}}
  first([[/\bremux\b/i,'REMUX'],[/\b(?:blu[ ._-]?ray|b[dr]rip)\b/i,'BluRay'],[/\bweb[ ._-]?dl\b/i,'WEB-DL'],[/\bwebrip\b/i,'WEBRip'],[/\b(?:hdcam|camrip|cam)\b/i,'HDCAM'],[/\bdvdrip\b/i,'DVDRip']]);
  const declaredCodec=codec(s.videoCodec||s.codec||p.codec);
  if(declaredCodec)tags.push({h264:'AVC',hevc:'HEVC',av1:'AV1'}[declaredCodec]);
  else first([[/\b(?:h[ ._-]?265|x265|hevc|hev1|hvc1)\b/i,'HEVC'],[/\b(?:h[ ._-]?264|x264|avc|avc1)\b/i,'AVC'],[/\b(?:av1|av01)\b/i,'AV1'],[/\bvp9\b/i,'VP9']]);
  // Dolby Vision may legitimately also have an HDR10 fallback layer.
  if(/\b(?:dolby[ ._-]?vision|dovi|dv)\b/i.test(text))tags.push('Dolby Vision');
  first([[/\bhdr10(?:\+|plus)/i,'HDR10+'],[/\bhdr10\b/i,'HDR10'],[/\bhlg\b/i,'HLG'],[/\bhdr\b/i,'HDR'],[/\bsdr\b/i,'SDR']]);
  if(s.hdr===true && !tags.some(x=>/HDR|HLG|Dolby Vision/.test(x)))tags.push('HDR');
  if(s.hdr===false && !tags.some(x=>/HDR|HLG|Dolby Vision|SDR/.test(x)))tags.push('SDR');
  if(/\b(?:atmos|dolby[ ._-]?atmos)\b/i.test(text))tags.push('Atmos');
  first([[/\bdts[ .:_-]?x\b/i,'DTS:X'],[/\btrue[ ._-]?hd\b/i,'TrueHD'],[/\bdts[ ._-]?hd[ ._-]?ma\b/i,'DTS-HD MA'],[/\bdts[ ._-]?hd\b/i,'DTS-HD'],[/\b(?:e[ ._-]?ac[ ._-]?3|ddp|dd\+|dolby[ ._-]?digital[ ._-]?plus)/i,'DD+'],[/\b(?:ac[ ._-]?3|dd|dolby[ ._-]?digital)(?=\b|\d)/i,'Dolby Digital'],[/\bdts(?=\b|\d)/i,'DTS'],[/\baac(?=\b|\d)/i,'AAC'],[/\bflac\b/i,'FLAC'],[/\b(?:lpcm|pcm)\b/i,'PCM'],[/\bmp3\b/i,'MP3']]);
  // DDP5.1/AAC2.0 are common release spellings without a word boundary.
  first([[/(?:^|[^0-9])7\.1\b/,'7.1'],[/(?:^|[^0-9])6\.1\b/,'6.1'],[/(?:^|[^0-9])5\.1\b/,'5.1'],[/(?:^|[^0-9])2\.0\b|\bstereo\b/i,'2.0'],[/\bmono\b/i,'1.0']]);
  for(const [pattern,label]of [[/\bimax\b/i,'IMAX'],[/\bextended\b/i,'EXTENDED'],[/\bdirector'?s[ ._-]?cut\b/i,"Director's Cut"],[/\bproper\b/i,'PROPER'],[/\brepack\b/i,'REPACK'],[/\b(?:10[ ._-]?bit|hi10p)\b/i,'10bit'],[/\b12[ ._-]?bit\b/i,'12bit']])if(pattern.test(text))tags.push(label);
  if(c.langs.length>1)tags.push('MULTI AUDIO');
  return tags;
}

function createAggregator(options) {
  if (!options || typeof options.request !== 'function') throw new Error('Transport obrigatório');
  const now = options.now || Date.now;
  // Successful metadata/manifests only. No long-lived signed media URL cache.
  const cache = new Map();
  async function aggregate(rawInput,rawConfig) {
    const config = normalizeConfig(rawConfig);
    const ctx = parseInput(rawInput.id,rawInput.type,rawInput.season,rawInput.episode);
    ctx.meta=metadata({},ctx,config);
    const output = options.output || 'native';
    const started = now(), deadline = started + config.totalTimeoutMs;
    const controller = new AbortController();
    const stats = {sources:0,candidates:0,probes:0,failures:0,ageBlocked:false,elapsedMs:0};
    let closed = false, firstTimer, totalTimer;
    const winners = new Map(), fallback = new Map(), seen = new Set(), queue = [];
    let pendingSources = 0, runningProbes = 0, metadataSettled = false;
    const parentSignal = rawInput.signal;
    let finish;
    const done = new Promise(resolve => {
      finish = () => {
        if (closed) return;
        closed = true; clearTimeout(firstTimer); clearTimeout(totalTimer);
        if (parentSignal) parentSignal.removeEventListener('abort',finish);
        controller.abort(); queue.length = 0;
        for (const [key,c] of fallback) if (config.allowUnverified || c.deferred) winners.set(key,c);
        stats.elapsedMs = now()-started;
        resolve({streams:selectResults([...winners.values()],config).map(c=>format(c,output,ctx.meta)),stats:Object.assign({},stats)});
      };
      totalTimer = setTimeout(finish,config.totalTimeoutMs);
    });
    if (parentSignal) {
      parentSignal.addEventListener('abort',finish,{once:true});
      if (parentSignal.aborted) finish();
    }
    if (!config.manifests.length || closed) {finish();return done;}
    async function request(url,params) {
      if (closed || now() >= deadline) throw new Error('Prazo encerrado');
      const timeoutMs=Math.min(params.timeoutMs || config.requestTimeoutMs,deadline-now());
      return options.request(url,Object.assign({maxBytes:1048576},params,{timeoutMs,signal:controller.signal}));
    }
    async function json(url,ttl) {
      const cached = cache.get(url);
      if (cached) {
        cache.delete(url);
        if (cached.expires > now()) {
          // Refresh recency so frequently reused manifests survive metadata churn.
          cache.set(url,cached);
          return cached.value;
        }
      }
      const response = await request(url,{});
      if (response.status <200 || response.status>=300 || response.truncated) throw new Error('Resposta inválida');
      const value = JSON.parse(response.text);
      if (!value || typeof value !== 'object') throw new Error('JSON inválido');
      if (ttl && !closed) {
        for (const [key,entry] of cache) if (entry.expires<=now()) cache.delete(key);
        cache.delete(url);
        if (cache.size >= 256) cache.delete(cache.keys().next().value);
        cache.set(url,{value,expires:now()+ttl});
      }
      return value;
    }
    function accept(c,health) {
      if (closed) return;
      c.health = health;
      winners.set(c.key,c);
      if (!firstTimer) firstTimer = setTimeout(finish,config.settleMs);
    }
    function exhausted() { if (metadataSettled && !pendingSources && !runningProbes && !queue.length) finish(); }
    function pump() {
      queue.sort((a,b)=>b.q-a.q || compare(a,b));
      while (!closed && queue.length && runningProbes<config.probeConcurrency) {
        if (stats.probes >= config.maxProbes) { queue.length=0; break; }
        const c = queue.shift();
        runningProbes++; stats.probes++;
        probe(c,config,request,now).then(h=>{
          if (h.verified) accept(c,h);
          else if (!closed) { c.health=h; fallback.set(c.key,c); }
        }).catch(()=>{ stats.failures++; }).finally(()=>{runningProbes--;pump();exhausted();});
      }
      exhausted();
    }
    function ingest(streams,source) {
      const candidates = streams.map(s=>candidate(s,source,config,output)).filter(Boolean).sort((a,b)=>b.q-a.q || compare(a,b));
      for (const c of candidates) {
        if (closed || stats.candidates>=config.maxCandidates) break;
        if (seen.has(c.key)) continue;
        seen.add(c.key); stats.candidates++;
        if (c.deferred) {
          // Native debrid delegation is an untested alternative, never a speed-tested winner.
          c.health={verified:false,method:'Nuvio/TorBox',deferred:true};
          fallback.set(c.key,c);
          if (!firstTimer) firstTimer=setTimeout(finish,config.settleMs);
        } else if (config.probeMode==='off') {
          c.health={verified:false,method:'desativado'};
          fallback.set(c.key,c);
          if (config.allowUnverified && !firstTimer) firstTimer=setTimeout(finish,config.settleMs);
        } else queue.push(c);
      }
      pump();
    }
    async function prepare() {
      const key = config.tmdbApiKey || options.tmdbApiKey || '';
      let meta = {};
      if (key) {
          const suffix='?api_key='+encodeURIComponent(key)+'&language='+encodeURIComponent(config.languages[0]||'pt-BR');
        if (!ctx.tmdbId) {
          const found=await json('https://api.themoviedb.org/3/find/'+ctx.imdbId+suffix+'&external_source=imdb_id',3600000);
          const row=((ctx.type==='movie' ? found.movie_results : found.tv_results) || [])[0];
          if (row) ctx.tmdbId=String(row.id);
        }
        if (ctx.tmdbId) {
          const type=ctx.type==='series'?'tv':'movie';
          const append=type==='movie'?'external_ids,release_dates,credits':'external_ids,content_ratings';
          meta=await json('https://api.themoviedb.org/3/'+type+'/'+ctx.tmdbId+suffix+'&append_to_response='+append,3600000);
          ctx.imdbId=ctx.imdbId || meta.imdb_id || meta.external_ids && meta.external_ids.imdb_id;
        }
      }
      ctx.meta=metadata(meta,ctx,config);
      // Primary configured language, then original language, then extra preferences.
      // The original language changes ranking only; it never proves a stream's audio.
      config.languages=[...new Set([config.languages[0],ctx.meta.originalLanguage,...config.languages.slice(1)].filter(Boolean))];
      if (!ratingAllowed(ctx.meta.ratings,config)) {stats.ageBlocked=true;return false;}
      return true;
    }
    async function sourceJob(manifestUrl) {
      try {
        const url=options.prepareManifest?await options.prepareManifest(manifestUrl,request):manifestUrl;
        const manifest=await json(url,600000);
        if (closed || !await metadataReady || closed) return;
        if (String(manifest.id||'').startsWith('org.kazuji.media.')) return;
        // Do not execute remote native JS manifests; HTTP stream protocol only.
        const resource=streamResourceForType(manifest,ctx.type);
        if (!resource) return;
        const prefixes=typeof resource==='object'&&resource.idPrefixes||manifest.idPrefixes||[];
        // Live contract verified for King VOD only: it declares IMDb IDs but
        // accepts bare TMDB movie IDs. Do not extend this exception to series
        // or to other IMDb-only addons.
        const kingVodMovieFallback=ctx.type==='movie' && !!ctx.tmdbId && manifest.id==='org.kingvod.node' &&
          parseHttpUrl(url).origin==='https://da5f663b4690-kingvod.baby-beamup.club' &&
          prefixes.length===1 && prefixes[0]==='tt';
        let id=streamId(ctx,'tt');
        if (!id || !supports(manifest,ctx.type,id)) {
          id=streamId(ctx,'tmdb:');
          if(!id || !supports(manifest,ctx.type,id)){
            if(kingVodMovieFallback)id=ctx.tmdbId;
            else return;
          }
        }
        let response;
        try {response=await json(resourceUrl(url,ctx.type,id),0);stats.sources++;}
        catch (_) {stats.failures++;}
        let streams=Array.isArray(response&&response.streams)?response.streams:[];
        // King VOD's observed movie contract also returns a direct result for
        // the bare TMDB ID after an empty/failed IMDb lookup.
        if(!streams.length && kingVodMovieFallback && id!==ctx.tmdbId){
          try {response=await json(resourceUrl(url,ctx.type,ctx.tmdbId),0);stats.sources++;}
          catch (_) {stats.failures++;}
          streams=Array.isArray(response&&response.streams)?response.streams:[];
        }
        if (streams.length) {
          const source=String(manifest.name || manifest.id || 'Add-on').replace(/[\r\n]+/g,' ').slice(0,100);
          if(!closed)ingest(streams.slice(0,300),source);
        }
      } catch (_) {stats.failures++;}
      finally {pendingSources--;exhausted();}
    }
    // Each slot owns a complete manifest/stream job, bounding the combined
    // addon request count instead of running two independent worker pools.
    // Metadata still runs in parallel; every stream request waits for the gate.
    const metadataReady=Promise.resolve().then(prepare).catch(()=>{
      stats.failures++;
      if(config.allowedRatings.length && config.unknownRating==='block') {
        stats.ageBlocked=true;return false;
      }
      // TMDB-prefixed addons can work without metadata; never invent an IMDb id.
      return true;
    });
    metadataReady.then(allowed=>{metadataSettled=true;if(!allowed)finish();else exhausted();});
    pendingSources=config.manifests.length;
    let sourceIndex=0;
    async function worker() {
      while(!closed && sourceIndex<config.manifests.length) await sourceJob(config.manifests[sourceIndex++]);
    }
    for(let i=0;i<Math.min(config.sourceConcurrency,pendingSources);i++)worker().catch(()=>{});
    return done;
  }
  return {aggregate};
}
function compare(a,b) {
  return a.rank-b.rank || a.groupLanguage.localeCompare(b.groupLanguage) || Number(b.health && b.health.verified)-Number(a.health && a.health.verified) ||
    speed(b)-speed(a);
}
function speed(c) {return c.health && c.health.mbps>0?c.health.mbps:c.reportedMbps;}
async function probe(c,config,request,now,initialPlaylist,startedAt) {
  if (config.probeMode==='off') return {verified:false,method:'desativado'};
  const start=startedAt == null ? now() : startedAt;
  const params={headers:c.headers,timeoutMs:config.probeTimeoutMs};
  const rawRequest=request;
  request=(url,opts)=>{
    const left=config.probeTimeoutMs-(now()-start);
    if(left<=0)throw new Error('Prazo da amostra encerrado');
    return rawRequest(url,Object.assign({},opts,{timeoutMs:left}));
  };
  if (config.probeMode==='head') {
    const head=await request(c.raw.url,Object.assign({},params,{method:'HEAD',maxBytes:0}));
    if (head.status<200 || head.status>=300 || /text\/html|application\/json/i.test(head.headers['content-type'] || '')) throw new Error('Não é vídeo');
    const videoSize=head.status===200 && !/hls|dash/i.test(c.raw.type||'') && !/\.(?:m3u8|mpd)(?:[?#]|$)/i.test(c.raw.url) && !/mpegurl|dash\+xml/i.test(head.headers['content-type']||'')?positiveBytes(head.headers['content-length']):undefined;
    return {verified:false,method:'HEAD',latencyMs:now()-start,videoSize};
  }
  let url=c.raw.url;
  if (/\.mpd(?:[?#]|$)/i.test(url)) return {verified:false,method:'DASH sem amostra'};
  const hls=/\.m3u8(?:[?#]|$)/i.test(url) || /hls/i.test(c.raw.type||'');
  if (hls) {
    let playlist;
    for (let depth=0;depth<3;depth++) {
      playlist=depth===0 && initialPlaylist || await request(url,Object.assign({},params,{maxBytes:131072}));
      if (playlist.status<200 || playlist.status>=300 || playlist.truncated || !playlist.text.trim().startsWith('#EXTM3U')) throw new Error('HLS inválido');
      const lines=playlist.text.split(/\r?\n/);
      const variants=[];
      lines.forEach((line,i)=>{
        if(line.startsWith('#EXT-X-STREAM-INF:')) {
          const res=/RESOLUTION=\d+x(\d+)/i.exec(line), bw=/BANDWIDTH=(\d+)/i.exec(line);
          const path=lines.slice(i+1).find(x=>x.trim()&&!x.startsWith('#'));
          if(path)variants.push({url:resolveHttpUrl(path.trim(),playlist.url||url),height:res?Number(res[1]):0,bw:bw?Number(bw[1]):0});
        }
      });
      if(variants.length) {
        const matching=variants.filter(v=>v.height===c.q);
        if(!matching.length && variants.some(v=>v.height)) throw new Error('HLS não oferece a qualidade anunciada');
        url=(matching.length?matching:variants).sort((a,b)=>b.bw-a.bw)[0].url;
        if(!httpUrl(url))throw new Error('URL HLS inválida');
        continue;
      }
      if(lines.some(x=>x.startsWith('#EXT-X-KEY:')&&!/METHOD=NONE/.test(x))) return {verified:false,method:'HLS criptografado'};
      if(lines.some(x=>x.startsWith('#EXT-X-BYTERANGE:'))) return {verified:false,method:'HLS byte-range'};
      const segment=lines.find(x=>x.trim()&&!x.startsWith('#'));
      if(!segment)throw new Error('Sem segmento HLS');
      url=resolveHttpUrl(segment.trim(),playlist.url||url);
      if(!httpUrl(url))throw new Error('URL HLS inválida');
      break;
    }
    if (/\.m3u8(?:[?#]|$)/i.test(url)) return {verified:false,method:'HLS aninhado'};
  }
  const sampleStart=now();
  const response=await request(url,Object.assign({},params,{headers:Object.assign({},c.headers,{Range:'bytes=0-'+(config.sampleBytes-1)}),maxBytes:config.sampleBytes}));
  if (response.status!==200 && response.status!==206) throw new Error('Amostra indisponível');
  if (!hls && response.text.trim().startsWith('#EXTM3U')) {
    return probe(Object.assign({},c,{raw:Object.assign({},c.raw,{type:'hls'})}),config,rawRequest,now,response,start);
  }
  const contentType=response.headers['content-type']||'';
  if (/text\/|application\/(json|xml|.*mpegurl|dash\+xml)/i.test(contentType) || /^\s*(<!doctype|<html|\{\s*"|#EXTM3U)/i.test(response.text.slice(0,64))) throw new Error('Amostra não é mídia');
  const bytes=response.bytes && response.bytes.length || 0;
  if (bytes<32768) return {verified:false,method:'amostra pequena'};
  // Throughput is observed bytes / request + transfer time; never Content-Length / RTT.
  const elapsed=Math.max(1,now()-sampleStart), mbps=bytes*8/elapsed/1000;
  const verified=mbps>=config.minMbps[c.q];
  let videoSize;
  if(!hls){
    const range=/^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(response.headers['content-range']||'');
    if(response.status===206 && range && Number(range[1])<=Number(range[2]) && Number(range[2])<Number(range[3]))videoSize=positiveBytes(range[3]);
    else if(response.status===200)videoSize=positiveBytes(response.headers['content-length']);
  }
  return {verified,method:'amostra',mbps,bytes,latencyMs:now()-start,slow:!verified,mediaType:hls?'hls':'direct',videoSize};
}
function format(c,output,meta) {
  const health=c.health || {verified:false};
  const q=c.q===2160?'4K':c.q ? c.q+'p':'Qualidade desconhecida';
  const bytes=streamSize(c.raw)||health.videoSize;
  const fileSize=bytes?sizeLabel(bytes):typeof c.raw.size==='string'?c.raw.size:undefined;
  const technical=fusionTags(c);
  const tag=health.verified ? health.mbps.toFixed(1)+' Mbps (amostra)' : health.deferred ? 'resolver no Nuvio · sem teste de velocidade' : health.slow ? 'abaixo da velocidade mínima' : c.reportedMbps?c.reportedMbps.toFixed(1)+' Mbps (fonte informa; não verificado)':'velocidade não verificada';
  const title=[meta.title+' ('+(meta.year||'ano não informado')+') · '+q+' · Áudio: '+(c.langs.join(', ')||'não informado')+(technical.length?' · '+technical.join(' · '):''),
    (meta.creators||'Diretor/criador não informado')+' · '+(meta.studios||'Estúdio não informado'),
    'Classificação '+meta.country+': '+(meta.ratings.join(', ')||'não informada')+' · '+tag+(fileSize?' · '+fileSize:'')+' · '+c.source].join('\n');
  const label=output==='native'?title:'Kazuji '+q+' · '+c.groupLanguage;
  if (output==='stremio') {
    const result=Object.assign({},c.raw,{name:label,title,description:title});
    result.behaviorHints=Object.assign({},c.raw.behaviorHints);
    const filename=releaseFilename(c.raw);
    if(filename)result.behaviorHints.filename=filename;
    if(bytes)result.behaviorHints.videoSize=bytes;
    if(Object.keys(c.headers).length) {result.behaviorHints.proxyHeaders=Object.assign({},result.behaviorHints.proxyHeaders,{request:c.headers});result.behaviorHints.notWebReady=true;}
    return result;
  }
  return {name:label,title,url:c.raw.url,quality:q,provider:c.source,language:c.langs.join(', ')||'Desconhecido',
    size:fileSize,type:health.mediaType || (/\.m3u8(?:[?#]|$)/i.test(c.raw.url)?'hls':'direct'),headers:c.headers,
    subtitles:(Array.isArray(c.raw.subtitles)?c.raw.subtitles:[]).filter(s=>httpUrl(s.url)).map(s=>({url:s.url,language:s.lang || s.language || 'und',name:s.name,headers:safeHeaders(s.headers)}))};
}
module.exports={DEFAULTS,normalizeConfig,createAggregator,quality,audioLanguages,supports,resourceUrl,ratingAllowed,parseInput,resolveHttpUrl,candidate};

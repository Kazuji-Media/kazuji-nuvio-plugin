'use strict';

function onSettings() {
  return [
    {
      type: 'text', key: 'torboxApiKey', label: 'Chave de API do TorBox', isPassword: true,
      placeholder: 'Cole sua chave aqui',
      description: 'A chave fica neste perfil e é enviada apenas ao TorBox. Algumas versões do Nuvio deixam o texto visível.',
    },
    {
      type: 'info',
      label: 'Prioridade para 4K, depois 1080p e 720p. Áudio brasileiro ou áudio original com legenda brasileira. Se houver dúvida, escolha outra fonte.',
    },
  ];
}

// Common ISO 639-2 tags in Matroska and MP4. Unknown codes are never assumed to be English.
const languageCodes = {
  eng:'en', por:'pt', jpn:'ja', spa:'es', fra:'fr', fre:'fr', deu:'de', ger:'de',
  ita:'it', kor:'ko', chi:'zh', zho:'zh', rus:'ru', hin:'hi', tha:'th', ara:'ar',
  dan:'da', swe:'sv', tur:'tr', pol:'pl', nor:'no', nld:'nl', dut:'nl', fin:'fi',
  heb:'he', ces:'cs', cze:'cs', tam:'ta', tel:'te', ben:'bn', mal:'ml', vie:'vi',
  ind:'id', hun:'hu', ukr:'uk', yue:'yue', ron:'ro', rum:'ro', ell:'el', gre:'el',
};

function classifyTracks(tracks, originalCode, countries) {
  let dub = false, original = false, subtitles = false;
  for (const track of tracks) {
    if (track.kind === 'video') continue;
    const name = normalized(track.name);
    if (/\b(commentary|comments|comentarios?|audiodescricao|audio description|descriptive audio)\b/.test(name)) continue;
    const tag = track.language.trim().replace(/_/g, '-').toLowerCase();
    const code = tag.split('-')[0];
    const lang = languageCodes[code] || code;
    const brazilianName = /\b(pt br|ptbr|portugues(?:e)? (?:brasil|brazil|brasileiro)|brazilian portuguese)\b/.test(name);
    const regionalConflict = /\b(portugal|pt pt|ptpt|europeu|european|english|ingles|spanish|espanhol|japanese|japones|french|frances)\b/.test(name);
    const br = !regionalConflict && (/^(?:pt|por)-br$/.test(tag) ||
      (brazilianName && /^(?:pt|por|und)?$/.test(tag)));
    if (track.kind === 'audio') {
      dub ||= br;
      const originalRegion = originalCode !== 'pt' ||
        (tag === 'pt-pt' && countries.includes('PT') && !countries.includes('BR'));
      original ||= !br && originalRegion && /^[a-z]{2}$/.test(originalCode) && lang === originalCode;
    } else if (br && !track.forced &&
        !/\b(forced|forcad[ao]s?|forzados?|signs?|songs?|placas?|musicas?|foreign parts|dialogo estrangeiro|parcial|partial)\b/.test(name)) {
      subtitles = true;
    }
  }
  return {dub, original, subtitles};
}

function streamFor(work, media) {
  if (!media) return null;
  const videos = media.tracks.filter(t => t.kind === 'video');
  if (videos.length !== 1) return null;
  const [video] = videos;
  const {width, height} = video;
  if (!width || !height || width > 16384 || height > 8640 || width > 5 * height || height > 5 * width) return null;
  const quality = video.width >= 3840 || video.height >= 2160 ? '4K' :
    video.width >= 1920 || video.height >= 1080 ? '1080p' :
    video.width >= 1280 || video.height >= 720 ? '720p' : '';
  const languagesFound = classifyTracks(media.tracks, work.original, work.countries);
  const {dub, original, subtitles} = languagesFound;
  if (!quality || !(dub || (original && subtitles))) return null;
  const name = 'Kazuji Instant' + (work.series ? ' · T' + work.season + 'E' + work.episode : '');
  const languages = [dub && 'PT-BR', original && work.original.toUpperCase()].filter(Boolean);
  const rank = quality === '4K' ? 4 : quality === '1080p' ? 2 : 1;
  const score = dub ? (subtitles ? (original ? 4 : 3) : 2) : 1;
  const stream = {
    name, title: name, url: media.url, headers: media.headers, quality,
    size: (media.size / 1e9).toFixed(2).replace('.', ',') + ' GB',
    language: 'Áudio ' + languages.join(' + ') + (subtitles ? ' · Leg. PT-BR' : ' · Leg. PT-BR não confirmada'),
    type: 'direct',
  };
  return {stream, rank, score, dub};
}

function choose(results) {
  const ranked = results.filter(Boolean).sort((a, b) => b.rank - a.rank || b.score - a.score);
  const [best] = ranked;
  if (!best) return [];
  const rows = [best.stream];
  // A distinct label keeps the manual alternative after the main item even when Nuvio sorts by name.
  if (best.rank === 4 && !best.dub) {
    const reserve = ranked.find(row => row.rank === 2 && row.dub);
    if (reserve) {
      const name = reserve.stream.name.replace('Kazuji Instant', 'Reserva dublada');
      rows.push({...reserve.stream, name, title: name});
    }
  }
  return rows;
}

// This is a network scheduling hint only. A verified 4K release with all
// three tracks can stop further probes. Rank is always computed from bytes.
function probePriority({file}) {
  const name = normalized(file.short_name || file.name);
  if (/\b(?:2160p?|4k|uhd|3840x\d+)\b/.test(name)) return 2;
  if (/\b(?:720p?|480p?|576p?)\b/.test(name)) return 0;
  return 1;
}

async function verifyCandidates(key, work, entries) {
  const results = [];
  entries.sort((a, b) => probePriority(b) - probePriority(a) || b.file.size - a.file.size);
  // Each QuickJS response holds a binary body and a Base64 copy. Bound simultaneous probes.
  for (let i = 0; i < entries.length; i += 3) {
    const batch = await Promise.all(entries.slice(i, i + 3).map(async entry => {
      try { return streamFor(work, await probe(key, entry)); }
      catch (_) { return null; }
    }));
    results.push(...batch);
    if (batch.some(row => row && row.rank === 4 && row.score === 4)) break;
  }
  return results;
}

async function getStreams(id, mediaType, season, episode) {
  const key = String(globalThis.SCRAPER_SETTINGS?.torboxApiKey || '').trim();
  const request = requestIdentity(id, mediaType, season, episode);
  if (!request || !/^[A-Za-z0-9._~+=/-]{12,512}$/.test(key)) return [];
  try {
    const work = await metadata(request);
    if (!work) return [];
    const entries = await library(key, work);
    return choose(await verifyCandidates(key, work, entries));
  } catch (_) {
    // A fetch error can include a private URL. Never relay it to QuickJS logs.
  }
  return [];
}

module.exports = {getStreams, onSettings};

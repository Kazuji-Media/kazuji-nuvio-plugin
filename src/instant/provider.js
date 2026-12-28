'use strict';

const preferredLanguages = {
  'pt-BR':'Português (Brasil)', 'pt-PT':'Português (Portugal)',
  'es-MX':'Espanhol (México)', 'es-ES':'Espanhol (Espanha)', 'es-419':'Espanhol (América Latina)',
  'en-US':'Inglês (Estados Unidos)', 'en-GB':'Inglês (Reino Unido)',
  'fr-FR':'Francês (França)', 'fr-CA':'Francês (Canadá)', 'de-DE':'Alemão (Alemanha)',
  'it-IT':'Italiano (Itália)', 'ja-JP':'Japonês (Japão)', 'ko-KR':'Coreano (Coreia do Sul)',
  'zh-CN':'Chinês (China)', 'zh-TW':'Chinês (Taiwan)', 'hi-IN':'Hindi (Índia)',
};

function preferredLanguage() {
  const value = String(globalThis.SCRAPER_SETTINGS?.preferredLanguage || '').trim().toLowerCase().replace(/[-_]/g, '');
  const choice = Object.keys(preferredLanguages).find(tag => tag.toLowerCase().replace('-', '') === value);
  return (choice || 'pt-BR').toUpperCase();
}

function onSettings() {
  return [
    {
      type: 'text', key: 'torboxApiKey', label: 'Chave de API do TorBox', isPassword: true,
      placeholder: 'Cole sua chave aqui',
      description: 'A chave fica neste perfil e é enviada apenas ao TorBox. Algumas versões do Nuvio deixam o texto visível.',
    },
    {
      type: 'select', key: 'preferredLanguage', label: 'Idioma preferido', defaultValue: 'pt-BR',
      options: Object.entries(preferredLanguages).map(([value,label]) => ({value,label})),
      description: 'Mostra apenas o idioma escolhido e o original da obra. A região da faixa precisa ser confirmada.',
    },
    {
      type: 'info',
      label: 'Prioridade para 4K, 2K, 1080p e 720p. Áudio no idioma preferido ou áudio original com legenda completa no idioma preferido.',
    },
  ];
}

function streamFor(work, media, basename) {
  if (!media) return null;
  const videos = media.tracks.filter(t => t.kind === 'video');
  if (videos.length !== 1) return null;
  const [video] = videos;
  const {width, height} = video;
  if (!width || !height || width > 16384 || height > 8640 || width > 5 * height || height > 5 * width) return null;
  const rank = width >= 3840 || height >= 2160 ? 4 :
    width >= 2560 || height >= 1440 ? 3 :
    width >= 1920 || height >= 1080 ? 2 :
    width >= 1280 || height >= 720 ? 1 : 0;
  const quality = ['', '720p', '1080p', '2K', '4K'][rank];
  const languagesFound = classifyTracks(media.tracks, work.original, work.countries, work.preferred);
  const {dub, original, subtitles} = languagesFound;
  if (!quality || !(dub || (original && subtitles))) return null;
  const detail = work.series ? work.episodeName : movieEdition(work, basename);
  // Nuvio Mobile includes the stream name, but not its subtitle, in player badge matching.
  const name = 'Kazuji Instant' + (work.series ? ' · T' + work.season + 'E' + work.episode : '') +
    (detail ? ' · ' + detail : '') + '\n' + languagesFound.label;
  const score = dub ? (subtitles ? (original ? 4 : 3) : 2) : 1;
  const stream = {
    name, title: name, url: media.url, headers: media.headers, quality,
    size: (media.size / 1e9).toFixed(2).replace('.', ',') + ' GB',
    language: 'Em cache' + (subtitles ? '' : ' · Leg. ' + work.preferred + ' não confirmada'),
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
      try { return streamFor(work, await probe(key, entry), entry.basename); }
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
    work.preferred = preferredLanguage();
    const entries = await library(key, work);
    if (work.series && entries.length) work.episodeName = await work.episodeTitle();
    return choose(await verifyCandidates(key, work, entries));
  } catch (_) {
    // A fetch error can include a private URL. Never relay it to QuickJS logs.
  }
  return [];
}

module.exports = {getStreams, onSettings};

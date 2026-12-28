'use strict';

// ISO 639-2 terminology and bibliographic codes with a two-letter equivalent.
// Regional tags come from the track. The language alone never identifies a country.
const languageCodes = {
  aar:'aa', abk:'ab', afr:'af', aka:'ak', alb:'sq', amh:'am', ara:'ar', arg:'an', arm:'hy', asm:'as',
  ava:'av', ave:'ae', aym:'ay', aze:'az', bak:'ba', bam:'bm', baq:'eu', bel:'be', ben:'bn', bih:'bh',
  bis:'bi', bod:'bo', bos:'bs', bre:'br', bul:'bg', bur:'my', cat:'ca', ces:'cs', cha:'ch', che:'ce',
  chi:'zh', chu:'cu', chv:'cv', cor:'kw', cos:'co', cre:'cr', cym:'cy', cze:'cs', dan:'da', deu:'de',
  div:'dv', dut:'nl', dzo:'dz', ell:'el', eng:'en', epo:'eo', est:'et', eus:'eu', ewe:'ee', fao:'fo',
  fas:'fa', fij:'fj', fin:'fi', fra:'fr', fre:'fr', fry:'fy', ful:'ff', geo:'ka', ger:'de', gla:'gd',
  gle:'ga', glg:'gl', glv:'gv', gre:'el', grn:'gn', guj:'gu', hat:'ht', hau:'ha', heb:'he', her:'hz',
  hin:'hi', hmo:'ho', hrv:'hr', hun:'hu', hye:'hy', ibo:'ig', ice:'is', ido:'io', iii:'ii', iku:'iu',
  ile:'ie', ina:'ia', ind:'id', ipk:'ik', isl:'is', ita:'it', jav:'jv', jpn:'ja', kal:'kl', kan:'kn',
  kas:'ks', kat:'ka', kau:'kr', kaz:'kk', khm:'km', kik:'ki', kin:'rw', kir:'ky', kom:'kv', kon:'kg',
  kor:'ko', kua:'kj', kur:'ku', lao:'lo', lat:'la', lav:'lv', lim:'li', lin:'ln', lit:'lt', ltz:'lb',
  lub:'lu', lug:'lg', mac:'mk', mah:'mh', mal:'ml', mao:'mi', mar:'mr', may:'ms', mkd:'mk', mlg:'mg',
  mlt:'mt', mon:'mn', mri:'mi', msa:'ms', mya:'my', nau:'na', nav:'nv', nbl:'nr', nde:'nd', ndo:'ng',
  nep:'ne', nld:'nl', nno:'nn', nob:'nb', nor:'no', nya:'ny', oci:'oc', oji:'oj', ori:'or', orm:'om',
  oss:'os', pan:'pa', per:'fa', pli:'pi', pol:'pl', por:'pt', pus:'ps', que:'qu', roh:'rm', ron:'ro',
  rum:'ro', run:'rn', rus:'ru', sag:'sg', san:'sa', sin:'si', slk:'sk', slo:'sk', slv:'sl', sme:'se',
  smo:'sm', sna:'sn', snd:'sd', som:'so', sot:'st', spa:'es', sqi:'sq', srd:'sc', srp:'sr', ssw:'ss',
  sun:'su', swa:'sw', swe:'sv', tah:'ty', tam:'ta', tat:'tt', tel:'te', tgk:'tg', tgl:'tl', tha:'th',
  tib:'bo', tir:'ti', ton:'to', tsn:'tn', tso:'ts', tuk:'tk', tur:'tr', twi:'tw', uig:'ug', ukr:'uk',
  urd:'ur', uzb:'uz', ven:'ve', vie:'vi', vol:'vo', wel:'cy', wln:'wa', wol:'wo', xho:'xh', yid:'yi',
  yor:'yo', zha:'za', zho:'zh', zul:'zu',
};

function trackLocale(track, name) {
  const tag = track.language.trim().replace(/_/g, '-').toLowerCase();
  const brName = /\b(pt br|ptbr|portugues(?:e)? (?:brasil|brazil|brasileiro|br)|brazilian portuguese)\b/.test(name);
  const ptName = /\b(portugal|pt pt|ptpt|europeu|european portuguese)\b/.test(name);
  if (brName && ptName) return '';
  if (brName && /^(?:(?:pt|por)(?:-br)?|und)?$/.test(tag)) return 'PT-BR';
  if (ptName && /^(?:pt|por)$/.test(tag)) return 'PT-PT';
  const match = /^([a-z]{2,3})(-[a-z]{4})?(-(?:[a-z]{2}|\d{3}))?$/.exec(tag);
  if (!match || /^(?:und|mul|zxx|mis)$/.test(match[1])) return '';
  const language = languageCodes[match[1]] || match[1];
  const region = match[3] || '';
  if (language === 'pt' && ((region === '-br' && ptName) || (region !== '-br' && brName))) return '';
  if (language !== 'pt' && (brName || ptName)) return '';
  return (language + (match[2] || '') + region).toUpperCase();
}

function classifyTracks(tracks, originalCode, countries) {
  const audio = new Set(), captions = new Set(), originals = new Set();
  for (const track of tracks) {
    if (track.kind === 'video') continue;
    const name = normalized(track.name);
    if (/\b(commentary|comments|comentarios?|audiodescricao|audio description|descriptive audio)\b/.test(name)) continue;
    const locale = trackLocale(track, name);
    if (!locale) continue;
    if (locale.startsWith('PT') && /\b(english|ingles|spanish|espanhol|japanese|japones|french|frances)\b/.test(name)) continue;
    const lang = locale.split('-')[0].toLowerCase();
    if (track.kind === 'audio') {
      audio.add(locale);
      const originalRegion = lang !== 'pt' ||
        (locale === 'PT-PT' && countries.includes('PT') && !countries.includes('BR')) ||
        (locale === 'PT-BR' && countries.includes('BR') && !countries.includes('PT'));
      if (originalRegion && /^[a-z]{2,3}$/.test(originalCode) && lang === originalCode) originals.add(locale);
    } else if (!track.forced && !/\b(forced|forcad[ao]s?|forzados?|signs?|songs?|placas?|musicas?|foreign parts|dialogo estrangeiro|parcial|partial)\b/.test(name)) {
      captions.add(locale);
    }
  }
  const dub = audio.has('PT-BR');
  // A Brazilian original gets a star, but does not count as a second audio track.
  const original = [...originals].some(locale => locale !== 'PT-BR');
  const subtitles = captions.has('PT-BR');
  const showAll = String(globalThis.SCRAPER_SETTINGS?.showAllLanguages) === 'true';
  function row(items, isAudio) {
    const priority = locale => locale === 'PT-BR' ? 2 :
      (isAudio ? originals.has(locale) : locale.split('-')[0].toLowerCase() === originalCode) ? 1 : 0;
    const ordered = [...items].sort((a, b) => priority(b) - priority(a));
    const visible = showAll || ordered.length <= 2 ? ordered :
      ordered.slice(0, priority(ordered[1]) ? 2 : 1);
    const labels = visible.map(locale => (isAudio ? '🔊 ' : '💬 ') + locale +
      (isAudio && originals.has(locale) ? ' ★ Original' : ''));
    if (items.size > visible.length) labels.push('+' + (items.size - visible.length));
    return labels.join(' · ');
  }
  const label = [row(audio, true), row(captions, false)].filter(Boolean).join('\n');
  return {dub, original, subtitles, label};
}

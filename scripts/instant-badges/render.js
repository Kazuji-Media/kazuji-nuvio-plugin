'use strict';

// Development-only generator. The installed pack contains just rules and PNGs.
const fs = require('node:fs');
const path = require('node:path');
const {Resvg} = require('@resvg/resvg-js');
const catalog = require('../../badges.json');
const glyphs = require('../../src/fusion-glyphs.json');
const regions = require('./regions.json');
const target = path.resolve(__dirname, '../../instant/badges.json');
const flagDir = path.join(path.dirname(require.resolve('flagpack-core/package.json')), 'svg/s');

const speaker = '<path d="M2 9h5l5-4v14l-5-4H2z" fill="currentColor"/><path d="M16 8c2.5 2.2 2.5 5.8 0 8M19 5c4.3 4.2 4.3 9.8 0 14"/>';
const captions = '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M6 11h3m4 0h5m-12 4h7m3 0h2"/>';
const clapper = '<g fill="#FFD16B" stroke="none" fill-rule="evenodd">' +
  '<path d="M1.1 10.8H22.9V19Q22.9 22 20 22H4Q1.1 22 1.1 19Z M5.2 10.8H8.1L10.6 14.6H7.7Z M13.4 10.8H16.3L18.8 14.6H15.9Z"/>' +
  '<g transform="rotate(-13 1.5 9.1)"><path d="M1.25 9.1V6.4Q1.25 4.5 3.05 4.5H21.9Q22.9 4.5 22.9 5.6V9.1Z M5.5 9.1H8.4L11.1 4.5H8.2Z M13.8 9.1H16.7L19.4 4.5H16.5Z"/></g></g>';
const globe = '<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.3" ry="10"/><path d="M2 12h20"/>';
// C1. The two inks are clipped slightly inside the coloured faces so that
// the cone, wave and caption lines never join across the transparent cut.
function combinedIcon() {
  const plate = color => '<rect x="1" y="2" width="60" height="44" rx="7" fill="' + color + '"/>';
  function split(id, gap, top, bottom) {
    const slope = 1.22;
    const edge = 31 + 24 * slope;
    const left = edge - gap / 2, right = edge + gap / 2;
    return '<defs><clipPath id="' + id + 'A"><path d="M0 0H' + left + 'L' + (left-48*slope) + ' 48H0Z"/></clipPath>' +
      '<clipPath id="' + id + 'B"><path d="M' + right + ' 0H88V48H' + (right-48*slope) + 'Z"/></clipPath></defs>' +
      '<g clip-path="url(#' + id + 'A)">' + top + '</g><g clip-path="url(#' + id + 'B)">' + bottom + '</g>';
  }
  // The original 14.2-unit cone is 35% wider, within the same 62 × 48 frame.
  const sound = '<path d="M8.5 12.5H13.74468L22.67 6Q25.17 4.5 25.17 7.5V33Q25.17 36 22.67 34.5L13.74468 25H8.5Q6 25 6 22.5V15Q6 12.5 8.5 12.5Z" fill="#101621"/>' +
    '<path d="M31.37 9Q39.37 17 31.37 25" fill="none" stroke="#101621" stroke-width="5.1" stroke-linecap="round"/>';
  const lines = '<path d="M10 23H53 M12 35H35M44 35H53" fill="none" stroke="#101621" stroke-width="5.8" stroke-linecap="round"/>';
  return '<g transform="translate(2 0)">' + split('face',4,plate('#91D4FF'),plate('#C2B7FF')) +
    split('ink',9,sound,lines) + '</g>';
}
const combined = combinedIcon();

function cacheIcon(top, left, right) {
  const cube = 'M29.84 2.07 Q32 .8231 34.16 2.07 L56.84 15.1645 Q59 16.4115 59 18.9055 V45.0945 Q59 47.5885 56.84 48.8355 L34.16 61.93 Q32 63.1769 29.84 61.93 L7.16 48.8355 Q5 47.5885 5 45.0945 V18.9055 Q5 16.4115 7.16 15.1645 Z';
  const cutout = 'M43.5 27.68 L53.65 21.82 L46.3 35.25 L56.4 29.42 L40.1 55.8 L42.1 42.95 L34.7 47.22 Z';
  return png(48,'<g transform="scale(.75)"><defs><clipPath id="cube"><path clip-rule="evenodd" fill-rule="evenodd" d="' +
    cube + ' ' + cutout + '"/></clipPath></defs><g clip-path="url(#cube)"><path fill="' + right + '" d="M0 0H64V64H0Z"/>' +
    '<path fill="' + left + '" d="M0 0H32V64H0Z"/><path fill="' + top + '" d="M0 0H64V13.5248L32 32 0 13.5248Z"/></g></g>');
}
function icon(body, color, x, side = 44) {
  return '<g transform="translate(' + x + ' ' + (48 - side) / 2 + ') scale(' + side / 24 + ')"' +
    ' fill="none" color="' + color + '" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">' +
    body + '</g>';
}
function png(width, body) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="48" viewBox="0 0 ' + width + ' 48">' + body + '</svg>';
  const raster = new Resvg(svg, {font:{loadSystemFonts:false}}).render();
  return 'data:image/png;base64,' + raster.asPng().toString('base64');
}
function flag(region) {
  if (region === 'world') return icon(globe, '#DAE1EE', 56);
  const file = (region === 'GB' ? 'GB-UKM' : region) + '.svg';
  const source = fs.readFileSync(path.join(flagDir,file), 'utf8');
  if (!/viewBox="0 0 16 12"/.test(source) || /<script|<image|<foreignObject|href="(?!#)|url\((?!#)/i.test(source)) {
    throw new Error('Unexpected Flagpack artwork in ' + file);
  }
  const paths = source.slice(source.indexOf('>') + 1, source.lastIndexOf('</svg>'));
  const rect = '<rect x="52" y="3" width="56" height="42" rx="6"/>';
  return '<defs><clipPath id="round">' + rect + '</clipPath></defs>' +
    '<g clip-path="url(#round)"><g transform="translate(52 3) scale(3.5)" fill="none">' + paths + '</g></g>' +
    '<g fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="1.5">' + rect + '</g>';
}
// No text is drawn on track artwork. Its full accessible name lives in the rule.
function trackImage(type, region) {
  if (type === 'combined') return png(128,combined + '<g transform="translate(16 0)">' + flag(region) + '</g>');
  const role = type === 'original' ? icon(clapper,'#FFD16B',3) :
    type === 'sub' ? icon(captions,'#C2B7FF',3) : icon(speaker,'#91D4FF',3);
  return png(112,role + flag(region));
}
function textImage(label) {
  const scale = 44 / glyphs.unitsPerEm;
  const y = 24 + 1493 * scale / 2;
  let x = 5;
  let artwork = '';
  for (const char of label) {
    const glyph = glyphs.glyphs[char];
    artwork += '<path fill="#F5F7FC" d="' + glyph.path + '" transform="translate(' + x + ' ' + y + ') scale(' + scale + ' ' + -scale + ')"/>';
    x += glyph.advance * scale;
  }
  return png(Math.ceil(x + 5),artwork);
}

const filters = [];
const groups = Object.entries({original:'Áudio original',resolution:'Resolução',availability:'Disponibilidade',
  combined:'Áudio e legenda',audio:'Áudio',sub:'Legenda'})
  .map(([id,name]) => ({id,name,color:'#FFF5F7FC',isExpanded:false}));
function add(groupId, id, name, pattern, imageURL, tagColor='#FF232832', borderColor='#FF424956') {
  filters.push({groupId,id,name,pattern,imageURL,tagColor,borderColor,textColor:'#FFF5F7FC',tagStyle:'filled',type:'filter',isEnabled:true});
}
const locations = {...regions,world:'Região não especificada'};
const symbols = {original:'🎬',combined:'🔊💬',audio:'🔊',sub:'💬'};
function trackRule(type, region) {
  const title = groups.find(g => g.id === type).name + ' · ' + locations[region];
  // A boundary before the symbol prevents 💬 matching inside 🔊💬.
  const pattern = '(?:^|\\s)' + symbols[type] + '\\s+[A-Z]{2,3}(?:-[A-Z]{4})?' +
    (region === 'world' ? '(?:-\\d{3})?' : '-' + region) + '(?![A-Z0-9-])';
  add(type,type + '-' + region,title,pattern,trackImage(type,region));
}
// The player keeps only the leading badges that fit in one row.
for (const region of Object.keys(locations)) trackRule('original',region);
for (const [label,pattern] of [['4K','4k|2160[pi]?|uhd'],['2K','2k|1440p?'],['1080p','1080[pi]?'],['720p','720[pi]?']]) {
  add('resolution',label,label,'(?i)\\b(?:' + pattern + ')\\b',textImage(label.toUpperCase()));
}
includeBadge('480p');
add('availability','ready','Em cache','(?:^|\\s)(?:Kazuji Instant|Reserva dublada)\\s.*(?:🎬|🔊)',
  cacheIcon('#97FACB','#2BBD83','#42E89C'),'#FF112F25','#FF28634B');
add('availability','pending','Carregando','(?:⏳|⌛)\\s*(?:Aguardando|Pendente|Carregando)\\b',
  cacheIcon('#FFE89D','#E6A22A','#FFCA48'),'#FF352913','#FF735821');
add('availability','unavailable','Indisponível','❌\\s*Indisponível\\b',
  cacheIcon('#FFB4B4','#E7565F','#FF7880'),'#FF381F25','#FF82414A');
for (const role of ['combined','audio','sub']) {
  trackRule(role,'BR');
  for (const region of Object.keys(locations)) if (region !== 'BR') trackRule(role,region);
}

// Mobile activates a single Fusion pack. Keep the catalog artwork and colours
// inline so the player can use it alongside the Instant track badges.
function includeBadge(id, {groupId, pattern} = {}) {
  const badge = catalog.filters.find(f => f.id === id);
  const group = groupId || badge.groupId;
  if (!groups.some(g => g.id === group)) {
    const source = catalog.groups.find(g => g.id === group);
    if (!source) throw new Error('Grupo Fusion desconhecido: ' + group);
    groups.push({...source, isExpanded:false});
  }
  const image = fs.readFileSync(path.join(__dirname, '../../assets/fusion', id + '-v3.png'));
  filters.push({...badge, groupId:group, pattern:pattern || badge.pattern,
    imageURL:'data:image/png;base64,' + image.toString('base64')});
}
// DV is also the ISO language code for Dhivehi. The player flattens line breaks.
includeBadge('a-dv', {
  pattern:'(?i)^(?!.*(?:🎬|🔊|💬)\\s+dv\\b).*\\b(?:dv|uhdrdv|fhdrdv|dovi|dolby[\\s._-]?vision)\\b',
});
for (const id of ['v-hdr10p','v-hdr10']) includeBadge(id, {groupId:'hdr'});
includeBadge('v-hdr', {
  groupId:'hdr', pattern:'(?i)^(?!.*\\b(?:dv|dovi|dolby[\\s._-]?vision|hlg)\\b)(?!.*hdr[\\s._-]?10).*\\bhdr\\b',
});
for (const id of ['hlg','sdr']) includeBadge(id);
// In an Instant episode title, the text after T1E2 is the episode name.
const movie = '(?i)^(?!.*(?:Kazuji Instant|Reserva dublada) · T\\d+E\\d+\\b).*\\b';
includeBadge('director-s-cut', {
  pattern:movie + "(?:director(?:['’ ._-]?s)?[ ._-]?cut|vers[aã]o[ ._-]+do[ ._-]+diretor)\\b",
});
includeBadge('extended', {pattern:movie + '(?:extended|vers[aã]o[ ._-]+estendida)\\b'});
includeBadge('v-imax', {pattern:movie + 'imax\\b'});
includeBadge('a-at');
// The player skips metadata groups already filled by the decoder. Keep audio
// formats in the catalog's "ga" group, separate from the "audio" track icon.
for (const id of ['a-th','a-dp','a-dd','a-dtsx','a-dtsma','a-dtshd']) includeBadge(id);
includeBadge('a-dts', {pattern:'(?i)^(?!.*\\bdts[-_.: ]?(?:hd|ma|xll|x)\\b).*\\bdts\\b'});
for (const id of ['aac','flac','pcm','mp3']) {
  includeBadge(id, {groupId:'ga'});
}
for (const id of ['ch-71','ch-51','6-1','2-0','1-0']) {
  const {pattern} = catalog.filters.find(f => f.id === id);
  includeBadge(id, {groupId:'channels', pattern:pattern + '(?!\\s*[kmgt]i?b\\b)'});
}
for (const id of ['q-r','q-b','web-dl','webrip','hdcam','dvdrip']) includeBadge(id, {groupId:'source'});
for (const id of ['hevc','avc','av1','vp9','10bit','12bit']) includeBadge(id);
for (const id of ['proper','repack']) includeBadge(id);

const output = JSON.stringify({filters,groups},null,2) + '\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target,'utf8') !== output) throw new Error('Regere os selos com npm run render:instant-badges');
} else {
  fs.writeFileSync(target,output);
}
console.log('Kazuji Instant Fusion · ' + filters.length + ' selos em ' + Math.round(Buffer.byteLength(output) / 1024) + ' KiB');

'use strict';

// Development-only generator. The installed pack contains just rules and PNGs.
const fs = require('node:fs');
const path = require('node:path');
const {Resvg} = require('@resvg/resvg-js');
const glyphs = require('../../src/fusion-glyphs.json');
const regions = require('./regions.json');
const target = path.resolve(__dirname, '../../instant/badges.json');
const flagDir = path.join(path.dirname(require.resolve('flagpack-core/package.json')), 'svg/s');

const speaker = '<path d="M2 9h5l5-4v14l-5-4H2z" fill="currentColor"/><path d="M16 8c2.5 2.2 2.5 5.8 0 8M19 5c4.3 4.2 4.3 9.8 0 14"/>';
const captions = '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M6 11h3m4 0h5m-12 4h7m3 0h2"/>';
const star = '<path d="M12 2l3 6.7 7 .8-5.2 5.1 1.2 7.2-6-3.6-6 3.6 1.2-7.2L2 9.5l7-.8z" fill="currentColor" stroke="none"/>';
const globe = '<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.3" ry="10"/><path d="M2 12h20"/>';
const bolt = '<path d="M14 2L4 14h7l-1 8 10-12h-8z" fill="currentColor"/>';
const clock = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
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
  const role = type === 'sub' ? icon(captions,'#C2B7FF',3) : icon(speaker,'#91D4FF',3);
  const original = type === 'original';
  return png(original ? 154 : 112, role + flag(region) + (original ? icon(star,'#FFD16B',114,38) : ''));
}
function textImage(label, color = '#F5F7FC', symbol = '') {
  const scale = (label.length > 6 ? 36 : 44) / glyphs.unitsPerEm;
  // Leave room for the three track badges beside the quality and cache status.
  const advance = symbol ? scale * 0.79 : scale;
  const y = 24 + 1493 * scale / 2;
  let x = symbol ? 38 : 5;
  let artwork = symbol ? icon(symbol,color,0,38) : '';
  for (const char of label) {
    const glyph = glyphs.glyphs[char];
    artwork += '<path fill="' + color + '" d="' + glyph.path + '" transform="translate(' + x + ' ' + y + ') scale(' + advance + ' ' + -scale + ')"/>';
    x += glyph.advance * advance;
  }
  return png(Math.ceil(x + 5),artwork);
}

const filters = [];
const groups = Object.entries({resolution:'Resolução',availability:'Disponibilidade',audio:'Áudio',original:'Áudio original',sub:'Legenda'})
  .map(([id,name]) => ({id,name,color:'#FFF5F7FC',isExpanded:false}));
function add(groupId, id, name, pattern, imageURL, tagColor='#FF232832', borderColor='#FF424956') {
  filters.push({groupId,id,name,pattern,imageURL,tagColor,borderColor,textColor:'#FFF5F7FC',tagStyle:'filled',type:'filter',isEnabled:true});
}
for (const [label,pattern] of [['4K','4[kK]|2160[pP]?|UHD'],['2K','2[kK]|1440[pP]?'],['1080p','1080[pP]?'],['720p','720[pP]?']]) {
  add('resolution',label,label,'\\b(?:' + pattern + ')\\b',textImage(label.toUpperCase()));
}
add('availability','ready','Pronto','^(?:Kazuji Instant|Reserva dublada)\\s.*🔊|⚡\\s*Pronto\\b',
  textImage('PRONTO','#8FF2D0',bolt),'#FF13342E','#FF2A6658');
add('availability','pending','Aguardando','(?:⏳|⌛)\\s*(?:Aguardando|Pendente)\\b',
  textImage('PENDENTE','#FFE1A3',clock),'#FF3A2E17','#FF685333');

const locations = {...regions,world:'Região não especificada'};
function trackRule(type, region) {
  const title = groups.find(g => g.id === type).name + ' · ' + locations[region];
  const pattern = (type === 'sub' ? '💬' : '🔊') + '\\s*[A-Z]{2,3}(?:-[A-Z]{4})?' +
    (region === 'world' ? '(?:-\\d{3})?' : '-' + region) + '(?![A-Z0-9-])' +
    (type === 'original' ? '\\s*★' : type === 'audio' ? '(?!\\s*★)' : '');
  add(type,type + '-' + region,title,pattern,trackImage(type,region));
}
// The player keeps only the leading badges that fit in one row.
trackRule('audio','BR');
for (const region of Object.keys(locations)) trackRule('original',region);
trackRule('sub','BR');
for (const region of Object.keys(locations)) if (region !== 'BR') trackRule('audio',region);
for (const region of Object.keys(locations)) if (region !== 'BR') trackRule('sub',region);

const output = JSON.stringify({filters,groups},null,2) + '\n';
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target,'utf8') !== output) throw new Error('Regere os selos com npm run render:instant-badges');
} else {
  fs.writeFileSync(target,output);
}
console.log('Kazuji Instant Fusion · ' + filters.length + ' selos em ' + Math.round(Buffer.byteLength(output) / 1024) + ' KiB');

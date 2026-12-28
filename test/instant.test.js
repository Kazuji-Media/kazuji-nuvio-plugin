'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const directory = path.join(__dirname, '..', 'instant');
function installed(settings = {}, fetch = () => { throw new Error('unexpected network access'); }) {
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
  const code = fs.readFileSync(path.join(directory, manifest.scrapers[0].filename), 'utf8');
  const context = vm.createContext({
    module: {exports: {}}, SCRAPER_SETTINGS: settings, TMDB_API_KEY: 'tmdb-fixture',
    fetch, TextDecoder, btoa, setTimeout, clearTimeout,
  });
  vm.runInContext('(function() {\n' + code + '\n})();', context, {timeout: 1500});
  return {manifest, code, ...context.module.exports};
}

test('Instant installs by itself and stays silent until the user configures the provider', async () => {
  const calls = [];
  const plugin = installed({}, url => calls.push(url));
  assert.equal(plugin.manifest.scrapers.length, 1);
  const [provider] = plugin.manifest.scrapers;
  assert.equal(provider.id, 'kazuji-instant');
  assert.equal(provider.name, 'Kazuji Instant');
  assert.equal(provider.hasSettings, true);
  assert.deepEqual(provider.supportedTypes, ['movie', 'tv']);
  assert.doesNotMatch(plugin.code, /KazujiCatalog|require\(|process\.env/);
  const key = plugin.onSettings().find(field => field.key === 'torboxApiKey');
  assert.ok(key.isPassword);
  assert.equal(key.defaultValue || '', '');
  assert.equal((await plugin.getStreams('tt1234567', 'tv', 1, 2)).length, 0);
  assert.deepEqual(calls, []);
});

// Minimal, nested Matroska elements. No container metadata is supplied by the index.
function element(id, ...parts) {
  const bytes = Buffer.concat(parts.map(v => Buffer.isBuffer(v) ? v : Buffer.from(v)));
  const length = bytes.length < 127 ? [128 + bytes.length] : [64 + (bytes.length >> 8), bytes.length & 255];
  return Buffer.concat([Buffer.from(id, 'hex'), Buffer.from(length), bytes]);
}
const be16 = n => [n >> 8, n & 255];
function mkv({width=3840, height=1744, audio=['pt-BR', 'en'], subs=['pt-BR'], other=[]} = {}) {
  const track = (type, lang, name='', forced=false, extras=[]) =>
    element('ae', element('83', [type]), element('22b59d', lang), element('536e', name),
      element('55aa', [+forced]), element('86', type === 1 ? 'V_MPEGH/ISO/HEVC' : type === 2 ? 'A_EAC3' : 'S_TEXT/UTF8'), ...extras);
  const entry = (type, item) => typeof item === 'string' ? track(type, item) : track(type, ...item);
  const tracks = element('1654ae6b',
    track(1, 'und', '', false, [element('e0', element('b0', be16(width)), element('ba', be16(height)))]),
    ...audio.map(a => entry(2,a)), ...subs.map(s => entry(17,s)), ...other);
  const data = Buffer.concat([element('1a45dfa3', element('4282', 'matroska')),
    Buffer.from('1853806701ffffffffffffff', 'hex'), tracks]);
  const buf=Buffer.alloc(65536);
  data.copy(buf);
  return buf;
}

const testKey = 'instant-test-key-no-real-credential';
const dav = file=>'https://webdav.torbox.app/'+file.name.split('/').map(encodeURIComponent).join('/');
const show = {id: 291, name:'Porto Leste', original_name:'East Port', original_language:'en',
  first_air_date:'2026-11-01',external_ids:{imdb_id:'tt1234567'}};
const video = (id, filename, size=7651182012) => ({id, name:filename, short_name:filename.split('/').pop(), size, mimetype:'video/x-matroska'});
const pack = (files, overrides={}) => ({id:811, download_type:'torrent', name:'Porto Leste (2026)',
  download_finished:true, download_present:true, cached:true, files, ...overrides});
const e1=video(6,'Porto Leste S01E01 WEB-DL 2160p DUAL.mkv',7496200960);
const e2=video(5,'Porto Leste S01E02 WEB-DL 2160p DUAL.mkv');
function service({downloads=[pack([e1,e2])], media={}, metadata=show, handler=()=>undefined}={}) {
  const calls=[];
  const json=(obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{'Content-Type':'application/json'}});
  const fetch=async (url, options={})=>{
    const u=new URL(url), p=u.searchParams, headers=new Headers(options.headers||{});
    calls.push({u,options,headers});
    const custom=await handler(u,options,json);
    if(custom!==undefined)return custom;
    if(u.hostname==='api.themoviedb.org'){
      if(u.pathname.startsWith('/3/find/'))return json({tv_results:[show],movie_results:[]});
      return json(metadata);
    }
    if(u.hostname==='api.torbox.app'){
      if(u.pathname==='/v1/api/downloads/search'){
        if(headers.get('authorization')!=='Bearer '+testKey||p.get('files')!=='true')return json({},401);
        return json({success:true,data:downloads});
      }
    }
    if(u.hostname==='webdav.torbox.app'){
      const path=decodeURIComponent(u.pathname.slice(1));
      const file=downloads.flatMap(d=>d.files).find(f=>f.name===path);
      const id=file?.id;
      if(headers.get('authorization')!=='Basic '+btoa('torbox:'+testKey))return json({},401);
      if(!file || headers.get('Range')!=='bytes=0-65535')return json({},416);
      const bytes=media[id]||mkv();
      return new Response(bytes,{status:206,headers:{'content-range':'bytes 0-'+(bytes.length-1)+'/'+file.size,'Content-Type':'video/x-matroska'}});
    }
    return json({},404);
  };
  return {calls,fetch};
}
function ready(api, settings={}) {
  return installed({torboxApiKey:testKey,...settings},api.fetch);
}

test('Play T1E2 resolves only that TorBox file, verifies its MKV tracks, and keeps secrets out of URLs and metadata services', async () => {
  const api=service();
  const rows=await ready(api).getStreams('291','tv',1,2);
  assert.equal(rows.length,1);
  assert.equal(rows[0].url,dav(e2));
  assert.deepEqual(Object.entries(rows[0].headers),[['Authorization','Basic '+btoa('torbox:'+testKey)]]);
  assert.match(rows[0].name,/Kazuji Instant.*T1E2/);
  assert.equal(rows[0].quality,'4K');
  assert.match(rows[0].name,/\n🎬 EN · 🔊💬 PT-BR$/);
  assert.equal(rows[0].language,'Em cache');
  assert.match(rows[0].size,/7[,.]65 GB/);
  assert.ok(!JSON.stringify(rows).includes(testKey));
  assert.deepEqual(api.calls.filter(c=>c.u.hostname==='webdav.torbox.app').map(c=>c.u.href),[dav(e2)]);
  for(const {u,options} of api.calls){
    assert.equal(options.redirect,'manual');
    assert.ok(!u.href.includes(testKey));
    if(!['api.torbox.app','webdav.torbox.app'].includes(u.hostname))assert.equal(options.headers?.Authorization,undefined);
    assert.ok(!u.pathname.includes('requestdl'));
  }
});

test('real dimensions outrank release names and dubbing, with a labeled manual 1080p alternative', async () => {
  const dub = video(1,'Porto Leste S01E02 DS4K 2160p DUAL.mkv');
  const four = video(2,'Porto Leste S01E02 remaster.mkv');
  const api=service({downloads:[pack([dub,four])],media:{
    1:mkv({width:1920,height:802}),
    2:mkv({width:3840,height:1606,audio:['en']}),
  }});
  const results=await ready(api).getStreams('tt1234567:1:2','series',1,2);
  assert.deepEqual(Array.from(results,r=>[r.quality,r.url]),[
    ['4K',dav(four)],
    ['1080p',dav(dub)],
  ]);
  assert.match(results[0].name,/^Kazuji Instant/);
  assert.match(results[1].name,/^Reserva/);
  assert.match(results[0].name,/\n🎬 EN · 💬 PT-BR$/);
});

test('ambiguous Portuguese, commentary, signs and a forced-only subtitle never unlock autoplay', async () => {
  for (const [name,tracks] of [
    ['European audio',{audio:['pt-PT'],subs:[]}],
    ['unknown Portuguese',{audio:['por'],subs:[]}],
    ['release label only',{audio:['und'],subs:['pt-BR']}],
    ['wrong original',{audio:['ja'],subs:['pt-BR']}],
    ['forced flag',{audio:['en'],subs:[['pt-BR','Português',true]]}],
    ['forced label',{audio:['en'],subs:[['pt-BR','Portuguese (Brazil) [Forced]']]}],
    ['placas',{audio:['en'],subs:[['pt-BR','Placas e músicas']]}],
    ['signs',{audio:['en'],subs:[['pt-BR','Signs & Songs']]}],
    ['DVD commentary',{audio:[['pt-BR','Comentários do diretor']],subs:[]}],
    ['conflicting tag',{audio:[['pt-BR','Português (Portugal)']],subs:[]}],
    ['wrong subtitle region',{audio:['en'],subs:[['pt-PT','Portuguese (Brazil)']]}],
  ]) {
    const api=service({media:{5:mkv(tracks)}});
    assert.equal((await ready(api).getStreams('291','tv',1,2)).length,0,name);
  }
});

test('the Play label uses a confirmed local episode title and survives missing or mismatched metadata', async () => {
  const title={season_number:1,episode_number:2,name:'A última maré'};
  for (const [metadata,visible] of [[title,true],[{...title,episode_number:1},false],[null,false]]) {
    const api=service({handler(u,options,json) {
      if (u.pathname==='/3/tv/291/season/1/episode/2' && u.searchParams.get('language')==='pt-BR') {
        return json(metadata,metadata?200:404);
      }
    }});
    const [result]=await ready(api).getStreams('291','tv',1,2);
    assert.equal(result.url,dav(e2));
    assert.match(result.name,/^Kazuji Instant · T1E2/);
    assert.equal(result.name.includes(' · A última maré'),visible);
    assert.equal(result.title,result.name);
  }
});

test('Play prefers real 2K over a dubbed 1080p, including a cropped 1440p master, and still prefers 4K', async () => {
  const full = video(1,'Porto Leste S01E02 DS4K.mkv');
  const quad = video(2,'Porto Leste S01E02 WEB-DL.mkv');
  const ultra = video(3,'Porto Leste S01E02 HEVC.mkv');
  for (const height of [1440,1068]) {
    const media = {
      1:mkv({width:1920,height:802}),
      2:mkv({width:2560,height,audio:['eng']}),
      3:mkv({width:3840,height:1606,audio:['eng']}),
    };
    for (const [files,quality,chosen] of [[[full,quad],'2K',quad],[[full,quad,ultra],'4K',ultra]]) {
      const [best] = await ready(service({downloads:[pack(files)],media})).getStreams(291,'tv',1,2);
      assert.deepEqual([best.quality,best.url],[quality,dav(chosen)]);
    }
  }
});

test('Play omits unrelated languages from every result even for profiles that used to show all tracks', async () => {
  const api=service({metadata:{...show,original_language:'ja'},media:{5:mkv({
    audio:['es-MX','jpn_JP','pt-BR','pt-BR','pt-PT',['fr-FR','Commentary']],
    subs:['en','pt-PT','zh-Hant-TW','pt-BR','pt-BR','es-419',['ja-JP','Signs only']],
  })}});
  for (const settings of [{},{showAllLanguages:true},{showAllLanguages:'true'}]) {
    const [row]=await ready(api,settings).getStreams('291','tv',1,2);
    assert.equal(row.url,dav(e2));
    assert.equal(row.title,row.name);
    assert.match(row.name,/JA-JP/);
    assert.match(row.name,/PT-BR/);
    assert.doesNotMatch(JSON.stringify(row),/ES-MX|PT-PT|FR-FR|ZH-HANT-TW|ES-419|\bEN\b|\+\d/);
  }
});

test('a profile selects one language for Play without leaking the default or a different region', async () => {
  const fields=installed().onSettings();
  assert.ok(!fields.some(f=>f.key==='showAllLanguages'));
  const field=fields.find(f=>f.key==='preferredLanguage');
  assert.equal(field.type,'select');
  assert.equal(field.defaultValue,'pt-BR');
  const choice=field.options.find(o=>o.value==='es-MX');
  assert.match(choice.label,/México/);
  const api=service({metadata:{...show,original_language:'ja'},media:{5:mkv({
    audio:['pt-BR','ja-JP','es-MX','es-ES'],subs:['pt-BR','es-419','es-ES','fr-FR'],
  })}});
  const [row]=await ready(api,{[field.key]:choice.value}).getStreams(291,'tv',1,2);
  assert.match(row.name,/JA-JP/);
  assert.match(row.name,/ES-MX/);
  assert.match(row.language,/ES-MX não confirmada/);
  assert.doesNotMatch(JSON.stringify(row),/PT-BR|ES-ES|ES-419|FR-FR|\+\d/);
});

test('Play applies the same two-language limit to a reserve and ignores unrelated dubbed and forced tracks', async () => {
  const main=video(1,'Porto Leste S01E02 2160p.mkv');
  const reserve=video(2,'Porto Leste S01E02 1080p.mkv');
  const api=service({metadata:{...show,original_language:'ja'},downloads:[pack([main,reserve])],media:{
    1:mkv({audio:['ja-JP','es-ES','pt-BR'],subs:['en-US','pt-BR','es-MX']}),
    2:mkv({width:1920,height:800,audio:['es-MX','pt-BR'],subs:['pt-PT','fr-FR',['es-MX','Forced']]}),
  }});
  const es=await ready(api,{preferredLanguage:'es-MX',showAllLanguages:'true'}).getStreams(291,'tv',1,2);
  assert.deepEqual(Array.from(es,r=>r.name),[
    'Kazuji Instant · T1E2\n🎬 JA-JP · 💬 ES-MX',
    'Reserva dublada · T1E2\n🔊 ES-MX',
  ]);
  assert.doesNotMatch(JSON.stringify(es),/PT-BR|PT-PT|ES-ES|EN-US|FR-FR|\+\d/);
  const [br]=await ready(api,{preferredLanguage:'ptbr'}).getStreams(291,'tv',1,2);
  assert.equal(br.name,'Kazuji Instant · T1E2\n🎬 JA-JP · 🔊💬 PT-BR');
});

test('a script subtag preserves region evidence without accepting another country as the preference', async () => {
  const api=service({media:{5:mkv({audio:['zh-Hant-TW','zh-Hans-CN'],subs:['zh-Hant-TW','zh-Hans-CN']})}});
  const [zh]=await ready(api,{preferredLanguage:'zh-TW'}).getStreams(291,'tv',1,2);
  assert.equal(zh?.name,'Kazuji Instant · T1E2\n🔊💬 ZH-HANT-TW');
  assert.equal((await ready(api).getStreams(291,'tv',1,2)).length,0);
});

test('Play keeps one verified original region, including original subtitles when only the dub is audible', async () => {
  for(const [audio,subs,expected] of [
    [['en-US','en-GB','pt-BR'],['en-US','pt-BR','en-GB'],'🎬 EN-GB · 🔊💬 PT-BR · 💬 EN-GB'],
    [['pt-BR','fr-FR'],['es-MX','en-GB'],'🔊 PT-BR · 💬 EN-GB'],
    [['en','en-US'],['pt-BR','en','en-US'],'🎬 EN · 💬 PT-BR · 💬 EN'],
    [['es-MX','pt-BR'],['fr-FR'],'🔊 PT-BR'],
  ]) {
    const api=service({metadata:{...show,origin_country:['GB']},media:{5:mkv({audio,subs})}});
    const [row]=await ready(api).getStreams(291,'tv',1,2);
    assert.equal(row.name,'Kazuji Instant · T1E2\n'+expected);
    assert.equal(row.name,row.title);
  }
});

// Nuvio compiles Kotlin regexes with leading flags and flattens each candidate's whitespace.
const instantFilters = require('../instant/badges.json').filters.filter(f => f.isEnabled).map(f => {
  const flags = /^\(\?(is?)\)/.exec(f.pattern);
  return {...f, regex:new RegExp(f.pattern.slice(flags?.[0].length || 0), (flags?.[1] || '') + 'u')};
});
function match(text) {
  const candidate = text.replace(/\s+/g,' ');
  return instantFilters.filter(f => f.regex.test(candidate));
}

test('Fusion starts with the original and renders one combined badge for the selected audio and full captions', async () => {
  const api=service({metadata:{...show,original_language:'ja'},media:{5:mkv({
    audio:['pt-BR','ja-JP','es-MX'],subs:['pt-BR','en','pt-PT',['ja-JP','Forced']],
  })}});
  const [stream]=await ready(api,{showAllLanguages:true}).getStreams('291','tv',1,2);
  const hit=match(stream.name+' '+stream.quality+' '+stream.language);
  assert.deepEqual(hit.map(f=>f.id),['original-JP','4K','ready','combined-BR']);
  for(const badge of hit)assert.match(badge.imageURL,/^data:image\/png;base64,iVBOR/);
  assert.equal(new Set(hit.map(f=>f.imageURL)).size,hit.length);
  assert.deepEqual(hit.map(f=>Buffer.from(f.imageURL.split(',')[1],'base64').readUInt32BE(16)),[112,69,48,128]);
  assert.deepEqual(match('🎬 EN · 💬 ES-419').map(f=>f.id),['original-world','sub-world']);
  assert.deepEqual(match('🎬 JA-JP · 🔊 PT-BR').map(f=>f.id),['original-JP','audio-BR']);
  assert.deepEqual(match('🎬 JA-JP · 💬 PT-BR').map(f=>f.id),['original-JP','sub-BR']);
  assert.deepEqual(match('🎬 EN · 🔊💬 ES-MX · 💬 EN').map(f=>f.id),['original-world','combined-MX','sub-world']);
  assert.deepEqual(match('DS4K 1080p DUAL por').map(f=>f.id),['1080p']);
  assert.deepEqual(match('1440p 2K').map(f=>f.id),['2K']);
  assert.deepEqual(match('PT-BR e JA-JP').map(f=>f.id),[]);
});

test('Fusion recognizes the Instant movie edition in Portuguese and the original release spelling', async () => {
  const film={id:100,title:'Extended',original_language:'en',release_date:'1991-09-10'};
  for (const [suffix,edition] of [
    ["Director's.Cut.2160p",'director-s-cut'],['EXTENDED.2160p','extended'],
    ['2160p.IMAX','v-imax'],['2160p',''],
  ]) {
    const item=video(7,'Extended.1991.'+suffix+'.mkv');
    const api=service({metadata:film,downloads:[pack([item],{name:'Extended 1991'})]});
    const [row]=await ready(api).getStreams(100,'movie');
    const ids=match(row.name+' '+row.quality).map(f=>f.id);
    assert.deepEqual(ids,['original-world','4K','ready','combined-BR',...(edition ? [edition] : [])],suffix);
    if(edition) assert.ok(match(suffix).some(f=>f.id===edition),suffix);
  }
});

test('Fusion recognizes Nuvio decoder tokens without stacking fallback formats', () => {
  for (const [text,expected] of [
    ['2160p 4K UHD HEVC H.265 H265 x265 DV DoVi Dolby Vision HDR HDR10 10bit HDR10+',
      ['4K','a-dv','v-hdr10p','hevc','10bit']],
    ['1080p FHD AVC H.264 H264 x264 HDR HDR10',['1080p','v-hdr10','avc']],
    ['1440p 2K AV1 HDR HLG 10bit',['2K','hlg','av1','10bit']],
    ['720p SDR VP9',['720p','sdr','vp9']],
    ['HDR',['v-hdr']],
    ['DV HDR',['a-dv']],
    ['DS4K 1080i',['1080p']],
    ['480p SD',['480p']],
    ['UHD 2160p 4K',['4K']],
    ['4k hdr10 plus 12bit',['4K','v-hdr10p','12bit']],
    ['Kazuji Instant · T1E2 🎬 DV-MV · 🔊💬 PT-BR',['original-MV','ready','combined-BR']],
    ['Kazuji Instant 🎬 DV · 🔊💬 PT-BR',['original-world','ready','combined-BR']],
    ['Kazuji Instant · T1E2 · A versão do diretor 🎬 EN · 💬 PT-BR',['original-world','ready','sub-BR']],
  ]) assert.deepEqual(match(text).map(f=>f.id),expected,text);
});

test('Fusion keeps technical audio, channels and release badges alongside the two selected languages', () => {
  for (const [text,expected] of [
    ['DD+ DDP EAC3 Atmos 5.1',['a-at','a-dp','ch-51']],
    ['BluRay REMUX TrueHD Atmos 7.1',['a-at','a-th','ch-71','q-r']],
    ['DTS DTS-HD DTS-HD MA DTS:X',['a-dtsx']],
    ['DTS:X',['a-dtsx']],
    ['DTS-HD MA 6.1 Blu-Ray',['a-dtsma','6-1','q-b']],
    ['DTS HD',['a-dtshd']],
    ['DTS',['a-dts']],
    ['WEB-DL AC3 REPACK',['a-dd','web-dl','repack']],
    ['WEBRip AAC 2.0 PROPER',['aac','2-0','webrip','proper']],
    ['DVDRip MP3 1.0',['mp3','1-0','dvdrip']],
    ['HDCAM PCM',['pcm','hdcam']],
    ['FLAC',['flac']],
    ['Áudio: pt-BR, ja, es, fr · MULTI AUDIO · Legendas: pt-BR, es',[]],
    ['Kazuji Instant · T1E2 🎬 JA-JP · 🔊💬 PT-BR · 7.1 GB',['original-JP','ready','combined-BR']],
  ]) assert.deepEqual(match(text).map(f=>f.id),expected,text);
  // A decoder hit for the audio codec must not suppress a dub-only badge from the title.
  const dub=match('🔊 PT-BR')[0];
  for(const codec of match('AAC EAC3 5.1')) assert.notEqual(codec.groupId,dub.groupId);
});

test('language tags and explicit Brazilian names rank real tracks within the same resolution', async () => {
  const files=[1,2,3,4].map(id=>video(id,'Porto Leste S01E02 v'+id+'.mkv'));
  const media={
    1:mkv({audio:['eng'],subs:['pt-BR']}),
    2:mkv({audio:[['por','Português (Brasil)']],subs:[]}),
    3:mkv({audio:['pt-BR'],subs:[['por','Portuguese (Brazil) [SDH]']]}),
    4:mkv({audio:['pt-BR','en-US'],subs:['pt-BR']}),
  };
  for (const best of [4,3,2,1]) {
    const api=service({downloads:[pack(files.slice(0,best))],media});
    const rows=await ready(api).getStreams('291','tv',1,2);
    assert.deepEqual(Array.from(rows,r=>r.url),[dav(files[best-1])]);
    if(best===2) assert.match(rows[0].language,/sem leg|não confirmada/i);
  }
});

test('a WebDAV path is built from validated segments only and access never follows a cross-host redirect', async () => {
  const file=video(5,'Série + 2026/Porto Leste S01E02 WEB-DL [#1] 100%.mkv');
  const api=service({downloads:[pack([file])],handler(u){
    if(u.hostname==='webdav.torbox.app') return new Response('',{status:302,headers:{location:'https://foreign.invalid/path'}});
  }});
  assert.equal((await ready(api).getStreams('291','tv',1,2)).length,0);
  assert.equal(api.calls.at(-1).u.href,dav(file));
  assert.equal(api.calls.at(-1).options.redirect,'manual');
  for (const name of ['../Porto Leste S01E02.mkv','foo/../Porto Leste S01E02.mkv','//evil/Porto Leste S01E02.mkv']) {
    const blocked=service({downloads:[pack([video(1,name)])]});
    assert.equal((await ready(blocked).getStreams('291','tv',1,2)).length,0);
    assert.ok(!blocked.calls.some(c=>c.u.hostname==='webdav.torbox.app'));
  }
});

test('a missing year in a series requires unique metadata or a matching episode title, never just S01E02', async () => {
  const packNoYear={name:'Porto Leste S01E01-02 WEB-DL DUAL 5.1'};
  const alternate={...show,id:91,first_air_date:'1991-01-10'};
  for (const [label,peers,pages,file,approved] of [
    ['unique series',[show],1,e2,true],
    ['remake',[show,alternate],1,e2,false],
    ['more results',[show],2,e2,false],
    ['different database id',[alternate],1,e2,false],
    ['episode proves remake',[show,alternate],1,video(3,'Porto.Leste.S01E02.The.Silver.Bay.4K.mkv'),true],
    ['different episode title',[show,alternate],1,video(4,'Porto.Leste.S01E02.The.Gold.Bay.4K.mkv'),false],
    ['year conflict',[show],1,video(5,'Porto Leste 2020 S01E02.mkv'),false],
  ]) {
    const api=service({downloads:[pack([file],packNoYear)],handler(u,opts,json){
      if(u.pathname==='/3/search/tv')return json({results:peers,total_pages:pages});
      if(u.pathname==='/3/tv/291/season/1/episode/2')return json({name:'The Silver Bay',season_number:1,episode_number:2});
    }});
    const rows=await ready(api).getStreams('291','tv',1,2);
    assert.equal(rows.length,+approved,label);
    if(!approved)assert.ok(!api.calls.some(x=>x.u.hostname==='webdav.torbox.app'),label);
  }
});

test('movie and anime aliases are searched without credentials leaving TorBox, with deduplication across languages', async () => {
  const anime={...show, name:'O jardim de papel', original_name:'紙の庭', original_language:'ja',
    alternative_titles:{results:[{iso_3166_1:'JP', title:'Kami no Niwa'}, {iso_3166_1:'US',title:'The Paper Garden'}]}};
  const item=video(12,'[Group] Kami no Niwa 3rd Season - 12 [1080p CR WEB-DL AVC].mkv');
  const group=pack([item],{name:'[Group] Kami no Niwa S03E12 1080p'});
  const api=service({metadata:anime,downloads:[group],media:{12:mkv({width:1920,height:1080,audio:['jpn']})},
    handler(u,opts,json){
      if(u.pathname==='/3/search/tv')return json({results:[anime],total_pages:1});
      if(u.pathname.endsWith('/downloads/search')){
        const q=u.searchParams.get('query').toLowerCase();
        return json({success:true,data:q.includes('kami')?[group,group]:[]});
      }
    }});
  const rows=await ready(api).getStreams('291','tv',3,12);
  assert.equal(rows.length,1);
  assert.match(rows[0].name,/🎬 JA · 💬 PT-BR/);
  assert.equal(api.calls.filter(c=>c.u.hostname==='webdav.torbox.app').length,1);
  const film={id:100,title:'A casa',original_title:'The House',original_language:'en',release_date:'1991-09-10'};
  const movie=service({metadata:film,downloads:[pack([video(0,'The.House.1991.REMASTERED.2160p.mkv')],{name:'The House 1991'})],
    handler(u,opts,json){
      if(u.pathname.endsWith('/downloads/search')&&!/house/i.test(u.searchParams.get('query')))return json({success:true,data:[]});
    }});
  const films=await ready(movie).getStreams('tmdb:100','movie');
  assert.equal(films[0].quality,'4K');
  assert.equal(films[0].name.split('\n')[0],'Kazuji Instant · Remasterizada');
});

test('movie edition comes from the matching file after the year, never the title or a sibling', async () => {
  const film={id:100,title:'Final Cut',original_language:'en',release_date:'1991-09-10'};
  for (const [release,label] of [
    ["Director's.Cut.2160p",'Versão do diretor'],['EXTENDED.1080p','Versão estendida'],
    ['1440p.Final.Cut','Corte final'],['2K.IMAX','IMAX'],['REMASTERED.4K','Remasterizada'],
    ['WEB-DL.4K',''],
  ]) {
    const item=video(7,'Final.Cut.1991.'+release+'.mkv');
    const api=service({metadata:film,downloads:[pack([item],{name:'Final Cut 1991 Uncut'})]});
    const [result]=await ready(api).getStreams(100,'movie');
    assert.equal(result?.name.split('\n')[0],'Kazuji Instant'+(label?' · '+label:''),release);
  }
});

test('wrong works, unnumbered requests, combined episodes, samples and contradictory paths never reach playback', async () => {
  const wrong=[
    video(1,'Porto Leste 2025 S01E02.mkv'),
    video(2,'Porto Leste 2026 S01E20.mkv'),
    video(3,'Porto Leste 2026 S01E02-E03.mkv'),
    video(4,'Porto Leste 2026 S01E02.1080p.S01E03.mkv'),
    video(5,'Porto Leste 2026 S01E02.sample.mkv'),
    video(6,'Porto Leste 2026 S01E02.mkv'.replace('2026','2026 Outra Série')),
    video(7,'Outra Série S01E02.mkv'),
    video(8,'Porto Leste 2026 S01E02.mkv'.replace('S01E02','S02E02')),
    video(9,'Porto Leste 2026 S01E02.mkv'.replace('S01E02','S01E02-03')),
    {...video(10,'outro.mkv'),short_name:'Porto Leste S01E02.mkv'},
    {...video(11,'Porto Leste S01E02.mkv'),infected:true},
    {...video(12,'Porto Leste S01E02.mkv'),zipped:true},
    video(13,'Porto Leste 2026 S01E02.mkv'.replace('2026','2026 S02E02')),
    video(14,'Porto Leste 2026 S01E02.mkv'.replace('S01E02','S01E02E03')),
  ];
  const api=service({downloads:[pack(wrong)]});
  const plugin=ready(api);
  for(const args of [['291','tv'],['291','tv',undefined,2],['291:1:1','tv',1,2],['tt1234567','movie',1,2],['291','movie/../tv',1,2],['291','tv',1,0]]) {
    assert.equal((await plugin.getStreams(...args)).length,0);
  }
  assert.equal(api.calls.length,0);
  assert.equal((await plugin.getStreams('291','tv',1,2)).length,0);
  assert.deepEqual(api.calls.filter(c=>c.u.hostname==='webdav.torbox.app').map(c=>c.u.pathname),[]);
});

test('late MKV tracks require one bounded continuation and a consistent Content-Range', async () => {
  const bytes = mkv();
  const tracks = bytes.indexOf(Buffer.from('1654ae6b','hex'));
  const extended = Buffer.alloc(262144);
  const padding = Buffer.concat([Buffer.from('ec210000','hex'), Buffer.alloc(65536)]);
  Buffer.concat([bytes.subarray(0,tracks), padding, bytes.subarray(tracks)]).copy(extended);
  for (const mode of ['valid','wrong total','wrong start','ignored range','short','broken']) {
    const ranges=[];
    const api = service({handler(u,opts) {
      if (u.hostname !== 'webdav.torbox.app') return;
      const range = opts.headers.Range;
      ranges.push(range);
      const [,first,last] = /^bytes=(\d+)-(\d+)$/.exec(range).map(Number);
      const badStart=mode==='wrong start' && first>0;
      const total=e2.size+(mode==='wrong total' && first>0 ? 1 : 0);
      const content=mode==='broken' && first>0 ? Buffer.alloc(last-first+1) :
        extended.subarray(first,last+(mode==='short' && first>0 ? 0 : 1));
      return new Response(content, {status:mode==='ignored range' && first>0 ? 200 : 206,
        headers:{'Content-Range':'bytes '+(badStart?0:first)+'-'+last+'/'+total}});
    }});
    const result=await ready(api).getStreams('291','tv',1,2);
    assert.equal(result.length, mode==='valid' ? 1 : 0, mode);
    assert.deepEqual(ranges,['bytes=0-65535','bytes=65536-262143'],mode);
  }
});

const be32 = n => { const buf = Buffer.alloc(4); buf.writeUInt32BE(n); return buf; };
function box(type, ...chunks) {
  const content = Buffer.concat(chunks.map(x=>Buffer.from(x)));
  return Buffer.concat([be32(content.length+8),Buffer.from(type),content]);
}
function mp4({tail=false, lang='pt-BR',forced=false, codec='avc1', dub='', name='', title='', fake=false}={}) {
  const blank=n=>Buffer.alloc(n);
  function trak(type,code,tag,label,sample) {
    const n=Array.from(code).reduce((v,c)=>v*32+c.charCodeAt(0)-96,0);
    return box('trak',box('tkhd',be32(3),blank(80)),box('mdia',
      box('mdhd',blank(20),be16(n),blank(2)),
      ...(tag?[box('elng',blank(4),tag,[0])]:[]),
      box('hdlr',blank(8),type,blank(12),label,[0]),
      box('minf',box('stbl',box('stsd',blank(4),be32(1),sample)))));
  }
  const meta=box('moov',
    trak('vide','und','','',box(codec,blank(24),be16(1920),be16(802),blank(50))),
    trak('soun',dub?'por':'eng',dub,name,box('mp4a',blank(28))),
    trak('sbtl','por',lang,title,box('tx3g',blank(8),be32(forced?0xc0000000:0),blank(26))));
  const ftyp=box('ftyp','isom',be32(0),'mp42');
  const data=box('mdat',blank(120000),...(fake?[meta]:[]));
  return Buffer.concat([ftyp,...(fake?[data]:tail?[data,meta]:[meta,data])]);
}

test('MP4 and M4V inspect actual sample dimensions and language boxes, skipping mdat to reach a late moov', async () => {
  for(const [options,approved] of [
    [{},true], [{tail:true},true], [{lang:'pt-PT'},false], [{forced:true},false], [{title:'Forced'},false],
    [{lang:''},false], [{lang:'',dub:'pt-BR'},true], [{dub:'por',lang:'',name:'Português (Brasil)'},true],
    [{codec:'encv'},false], [{tail:true,fake:true},false],
  ]){
    const data=mp4(options);
    const file=video(5,'Porto Leste S01E02 2160p.'+(options.tail?'m4v':'mp4'),data.length);
    const ranges=[];
    const api=service({downloads:[pack([file])],handler(u,opts){
      if (u.hostname!=='webdav.torbox.app') return;
      const [,first,last]=/^bytes=(\d+)-(\d+)$/.exec(opts.headers.Range).map(Number);
      ranges.push([first,last]);
      return new Response(data.subarray(first,last+1),{status:206,headers:{'content-range':'bytes '+first+'-'+last+'/'+file.size}});
    }});
    const rows=await ready(api).getStreams('291','tv',1,2);
    assert.equal(rows.length,+approved,JSON.stringify(options));
    if(approved)assert.equal(rows[0].quality,'1080p');
    if(options.tail&&approved) assert.equal(ranges[1][0],data.indexOf('moov')-4);
    assert.ok(ranges.length<=2);
  }
});

test('ambiguous track metadata, conflicting folder years and incoherent subtitles stay manual', async () => {
  const secondVideo = element('ae',element('83',[1]),element('86','V_MPEG4/ISO/AVC'),
    element('e0',element('b0',be16(1280)),element('ba',be16(720))));
  const commentary = element('ae',element('83',[2]),element('86','A_AAC'),element('22b59d','pt-BR'),
    element('55af',[1]));
  for(const [reason,contents] of [
    ['two video tracks', {other:[secondVideo]}],
    ['audio in commentary track only', {audio:[],subs:[],other:[commentary]}],
    ['region contradicted by name', {audio:[['pt-BR','PTPT']],subs:[]}],
    ['forced suffix', {audio:['en'],subs:[['pt-BR','Português BR · Forçadas']]}],
    ['commentary caption only', {audio:['en'],subs:[['pt-BR','Diretor - Comentário']]}],
    ['English captions labeled Brazilian', {audio:['en'],subs:[['pt-BR','English (US)']]}],
    ['implausible dimensions',{width:65535,height:40}],
    ['metadata-free language marked DUAL',{audio:[['por','DUAL']],subs:[]}],
  ]){
    const api=service({media:{5:mkv(contents)}});
    assert.equal((await ready(api).getStreams('291','tv',1,2)).length,0,reason);
  }
  const explicit=video(5,'Porto Leste (2026) S01E02.mkv');
  const api=service({downloads:[pack([explicit],{name:'Porto Leste (1993) Remastered'})]});
  assert.equal((await ready(api).getStreams('291','tv',1,2)).length,0);
});

test('Portuguese originals never count the same Brazilian track twice or conflate unqualified Portuguese', async () => {
  for (const [lang,allowed] of [['pt-PT',false],['por',false],['pt-BR',true]]) {
    const api=service({metadata:{...show,original_language:'pt',origin_country:['BR']},media:{5:mkv({audio:[lang]})}});
    const rows=await ready(api).getStreams('291','tv',1,2);
    assert.equal(rows.length,+allowed,lang);
    if(allowed)assert.equal(rows[0].name,'Kazuji Instant · T1E2\n🎬 PT-BR · 💬 PT-BR');
  }
});

test('library pages include confirmed TorBox web and usenet files and deduplicate paths across searches', async () => {
  const low=video(1,'Pasta/Porto Leste S01E02 720p.mkv');
  const high=video(2,'Pasta/Porto Leste S01E02 2160p.mkv');
  const a=pack([low],{download_type:'webdl'});
  const b=pack([high],{download_type:'usenet'});
  const c=pack([high],{id:123});
  const api=service({downloads:[a,b,c],media:{1:mkv({width:1280,height:534})},handler(u,opts,json){
    if(!u.pathname.endsWith('/downloads/search'))return;
    const limit=Number(u.searchParams.get('limit'));
    const offset=Number(u.searchParams.get('offset'));
    if(!limit||limit>100)return json({},422);
    const page=offset ? [b,c] : [a,...Array(limit-1).fill(pack([]))];
    return json({success:true,data:page});
  }});
  const rows=await ready(api).getStreams('291','tv',1,2);
  assert.equal(rows.length,1);
  assert.equal(rows[0].url,dav(high));
  assert.equal(api.calls.filter(c=>c.u.href===dav(high)).length,1);
  assert.equal(api.calls.filter(c=>c.u.href===dav(low)).length,1);
  assert.ok(api.calls.every(c=>!c.options.method||c.options.method==='GET'));
});

test('WebDAV flatten fallback only follows a missing folder to an unambiguous exact-size file', async () => {
  const nested=video(5,'Season 01/'+e2.name);
  const conflict=video(2,'Season (other)/'+e2.name,e2.size);
  for (const [status,extra,total,ok] of [[404,[],e2.size,true],[404,[conflict],e2.size,false],
    [401,[],e2.size,false],[429,[],e2.size,false],[404,[],e2.size+1,false]]){
    const api=service({downloads:[pack([nested,...extra])],handler(u){
      if(u.hostname!=='webdav.torbox.app')return;
      if(u.href!==dav(e2))return new Response('',{status});
      return new Response(mkv(),{status:206,headers:{'Content-Range':'bytes 0-65535/'+total}});
    }});
    const rows=await ready(api).getStreams('291','tv',1,2);
    assert.equal(rows.length,+ok);
    if(ok)assert.equal(rows[0].url,dav(e2));
    if(extra.length||status!==404)assert.ok(!api.calls.some(c=>c.u.href===dav(e2)));
  }
});

test('authorization failure, throttling, invalid settings or a large broken reply never leak a credential or add a torrent', async () => {
  for(const status of [401,403,429,500,200]){
    const api=service({handler(u){
      if(u.hostname==='api.torbox.app')return new Response(status===200?'{"success":true,"data":[':'bad token',{status});
    }});
    const rows=await ready(api).getStreams('291','tv',1,2);
    assert.equal(rows.length,0);
    assert.ok(api.calls.every(({u,options})=>!u.href.includes(testKey)&&!options.body&&!options.method));
    assert.ok(!api.calls.some(c=>c.u.hostname==='webdav.torbox.app'));
    if(status!==200)assert.ok(api.calls.length<=3);
  }
  for (const key of ['_bad\nkey','abc\txyz','a'.repeat(513),'a?key','🗝️']){
    const api=service();
    assert.equal((await ready(api,{torboxApiKey:key}).getStreams('291','tv',1,2)).length,0);
    assert.equal(api.calls.length,0);
  }
});

test('an accented title and multi-language release names can reveal the verified 4K remaster of a movie', async () => {
  const meta={id:91,title:'A Última Estação: Parte 2',original_title:'Last Station: Part 2',release_date:'1999-08-01',original_language:'en'};
  const f1=video(7,'Last.Station.Part.2.1999.Eng.Fre.Ger.Ita.Por.2160p.BluRay.mkv');
  const f2=video(8,'A.Última.Estação.Parte.2.1999.3840x1606.Remaster.mkv');
  const f3=video(9,'Last.Station.Part.2.1999.Another.Movie.4K.mkv');
  for (const item of [f1,f2,f3]){
    const release=pack([item],{name:item.short_name});
    const api=service({metadata:meta,downloads:[release],handler(u,opts,json){
      if(!u.pathname.endsWith('/downloads/search'))return;
      const words=u.searchParams.get('query').toLowerCase().split(' ');
      return json({success:true,data:words.every(word=>item.name.toLowerCase().includes(word))?[release]:[]});
    }});
    const rows=await ready(api).getStreams('91','movie');
    assert.equal(rows.length,item===f3?0:1,item.name);
    if(rows.length)assert.equal(rows[0].quality,'4K');
  }
});

test('episode-only basenames are valid inside an identified season pack and never borrow another title', async () => {
  for(const [file,folder,allowed] of [
    ['Porto Leste (2026)/Season 01/S01E02.mkv','Porto Leste (2026) S01',true],
    ['Porto Leste (2026)/S01E02 1920x802 BluRay.mkv','Porto Leste (2026) S01',true],
    ['Porto Leste (2026)/Outra Série S01E02.mkv','Porto Leste (2026) S01',false],
    ['Porto Leste (2026)/Season 02/S01E02.mkv','Porto Leste (2026) S01',false],
    ['Outra Série/S01E02.mkv','Porto Leste (2026) S01',false],
    ['S01E02.mkv','Porto Leste (2026) S01',false],
    ['Porto Leste (2026)/S01E01.mkv','Porto Leste (2026) S01',false],
    ['Porto Leste (2026)/S01E02.mkv','Porto Leste 2021 S01',false],
    ['Porto Leste (2026)/Season 01/S01E02 + 03.mkv','Porto Leste 2026 S01',false],
    ['Porto Leste (2026)/Extras/S01E02.mkv','Porto Leste 2026 S01',false],
  ]){
    const api=service({downloads:[pack([video(2,file)],{name:folder})]});
    assert.equal((await ready(api).getStreams('291','tv',1,2)).length,+allowed,file);
  }
});

test('probe scheduling checks promising releases first without promoting a false 4K label', async () => {
  const files=Array.from({length:15},(_,i)=>video(i,'Porto Leste S01E02 WEB-DL v'+i+'.mkv',100000000+i));
  const best=video(55,'Porto Leste S01E02 Remastered 2160p.mkv');
  const fake=video(56,'Porto Leste S01E02 DS4K DUAL.mkv',10000000000);
  const media=Object.fromEntries(files.map(f=>[f.id,mkv({width:1280,height:534})]));
  media[56]=mkv({width:1920,height:802});
  const api=service({downloads:[pack([...files,fake,best])],media});
  const rows=await ready(api).getStreams('291','tv',1,2);
  assert.equal(rows[0].url,dav(best));
  assert.ok(api.calls.filter(c=>c.u.hostname==='webdav.torbox.app').length<=3);
});

test('720p fallback beats an ineligible higher release and never elevates SD, garbage or an incomplete track table', async () => {
  const files=[1,2,3,4,5].map(i=>video(i,'Porto Leste S01E02 v'+i+'.mkv'));
  const incomplete=mkv();incomplete.fill(0,44);
  const media={1:mkv({width:720,height:480}),2:mkv({audio:['pt-PT'],subs:[]}),3:Buffer.alloc(65536),
    4:incomplete,5:mkv({width:1280,height:536,audio:['en']})};
  const api=service({downloads:[pack(files)],media});
  const rows=await ready(api).getStreams('291','tv',1,2);
  assert.deepEqual(Array.from(rows,r=>[r.quality,r.url]),[['720p',dav(files[4])]]);
  assert.deepEqual(Array.from(await ready(service({downloads:[pack(files.slice(0,4))],media})).getStreams('291','tv',1,2)),[]);
});

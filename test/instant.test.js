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
  assert.match(rows[0].language,/PT-BR.*EN.*leg.*PT-BR/i);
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
  assert.match(results[0].language,/^Áudio EN.*PT-BR$/);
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
  assert.match(rows[0].language,/JA/);
  assert.equal(api.calls.filter(c=>c.u.hostname==='webdav.torbox.app').length,1);
  const film={id:100,title:'A casa',original_title:'The House',original_language:'en',release_date:'1991-09-10'};
  const movie=service({metadata:film,downloads:[pack([video(0,'The.House.1991.REMASTERED.2160p.mkv')],{name:'The House 1991'})],
    handler(u,opts,json){
      if(u.pathname.endsWith('/downloads/search')&&!/house/i.test(u.searchParams.get('query')))return json({success:true,data:[]});
    }});
  const films=await ready(movie).getStreams('tmdb:100','movie');
  assert.equal(films[0].quality,'4K');
  assert.equal(films[0].name,'Kazuji Instant');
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

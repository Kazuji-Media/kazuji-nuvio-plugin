'use strict';
// Appended to aggregator.js by scripts/build.js; no external require at runtime.
const KazujiCore = module.exports;
const QUALITY_PROFILE = typeof KAZUJI_QUALITY_PROFILE==='undefined'?null:KAZUJI_QUALITY_PROFILE;
const QUALITY_OPTIONS = [[2160,'4K'],[1080,'1080p'],[720,'720p'],[480,'480p'],[0,'Qualidade desconhecida']];

function baseQualities(settings) {
  // Preserve legacy text/preset selections when new toggles have not been saved.
  return KazujiCore.normalizeConfig({qualities:settings.qualities}).qualities;
}

function nativeTransport(maxConcurrent) {
  let active=0;
  const waiting=[];
  function drain() {
    while(active<maxConcurrent && waiting.length) {
      const job=waiting.shift();
      if(job.signal && job.signal.aborted){job.reject(new Error('Cancelado'));continue;}
      active++;job.resolve();
    }
  }
  return async function request(url,options) {
    const signal=options.signal;
    let timer, abortHandler, queuedJob;
    let cancelled=false;
    function cancel(error) {
      cancelled=true;
      const index=waiting.indexOf(queuedJob);
      if(index!==-1){waiting.splice(index,1);queuedJob.reject(error);}
    }
    const work=(async()=>{
      await new Promise((resolve,reject)=>{queuedJob={resolve,reject,signal};waiting.push(queuedJob);drain();});
      try {
        if(cancelled || (signal && signal.aborted))throw new Error('Cancelado');
        const response=await fetch(url,{method:options.method||'GET',headers:options.headers||{},body:options.body,signal});
        const headers={};
        for(const key of ['content-type','content-range','content-length','accept-ranges','location']) headers[key]=response.headers.get(key)||'';
        const maxBytes=Number.isFinite(options.maxBytes)?options.maxBytes:1048576;
        let bytes=new Uint8Array(0),text,byteLength=0;
        if(typeof response.clone==='function'){
          // Fetch bodies are single-use; clone before reading both views.
          const textResponse=response.clone();
          bytes=new Uint8Array(await response.arrayBuffer());
          text=await textResponse.text();byteLength=bytes.length;
        }else{
          // Nuvio's bridge response may not implement clone/arrayBuffer.
          // Native video probes are disabled, so text is the only body view needed.
          text=await response.text();
          byteLength=typeof TextEncoder==='function'?new TextEncoder().encode(text).length:text.length;
        }
        return {status:response.status,url:response.url||url,headers,bytes:bytes.subarray(0,maxBytes),text,
          truncated:byteLength>maxBytes || /\n\.\.\.\[truncated\]$/.test(text)};
      } finally {active--;drain();}
    })();
    // Nuvio currently ignores fetch's signal; keep the physical slot until fetch settles.
    // A timeout only stops awaiting it. QuickJS evaluation can still wait for all
    // native jobs before the app receives getStreams' result; this is not a hard deadline.
    const timeout=new Promise((_,reject)=>{
      timer=setTimeout(()=>{const error=new Error('Tempo excedido');cancel(error);reject(error);},options.timeoutMs);
      if(signal){abortHandler=()=>{const error=new Error('Cancelado');cancel(error);reject(error);};signal.addEventListener('abort',abortHandler);if(signal.aborted)abortHandler();}
    });
    try{return await Promise.race([work,timeout]);}
    finally{clearTimeout(timer);if(signal && abortHandler)signal.removeEventListener('abort',abortHandler);}
  };
}

async function getStreams(tmdbId,mediaType,season,episode) {
  if(typeof setTimeout!=='function' || typeof clearTimeout!=='function'){
    console.warn('[Kazuji] Runtime sem timers assíncronos. No Mobile, atualize para Full 0.5.4-beta ou runtime compatível. No TV, use a versão HTTP.');
    return [];
  }
  const settings=Object.assign({},QUALITY_PROFILE?{resultMode:'all',maxCandidates:96}:{},globalThis.KAZUJI_DEFAULT_CONFIG||{},globalThis.SCRAPER_SETTINGS||{});
  if(!QUALITY_PROFILE && QUALITY_OPTIONS.some(([q])=>settings['quality'+q]!=null)){
    const previous=baseQualities(settings);
    settings.qualities=QUALITY_OPTIONS.filter(([q])=>{
      const value=settings['quality'+q];
      return value==null?previous.includes(q):value===true || value==='true';
    }).map(([q])=>q);
  }
  if(settings.advancedJson){
    const extra=JSON.parse(settings.advancedJson);
    if(!extra || typeof extra!=='object' || Array.isArray(extra))throw new Error('Configuração avançada inválida');
    Object.assign(settings,extra);
  }
  // Video requests can keep Nuvio's native evaluation alive until its timeout.
  // Apply after presets, saved settings and advanced JSON so old values cannot
  // re-enable sampling/HEAD or suppress all links as unverified.
  settings.probeMode='off';
  settings.allowUnverified=true;
  const plan=KazujiCatalog.createPlan(settings);
  // Nuvio Desktop's native fetch bridge can take several seconds to return a
  // source manifest. These plugin defaults give it room to resolve results;
  // explicit user settings still win and the app may wait for native jobs even
  // after the aggregation deadline.
  if(settings.totalTimeoutMs==null || settings.totalTimeoutMs==='')settings.totalTimeoutMs=12000;
  if(settings.requestTimeoutMs==null || settings.requestTimeoutMs==='')settings.requestTimeoutMs=8000;
  // The desktop bridge does not cancel native fetches after its Promise
  // timeout. Let all eight public HTTP sources start instead of letting four
  // pending bridges starve the tail of the source list. Saved values win.
  if(settings.sourceConcurrency==null || settings.sourceConcurrency==='')settings.sourceConcurrency=8;
  if(plan.hasTorbox && (settings.settleMs==null || settings.settleMs===''))settings.settleMs=2500;
  // A quality supplier cannot be widened by stale toggles or advanced settings.
  if(QUALITY_PROFILE)settings.qualities=[QUALITY_PROFILE.quality];
  const config=KazujiCore.normalizeConfig({...settings,manifests:plan.manifests,torrentMode:'off'});
  const engine=KazujiCore.createAggregator({request:nativeTransport(config.sourceConcurrency+1),output:'native',tmdbApiKey:globalThis.TMDB_API_KEY||'',prepareManifest:plan.prepareManifest});
  const result=await engine.aggregate({id:String(tmdbId),type:mediaType,season,episode},config);
  console.info('[Kazuji] '+JSON.stringify(result.stats));
  return result.streams;
}

function onSettings() {
  function select(key,label,values,defaultValue,description){return{type:'select',key,label,description,defaultValue,options:values.map(x=>({label:x[0],value:x[1]}))};}
  function text(key,label,placeholder,description){return{type:'text',key,label,placeholder,description};}
  const selected=QUALITY_PROFILE?[QUALITY_PROFILE.quality]:baseQualities(Object.assign({},globalThis.KAZUJI_DEFAULT_CONFIG||{},globalThis.SCRAPER_SETTINGS||{}));
  return [
    {type:'header',label:QUALITY_PROFILE?'Kazuji · '+QUALITY_PROFILE.name:'Kazuji · Agregador'},
    ...(QUALITY_PROFILE?[{type:'info',label:'Este fornecedor retorna somente '+QUALITY_PROFILE.name+'. As fontes e os manifestos são configurados automaticamente. Não exige servidor Kazuji.'}]:[]),
    text('torboxApiKey','TorBox · API key','','Uma única chave para os add-ons compatíveis deste fornecedor. Sem chave, usa as fontes HTTP públicas. O Nuvio salva a chave nas configurações deste fornecedor.'),
    {type:'info',label:'A chave é enviada aos add-ons compatíveis para obter streams HTTP. O plugin descarta torrents, magnets e respostas sem link HTTP. Não é necessário configurar cada add-on.'},
    {type:'info',label:'Emblemas Fusion preparados automaticamente. Importe https://joaovpimenta.github.io/kazuji-media/badges.json em Nuvio → Configurações → Streams → URLs de emblemas Fusion. No plugin JS, o tamanho conhecido aparece como texto; o emblema de tamanho precisa do add-on HTTP.'},
    {type:'info',label:typeof setTimeout==='function' && typeof clearTimeout==='function'
      ? 'Requer Nuvio Mobile Full 0.5.4-beta ou runtime compatível. Consulta manifestos e metadados em paralelo, sem testar ou baixar vídeos. Ordena por qualidade, idioma e velocidade informada pela fonte, quando disponível. A reprodução confirma a disponibilidade do link.'
      : 'Este runtime não oferece os timers exigidos. No Mobile, atualize para Nuvio Full 0.5.4-beta ou runtime compatível. No TV, use o add-on HTTP Kazuji.'},
    ...(!QUALITY_PROFILE?[{type:'header',label:'Qualidades de vídeo · selecione uma ou mais'},
      ...QUALITY_OPTIONS.map(([q,label])=>({type:'toggle',key:'quality'+q,label,defaultValue:selected.includes(q)}))]:[]),
    text('languages','Idioma principal e preferências extras','pt-BR','Configure o idioma do aparelho manualmente (padrão pt-BR). A ordem será: primeiro idioma, idioma original da obra no TMDB, depois os demais. Legendas não comprovam áudio.'),
    select('resultMode','Agrupamento dos resultados',[['Por qualidade e idioma','per_language'],['Por qualidade','per_quality'],['Todas as fontes válidas','all']],QUALITY_PROFILE?'all':'per_language'),
    text('resultsPerGroup','Fontes por grupo','1','De 1 a 20; padrão 1. Ignorado em Todas as fontes válidas. Áudio múltiplo entra no grupo de maior preferência, sem duplicar a URL.'),
    select('languageMode','Filtro de idioma',[['Preferir','prefer'],['Somente preferências e idioma original','strict'],['Qualquer idioma, sem preferência','any']],'prefer'),
    {type:'toggle',key:'allowUnknownLanguage',label:'Aceitar áudio sem idioma informado',defaultValue:true},
    text('allowedCodecs','Codecs permitidos','h264,hevc,av1','Vazio aceita todos. Configure conforme seu aparelho. Usa apenas informações declaradas pela fonte; não detecta capacidades do dispositivo.'),
    select('hdrMode','Compatibilidade HDR',[['Qualquer formato','any'],['Somente SDR','sdr'],['Excluir Dolby Vision','no_dolby_vision']],'any'),
    {type:'toggle',key:'allowUnknownCompatibility',label:'Aceitar codec/HDR não informado',defaultValue:true,description:'Aplica-se quando um filtro de codec/HDR está ativo.'},
    text('allowedRatings','Classificações permitidas','L,10,12','Vazio desativa o filtro. Use os códigos do país escolhido. Padrão BR: L,10,12,14,16,18. Bloqueia todo o título quando não permitido.'),
    text('country','País da classificação','BR','Código ISO: BR, US, GB, etc. Padrão BR.'),
    select('unknownRating','Título sem classificação',[['Bloquear','block'],['Permitir','allow']],'block','Aplicado quando há classificações permitidas configuradas.'),
    text('totalTimeoutMs','Prazo de seleção (ms)','12000','De 500 a 20000 ms; inclui TMDB e fontes. O runtime do app pode aguardar requisições pendentes além desse prazo.'),
    text('settleMs','Janela após primeira fonte (ms)','650','0 para concluir a seleção imediatamente; maior dá chance a outros idiomas/qualidades.'),
    text('advancedJson','Configuração avançada JSON','{"sourceConcurrency":8,"maxCandidates":96}',QUALITY_PROFILE?'Ajustes descritos no README. A qualidade deste fornecedor é fixa. Testes de vídeo permanecem desativados.':'Ajustes descritos no README. Se definir qualities aqui, prevalece sobre os botões. Testes de vídeo permanecem desativados.'),
    {type:'info',label:'As fontes HTTP públicas funcionam sem chave. Add-ons TorBox são preparados automaticamente com a chave acima; fontes indisponíveis são ignoradas. A chave global do Nuvio não é importada automaticamente. Usa TMDB_API_KEY do app para metadados.'},
  ];
}
module.exports={getStreams,onSettings};

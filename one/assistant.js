'use strict';
window.lyricAssistant=function(api,editor){
  const {el:$,state,notify}=api;
  const {language,missing,translate}=SmartLyrics;
  let generation=0,controller;
  const dialog=$('smart-dialog');
  const local=SmartLyrics.local();
  const status=text=>{
    $('ai-progress').textContent=text;
    if(!dialog.open)notify(text);
  };
  function describe(){
    const lines=state.lyrics,n=missing(lines).length;
    $('smart-status').textContent=lines.length?language(lines)+' · '+(n?n+' 句缺译':'已有译文'):'暂无时间轴歌词';
    $('smart-detail').textContent=lines.length?
      '共 '+lines.length+' 句，已识别为'+language(lines)+'。'+(n?'可补充 '+n+' 句中文译文。':'没有需要补译的句子。'):
      '未找到歌词。请导入带时间戳的 LRC，或从授权目录选择版本。';
    $('translate').disabled=!n||!!controller;
    $('rematch').disabled=!!controller;
  }
  function apply(p){
    delete api.files.lrc;
    editor.setLyrics(p.lyrics,p.lyricName);
    $('show-translation').checked=true;
    api.updateEffects();api.updateAspect();
    editor.dirty();describe();
  }
  async function run(){
    if(controller)return;
    const original=state.lyrics,version=++generation;
    const lines=missing(original);
    if(!lines.length)return;
    const request=new AbortController();
    controller=request;
    describe();status('正在翻译 '+lines.length+' 句，请保持页面打开…');
    try{
      const values=await translate(lines.map(l=>l.original),request.signal);
      if(original!==state.lyrics||version!==generation)return;
      const byLine=new Map(lines.map((l,i)=>[l,values[i]]));
      apply({lyrics:original.map(l=>byLine.has(l)?{...l,translation:byLine.get(l)}:l),lyricName:'中译 · '+api.titleParts().title+'.lrc'});
      status('已翻译 '+lines.length+' 句，可在「歌词校准」中修改或下载双语 LRC。');
    }catch(e){if(!request.signal.aborted)status(e.message+' 原歌词已保留。')}
    finally{controller=null;describe()}
  }
  async function assist(automatic=false,manual=false){
    const version=++generation,original=state.lyrics;
    controller?.abort();
    describe();
    if(api.files.lrc&&!manual)return;
    if(original.length&&!missing(original).length)return;
    const p={id:api.params.get('id'),settings:api.titleParts(),lyrics:original,duration:state.duration,lyricName:$('lyric-name').textContent};
    try{
      const found=await SmartLyrics.match(p,(await local).rows);
      if(version!==generation||original!==state.lyrics)return;
      if(found){
        apply(p);
        status('已匹配歌词，保留了已有译文和时间戳。');
      }else if(manual)status('没有唯一匹配，请从授权目录选择或手动导入 LRC。');
    }catch{if(manual)status('目录无法读取，请检查地址或网络。')}
    if(version===generation&&automatic&&sessionStorage.mellowCN==='yes'&&missing(state.lyrics).length&&language(state.lyrics)!=='中文')await run();
  }
  $('smart').onclick=async()=>{
    describe();
    $('auto-cn').checked=sessionStorage.mellowCN==='yes';
    if(!controller)$('ai-progress').textContent='';
    dialog.showModal();
    const {configured}=await local;
    $('service').textContent=configured?'DeepSeek · 本机密钥已配置':'未检测到翻译服务。请配置 DEEPSEEK_API_KEY 后用 MELLOW.cmd 启动。';
    $('auto-cn').disabled=!configured;
  };
  $('auto-cn').onchange=e=>{
    if(e.target.checked&&!confirm('允许本标签页后续导入的外语歌词自动发送至 DeepSeek 翻译并按量计费？'))e.target.checked=false;
    sessionStorage.mellowCN=e.target.checked?'yes':'no';
  };
  $('translate').onclick=run;
  $('rematch').onclick=()=>assist(false,true);
  $('go-catalog').onclick=()=>{dialog.close();$('match').click()};
  return {assist,describe};
};

'use strict';
window.lyricAssistant=function(api,editor){
  const {el:$,state,notify}=api;
  const {language,missing,translate}=SmartLyrics;
  let generation=0,controller,linkController;
  const dialog=$('smart-dialog');
  const linkInput=$('lyric-link'),linkHint=$('link-hint');
  const lookup=$('lookup-song'),results=$('lookup-results'),notice=$('lookup-status');
  function clearResults(){
    results.replaceChildren();results.hidden=true;notice.textContent='';notice.title='';
  }
  const local=SmartLyrics.local();
  const status=text=>{
    $('ai-progress').textContent=text;
    if(!dialog.open)notify(text);
  };
  function linkStatus(text,error=false){
    linkHint.textContent=text;
    linkHint.dataset.error=String(error);
  }
  function describe(){
    const lines=state.lyrics,n=missing(lines).length;
    $('smart-status').textContent=lines.length?language(lines)+' · '+(n?n+' 句缺译':'已有译文'):'暂无时间轴歌词';
    $('smart-detail').textContent=!lines.length?'暂无歌词':n?'缺译 '+n+' 句':'双语 '+lines.length+' 句';
    $('smart-detail').dataset.ready=String(lines.length>0&&!n);
    lookup.querySelector('span').textContent=linkController?'正在匹配…':lines.length&&!n?'搜索其他版本':'按歌名搜索';
    $('match-mode').textContent=SmartLyrics.autoId()?'按 ID 自动匹配':'手动匹配';
    $('ai-mode').dataset.on=String(sessionStorage.mellowCN==='yes');
    $('ai-mode').textContent=sessionStorage.mellowCN==='yes'?'自动翻译已开启 · 可能收费':'手动 · 可能收费';
    $('translate').disabled=!n||!!controller||!!linkController;
    $('rematch').disabled=!!controller||!!linkController;
    $('bound-id').textContent=state.songId?'ID '+state.songId:'未关联';
    lookup.disabled=$('auto-id').disabled=!!controller||!!linkController;
    for(const button of results.children)button.disabled=lookup.disabled;
    $('forget-id').hidden=!state.songId;
    linkInput.disabled=$('forget-id').disabled=$('fetch-link').disabled=!!controller||!!linkController;
  }
  function apply(p){
    delete api.files.lrc;
    editor.setLyrics(p.lyrics,p.lyricName);
    $('show-translation').checked=true;
    api.updateEffects();api.updateAspect();
    editor.dirty();describe();
  }
  async function run(){
    if(controller||linkController)return;
    clearResults();linkStatus('');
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
  lookup.onclick=async()=>{
    if(controller||linkController)return;
    const {title,artist}=api.titleParts();
    clearResults();linkStatus('');$('ai-progress').textContent='';
    if(title==='未命名歌曲'){notice.textContent='请先在素材中填写歌名。';return}
    const audio=api.files.audio,original=state.lyrics,version=++generation;
    const request=new AbortController();
    const stale=()=>request.signal.aborted||version!==generation||audio!==api.files.audio||original!==state.lyrics;
    linkController=request;describe();
    notice.textContent='正在搜索网易云单曲…';
    try{
      const response=await fetch('/api/lyrics/search',{method:'POST',signal:request.signal,
        headers:{'Content-Type':'application/json','X-Mellow-Lyrics':'1'},
        body:JSON.stringify({title,artist:artist==='未知歌手'?'':artist})});
      const data=await response.json().catch(()=>null);
      if(stale())return;
      if(!response.ok||!Array.isArray(data?.matches))throw Error(data?.error||'搜索服务不可用，请重启本地工作台。');
      if(!data.matches.length){notice.textContent='没找到匹配版本，请核对歌名和歌手，或粘贴单曲链接。';return}
      const candidates=data.matches.filter(row=>row.exact&&(!state.songId||String(state.songId)===row.songId))
        .filter(row=>!state.duration||!row.duration||Math.abs(row.duration-state.duration)<=2);
      const checks=original.length?candidates.slice(0,3):candidates.filter(row=>row.songId===data.songId);
      for(const [index,row] of checks.entries()){
        notice.textContent='正在核对歌词和时间轴 · '+(index+1)+' / '+checks.length;
        let match;
        try{match=await SmartLyrics.requestLyrics(row.songId,request.signal)}
        catch{if(stale())return;continue}
        if(stale())return;
        const {lines,data:meta}=match;
        if(SmartLyrics.validId(meta.songId)!==row.songId)continue;
        if(original.length&&(original.length!==lines.length||
          !lines.every((l,i)=>l.original===original[i].original&&l.time===original[i].time)))continue;
        const p={lyrics:original,duration:state.duration,settings:api.titleParts(),lyricName:$('lyric-name').textContent};
        if(!SmartLyrics.mergeId(p,meta,lines))continue;
        if(original.length&&p.lyrics.some((l,i)=>!original[i].translation&&l.translation&&!/\p{Script=Han}/u.test(l.translation)))continue;
        if(original.length&&missing(p.lyrics).length&&!state.songId&&data.exact_ids.length>1)continue;
        if(data.songId===row.songId){
          state.songId=state.checkedId=row.songId;state.lyricNotice='';
          SmartLyrics.rememberId(audio,row.songId);
        }
        const added=p.lyrics.filter(l=>l.translation).length-original.filter(l=>l.translation).length;
        apply(p);
        notice.textContent=(original.length?'已补充 '+added+' 句译文':'已导入 '+lines.length+' 句歌词')+
          (!state.songId?' · 已保留原时间轴':' · 已关联 ID '+row.songId);
        notice.title='网易云 ID '+row.songId+(!state.songId?' · 多个版本，未自动绑定':'');
        return;
      }
      notice.textContent='请选择版本获取歌词。替换原歌词前会请你确认。';
      for(const row of data.matches){
        const button=document.createElement('button'),detail=document.createElement('small');
        button.type='button';button.textContent=row.title+' · '+row.artist;
        detail.textContent=[row.album,row.duration?api.clockLabel(row.duration):'', 'ID '+row.songId].filter(Boolean).join(' · ');
        button.append(detail);
        button.onclick=()=>{linkInput.value=row.songId;fetchLink()};
        results.append(button);
      }
      results.hidden=false;
    }catch(e){if(!stale())notice.textContent=e.message+' 当前歌词未改动。'}
    finally{if(linkController===request){linkController=null;describe()}}
  };
  async function fetchLink(){
    if(controller||linkController)return;
    const text=linkInput.value.trim();
    if(!text){linkStatus('请粘贴网易云单曲链接、分享文案或歌曲 ID。',true);linkInput.focus();return;}
    clearResults();status('');
    const audio=api.files.audio,original=state.lyrics;
    const request=new AbortController(),version=++generation;
    linkController=request;
    linkStatus('正在向网易云获取歌词…');
    describe();
    try{
      const {data,lines}=await SmartLyrics.requestLyrics(text,request.signal);
      if(!lines.length)throw Error('这个链接没有可用的时间轴歌词。');
      if(version!==generation||request.signal.aborted)return;
      if(audio!==api.files.audio||original!==state.lyrics)return;
      const id=SmartLyrics.validId(data.songId);
      if(!id)throw Error('未返回有效的歌曲 ID。');
      const p={lyrics:original,duration:state.duration,settings:api.titleParts(),lyricName:$('lyric-name').textContent};
      const changed=SmartLyrics.mergeId(p,data,lines);
      const same=original.length===lines.length&&original.every((line,i)=>
        line.original===lines[i].original&&line.time===lines[i].time&&
        (!lines[i].translation||line.translation===lines[i].translation));
      const replace=!changed&&!same;
      if(replace){
        const song=[data.title,data.artist].filter(Boolean).join(' — ')||'ID '+id;
        const summary=missing(original).length?'没有可直接补齐的译文。':'当前歌词已有译文。';
        if(!confirm(summary+'\n'+song+' · '+lines.length+' 句，含 '+lines.filter(l=>l.translation).length+' 句译文。\n替换当前歌词将覆盖已有译文、时间轴和逐字校准。确定替换吗？')){
          linkStatus('已取消，保留原歌词和关联。');return;
        }
      }
      state.songId=state.checkedId=id;state.lyricNotice='';
      SmartLyrics.rememberId(audio,id);
      if(replace){
        apply({lyrics:lines,lyricName:'网易云 · '+(data.title||api.titleParts().title||'歌词')+'.lrc'});
      }else if(changed){
        apply(p);
      }else{
        editor.dirty();
      }
      const message=replace?'已替换歌词 · '+lines.length+' 句':!original.length?'已导入歌词 · '+lines.length+' 句':
        changed?'已补充 '+(missing(original).length-missing(p.lyrics).length)+' 句译文 · 已保留原时间轴':'已关联歌曲 · 原歌词无需更改';
      linkStatus(message+(data.warning?' · '+data.warning:''));
      linkInput.value='';
    }catch(error){
      if(!request.signal.aborted)linkStatus((error.message||'歌词提取失败，请重试。')+' 当前歌词未改动。',true);
    }finally{
      if(linkController===request){linkController=null;describe()}
    }
  }
  async function assist(automatic=false,manual=false){
    if(linkController)return;
    const version=++generation,original=state.lyrics;
    controller?.abort();
    describe();
    if(api.files.lrc&&!manual)return;
    if(original.length&&!missing(original).length)return;
    const audio=api.files.audio;
    const p={songId:state.songId,checkedId:state.checkedId,id:api.params.get('id'),settings:api.titleParts(),lyrics:original,duration:state.duration,lyricName:$('lyric-name').textContent};
    try{
      let found=false;
      if(p.songId&&(manual||SmartLyrics.autoId())&&(manual||p.checkedId!==p.songId)){
        linkStatus('正在匹配 ID '+p.songId+' 的歌词…');
        try{
          found=await SmartLyrics.matchId(p,manual);
          if(version!==generation||audio!==api.files.audio||original!==state.lyrics)return;
          state.checkedId=p.checkedId;state.lyricNotice='';
          linkStatus(found?'已匹配网易云歌词，保留已有时间和译文。':'没有可补充的译文，保留当前歌词。');
        }catch(e){
          if(version!==generation||audio!==api.files.audio||original!==state.lyrics)return;
          state.lyricNotice=e.message;linkStatus(e.message,true);
        }
      }
      if(!found)found=await SmartLyrics.match(p,(await local).rows);
      if(version!==generation||original!==state.lyrics||audio!==api.files.audio)return;
      if(found){
        apply(p);
        status('已匹配歌词，保留了已有译文和时间戳。');
      }else if(manual&&!p.songId)status('没有唯一匹配，请从授权目录选择或手动导入 LRC。');
    }catch{if(manual)status('目录无法读取，请检查地址或网络。')}
    if(!p.songId&&version===generation&&automatic&&sessionStorage.mellowCN==='yes'&&missing(state.lyrics).length&&language(state.lyrics)!=='中文')await run();
  }
  $('smart').onclick=async()=>{
    clearResults();linkStatus('');
    const {title,artist}=api.titleParts();
    $('lookup-title').textContent=title;$('lookup-artist').textContent=artist;
    $('lookup-cover').src=$('cover').src;
    for(const section of dialog.querySelectorAll('details'))section.open=false;
    describe();
    $('auto-id').checked=SmartLyrics.autoId();
    if(state.lyricNotice)linkStatus(state.lyricNotice+' 可点击重新匹配。',true);
    $('auto-cn').checked=sessionStorage.mellowCN==='yes';
    if(!controller&&!linkController)$('ai-progress').textContent='';
    dialog.showModal();
    const {configured}=await local;
    $('service').textContent=configured?'DeepSeek · 本机密钥已配置':'未检测到翻译服务。请配置 DEEPSEEK_API_KEY 后用 MELLOW.cmd 启动。';
    $('auto-cn').disabled=!configured;
  };
  $('auto-cn').onchange=e=>{
    if(e.target.checked&&!confirm('允许本标签页后续导入的外语歌词自动发送至 DeepSeek 翻译并按量计费？'))e.target.checked=false;
    sessionStorage.mellowCN=e.target.checked?'yes':'no';describe();
  };
  $('translate').onclick=run;
  $('auto-id').onchange=e=>{
    localStorage.mellowAutoLyrics=e.target.checked?'on':'off';
    generation++;describe();
    if(e.target.checked&&state.songId)assist(false,true);
  };
  $('forget-id').onclick=()=>{
    generation++;SmartLyrics.rememberId(api.files.audio,'');
    state.songId=state.checkedId=state.lyricNotice='';
    editor.dirty();describe();linkStatus('已解除关联，现有歌词保留。');
  };
  $('fetch-link').onclick=fetchLink;
  linkInput.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();fetchLink();}});
  dialog.addEventListener('close',()=>linkController?.abort());
  $('rematch').onclick=()=>assist(false,true);
  $('go-catalog').onclick=()=>{dialog.close();$('match').click()};
  return {assist,describe};
};

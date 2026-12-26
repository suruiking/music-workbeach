'use strict';
window.createEditor=function(api){
  const {el:$,state,params,safeTime,seek,notify,titleParts}=api;
  const {run,id,download,enqueue}=Library;
  const audio=$('audio');
  const fields='title artist template vinyl-style series credits background-mode background-color blur dark show-translation show-wave show-progress show-karaoke aspect-ratio export-fps volume speed transition'.split(' ');
  let restoring=false;
  let active=null,ready=false,timer,revision=0,saved=0,lastTime=-1;
  function setLyrics(lines,name='已校准歌词'){
    state.lyrics=lines;
    $('lyric-name').textContent=lines.length?name:'添加歌词';
    $('lyric-details').textContent=lines.length?(lines.some(l=>l.translation)?'双语歌词':'歌词')+' · '+lines.length+' 句':'未导入 LRC';
    api.rebuildTimeline();api.updateEffects();
    tools.describe?.();
  }
  function segment(){
    const track=document.querySelector('.timeline-track');
    track.classList.toggle('trimmed',!!api.cut);
    if(api.cut){
      track.style.setProperty('--from',100*api.cut.start/state.duration+'%');
      track.style.setProperty('--to',100*api.cut.end/state.duration+'%');
    }
    $('segment').textContent=api.cut?api.clockLabel(api.cut.start)+' – '+api.clockLabel(api.cut.end):'整曲';
  }
  function snapshot(){
    const settings={};
    for(const key of fields){
      const field=$(key);
      settings[key]=field.type==='checkbox'?field.checked:field.value;
    }
    return {id:active?.id||id(),name:active?.name||titleParts().title,album:tools.album,updated:Date.now(),
      duration:state.duration,settings,files:{...api.files},time:safeTime(),lyrics:state.lyrics,
      lyricName:$('lyric-name').textContent,cut:api.cut,repeat:audio.loop};
  }
  async function restore(p){
    const f=p.files;
    restoring=true;
    api.reset({confirmReset:false});
    if(f.audio){
      await api.importAudio(f.audio);
      if(api.files.audio!==f.audio)throw Error('音频无法读取，请重新导入');
    }else await state.bufferPromise;
    if(f.cover)await api.importCover(f.cover);
    for(const key of ['background','poster'])if(f[key])await api.importImage(f[key],key);
    if(f.loop)await api.importWallpaper(f.loop);
    const slides=Object.keys(f).filter(k=>/^slide\d+$/.test(k)).sort((a,b)=>a.slice(5)-b.slice(5)).map(k=>f[k]);
    for(const key of ['cover','poster','background','loop']){
      if(f[key]&&!api.files[key])throw Error('无法恢复素材 '+f[key].name);
    }
    setLyrics(p.lyrics,p.lyricName);
    if(f.lrc){
      api.files.lrc=f.lrc;
      await api.importLyrics(f.lrc);
      if(api.files.lrc)notify('歌词无法解析，请替换 LRC 文件。',true);
    }
    for(const key of fields){
      const value=p.settings[key],field=$(key);
      if(value==null)continue;
      if(field.type==='checkbox')field.checked=value===true;
      else if(field.tagName!=='SELECT'||[...field.options].some(o=>o.value===value))field.value=value;
    }
    audio.loop=!!p.repeat;
    $('loop').setAttribute('aria-pressed',String(audio.loop));
    audio.volume=Number($('volume').value);
    if(p.cut&&p.cut.start>=0&&p.cut.end>p.cut.start&&p.cut.end<=state.duration+.05)api.cut=p.cut;
    if(slides.length)await useSlides(slides);
    if(p.autoLength==='0')api.cut=null;
    if(Number(p.autoLength)>0){
      api.cut=null;
      if(state.duration>Number(p.autoLength)){
        await highlight(Number(p.autoLength));
        api.cut={start:$('from').valueAsNumber,end:$('to').valueAsNumber};
      }
    }
    tools.album=p.album;
    segment();
    await $('cover').decode();
    api.updateEffects();api.updateAspect();
    state.pendingTime=null;
    seek(p.time||0);
    state.changed=false;
    restoring=false;
  }
  function status(text,error=false){
    $('saved').textContent=text;$('saved').dataset.fail=error;
  }
  async function save(force=false){
    if(!ready||restoring)return false;
    clearTimeout(timer);
    if(!force&&saved===revision&&(!active||Math.abs(lastTime-safeTime())<.01))return true;
    const version=revision;
    const p=snapshot();
    if(!active)active=p;
    status('正在保存…');
    try{
      await run('projects','put',p);
      if(version>=saved){saved=version;lastTime=p.time;active=p}
      if(version===revision)status('已保存到本机');
      if(params.get('id')!==p.id){
        params.set('id',p.id);
        history.replaceState(null,'','?id='+p.id);
      }
      return true;
    }catch(e){
      status('未保存',true);
      notify('本机保存失败，请检查浏览器空间或权限。可点击保存工程下载备份。',true);
      return false;
    }
  }
  function dirty(){
    if(!ready||restoring)return;
    revision++;status('待保存');
    clearTimeout(timer);timer=setTimeout(()=>save(),450);
  }
  async function leave(url){
    if(await save()||confirm('尚未成功保存，确定离开？'))location.href=url;
  }
  async function init(){
    if(params.has('engine')){
      window.MellowEngine={
        async render(p,report,cancelled){
          report('正在解析素材…');
          await restore(structuredClone(p));
          if(cancelled())return;
          return api.startExport(report);
        },cancel:api.cancelExport
      };
      return;
    }
    document.body.inert=true;
    try{
      if(params.has('id')){
        const p=await run('projects','get',params.get('id'));
        if(!p)throw Error('未找到项目，请从项目库重新打开。');
        await restore(p);
        active=p;lastTime=safeTime();status('已从本机恢复');
        document.title=p.name+' · MELLOW';
      }else await api.loadLinkedProject();
      ready=true;
    }catch(e){
      restoring=false;
      api.reset({confirmReset:false});
      notify(e.message+' 已打开示例，原工程保留在项目库。',true);status('恢复失败',true);ready=true
    }
    finally{document.body.inert=false}
    tools.assist();
    document.addEventListener('input',e=>{
      if(fields.includes(e.target.id)||e.target.id==='export-aspect-ratio')dirty();
    });
    for(const key of ['clear-visual','loop'])$(key).addEventListener('click',dirty);
    for(const event of ['pause','seeked'])audio.addEventListener(event,()=>{if(active&&ready)save()});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)save()});
    window.addEventListener('pagehide',()=>save());
    window.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save(true)}
      if(e.code==='Space'&&!e.repeat&&!e.target.closest('input,textarea,button,select,dialog')&&!document.querySelector('dialog[open]')){
        e.preventDefault();api.togglePlay();
      }
    });
  }
  $('home').onclick=()=>leave('../#library');
  $('save').onclick=async()=>{
    if(await save(true))notify('已保存，可在项目库中打开或备份。');
    else Library.backup(snapshot());
  };
  $('queueAdd').onclick=async()=>{
    if(!await save(true))return;
    try{
      await enqueue(snapshot(),[$('aspect-ratio').value],$('export-fps').value);
      await leave('../#queue');
    }catch(e){notify('加入队列失败，请检查本机存储空间。',true)}
  };
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  function range(start,end){
    $('from').value=start.toFixed(3);$('to').value=end.toFixed(3);
  }
  $('clip').onclick=()=>{
    audio.pause();$('cutHint').textContent='';
    range(api.cut?.start||0,api.cut?.end||state.duration);
    $('cut').showModal();
  };
  $('in').onclick=()=>$('from').value=safeTime().toFixed(3);
  $('out').onclick=()=>$('to').value=safeTime().toFixed(3);
  $('whole').onclick=()=>range(0,state.duration);
  // Score quarter-second blocks by energy and positive changes in energy.
  async function highlight(seconds){
    const buffer=await state.bufferPromise;
    if(!buffer){$('cutHint').textContent='音频分析失败，可手动输入时间。';return}
    const length=Math.min(buffer.duration,state.duration);
    if(length<=seconds)return range(0,state.duration);
    const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
    const step=Math.round(buffer.sampleRate/4),prefix=[0];
    let prev=0,best=-1,start=0;
    for(let i=0;i+step<=buffer.length;i+=step){
      let energy=0;
      for(const samples of channels)for(let j=i;j<i+step;j+=8)energy+=samples[j]**2;
      const rms=Math.sqrt(energy/step);
      prefix.push(prefix.at(-1)+rms+.65*Math.max(0,rms-prev));
      prev=rms;
      const n=prefix.length-1;
      if(n>=seconds*4&&prefix[n]-prefix[n-seconds*4]>best){
        best=prefix[n]-prefix[n-seconds*4];start=n/4-seconds;
      }
    }
    const nearby=state.lyrics.filter(l=>Math.abs(l.time-start)<=2&&l.time+seconds<=length)
      .sort((a,b)=>Math.abs(a.time-start)-Math.abs(b.time-start))[0];
    start=nearby?.time??Math.min(length-seconds,start);
    range(start,start+seconds);
    $('cutHint').textContent=nearby?'已对齐到歌词「'+nearby.original+'」':'已选出高能片段，可微调起止时间。';
  }
  document.querySelectorAll('[data-length]').forEach(b=>b.onclick=()=>highlight(Number(b.dataset.length)));
  $('applyCut').onclick=()=>{
    const start=$('from').valueAsNumber,end=Math.min(state.duration,$('to').valueAsNumber);
    if(!(start>=0&&end-start>=.1&&$('to').valueAsNumber<=state.duration+.01)){
      $('cutHint').textContent='请在音频范围内选择至少 0.1 秒。';return;
    }
    api.cut=start===0&&end>=state.duration-.001?null:{start,end};
    segment();seek(start);api.updateAspect();dirty();$('cut').close();
  };
  const stamp=t=>{
    const ms=Math.round(1000*Math.max(0,t));
    return String(Math.floor(ms/60000)).padStart(2,'0')+':'+((ms%60000)/1000).toFixed(3).padStart(6,'0');
  };
  function lineRow(l){
    const row=document.createElement('div');
    const make=(tag,label,action)=>{
      const el=document.createElement(tag);
      el.setAttribute('aria-label',label);
      if(action){el.textContent=label;el.onclick=action;el.className='pill'}
      else el.placeholder=label;
      row.append(el);return el;
    };
    make('button','▶',()=>seek(time.valueAsNumber));
    const time=make('input','秒');time.type='number';time.step='.001';time.min=0;time.value=l.time.toFixed(3);
    const raw=make('input','原文或逐字时间戳');raw.type='text';
    const chars=Array.from(l.original);
    for(const cue of [...(l.cues||[])].reverse())chars.splice(cue.index,0,'<'+stamp(cue.time)+'>');
    raw.value=chars.join('');
    const trans=make('input','译文');trans.type='text';trans.value=l.translation||'';
    let current=l.time;
    function move(value){
      const delta=value-current;
      if(!Number.isFinite(delta))return;
      raw.value=raw.value.replace(/<(\d+):(\d+(?:\.\d+)?)>/g,(_,m,s)=>'<'+stamp(Number(m)*60+Number(s)+delta)+'>');
      time.value=value.toFixed(3);current=value;
    }
    time.onchange=()=>move(time.valueAsNumber);
    row.shiftBy=d=>move(Math.max(0,current+d));
    make('button','打点',()=>move(safeTime()));
    const single=make('button','译',async()=>{
      const source=raw.value.replace(/<\d+:\d+(?:\.\d+)?>/g,'').trim(),before=trans.value;
      if(!source||!confirm('发送这一句给 DeepSeek 翻译并替换译文？可能产生费用。'))return;
      single.disabled=true;
      $('wordHint').textContent='正在翻译…';
      try{
        const [result]=await SmartLyrics.translate([source]);
        if(row.isConnected&&trans.value===before&&raw.value.replace(/<\d+:\d+(?:\.\d+)?>/g,'').trim()===source){
          trans.value=result;
          $('wordHint').textContent='已更新这一句，请点击「应用歌词」保存。';
        }
      }catch(e){$('wordHint').textContent=e.message}
      finally{single.disabled=false}
    });
    single.title='单句翻译';
    make('button','删除',()=>row.remove());
    $('lines').append(row);return row;
  }
  $('edit').onclick=()=>{
    $('wordHint').textContent='';$('lines').replaceChildren();state.lyrics.forEach(lineRow);
    if(!state.lyrics.length)$('addLine').click();
    $('words').showModal();clock();
    $('lines').querySelector('.playing')?.scrollIntoView({block:'center'});
  };
  function clock(){
    if(!$('words').open)return;
    $('clock').textContent=stamp(safeTime());
    let active;
    for(const r of $('lines').children)if(r.querySelector('input').valueAsNumber<=safeTime())active=r;
    $('lines').querySelector('.playing')?.classList.remove('playing');
    active?.classList.add('playing');
  }
  audio.addEventListener('timeupdate',clock);
  $('listen').onclick=api.togglePlay;
  $('words').onclose=()=>audio.pause();
  $('addLine').onclick=()=>lineRow({time:safeTime(),original:''}).querySelector('[type=text]').focus();
  for(const key of ['early','late'])$(key).onclick=()=>{
    for(const row of $('lines').children)row.shiftBy(key==='early'?-.1:.1);
  };
  function lyricsText(){
    const times=new Set(),lines=[];
    for(const row of $('lines').children){
      const [time,original,translation]=row.querySelectorAll('input');
      const t=time.valueAsNumber;
      if(!(t>=0&&t<state.duration)||!original.value.trim())throw Error('请检查空白原文或超出歌曲时长的时间。');
      const prefix='['+stamp(t)+']';
      if(times.has(prefix))throw Error('两句开始时间相同，请调整。');
      times.add(prefix);
      lines.push(prefix+original.value.trim());
      if(translation.value.trim())lines.push(prefix+translation.value.trim());
    }
    const text=lines.join('\n'),lyrics=text?api.parseLrc(text).lyrics:[];
    lyrics.forEach((l,i)=>{
      let last=l.time;
      for(const cue of l.cues){
        if(cue.time<last||cue.time>(lyrics[i+1]?.time??state.duration))throw Error('请检查 '+stamp(l.time)+' 的逐字时间顺序。');
        last=cue.time;
      }
    });
    return {text,lyrics};
  }
  $('applyWords').onclick=()=>{
    try{
      const {lyrics}=lyricsText();
      delete api.files.lrc;
      setLyrics(lyrics);dirty();$('words').close();
    }catch(e){$('wordHint').textContent=e.message}
  };
  $('lrcOut').onclick=()=>{
    try{download(new Blob([lyricsText().text],{type:'text/plain'}),titleParts().title+'.lrc')}
    catch(e){$('wordHint').textContent=e.message}
  };
  function caption(){
    const {title,artist}=titleParts();
    const tags=['#音乐分享 #歌词视频','#今日听歌 #音乐推荐','#音乐欣赏 #每日一曲'];
    $('caption').value=artist+'《'+title+'》\n'+(state.lyrics.some(l=>l.translation)?'双语歌词 · ':'')+Library.templates[$('template').value]+'\n'+tags[$('platform').selectedIndex];
  }
  $('publish').onclick=async()=>{
    audio.pause();caption();$('copy').textContent='复制文案';
    const canvas=$('still'),{width,height}=MellowRender.getSize($('aspect-ratio').value);
    canvas.width=width;canvas.height=height;
    await $('cover').decode();
    const time=safeTime(),project=api.exportProject(time);
    if(api.video?.readyState>=2)project.videoFrame=api.video;
    MellowRender.drawFrame(canvas.getContext('2d'),project,Math.max(0,time-(api.cut?.start||0)),api.cut?api.cut.end-api.cut.start:state.duration,api.waveformAt(time));
    $('share').showModal();
  };
  $('platform').onchange=caption;
  $('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText($('caption').value);$('copy').textContent='已复制'}
    catch{$('caption').select();$('copy').textContent='请按 Ctrl+C'}
  };
  $('png').onclick=()=>$('still').toBlob(blob=>download(blob,titleParts().title+'-封面.png'));
  let pictures=[],points=[0];
  function clearSlides(){
    pictures=[];points=[0];
    for(const k of Object.keys(api.files))if(/^slide\d+$/.test(k))delete api.files[k];
    $('slide-options').hidden=true;$('slide-count').textContent='按鼓点切图';
  }
  function retime(){
    if(!pictures.length)return;
    const seconds=Number($('speed').value);
    points=state.buffer?Montage.analyze(state.buffer,seconds):[0];
    $('slide-count').textContent=pictures.length+' 张 · '+points.length+' 个镜头';
    api.updateAspect();
  }
  async function useSlides(list){
    const images=await Montage.decode(list);
    api.clearVisual('loop');
    pictures=images;
    list.forEach((file,i)=>api.files['slide'+i]=file);
    $('slide-options').hidden=false;
    $('loop-name').textContent='图片自动剪辑';
    retime();
  }
  $('choose-slides').onclick=()=>$('slides').click();
  $('slides').onchange=async e=>{
    const list=[...e.target.files];e.target.value='';
    if(list.length<2||list.length>20)return notify('请选择 2 到 20 张图片。',true);
    try{
      await state.bufferPromise;
      await useSlides(list);dirty();
      notify('已按音频强弱变化编排镜头，图片将按导入顺序循环。');
    }catch{notify('部分图片无法读取，请换用 JPG 或 PNG。',true)}
  };
  $('speed').onchange=retime;
  $('transition').onchange=api.updateAspect;
  function slideAt(time){
    return pictures.length&&$('template').value==='loop'?Montage.frame(pictures,points,time,$('transition').value):null;
  }
  let catalog=[],base;
  $('match').onclick=()=>{
    $('source').value=localStorage.mellowCatalog||'';
    $('query').value=titleParts().title;
    $('auto-source').checked=!!localStorage.mellowAutoSource&&localStorage.mellowAutoSource===$('source').value;
    $('catalog').showModal();
    search();
  };
  $('sample').onclick=()=>{
    $('source').value=new URL('../media/catalog.json',location.href).href;
    $('query').value='';catalog=[];search();
  };
  $('source').oninput=()=>{catalog=[];search()};
  $('auto-source').onchange=e=>{
    if(!e.target.checked)localStorage.removeItem('mellowAutoSource');
    else if($('source').value&&$('source').value===localStorage.mellowCatalog)localStorage.mellowAutoSource=$('source').value;
    else $('catalogHint').textContent='点击「读取目录」验证并启用。';
  };
  $('lookup').onclick=async()=>{
    const hint=$('catalogHint');
    try{
      const url=new URL($('source').value);
      if(url.protocol!=='https:'&&url.origin!==location.origin)throw Error('目录需为 HTTPS 或本站地址。');
      hint.textContent='正在读取…';
      const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
      if(!res.ok)throw Error('无法读取目录。');
      const rows=await res.json();
      if(!Array.isArray(rows))throw Error('请检查目录格式。');
      catalog=rows.filter(r=>r&&typeof r.title==='string'&&(typeof r.lrc==='string'||typeof r.cover==='string'));
      base=new URL(res.url);
      localStorage.mellowCatalog=url.href;
      if($('auto-source').checked)localStorage.mellowAutoSource=url.href;
      search();
    }catch(e){catalog=[];$('matches').replaceChildren();hint.textContent='匹配失败，请检查目录地址、JSON 格式和跨域权限。'}
  };
  function search(){
    $('matches').replaceChildren();
    const q=$('query').value.toLowerCase().trim();
    const list=catalog.filter(r=>[r.title,r.artist,r.album].join(' ').toLowerCase().includes(q));
    $('catalogHint').textContent=catalog.length?'当前音频 '+api.clockLabel(state.duration)+' · 匹配 '+list.length+' 条，点击应用。':'请先读取目录。';
    for(const r of list.slice(0,30)){
      const b=document.createElement('button');
      b.className='pill';
      b.textContent=[r.title,r.artist,r.album,Number(r.duration)>0?api.clockLabel(Number(r.duration)):'',r.lrc?'歌词':'',r.cover?'封面':''].filter(Boolean).join(' · ');
      b.onclick=async()=>{
        try{
          const lyrics=r.lrc?api.parseLrc(r.lrc).lyrics:null;
          if(r.cover){
            const url=new URL(r.cover,base);
            if(url.origin!==base.origin)throw Error();
            const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(12000)});
            if(!res.ok||!/^image\/(png|jpeg|webp)$/i.test(res.headers.get('Content-Type')))throw Error();
            const file=new File([await res.blob()],'目录封面',{type:res.headers.get('Content-Type')});
            await api.importCover(file);
            if(api.files.cover!==file)throw Error();
          }
          if(lyrics){delete api.files.lrc;setLyrics(lyrics,r.title+'.lrc')}
          dirty();$('catalog').close();notify('已应用所选素材。');if(lyrics)tools.assist(true);
        }catch{$('catalogHint').textContent='素材读取失败，请检查歌词时间戳或封面链接。'}
      };
      $('matches').append(b);
    }
  }
  $('query').oninput=search;
  const tools={init,dirty,leave,setLyrics,segment,clearSlides,retime,slideAt};
  if(!params.has("engine"))Object.assign(tools,window.lyricAssistant(api,tools));
  return tools;
};

'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const panel=$('local-music');
  const choose=$('choose-folder'),rescan=$('scan-folder'),forget=$('forget-folder');
  const list=$('local-tracks'),status=$('folder-status'),folderName=$('folder-name');
  const audioFile=/\.(mp3|wav|m4a|ogg|flac|aac|opus|ncm)$/i;
  const sidecarFile=/\.(lrc|jpe?g|png|webp)$/i;
  const skipFolder=/^(?:cache|temp|tempd|log|webdata|webapp91x64|node_modules|__pycache__|\..+)$/i;
  const MAX_DEPTH=4,MAX_TRACKS=2000;
  const canPick=typeof window.showDirectoryPicker==='function';
  const manualHint=()=>canPick
    ?'请点击「手动设置目录」选择下载文件夹。'
    :'当前浏览器不支持手动选择文件夹，请使用 Chrome 或 Edge，或把歌曲直接拖到首页。';
  let manual=null,autoRoot='',source='none',signature='';
  let scanning=false,importing=false,picking=false,needsAccess=false;
  const db=new Promise((resolve,reject)=>{
    const req=indexedDB.open('mellow-folders',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('settings');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  async function remember(value){
    const conn=await db;
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction('settings',value===undefined?'readonly':'readwrite');
      const store=tx.objectStore('settings');
      const req=value===undefined?store.get('music'):value?store.put(value,'music'):store.delete('music');
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function controls(){
    const manualSource=source==='manual';
    folderName.textContent=manualSource&&manual?'手动目录 · '+manual.name:
      source==='auto'&&autoRoot?'网易云下载目录 · '+autoRoot:'';
    choose.textContent=manualSource?'更换目录':'手动设置目录';
    group.disabled=scanning||importing||picking;
    choose.disabled=scanning||importing||picking||!canPick;
    choose.title=canPick?'':'当前浏览器不支持文件夹选择，请使用 Chrome 或 Edge。';
    rescan.disabled=scanning||importing||picking;
    rescan.textContent=scanning?'扫描中…':needsAccess?'重新授权':'重新扫描';
    forget.hidden=!manualSource;
    forget.disabled=scanning||importing||picking;
  }
  const sizeLabel=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1024))+' KB';
  function summary(tracks,total,truncated){
    const ncm=tracks.filter(track=>/\.ncm$/i.test(track.name)).length;
    const parts=[(Number.isFinite(total)?total:tracks.length)+' 个音频文件'];
    if(ncm)parts.push(ncm+' 个 NCM');
    if(truncated)parts.push('显示前 '+tracks.length+' 首');
    parts.push('包含子目录','近 24 小时修改标为新下载','每 15 秒刷新');
    return parts.join(' · ');
  }
  const picked=new Set(),art=new Set(),batch=$('music-batch'),all=$('music-all');
  const importSelected=$('music-import');
  let rows=[],shown=[],pending=[],workers=0;
  const observer=new IntersectionObserver(entries=>{
    for(const e of entries)if(e.isIntersecting&&e.target.isConnected){
      observer.unobserve(e.target);
      pending.push(e.target.inspect);
    }
    pump();
  },{root:$('track-table'),rootMargin:'120px'});
  async function pump(){
    while(workers<2&&pending.length){
      workers++;
      const inspect=pending.shift();
      try{await inspect()}finally{workers--}
    }
  }
  function clearTracks(){
    signature='';lastScan=null;list.replaceChildren();observer.disconnect();
    pending=[];rows=[];shown=[];picked.clear();syncSelection();
    art.forEach(url=>URL.revokeObjectURL(url));art.clear();
  }
  function syncSelection(){
    all.checked=shown.length>0&&shown.every(r=>picked.has(r.track));
    all.indeterminate=!all.checked&&shown.some(r=>picked.has(r.track));
    importSelected.disabled=batch.disabled=!picked.size||importing;
    all.disabled=!shown.length||importing;
    $('music-count').textContent=rows.length?'显示 '+shown.length+' / '+rows.length+(picked.size?' · 已选 '+picked.size:''):'';
    $('music-empty').hidden=!rows.length||!!shown.length;
    $('track-table').hidden=!rows.length;
  }
  function filter(){
    const q=$('music-query').value.toLowerCase().trim(),order=$('music-sort').selectedIndex;
    shown=rows.filter(r=>{
      const match=[r.track.name,r.track.alt?.name||'',r.songId,r.title,r.artist,r.album].join(' ').toLowerCase().includes(q);
      r.row.hidden=!match;
      return match;
    });
    if(order||list.dataset.sort!==String(order))rows.slice().sort((a,b)=>order===1?a.title.localeCompare(b.title):order===2?b.duration-a.duration:order===3?a.artist.localeCompare(b.artist):b.track.modified-a.track.modified)
      .forEach(r=>list.append(r.row));
    list.dataset.sort=String(order);
    syncSelection();
  }
  $('music-query').oninput=$('music-sort').onchange=filter;
  all.onchange=()=>{
    for(const r of shown){
      r.check.checked=all.checked;
      if(all.checked)picked.add(r.track);else picked.delete(r.track);
    }
    syncSelection();
  };
  async function readFile(ref,origin){
    return origin==='auto'?fetchServerFile(ref):ref.getFile();
  }
  async function readArtwork(track,origin){
    if(origin==='auto'){
      if(!track.audio?.id)return null;
      const res=await fetch('/api/music/cover?id='+encodeURIComponent(track.audio.id),{headers:{'X-Mellow-Music':'1'}});
      return res.ok&&res.headers.get('Content-Type')==='image/jpeg'?res.blob():null;
    }
    const file=await track.handle.getFile();
    const bytes=new Uint8Array(await file.slice(0,4194304).arrayBuffer());
    let start=-1;
    for(let i=0;i+1<bytes.length;i++){
      if(bytes[i]!==255)continue;
      if(start<0&&i<65536&&bytes[i+1]===216&&bytes[i+2]===255)start=i;
      if(start>=0&&bytes[i+1]===217)return file.slice(start,i+2,'image/jpeg');
    }
    return null;
  }
  function lyricLabel(lines){
    if(!lines?.length)return '无歌词';
    const n=SmartLyrics.missing(lines).length;
    return lines.some(l=>l.translation)?(n?'缺译 '+n+' 句':'双语歌词'):'单语歌词';
  }
  const group=$('music-group'),link=$('link-project');
  group.checked=localStorage.mellowGroup!=='off';
  group.onchange=()=>{
    localStorage.mellowGroup=group.checked?'on':'off';
    signature='';
    if(lastScan)renderTracks(...lastScan);
  };
  let lastScan,linking;
  const isContainer=t=>/\.ncm$/i.test(t.name);
  const baseName=name=>name.replace(/\.[^.]+$/,'').normalize('NFC').toLowerCase().trim();
  const pairKey=t=>JSON.stringify([t.folder||'',baseName(t.name)]);
  function grouped(tracks){
    if(!group.checked)return tracks;
    const pairs=new Map();
    for(const t of tracks){
      if(!/\.(mp3|ncm)$/i.test(t.name))continue;
      const key=pairKey(t);
      if(!pairs.has(key))pairs.set(key,[]);
      pairs.get(key).push(t);
    }
    const output=[];
    for(const t of tracks){
      const pair=pairs.get(pairKey(t));
      if(pair?.length!==2||!pair.includes(t)||isContainer(pair[0])===isContainer(pair[1])){
        output.push(t);continue;
      }
      if(pair[0]!==t)continue;
      const alt=pair.find(isContainer),mp3=pair.find(x=>!isContainer(x));
      output.push({...mp3,alt,catalog:{...alt.catalog,...mp3.catalog},modified:Math.max(mp3.modified,alt.modified)});
    }
    return output;
  }
  function chooseProject(r){
    linking=r;
    $('link-file').textContent=r.track.name;
    const menu=$('link-target');
    menu.replaceChildren(new Option('自动匹配唯一同名工程',''),new Option('不关联','none'));
    for(const p of projects.filter(p=>p.files.audio).sort((a,b)=>b.updated-a.updated)){
      menu.add(new Option([p.name,p.settings.artist,MellowRender.timeLabel(p.duration||0),new Date(p.updated).toLocaleString()].filter(Boolean).join(' · '),p.id));
    }
    menu.value=localStorage.getItem(r.linkKey)||'';
    link.showModal();
  }
  $('link-cancel').onclick=()=>link.close();
  $('link-save').onclick=()=>{
    const value=$('link-target').value;
    if(value)localStorage.setItem(linking.linkKey,value);
    else localStorage.removeItem(linking.linkKey);
    link.close();rows.forEach(connect);filter();
  };
  function connect(r){
    r.project=projects.filter(p=>r.matches.has(p.id)&&p.files.audio?.name===r.track.name&&p.files.audio.size===r.track.size)
      .sort((a,b)=>b.updated-a.updated)[0];
    const local=r.track;
    const catalog=local.catalog||{};
    const indexedId=SmartLyrics.validId(catalog.songId);
    const byId=indexedId?projects.filter(p=>p.files.audio&&String(p.songId)===indexedId):[];
    if(!r.project&&byId.length===1)r.project=byId[0];
    let reason='';
    if(isContainer(local)||local.alt){
      const choice=localStorage.getItem(r.linkKey);
      const options=projects.filter(p=>p.files.audio);
      if(choice){
        r.project=options.find(p=>p.id===choice);
        reason='手动关联';
      }else if(!r.project&&r.fileArtist){
        const same=options.filter(p=>baseName(p.files.audio.name)===baseName(local.name)&&(!indexedId||!p.songId||String(p.songId)===indexedId));
        if(same.length===1){r.project=same[0];reason='同名工程'}
      }
      r.linkButton.textContent=r.project?(reason||'已匹配'):'关联工程';
      r.linkButton.title=r.project?'信息来自 '+r.project.name+'，点击更改关联':'选择已有工程补全歌曲信息';
      if(isContainer(local)){
        r.artist=r.project?.settings.artist||catalog.artist||r.fileArtist;
        r.title=r.project?.settings.title||catalog.title||r.fileTitle;
        r.duration=r.project?.duration||catalog.duration||0;
      }
    }
    r.album=r.project?.album||r.fileAlbum||catalog.album||'';
    r.songId=SmartLyrics.validId(r.project?.songId)||indexedId||r.fileId||'';
    r.heading.textContent=r.title;
    r.heading.title=[r.title,r.album].filter(Boolean).join(' · ');
    r.details.textContent=r.details.title=r.artist||'未知歌手';
    r.clock.textContent=r.duration?MellowRender.timeLabel(r.duration):'—';
    r.meta.textContent=[local.alt?'MP3 + NCM':local.name.split('.').pop().toUpperCase(),r.songId?'ID '+r.songId:'',r.album||sizeLabel(local.size),local.folder].filter(Boolean).join(' · ');
    r.action.textContent=r.project?'继续编辑':'创建作品';
    r.action.classList.toggle('resume',!!r.project);
    const label=r.project?lyricLabel(SmartLyrics.fillRepeats(structuredClone(r.project.lyrics||[]))):r.lyrics;
    r.badge.textContent=label;
    r.badge.title=(r.project?'工程歌词 · ':'本地歌词 · ')+label;
    r.badge.dataset.tone=label==='双语歌词'?'green':label.startsWith('缺译')?'amber':label==='单语歌词'?'blue':'gray';
    const cover=r.project?.files.cover||r.cover;
    if(cover===r.currentCover)return;
    r.currentCover=cover;
    if(r.url){URL.revokeObjectURL(r.url);art.delete(r.url)}
    if(!cover){r.icon.textContent='—';r.icon.title='未找到封面';return}
    const img=new Image();
    img.alt='封面';img.title=r.project?.files.cover?'工程封面':'本地封面';
    img.onerror=()=>{if(r.currentCover===cover)r.icon.textContent='—'};
    r.url=URL.createObjectURL(cover);art.add(r.url);img.src=r.url;
    r.icon.replaceChildren(img);
  }
  window.addEventListener('projects-updated',()=>{signature='';rows.forEach(connect)});
  async function inspect(r,origin){
    const {track,row}=r;
    const extras=track.extras||[];
    const lyric=extras.find(x=>/\.lrc$/i.test(x.name));
    const image=extras.find(x=>/\.(png|jpe?g|webp)$/i.test(x.name));
    if(lyric)try{
      const bytes=await (await readFile(lyric,origin)).arrayBuffer();
      let text=new TextDecoder().decode(bytes);
      if(text.includes('\uFFFD'))text=new TextDecoder('gb18030').decode(bytes);
      const parsed=SmartLyrics.parseLrc(text);
      r.fileId=parsed.metadata.songId;
      r.lyrics=lyricLabel(parsed.lyrics);
    }catch{r.lyrics='歌词无法解析'}
    let cover;
    if(!/\.ncm$/i.test(track.name))try{
      const audio=await readFile(track.audio||track.handle,origin);
      const tags=await metadata(audio).catch(()=>({}));
      r.fileId=tags.songId||r.fileId;
      r.artist=tags.artist||r.artist;r.title=tags.title||r.title;
      r.duration=tags.duration||0;r.fileAlbum=tags.album;cover=tags.cover;
      for(const p of projects)if(await sameAudio(audio,p))r.matches.add(p.id);
    }catch{r.details.title='无法读取音频信息'}
    if(image)try{cover=await readFile(image,origin)}catch{}
    if(!cover&&(track.alt||isContainer(track)))try{cover=await readArtwork(track.alt||track,origin)}catch{}
    if(!row.isConnected)return;
    r.cover=cover||null;
    connect(r);
    if($('music-sort').selectedIndex||$('music-query').value)filter();
  }
  const stemKey=name=>name.replace(/\.[^.]+$/,'').normalize('NFKC').toLowerCase().trim()
    .replace(/\s*\([^)]*双语[^)]*\)$/,'');
  function renderTracks(tracks,origin,total,truncated){
    lastScan=[tracks,origin,total,truncated];
    const key=origin+'\n'+tracks.map(track=>[track.name,track.folder||'',track.size,track.modified||0,
      track.hasLyrics?1:0,JSON.stringify(track.catalog)].join('\t')).join('\n');
    if(key===signature){
      for(const r of rows)if(Date.now()-r.track.modified>=86400000)r.row.querySelector('.fresh')?.remove();
      return;
    }
    const identity=t=>[t.folder,t.name,t.modified,t.size].join('\0');
    const keep=new Set(origin===previousOrigin?[...picked].map(identity):[]);
    previousOrigin=origin;
    clearTracks();lastScan=[tracks,origin,total,truncated];signature=key;
    for(const track of grouped(tracks)){
      const row=node('div',list,null,'row');
      row.setAttribute('role','row');
      const cell=cls=>{
        const el=node('div',row,null,cls);el.setAttribute('role','cell');return el;
      };
      const check=node('input',cell('pick'));check.type='checkbox';check.setAttribute('aria-label',track.name);
      check.checked=keep.has(identity(track));if(check.checked)picked.add(track);
      check.onchange=()=>{if(check.checked)picked.add(track);else picked.delete(track);syncSelection()};
      const parts=track.name.replace(/\.[^.]+$/,'').split(' - ');
      const fileArtist=parts.length>1?parts.shift():'';
      const artist=track.catalog?.artist||fileArtist,title=track.catalog?.title||parts.join(' - ');
      const info=cell('song');info.title=track.name;
      const line=node('span',info,null,'song-line');
      const heading=node('strong',line,title);
      const age=Date.now()-track.modified;
      if(age>=0&&age<86400000)node('span',line,'新下载','fresh').title='文件修改时间 '+new Date(track.modified).toLocaleString();
      const meta=node('small',info);
      if(track.alt)info.title=track.name+' · '+sizeLabel(track.size)+'（优先）\n'+track.alt.name+' · '+sizeLabel(track.alt.size);
      const details=cell('artist');details.textContent=artist||'—';
      const clock=cell('duration');clock.textContent='—';
      const lyrics=track.hasLyrics?'读取中':'无歌词';
      const badge=node('span',cell('words'),lyrics,'lyric-tag');
      const icon=cell('art');icon.textContent='—';
      const action=button(cell('state'),'创建作品',()=>{
        if(!r.project)return importTrack(track,origin);
        if(!r.project.songId&&r.project.songId!==''&&r.songId&&r.linkButton?.textContent!=='手动关联'){
          SmartLyrics.rememberId(r.project.files.audio,r.songId);
        }
        openProject(r.project);
      });
      const r={track,row,check,icon,heading,details,clock,badge,action,title,artist,lyrics,duration:track.catalog?.duration||0,matches:new Set()};
      Object.assign(r,{meta,fileArtist:artist,fileTitle:title});
      if(isContainer(track)||track.alt){
        const ref=track.alt||track;
        r.linkKey='mellowLink:'+JSON.stringify([origin,origin==='auto'?autoRoot:manual?.name,ref.folder,ref.name,ref.size,ref.modified]);
        r.linkButton=button(action.parentElement,'关联工程',()=>chooseProject(r),'project-link');
      }
      connect(r);
      rows.push(r);row.inspect=()=>inspect(r,origin);observer.observe(row);
    }
    filter();
  }
  let previousOrigin;
  batch.onclick=()=>prepareSelected(true);
  importSelected.onclick=()=>prepareSelected(false);
  async function prepareSelected(makeVideo){
    if(importing||scanning||picking)return;
    if(sessionStorage.mellowCN==='yes'&&!confirm('本标签已开启自动翻译，批量导入外语歌词可能产生费用。继续吗？'))return;
    importing=true;list.inert=true;controls();syncSelection();
    const ids=new Set(),issues=[];
    try{
      const selected=rows.filter(r=>picked.has(r.track));
      for(const [i,r] of selected.entries()){
        status.textContent='准备工程 '+(i+1)+' / '+selected.length;
        if(r.project){ids.add(r.project.id);continue}
        try{
          const t=r.track;
          const files=await Promise.all([t.audio||t.handle,...(t.extras||[])].map(ref=>readFile(ref,source)));
          const result=await ingest(files,true,true,t.catalog?.songId);
          result.saved.forEach(p=>{ids.add(p.id);r.matches.add(p.id)});issues.push(...result.errors,...result.warnings);
        }catch(e){issues.push(r.title+' '+e.message)}
      }
      selection.clear();ids.forEach(id=>selection.add(id));$('search').value='';
      await refresh();
      status.textContent='已准备 '+ids.size+' 个工程。'+issues.join(' / ');
      if(ids.size&&!makeVideo){
        navigate('library');
        message('项目库已选中 '+ids.size+' 个工程。'+issues.join(' / '));
      }else if(ids.size){
        $('preset').value=dock().defaults().template;
        $('batch').click();
        if(issues.length)$('summary').textContent+=' '+issues.join(' / ');
      }
    }finally{importing=false;list.inert=false;controls();syncSelection()}
  };
  async function fetchAuto(){
    let response;
    try{
      response=await fetch('/api/music/scan',{method:'POST',
        headers:{'Content-Type':'application/json','X-Mellow-Music':'1'},body:'{}'});
    }catch{
      throw Error('无法连接本机音乐扫描服务，请通过 MELLOW.cmd 或 python launch.py 启动。');
    }
    if(!(response.headers.get('Content-Type')||'').includes('application/json')){
      if([403,404,405,501].includes(response.status))throw Error('当前服务器没有本地音乐扫描接口，请通过 MELLOW.cmd 或 python launch.py 启动。');
      throw Error('扫描服务返回了异常内容，请稍后重试。');
    }
    let data;
    try{data=await response.json()}catch{throw Error('扫描服务返回了异常内容，请稍后重试。')}
    if(!response.ok)throw Error(data.error||'扫描失败，请稍后重试。');
    return data;
  }
  async function fetchServerFile(ref){
    let response;
    try{
      response=await fetch('/api/music/file?id='+encodeURIComponent(ref.id),
        {headers:{'X-Mellow-Music':'1'}});
    }catch{
      throw Error('无法连接本机音乐扫描服务，请通过 MELLOW.cmd 或 python launch.py 启动。');
    }
    if(!response.ok){
      let detail='';
      try{detail=(await response.json()).error||''}catch{}
      throw Error(detail||'读取文件失败，请重新扫描后重试。');
    }
    const blob=await response.blob();
    return new File([blob],ref.name,{type:ref.mime||blob.type||'application/octet-stream'});
  }
  async function importTrack(track,origin){
    if(importing||scanning||picking)return;
    importing=true;list.inert=true;controls();
    try{
      let audio,extras;
      if(origin==='auto'){
        const files=await Promise.all([track.audio,...(track.extras||[])].map(fetchServerFile));
        [audio,...extras]=files;
      }else{
        audio=await track.handle.getFile();
        extras=(await Promise.all((track.extras||[]).map(handle=>handle.getFile().catch(()=>null)))).filter(Boolean);
      }
      await ingest([audio,...extras],false,true,track.catalog?.songId);
    }catch(error){
      status.textContent='导入失败：'+(error.message||'请重新扫描后重试。');
      message(status.textContent);
    }finally{
      importing=false;list.inert=false;controls();
    }
  }
  async function collectManual(dir){
    const audio=[],sidecars=new Map();
    async function visit(handle,folder,depth,rootCall=false){
      try{
        for await(const entry of handle.values()){
          if(entry.kind==='directory'){
            if(depth<MAX_DEPTH&&!skipFolder.test(entry.name)){
              await visit(entry,folder?folder+'/'+entry.name:entry.name,depth+1);
            }
            continue;
          }
          if(entry.kind!=='file'||entry.name.startsWith('.'))continue;
          const name=entry.name;
          if(audioFile.test(name)){
            const file=await entry.getFile().catch(()=>null);
            if(!file?.size)continue;
            audio.push({handle:entry,name,folder,size:file.size,modified:Number(file.lastModified)||0,
              hasLyrics:false,key:stemKey(name)});
          }else if(sidecarFile.test(name)){
            const key=folder+'\0'+stemKey(name);
            if(!sidecars.has(key))sidecars.set(key,[]);
            sidecars.get(key).push(entry);
          }
        }
      }catch(error){
        if(rootCall)throw error;
      }
    }
    await visit(dir,'',0,true);
    for(const track of audio){
      track.extras=sidecars.get(track.folder+'\0'+track.key)||[];
      track.hasLyrics=track.extras.some(handle=>/\.lrc$/i.test(handle.name));
    }
    audio.sort((a,b)=>b.modified-a.modified||a.name.localeCompare(b.name));
    const total=audio.length;
    return {tracks:audio.slice(0,MAX_TRACKS),total,truncated:total>MAX_TRACKS};
  }
  async function scanManual(requestPermission,fallback=false){
    if(!manual)return false;
    const dir=manual;
    status.textContent='正在读取手动目录…';
    let access='denied';
    try{access=await (requestPermission?dir.requestPermission({mode:'read'}):dir.queryPermission({mode:'read'}));}catch{}
    if(dir!==manual)return false;
    if(access!=='granted'){
      needsAccess=true;source='manual';clearTracks();
      status.textContent='手动目录暂不可访问。请点击「重新授权」，或点击「改用自动扫描」。';
      return false;
    }
    needsAccess=false;
    let result;
    try{result=await collectManual(dir)}
    catch{
      if(dir!==manual)return false;
      needsAccess=true;source='manual';clearTracks();
      status.textContent='无法读取手动目录，请点击「重新授权」或更换目录。';
      return false;
    }
    if(dir!==manual)return false;
    source='manual';
    if(!result.tracks.length){
      clearTracks();
      status.textContent=(fallback?'自动扫描没有可导入的歌曲，':'')+'手动目录里也没有找到歌曲。可以选择其他目录。';
      return false;
    }
    // Browser handles conceal absolute paths. Only reuse a unique scan match.
    if(result.tracks.some(isContainer)){
      try{
        const auto=await fetchAuto();
        const index=new Map();
        const key=t=>JSON.stringify([t.name,t.size,Math.floor(t.modified/1000)]);
        for(const t of auto.tracks){
          const k=key(t);
          index.set(k,index.has(k)?null:t.catalog);
        }
        for(const t of result.tracks)t.catalog=index.get(key(t))||{};
      }catch{/* Standalone folder preview still works without the local service. */}
    }
    renderTracks(result.tracks,'manual',result.total,result.truncated);
    status.textContent=(fallback?'自动扫描未找到歌曲，已改用手动目录。':'已读取手动目录。')+
      summary(result.tracks,result.total,result.truncated);
    return true;
  }
  async function scanAuto(allowFallback,requestPermission){
    status.textContent='正在自动扫描网易云音乐下载目录…';
    let data=null,error=null;
    try{data=await fetchAuto()}catch(caught){error=caught}
    const tracks=Array.isArray(data?.tracks)?data.tracks:[];
    autoRoot=typeof data?.root==='string'?data.root:'';
    if(tracks.length){
      needsAccess=false;source='auto';
      const total=Number.isFinite(data.total)?data.total:tracks.length;
      renderTracks(tracks,'auto',total,!!data.truncated);
      status.textContent='已自动扫描网易云音乐下载目录。'+summary(tracks,total,!!data.truncated);
      return true;
    }
    if(allowFallback&&manual){
      status.textContent='自动扫描没有可导入的歌曲，正在检查手动目录…';
      return scanManual(requestPermission,true);
    }
    needsAccess=false;
    clearTracks();
    if(error){
      source='none';autoRoot='';
      status.textContent='自动扫描失败：'+(error.message||'请稍后重试。')+' '+manualHint();
    }else if(!autoRoot){
      source='none';
      status.textContent='没有自动找到网易云音乐下载目录。'+manualHint();
    }else{
      source='auto';
      status.textContent='找到了 '+autoRoot+'，但没有可导入的歌曲。'+manualHint();
    }
    return false;
  }
  let manualReady;
  async function run(mode,requestPermission=false,allowFallback=false){
    if(scanning||importing||picking)return;
    await manualReady;
    if(scanning||importing||picking)return;
    scanning=true;controls();
    try{
      if(mode==='manual')await scanManual(requestPermission,false);
      else await scanAuto(allowFallback,requestPermission);
    }finally{
      scanning=false;controls();
    }
  }
  window.showLocalMusic=visible=>{
    if(panel.hidden!==visible)return;
    panel.hidden=!visible;
    if(visible)manualReady.then(()=>run(manual?'manual':'auto',false,true));
  };
  choose.onclick=async()=>{
    if(scanning||importing||picking||!canPick)return;
    picking=true;controls();
    try{
      let handle;
      try{
        handle=await window.showDirectoryPicker({id:'mellow-music',mode:'read',startIn:'music'});
      }catch(error){
        if(error.name!=='AbortError')message('无法选择文件夹，请检查浏览器权限。');
        return;
      }
      manual=handle;needsAccess=false;signature='';clearTracks();source='manual';controls();
      try{await remember(handle)}
      catch{message('文件夹已选择，但浏览器无法记住它，下次需要重新选择。')}
      picking=false;
      await run('manual',false,false);
    }finally{
      picking=false;controls();
    }
  };
  rescan.onclick=()=>{signature='';return run(source==='manual'?'manual':'auto',true,true)};
  forget.onclick=async()=>{
    if(scanning||importing||picking||!manual)return;
    picking=true;
    manual=null;needsAccess=false;source='none';clearTracks();controls();
    try{await remember(null)}catch{message('无法清除已记住的手动目录，请检查浏览器权限。')}
    picking=false;
    await run('auto',true,true);
  };
  setInterval(()=>{
    if(link.open||panel.hidden||document.hidden||scanning||importing||picking)return;
    if(source==='manual'&&needsAccess)return;
    run(source==='manual'?'manual':'auto',false,false);
  },15000);
  manualReady=remember().then(handle=>{manual=handle||null}).catch(()=>{}).finally(controls);
})();

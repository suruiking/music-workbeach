'use strict';
const $=id=>document.getElementById(id);
const {run,id,metadata,download,backup,unpack,templates,enqueue}=Library;
let projects=[],jobs=[],urls=[],visible=[],busy=false,stop=false,current,toast;
const selection=new Set();
function message(text){
  $('message').hidden=false;
  $('message').textContent=text;
  clearTimeout(toast);
  toast=setTimeout(()=>$('message').hidden=true,6000);
}
function fail(e){message(e.name==='QuotaExceededError'?'本机空间不足，请备份并清理旧工程或视频。':e.message||String(e))}
window.addEventListener('unhandledrejection',e=>fail(e.reason));
function node(tag,parent,text,cls){
  const el=document.createElement(tag);
  if(text!=null) el.textContent=text;
  if(cls) el.className=cls;
  parent.append(el);
  return el;
}
function button(parent,title,handler,cls){
  const b=node('button',parent,title,cls);
  b.onclick=handler;
  return b;
}
const host=window.parent;
const dock=()=>host.MellowDock;
function route(){
  const key=location.hash.slice(1);
  for(const [name,section] of Object.entries({music:'studio',library:'library',queue:'queue',settings:'preferences'})){
    $(section).hidden=name!==key;
  }
  window.showLocalMusic(key==='music');
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash===location.hash));
  if(key==='library'||key==='music')refresh();
  if(key==='queue')openQueue();
  $('default-mode').value=localStorage.mellowMode||'quick';
  $('default-ratio').value=localStorage.mellowRatio||'16:9';
  scrollTo(0,0);
}
function navigate(key){
  history.replaceState(null,'','#'+key);
  if(key!=='closed')host.history.replaceState(null,'','#'+key);
  stopAudio();route();
}
document.querySelectorAll('a[href^="#"]').forEach(a=>a.onclick=e=>{e.preventDefault();navigate(a.hash.slice(1))});
$('default-mode').onchange=e=>dock().mode(e.target.value);
$('default-ratio').onchange=e=>{
  localStorage.mellowRatio=e.target.value;
  dock().ratio(e.target.value);
};
$('close-panel').onclick=()=>dock().close();
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!document.querySelector('dialog[open]'))dock().close();
});
for(const [key,label] of Object.entries(templates))$('preset').add(new Option(label,key));
function openProject(p){
  if(busy)return message('正在编码，请等当前队列完成后再切换工程。');
  return dock().open(p.id);
}
async function refresh(){
  projects=await run('projects','getAll');
  showProjects();
  window.dispatchEvent(new Event('projects-updated'));
  const estimate=await navigator.storage?.estimate();
  if(estimate)$('storage').textContent='本机已用 '+(estimate.usage/1048576).toFixed(1)+' MB';
}
function checkSelection(){
  $('batch').disabled=!selection.size;
  $('selection').textContent=selection.size?'已选 '+selection.size+' 首':'';
  $('all').checked=!!visible.length&&visible.every(p=>selection.has(p.id));
}
let player;
function stopAudio(){
  if(!player)return;
  player.audio.pause();URL.revokeObjectURL(player.audio.src);
  player.button.textContent='试听';player=null;
}
function audition(p,button){
  const same=player?.button===button;
  stopAudio();
  if(same)return;
  const audio=new Audio(URL.createObjectURL(p.files.audio));
  player={audio,button};
  button.textContent='停止';
  audio.onended=stopAudio;
  audio.play().catch(()=>{if(player?.audio===audio){stopAudio();message('音频无法播放')}});
}
window.addEventListener('pagehide',stopAudio);
window.addEventListener('hashchange',stopAudio);
function showProjects(){
  stopAudio();
  urls.forEach(s=>URL.revokeObjectURL(s));urls=[];
  const list=$('projects');
  list.replaceChildren();
  const q=$('search').value.trim().toLowerCase();
  visible=projects.filter(p=>[p.name,p.settings.title,p.settings.artist,p.album].join(' ').toLowerCase().includes(q));
  visible.sort([(a,b)=>b.updated-a.updated,(a,b)=>a.name.localeCompare(b.name),(a,b)=>b.duration-a.duration][$('sort').selectedIndex]);
  if(!visible.length)node('div',list,q?'没有找到匹配的项目':'导入第一首歌，或打开示例体验剪辑。','empty');
  for(const p of visible){
    const row=node('div',list,null,'row');
    const check=node('input',row);
    check.type='checkbox';check.checked=selection.has(p.id);
    check.setAttribute('aria-label','选择 '+p.name);
    check.onchange=()=>{if(check.checked)selection.add(p.id);else selection.delete(p.id);checkSelection()};
    const img=node('img',row);
    img.alt='';
    if(p.files.cover){img.src=URL.createObjectURL(p.files.cover);urls.push(img.src)}
    else img.src=p.settings['classic-layout']?'media/projects/mellow-coast/cover.png':'media/cover.jpg';
    const info=node('div',row);
    node('strong',info,p.name);
    const s=p.settings;
    node('small',info,[s.artist||'未知歌手',p.album,p.duration?MellowRender.timeLabel(p.duration):'',templates[s.template],s['aspect-ratio'],p.lyrics.length?(p.lyrics.some(l=>l.translation)?'双语 ':'歌词 ')+p.lyrics.length+' 句':p.files.lrc?'已配歌词':'无歌词',p.files.cover?.name==='自动封面.jpg'?'自动封面':'',new Date(p.updated).toLocaleString()].filter(Boolean).join(' · '));
    button(row,'编辑',()=>openProject(p),'primary');
    if(p.files.audio)button(row,'试听',e=>audition(p,e.currentTarget));
    button(row,'重命名',async()=>{
      const name=prompt('工程名称',p.name)?.trim();
      if(name){await run('projects','put',{...p,name,updated:Date.now()});dock().rename(p.id,name);await refresh()}
    });
    button(row,'复制',async()=>{await run('projects','put',{...p,id:id(),name:p.name+' 副本',updated:Date.now()});await refresh()});
    button(row,'备份',()=>backup(p));
    button(row,'删除',async()=>{
      if(dock().current()===p.id)return message('请先新建或切换作品，再删除当前工程。');
      if(!confirm('删除工程「'+p.name+'」？本机原文件不受影响。'))return;
      await run('projects','delete',p.id);selection.delete(p.id);await refresh();
    });
  }
  checkSelection();
}
$('all').onchange=()=>{for(const p of visible)if($('all').checked)selection.add(p.id);else selection.delete(p.id);showProjects()};
$('search').oninput=$('sort').onchange=showProjects;
window.onpageshow=()=>{if(dock())route()};
const stem=f=>f.name.replace(/\.[^.]+$/,'').normalize('NFKC').toLowerCase().trim();
async function sameAudio(file,project){
  const old=project.files.audio;
  if(!old||file.name!==old.name||file.size!==old.size)return false;
  const chunk=1024*1024;
  for(let i=0;i<file.size;i+=chunk){
    const [a,b]=await Promise.all([old,file].map(f=>f.slice(i,i+chunk).arrayBuffer()));
    const bytes=new Uint8Array(b);
    if(!new Uint8Array(a).every((v,j)=>v===bytes[j]))return false;
  }
  return true;
}
async function ingest(files,batch=false,fromLocal=false,catalogId){
  const existing=(await run('projects','getAll')).sort((a,b)=>b.updated-a.updated);
  const tracks=files.filter(f=>/^audio\//.test(f.type)||/\.(mp3|wav|m4a|ogg|flac|opus|aac|ncm)$/i.test(f.name));
  const packs=files.filter(f=>/\.mellow$/i.test(f.name));
  const extras=files.filter(f=>!tracks.includes(f)&&!packs.includes(f));
  const match=(f,test)=>{
    const candidates=extras.filter(test);
    return candidates.find(x=>stem(x)===stem(f))||candidates.find(x=>stem(x).replace(/\s*\([^)]*双语[^)]*\)$/,'')===stem(f))||
      (tracks.length===1&&candidates.length===1?candidates[0]:undefined);
  };
  const saved=[],errors=[],warnings=[];
  const {rows}=await SmartLyrics.local();
  for(const file of [...tracks,...packs]){
    try{
      message((/\.ncm$/i.test(file.name)?'正在解密 ':'正在读取 ')+file.name);
      let p;
      if(packs.includes(file))p=await unpack(file);
      else{
        if(!extras.length||batch||fromLocal){
          let duplicate;
          for(const p of existing)if(await sameAudio(file,p)){duplicate=p;break}
          if(duplicate){saved.push(duplicate);continue}
        }
        const unlocked=/\.ncm$/i.test(file.name)?await Library.ncm(file):null;
        const audio=unlocked?.file||file;
        const tags=await metadata(audio);
        const title=unlocked?.title||tags.title;
        const artist=unlocked?.artist||tags.artist;
        const album=unlocked?.album||tags.album;
        const duration=tags.duration||unlocked?.duration||0;
        const files={audio,cover:match(file,x=>x.type.startsWith('image/'))||unlocked?.cover||tags.cover||await Library.sleeve(title,artist),lrc:match(file,x=>/\.lrc$/i.test(x.name))};
        p={id:id(),name:title,album,duration,settings:{artist,title,'classic-layout':'clean',...dock().defaults()},files,lyrics:[],updated:Date.now(),time:0};
        p.songId=SmartLyrics.savedId(audio)||SmartLyrics.validId(catalogId)||tags.songId||SmartLyrics.detectId(file.name);
        if(p.songId&&SmartLyrics.autoId())message('正在匹配网易云歌词 · '+title);
        try{await SmartLyrics.prepare(p,rows)}
        catch{warnings.push(title+' 歌词未能匹配')}
        const missing=SmartLyrics.missing(p.lyrics);
        if(!p.songId&&missing.length&&sessionStorage.mellowCN==='yes'&&SmartLyrics.language(p.lyrics)!=='中文'){
          try{
            message('正在翻译 '+title);
            const values=await SmartLyrics.translate(missing.map(l=>l.original));
            missing.forEach((line,i)=>line.translation=values[i]);
          }catch(e){warnings.push(title+' '+e.message)}
        }
      }
      await run('projects','put',p);
      saved.push(p);existing.unshift(p);
    }catch(e){errors.push(file.name+' '+e.message)}
  }
  await Library.waitForBackup();
  if(batch)return {saved,errors,warnings};
  if(saved.length===1&&!errors.length&&!warnings.length&&!busy)return openProject(saved[0]);
  selection.clear();saved.forEach(p=>selection.add(p.id));
  $('search').value='';
  await refresh();
  navigate('library');
  message([...errors,...warnings].join(' / ')||(saved.length?'已导入 '+saved.length+' 首，可直接批量成片。':'请一起选择音频和素材，或导入 .mellow 工程。'));
}
$('add').onclick=$('more').onclick=()=>$('files').click();
$('files').onchange=e=>{ingest([...e.target.files]);e.target.value=''};
window.ondragover=e=>{e.preventDefault();document.body.classList.add('drag')};
window.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('drag')};
window.ondrop=e=>{e.preventDefault();document.body.classList.remove('drag');ingest([...e.dataTransfer.files])};
for(const r of ['16:9','9:16','4:3','3:4']){
  const label=node('label',$('ratios'));
  const c=node('input',label);c.type='checkbox';c.value=r;c.checked=r==='16:9';label.append(r);
}
$('batch').onclick=()=>{
  const preset=$('preset'),value=preset.value;
  preset.querySelectorAll('[value^="custom/"]').forEach(o=>o.remove());
  for(const s of Library.styles())preset.add(new Option('我的 · '+s.name,'custom/'+s.id));
  preset.value=value;
  $('run-now').checked=false;
  $('summary').textContent='已选 '+selection.size+' 个项目，每种画幅生成一条 MP4。';
  $('setup').showModal();
};
$('cancel').onclick=()=>$('setup').close();
$('submit').onclick=async()=>{
  const ratios=[...$('ratios').querySelectorAll(':checked')].map(c=>c.value);
  if(!ratios.length){$('summary').textContent='至少选择一种画幅';return}
  $('submit').disabled=true;
  try{
    for(const p of projects)if(selection.has(p.id))await enqueue(p,ratios,$('fps').value,$('preset').value,$('autoLength').value,$('batch-look').value);
    queueChanged();
    navigate('queue');
    if($('run-now').checked&&!busy)startQueue();
  }finally{$('submit').disabled=false;$('setup').close();await refreshJobs()}
};
const updates=window.BroadcastChannel?new BroadcastChannel('mellow-queue'):null;
const queueChanged=()=>updates?.postMessage('changed');
if(updates)updates.onmessage=()=>refreshJobs();
let opening,refreshId=0;
async function recoverJobs(){
  let changed=false;
  for(const j of await run('jobs','getAll')){
    if(['已完成','编码中'].includes(j.status)||(j.status==='等待中'&&!j.revision)){
      if(await Library.changeJob(j.id,'recover',{revision:j.revision||0}))changed=true;
    }
  }
  if(changed)queueChanged();
}
async function openQueue(){
  if(!busy && navigator.locks){
    opening??=navigator.locks.request('mellow-render',{ifAvailable:true},lock=>lock&&recoverJobs())
      .finally(()=>{opening=null});
    await opening;
  }
  await refreshJobs();
}
window.addEventListener('focus',()=>{if(!$('queue').hidden)openQueue()});
async function updateJob(j,action,data){
  const result=await Library.changeJob(j.id,action,{revision:j.revision||0,...data});
  if(result)queueChanged();
  await refreshJobs();
  return result;
}
async function downloadJob(j){
  const blob=(await run('outputs','get',j.id))?.blob;
  if(blob?.size&&(!j.size||blob.size===j.size))return download(blob,j.name);
  await updateJob(j,'recover');
  message('成片缓存缺失或不完整，请重试此任务。');
}
async function refreshJobs(){
  const n=++refreshId;
  const rows=await run('jobs','getAll');
  if(n!==refreshId)return;
  jobs=rows.sort((a,b)=>a.created-b.created);
  if(current&&!current.cancel&&!jobs.some(j=>j.id===current.id&&j.revision===current.revision&&j.status==='编码中')){
    current.cancel=true;
    $('engine').contentWindow?.MellowEngine?.cancel();
  }
  const list=$('jobs');list.replaceChildren();
  $('count').textContent=jobs.length||'';
  if(!jobs.length)node('div',list,'从音乐项目库选择歌曲，点击「批量成片」加入队列。','empty');
  for(const j of jobs){
    const row=node('div',list,null,'row');
    const info=node('div',row);
    node('strong',info,j.name);
    const status=j.status==='编码中'&&j.id===current?.id?current.progress||'正在编码…':j.status;
    node('small',info,status+(j.size?' · '+(j.size/1048576).toFixed(1)+' MB':'')+(j.error?' · '+j.error:'')).id='job-'+j.id;
    if(j.status==='已完成')button(row,'下载 MP4',()=>downloadJob(j),'primary');
    else if(['等待中','编码中'].includes(j.status))button(row,'取消',()=>updateJob(j,'cancel'));
    else button(row,'重试',async()=>{
      if(await updateJob(j,'retry')&&!busy)await startQueue();
    });
    if(j.status!=='编码中'&&!(busy&&j.status==='等待中'))button(row,'移除',async()=>{
      if(j.status==='已完成'&&!confirm('同时移除本机缓存的成片？'))return;
      await updateJob(j,'remove');
    });
  }
  $('run').disabled=busy||!jobs.some(j=>j.status==='等待中');
  $('pause').disabled=!busy;
}
async function startQueue(){
  if(busy)return;
  if(!navigator.locks)throw Error('请在本机或 HTTPS 环境打开工作台。');
  await opening;
  await navigator.locks.request('mellow-render',{ifAvailable:true},async lock=>{
    if(!lock)return message('其他页面正在编码，请稍后重试。');
    busy=true;stop=false;
    const frame=$('engine');
    try{
      await recoverJobs();
      await refreshJobs();
      if(!jobs.some(j=>j.status==='等待中'))return;
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('编码器加载超时，请刷新后重试')),20000);
        frame.onload=()=>{clearTimeout(timeout);resolve()};
        frame.src='one/?engine=1';
      });
      if(!frame.contentWindow.MellowEngine)throw Error('编码器未加载，请刷新后重试。');
      while(!stop){
        const next=(await run('jobs','getAll')).sort((a,b)=>a.created-b.created).find(j=>j.status==='等待中');
        if(!next)break;
        const j=await Library.changeJob(next.id,'claim',{revision:next.revision||0});
        if(!j)continue;
        current={id:j.id,revision:j.revision,cancel:false};
        queueChanged();
        await refreshJobs();
        const attempt=current;
        try{
          if(attempt.cancel)continue;
          const blob=await frame.contentWindow.MellowEngine.render(j.project,text=>{
            if(current!==attempt||attempt.cancel)return;
            attempt.progress=text;
            const label=$('job-'+j.id);if(label)label.textContent=text;
          },()=>attempt.cancel);
          if(!attempt.cancel)await Library.changeJob(j.id,'complete',{revision:j.revision,blob});
        }catch(e){
          const error=e?.name==='QuotaExceededError'?'本机空间不足，请清理后重试':e?.message;
          await Library.changeJob(j.id,'fail',{revision:j.revision,error});
        }finally{
          current=null;
          queueChanged();
          await refreshJobs();
        }
      }
    }finally{current=null;busy=false;frame.onload=null;frame.src='about:blank';await refreshJobs()}
  });
}
$('run').onclick=startQueue;
$('pause').onclick=()=>{stop=true;message('当前任务完成后暂停')};
window.onbeforeunload=e=>{if(busy){e.preventDefault();e.returnValue=''}};

window.MellowPanels={navigate,ingest:files=>ingest(structuredClone(files)),hide(){navigate('closed')},busy:()=>busy};

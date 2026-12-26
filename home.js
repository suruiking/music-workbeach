'use strict';
const $=id=>document.getElementById(id);
const {run,id,metadata,download,backup,unpack,templates,enqueue}=Library;
let chosen=localStorage.mellowTemplate||'classic', projects=[],jobs=[],urls=[],visible=[],busy=false,stop=false,current,toast;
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
function route(){
  const page=['#queue','#library'].includes(location.hash)?location.hash:'#studio';
  $('queue').hidden=page!=='#queue';
  $('studio').hidden=page!=='#studio';
  $('library').hidden=page==='#queue';
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash===page));
  scrollTo(0,0);
}
window.onhashchange=route;
route();
async function previews(){
  const cover=new Image();
  cover.src='media/cover.jpg';
  await cover.decode();
  for(const [key,label] of Object.entries(templates)){
    $('preset').add(new Option(label,key));
    const b=button($('strip'),'',()=>select(key));
    b.dataset.key=key;
    const canvas=node('canvas',b);
    canvas.width=640;canvas.height=360;
    node('span',b,label);
    let handle;
    function draw(t){
      const time=12+t/1000;
      MellowRender.drawFrame(canvas.getContext('2d'),{cover,template:key,title:'夏の余韻',subtitle:'Summer Echo',artist:'NEON RADIO',series:'日推歌单',credits:'',blur:32,dark:45,
        backgroundMode:'auto',vinylStyle:'plain',showWave:true,showProgress:true,showTranslation:true,
        previous:'波の向こうに夢が光る',current:'風がそっと名前を呼ぶ',translation:'海风轻轻唤着名字',next:'この夏を忘れないで',highlight:(.35+t/4000)%1},
        time%32,32,Array.from({length:146},(_,i)=>.05+.55*Math.pow(Math.cos(i*.08-time),8)*Math.abs(Math.sin(i*9+time))));
    }
    draw(0);
    b.onmouseenter=()=>{
      if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      const start=performance.now();
      function tick(t){draw(t-start);handle=requestAnimationFrame(tick)}
      handle=requestAnimationFrame(tick);
    };
    b.onmouseleave=()=>{cancelAnimationFrame(handle);draw(0)};
  }
  select(chosen);
}
function select(key){
  localStorage.mellowTemplate=chosen=key;
  $('demo').href='one/?template='+key;
  for(const b of $('strip').children)b.setAttribute('aria-pressed',String(key===b.dataset.key));
}
previews();
function openProject(p){location.href='one/?id='+encodeURIComponent(p.id)}
async function refresh(){
  projects=await run('projects','getAll');
  showProjects();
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
    else img.src='media/cover.jpg';
    const info=node('div',row);
    node('strong',info,p.name);
    const s=p.settings;
    node('small',info,[s.artist||'未知歌手',p.album,p.duration?MellowRender.timeLabel(p.duration):'',templates[s.template],s['aspect-ratio'],p.lyrics.length?(p.lyrics.some(l=>l.translation)?'双语 ':'歌词 ')+p.lyrics.length+' 句':p.files.lrc?'已配歌词':'无歌词',p.files.cover?.name==='自动封面.jpg'?'自动封面':'',new Date(p.updated).toLocaleString()].filter(Boolean).join(' · '));
    button(row,'编辑',()=>openProject(p),'primary');
    if(p.files.audio)button(row,'试听',e=>audition(p,e.currentTarget));
    button(row,'重命名',async()=>{
      const name=prompt('工程名称',p.name)?.trim();
      if(name){await run('projects','put',{...p,name,updated:Date.now()});await refresh()}
    });
    button(row,'复制',async()=>{await run('projects','put',{...p,id:id(),name:p.name+' 副本',updated:Date.now()});await refresh()});
    button(row,'备份',()=>backup(p));
    button(row,'删除',async()=>{
      if(!confirm('删除工程「'+p.name+'」？本机原文件不受影响。'))return;
      await run('projects','delete',p.id);selection.delete(p.id);await refresh();
    });
  }
  checkSelection();
}
$('all').onchange=()=>{for(const p of visible)if($('all').checked)selection.add(p.id);else selection.delete(p.id);showProjects()};
$('search').oninput=$('sort').onchange=showProjects;
window.onpageshow=()=>{refresh();refreshJobs()};
const stem=f=>f.name.replace(/\.[^.]+$/,'').normalize('NFKC').toLowerCase().trim();
async function ingest(files){
  const tracks=files.filter(f=>/^audio\//.test(f.type)||/\.(mp3|wav|m4a|ogg|flac|opus|aac)$/i.test(f.name));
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
      message('正在读取 '+file.name);
      let p;
      if(packs.includes(file))p=await unpack(file);
      else{
        const {artist,title,album,cover,duration}=await metadata(file);
        const files={audio:file,cover:match(file,x=>x.type.startsWith('image/'))||cover||await Library.sleeve(title,artist),lrc:match(file,x=>/\.lrc$/i.test(x.name))};
        p={id:id(),name:title,album,duration,settings:{artist,title,template:chosen,'aspect-ratio':'16:9'},files,lyrics:[],updated:Date.now(),time:0};
        try{await SmartLyrics.prepare(p,rows)}
        catch{warnings.push(title+' 歌词未能匹配')}
        const missing=SmartLyrics.missing(p.lyrics);
        if(missing.length&&sessionStorage.mellowCN==='yes'&&SmartLyrics.language(p.lyrics)!=='中文'){
          try{
            message('正在翻译 '+title);
            const values=await SmartLyrics.translate(missing.map(l=>l.original));
            missing.forEach((line,i)=>line.translation=values[i]);
          }catch(e){warnings.push(title+' '+e.message)}
        }
      }
      await run('projects','put',p);
      saved.push(p);
    }catch(e){errors.push(file.name+' '+e.message)}
  }
  if(saved.length===1&&!errors.length&&!warnings.length&&!busy)return openProject(saved[0]);
  selection.clear();saved.forEach(p=>selection.add(p.id));
  $('search').value='';
  await refresh();
  location.hash='library';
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
  $('summary').textContent='已选 '+selection.size+' 个项目，每种画幅生成一条 MP4。';
  $('setup').showModal();
};
$('cancel').onclick=()=>$('setup').close();
$('submit').onclick=async()=>{
  const ratios=[...$('ratios').querySelectorAll(':checked')].map(c=>c.value);
  if(!ratios.length){$('summary').textContent='至少选择一种画幅';return}
  $('submit').disabled=true;
  try{
    for(const p of projects)if(selection.has(p.id))await enqueue(p,ratios,$('fps').value,$('preset').value,$('autoLength').value);
    location.hash='queue';
  }finally{$('submit').disabled=false;$('setup').close();await refreshJobs()}
};
async function refreshJobs(){
  jobs=(await run('jobs','getAll')).sort((a,b)=>a.created-b.created);
  const list=$('jobs');list.replaceChildren();
  $('count').textContent=jobs.length||'';
  if(!jobs.length)node('div',list,'从音乐项目库选择歌曲，点击「批量成片」加入队列。','empty');
  for(const j of jobs){
    const row=node('div',list,null,'row');
    const info=node('div',row);
    node('strong',info,j.name);
    node('small',info,j.id===current?.id?'正在编码…':j.status+(j.error?' · '+j.error:'')).id='job-'+j.id;
    if(j.status==='已完成')button(row,'下载 MP4',async()=>download((await run('outputs','get',j.id)).blob,j.name),'primary');
    else if(j.id===current?.id||j.status==='等待中')button(row,'取消',async()=>{
      if(j.id===current?.id){current.cancel=true;$('engine').contentWindow?.MellowEngine?.cancel()}
      else{j.status='已取消';await run('jobs','put',j);await refreshJobs()}
    });
    else button(row,'重试',async()=>{j.status='等待中';j.error='';await run('jobs','put',j);await refreshJobs();if(!busy)startQueue()});
    if(j.id!==current?.id&&!(busy&&j.status==='等待中'))button(row,'移除',async()=>{
      if(j.status==='已完成'&&!confirm('同时移除本机缓存的成片？'))return;
      await run('jobs','delete',j.id);await run('outputs','delete',j.id);await refreshJobs();
    });
  }
  $('run').disabled=busy||!jobs.some(j=>j.status==='等待中');
  $('pause').disabled=!busy;
}
async function startQueue(){
  if(busy)return;
  if(!navigator.locks)throw Error('请在本机或 HTTPS 环境打开工作台。');
  await navigator.locks.request('mellow-render',{ifAvailable:true},async lock=>{
    if(!lock)return message('其他页面正在编码，请稍后重试。');
    busy=true;stop=false;
    const frame=$('engine');
    try{
      await refreshJobs();
      await new Promise(resolve=>{frame.onload=resolve;frame.src='one/?engine=1'});
      while(!stop){
        const j=(await run('jobs','getAll')).sort((a,b)=>a.created-b.created).find(j=>j.status==='等待中');
        if(!j)break;
        current={id:j.id,cancel:false};
        await refreshJobs();
        try{
          const blob=await frame.contentWindow.MellowEngine.render(j.project,text=>{
            const label=$('job-'+j.id);if(label)label.textContent=text;
          },()=>current.cancel);
          if(current.cancel||!blob)throw Error('编码已停止');
          await run('outputs','put',{id:j.id,blob});
          j.status='已完成';
        }catch(e){j.status=current.cancel?'已取消':'失败';j.error=current.cancel?'':e.message}
        await run('jobs','put',j);
        current=null;await refreshJobs();
      }
    }finally{current=null;busy=false;frame.src='about:blank';await refreshJobs()}
  });
}
$('run').onclick=startQueue;
$('pause').onclick=()=>{stop=true;message('当前任务完成后暂停')};
window.onbeforeunload=e=>{if(busy){e.preventDefault();e.returnValue=''}};

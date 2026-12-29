(() => {
  const db = new Promise((resolve,reject)=>{
    const req=indexedDB.open('mellow-studio',1);
    req.onupgradeneeded=()=>['projects','jobs','outputs'].forEach(name=>req.result.createObjectStore(name,{keyPath:'id'}));
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  async function run(store,action,...args){
    const conn=await db;
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction(store,action.startsWith('get')?'readonly':'readwrite');
      const req=tx.objectStore(store)[action](...args);
      tx.oncomplete=()=>{
        resolve(req.result);
        if(store==='projects' && action==='put' && enabled()) schedule(args[0]);
      };
      tx.onabort=()=>reject(tx.error);
    });
  }
  const id=()=>crypto.randomUUID();
  const templates={classic:'经典封面',vinyl:'黑胶唱片',poster:'电影海报',loop:'动态壁纸'};
  function download(blob,name){
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download=name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_');
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  }
  // A deterministic fallback sleeve for tracks without embedded art.
  async function sleeve(title,artist){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1080;
    const ctx=canvas.getContext('2d');
    let seed=7;
    for(const c of title+artist)seed=(Math.imul(seed,31)+c.codePointAt(0))>>>0;
    const hue=seed%360;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const sky=ctx.createLinearGradient(0,0,230,960);
    sky.addColorStop(0,'hsl('+hue+' 52% 24%)');
    sky.addColorStop(.58,'hsl('+(hue+57)+' 79% 78%)');
    sky.addColorStop(1,'#ffeabb');
    ctx.fillStyle=sky;ctx.fillRect(0,0,1080,1080);
    ctx.fillStyle='#fff9';
    for(let i=0;i<200;i++)ctx.fillRect(random()*1080,random()*620,2,2);
    const x=290+random()*500,y=400+random()*160;
    ctx.fillStyle='#fff4d6';ctx.shadowColor='#fff9db';ctx.shadowBlur=60;
    ctx.beginPath();ctx.arc(x,y,136,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
    for(let i=0;i<8;i++){
      const phase=random()*6;
      ctx.fillStyle='hsl('+(hue+45-4*i)+' 38% '+(60-i*6)+'%)';
      ctx.beginPath();ctx.moveTo(0,1080);
      for(let j=0;j<=1080;j+=3)ctx.lineTo(j,640+i*53+55*Math.sin(phase+j/180)+27*Math.cos(j/94+phase)+random()*5);
      ctx.lineTo(1080,1080);ctx.fill();
    }
    ctx.fillStyle='#fff';ctx.font='bold 64px "Microsoft YaHei",sans-serif';
    ctx.fillText(title,64,121,950);ctx.font='32px Arial,sans-serif';ctx.fillText(artist,68,186,940);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.93));
    return new File([blob],'自动封面.jpg',{type:blob.type});
  }
  async function metadata(file){
    const {Input,BlobSource,ALL_FORMATS}=Mediabunny;
    const input=new Input({source:new BlobSource(file),formats:ALL_FORMATS});
    try{
      const tags=await input.getMetadataTags().catch(()=>({}));
      const pic=tags.images?.find(x=>x.kind==='coverFront')||tags.images?.[0];
      const parts=file.name.replace(/\.[^.]+$/,'').split(' - ');
      const artist=parts.length>1?parts.shift():'';
      const songId=window.SmartLyrics?.detectId(file.name,tags.comment,tags.description,tags.url,tags.source,
        ...Object.entries(tags.raw||{}).filter(([,v])=>typeof v==='string').map(([k,v])=>k+':'+v));
      return {songId,title:tags.title||parts.join(' - '),artist:tags.artist||artist,album:tags.album||'',
        cover:pic && new File([pic.data],'内嵌封面',{type:pic.mimeType}),
        duration:await input.computeDuration().catch(()=>0)};
    }finally{input.dispose()}
  }
  // Length-prefixed manifest followed by raw files, avoiding base64 expansion.
  function pack(p){
    const entries=Object.entries(p.files).filter(([,file])=>file);
    const files=entries.map(([key,{name,type,size}])=>({key,name,type,size}));
    const json=new TextEncoder().encode(JSON.stringify({...p,files,format:'Mellow/1'}));
    const header=new DataView(new ArrayBuffer(4));
    header.setUint32(0,json.length);
    return new Blob([header,json,...entries.map(([,file])=>file)],{type:'application/octet-stream'});
  }
  function backup(p){
    download(pack(p),p.name+'.mellow');
  }

  const localStudio=location.origin==='http://127.0.0.1:'+location.port;
  const enabled=()=>localStudio && localStorage.mellowBackup!=='off';
  const stamp=p=>'mellowBackupVersion:'+p.id;
  const toggle=document.getElementById('agent-backup');
  const retry=document.getElementById('agent-retry');
  const status=document.getElementById('agent-state');
  const pending=new Map();
  let syncing=null;
  function report(message){
    localStorage.mellowBackupStatus=message;
    if(status) status.textContent=message;
  }
  function schedule(project){
    pending.set(project.id,project);
    if(!syncing) syncing=Promise.resolve().then(flush);
    return syncing;
  }
  async function flush(){
    let failed=0,reason='';
    try{
      while(pending.size && enabled()){
        const [key,p]=pending.entries().next().value;
        pending.delete(key);
        report('正在备份 · '+p.name);
        try{
          const body=pack(p);
          if(body.size>512*1024*1024) throw Error('工程超过 512 MB');
          const res=await fetch('/api/agent/backup',{method:'POST',headers:{'X-Mellow-Backup':'1'},body});
          if(!res.ok) throw Error((await res.json().catch(()=>null))?.error||'请重启本地工作台服务');
          localStorage.setItem(stamp(p),String(p.updated));
        }catch(e){failed++;reason=p.name+' · '+e.message}
      }
      if(enabled()) report(failed?failed+' 个备份失败 · '+reason:'最近备份完成 · '+new Date().toLocaleTimeString());
    }finally{syncing=null;pending.clear()}
  }
  async function syncLibrary(force=false){
    try{
      const keys=await run('projects','getAllKeys');
      if(!keys.length && force) report('暂无工程，新保存时自动备份');
      for(const key of keys){
        if(!enabled()) break;
        const p=await run('projects','get',key);
        if(enabled() && p?.files?.audio && (force || localStorage.getItem(stamp(p))!==String(p.updated)))
          await schedule(p);
      }
    }catch{report('读取项目库失败，请重试')}
  }
  if(window===window.top && enabled()) void syncLibrary();
  if(toggle){
    toggle.disabled=!localStudio;
    const refresh=()=>{
      toggle.checked=enabled();
      retry.hidden=!toggle.checked;
      status.textContent=toggle.checked?localStorage.mellowBackupStatus||'':'';
    };
    addEventListener('storage',refresh);
    refresh();
    retry.onclick=()=>syncLibrary(true);
    toggle.onchange=()=>{
      localStorage.mellowBackup=toggle.checked?'on':'off';
      refresh();
      if(toggle.checked) retry.click();
    };
  }
  async function unpack(blob){
    const size=new DataView(await blob.slice(0,4).arrayBuffer()).getUint32(0);
    if(size>16000000) throw Error('工程清单过大');
    let offset=4+size;
    const p=JSON.parse(await blob.slice(4,offset).text());
    if(p.format!=='Mellow/1'||!Array.isArray(p.files)||!p.settings||!Object.hasOwn(templates,p.settings.template)
       || !Array.isArray(p.lyrics)||p.lyrics.some(l=>typeof l.original!=='string'||!Number.isFinite(l.time)||l.cues&&!Array.isArray(l.cues))) throw Error('工程格式错误');
    const files={};
    for(const {key,name,type,size} of p.files){
      if((!['audio','cover','poster','loop','background','lrc'].includes(key)&&!/^slide([0-9]|1[0-9])$/.test(key))||!Number.isSafeInteger(size)||size<0) throw Error('素材无效');
      files[key]=new File([blob.slice(offset,offset+size)],name,{type});
      offset+=size;
    }
    if(offset!==blob.size) throw Error('工程文件不完整');
    return {...p,files,id:id(),updated:Date.now()};
  }
  function styles(){
    try{
      const items=JSON.parse(localStorage.mellowStyles||'[]');
      return items.filter(item=>item?.settings&&Object.hasOwn(templates,item.settings.template));
    }catch{return []}
  }
  async function enqueue(p,ratios,fps,template,autoLength,look){
    const batch=id();
    for(const ratio of ratios){
      const settings={...p.settings,'aspect-ratio':ratio,'export-fps':String(fps)};
      if(template?.startsWith('custom/')){
        const style=styles().find(s=>s.id===template.slice(7));
        if(!style)throw Error('个人模板已被删除，请重新选择。');
        Object.assign(settings,style.settings,{'aspect-ratio':ratio});
      }else if(template) settings.template=template;
      if(look)Object.assign(settings,MellowFX.lookSettings(look));
      const key=id();
      await run('jobs','put',{id:key,batch,created:Date.now(),status:'等待中',project:{...p,settings,autoLength},
        name:[p.name,templates[settings.template],ratio.replace(':','x'),fps+'fps',key.slice(0,8)].join('_')+'.mp4'});
    }
  }
  window.Library={styles,run,id,templates,metadata,sleeve,backup,unpack,download,enqueue,
    waitForBackup:()=>syncing};
})();

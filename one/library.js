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
  // The job and its cached video change in a single transaction, even across tabs.
  async function changeJob(key, action, {revision, blob, error}={}){
    const conn=await db;
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction(['jobs','outputs'],'readwrite');
      const jobs=tx.objectStore('jobs'), outputs=tx.objectStore('outputs');
      let result=null, failure;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(failure||tx.error||Error('无法保存队列变更，请检查本机空间'));
      const request=jobs.get(key);
      request.onsuccess=()=>{
        const job=request.result;
        if(!job || (revision!=null && revision!==(job.revision||0)))return;
        const save=(status,reason='',size=0)=>{
          job.revision=(job.revision||0)+1;
          Object.assign(job,{status,error:reason,size});
          jobs.put(job);
          result=job;
        };
        switch(action){
          case 'claim':
            if(job.status==='等待中')save('编码中');
            break;
          case 'complete':
            if(revision==null || job.status!=='编码中')break;
            if(!blob?.size){failure=Error('未生成有效视频，请重试');tx.abort();break}
            outputs.put({id:key,blob});
            save('已完成','',blob.size);
            break;
          case 'fail':
            if(revision!=null && job.status==='编码中')save('失败',error||'编码未完成');
            break;
          case 'cancel':
            if(['等待中','编码中'].includes(job.status))save('已取消');
            break;
          case 'retry':
            if(['已取消','已中断','失败'].includes(job.status))save('等待中');
            break;
          case 'remove':
            if(job.status==='编码中')break;
            jobs.delete(key);
            outputs.delete(key);
            result=job;
            break;
          case 'recover': {
            // Only the holder of mellow-render may recover an in-progress job.
            if(!['等待中','编码中','已完成'].includes(job.status))break;
            if(job.status==='等待中'&&job.revision)break;
            const cached=outputs.get(key);
            cached.onsuccess=()=>{
              const size=cached.result?.blob?.size;
              if(size && job.status!=='编码中' && (!job.size||job.size===size)){
                if(job.status!=='已完成'||job.size!==size)save('已完成','',size);
              }else if(job.status!=='等待中'){
                save('已中断',job.status==='已完成'?'成片缓存缺失或不完整，请重试':'上次编码未完成，请重试');
              }
            };
            break;
          }
          default: failure=Error('无法识别的队列操作');tx.abort();
        }
      };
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
  // Ask the local MELLOW server to unwrap .ncm files. The NCM never leaves
  // this computer; the response carries metadata, audio and cover in one frame.
  async function ncm(file){
    if(file.size>536870912) throw Error('NCM 文件超过 512 MB 上限。');
    const mimes={mp3:'audio/mpeg',flac:'audio/flac',m4a:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg',wav:'audio/wav'};
    let response;
    try{
      response=await fetch('/api/ncmdump',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Mellow-Ncm':'1'},body:file});
    }catch{
      throw Error('无法连接本机 NCM 解密服务，请通过 MELLOW.cmd 或 python launch.py 启动。');
    }
    if(!response.ok){
      let detail='';
      try{detail=(await response.json()).error||''}catch{}
      if(!detail&&[404,405,501].includes(response.status))detail='当前服务器没有 NCM 解密接口，请通过 python launch.py 启动 MELLOW。';
      throw Error(detail||'NCM 解密失败（HTTP '+response.status+'）。');
    }
    let blob;
    try{blob=await response.blob()}catch{throw Error('NCM 解密结果传输中断，请重试。')}
    let headerSize,info;
    try{
      if(blob.size<4)throw Error();
      headerSize=new DataView(await blob.slice(0,4).arrayBuffer()).getUint32(0);
      if(!headerSize||headerSize>1000000||4+headerSize>blob.size)throw Error();
      info=JSON.parse(await blob.slice(4,4+headerSize).text());
    }catch{throw Error('NCM 解密响应格式异常，请更新 MELLOW 后重试。')}
    const format=String(info.format||'').toLowerCase();
    const mime=mimes[format];
    const start=4+headerSize,audioSize=info.audioSize,coverSize=info.coverSize;
    if(!mime||!Number.isInteger(audioSize)||!Number.isInteger(coverSize)||
       audioSize<1||coverSize<0||start+audioSize+coverSize!==blob.size){
      throw Error('NCM 解密响应格式异常或音频格式不受支持。');
    }
    const base=file.name.replace(/\.ncm$/i,'')||'NCM 音频';
    const audio=new File([blob.slice(start,start+audioSize)],base+'.'+format,{type:mime});
    const cover=coverSize&&info.cover
      ?new File([blob.slice(start+audioSize)],base+' 封面.'+({ 'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/bmp':'bmp','image/webp':'webp' }[info.cover]||'img'),{type:info.cover})
      :null;
    const text=value=>typeof value==='string'?value:'';
    return {file:audio,cover,title:text(info.title),artist:text(info.artist),album:text(info.album),
      duration:Number.isFinite(info.duration)?info.duration:0,format};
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
  window.Library={styles,run,changeJob,id,templates,metadata,ncm,sleeve,backup,unpack,download,enqueue,
    waitForBackup:()=>syncing};
})();

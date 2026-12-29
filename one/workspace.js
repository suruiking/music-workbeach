'use strict';
window.mountWorkspace=({state,params,exportProject,safeTime,seek,tools,refresh})=>{
  const $=id=>document.getElementById(id);
  const icons={
    plus:'M12 4v16 M4 12h16',
    queue:'M3 5h18 M3 12h9 M3 19h9 M16 10l6 5-6 5z',
    settings:'M3 6h4 M11 6h10 M3 18h10 M17 18h4 M9 4a2 2 0 1 0 .01 0 M15 16a2 2 0 1 0 .01 0 M3 12h18',
    files:'M3 5h18v15H3z M3 17l6-6 4 4 3-3 5 5 M15 8h.5',
    templates:'M3 3h18v18H3z M3 11h18 M11 11v10',
    lyrics:'M6 2h8l5 5v15H6z M14 2v6h5 M9 12h7 M9 16h5',
    background:'M3 4h18v16H3z M3 17l5-6 3 3 4-5 6 8 M7 8h.3',
    audio:'M9 17V5l12-3v12 M9 17a3 3 0 1 1-3-3h3 M21 14a3 3 0 1 1-3-3h3',
    effects:'M11 3Q10 12 2 13Q10 14 11 22Q12 14 20 13Q12 12 11 3Z M19 2v6 M16 5h6',
    credit:'M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0C19 11 15 7 12 2z',
    undo:'M8 5l-5 5 5 5 M3 10h12a5 5 0 0 1 0 10h-4',
    redo:'M16 5l5 5-5 5 M21 10H9a5 5 0 0 0 0 10h4',
    folder:'M2 6a2 2 0 0 1 2-2h6l3 3h7a2 2 0 0 1 2 2v10H2Z M2 10h20',
    save:'M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13 1 4.5 4.5 0 0 1 0 9 M8 15l3 3 5-6',
    export:'M12 16V3 M7 8l5-5 5 5 M3 14v6h18v-6',
    expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
    previous:'M5 5v14 M19 5L8 12l11 7z',next:'M19 5v14 M5 5l11 7-11 7z',
    volume:'M3 9v6h4l5 4V5L7 9z M16 8q4 4 0 8 M19 5q7 7 0 14',
    repeat:'M3 11V9a3 3 0 0 1 3-3h14l-3-3 M17 9l3-3 M21 13v2a3 3 0 0 1-3 3H4l3-3 M7 21l-3-3'
  };
  const labels={files:'素材',templates:'模板',lyrics:'歌词',background:'背景',audio:'音频',effects:'特效',credit:'水印'};
  const quickPages=['files','templates','lyrics'];
  let page='templates',quick=false;
  for(const [key,name] of Object.entries(labels)){
    const b=document.createElement('button');b.dataset.go=key;b.id='nav-'+key;
    b.setAttribute('aria-controls','pane-'+key);
    b.innerHTML='<i data-icon="'+key+'"></i>'+name;
    $('rail-end').before(b);
  }
  for(const e of document.querySelectorAll('[data-icon]')){
    e.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[e.dataset.icon]+'"/></svg>';
  }
  function show(key){
    if(quick&&!quickPages.includes(key))return mode(false,key);
    page=key;
    for(const name in labels){
      $('pane-'+name).hidden=name!==key;
      $('nav-'+name).setAttribute('aria-pressed',String(name===key));
    }
    window.MellowFraming.sync();
    document.querySelector('.left').scrollTop=0;
    if(key==='templates')paintCards();
    if(key==='lyrics')lyricRows();
    if(key==='lyrics')$('lyrics-load').textContent=state.lyrics.length?'替换歌词':'导入歌词';
    $('audio-summary').textContent=$('audio-name').textContent+' · '+$('duration').textContent;
  }
  function mode(simple,target){
    quick=simple;document.body.classList.toggle('simple',simple);
    localStorage.mellowMode=simple?'quick':'pro';
    $('quick').setAttribute('aria-pressed',String(simple));
    $('pro').setAttribute('aria-pressed',String(!simple));
    for(const k in labels)$('nav-'+k).hidden=simple&&!quickPages.includes(k);
    show(target||((!simple||quickPages.includes(page))?page:'templates'));
  }
  $('quick').onclick=()=>mode(true);$('pro').onclick=()=>mode(false);
  document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>show(b.dataset.go));
  $('audio-load').onclick=()=>$('choose-audio').click();
  $('lyrics-load').onclick=()=>$('choose-lyric').click();
  $('audio-clip').onclick=()=>$('clip').click();
  function tab(mine){
    $('builtins').hidden=mine;$('personal-list').hidden=!mine;
    $('personal').setAttribute('aria-pressed',String(mine));
    $('builtin').setAttribute('aria-pressed',String(!mine));
  }
  $('personal').onclick=()=>tab(true);$('builtin').onclick=()=>tab(false);tab(false);
  function lyricRows(){
    const list=$('lyric-list');list.replaceChildren();
    for(const [i,l] of state.lyrics.entries()){
      const b=document.createElement('button');b.textContent=MellowRender.timeLabel(l.time)+'　'+l.original;
      b.title=l.translation||l.original;b.onclick=()=>seek(l.time);b.dataset.line=i;list.append(b);
    }
  }
  new MutationObserver(()=>{if(page==='lyrics')lyricRows()}).observe($('markers'),{childList:true});
  const template=$('template');
  const cards=[];
  for(const option of template.options){
    const b=document.createElement('button'),canvas=document.createElement('canvas');
    canvas.width=384;canvas.height=216;
    b.dataset.template=option.value;b.append(canvas,option.textContent.slice(3));
    b.onclick=()=>{template.value=option.value;for(const type of ['input','change'])template.dispatchEvent(new Event(type,{bubbles:true}))};
    $('cards').append(b);cards.push({b,canvas});
    let animation;
    b.onmouseenter=b.onfocus=()=>{
      if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      cancelAnimationFrame(animation);
      const start=performance.now();
      let last=0;
      function tick(now){
        if(!b.offsetWidth)return;
        if(now-last>45){paintCards(b,2+(now-start)/1000);last=now}
        animation=requestAnimationFrame(tick);
      }
      animation=requestAnimationFrame(tick);
    };
    b.onmouseleave=b.onblur=()=>{cancelAnimationFrame(animation);paintCards()};
  }
  function paintCards(only,time=2){
    const project=exportProject(safeTime());
    for(const {b,canvas} of cards){
      if(only?.tagName&&only!==b)continue;
      b.setAttribute('aria-pressed',String(template.value===b.dataset.template));
      if(!project.cover.naturalWidth)continue;
      const p={...project,template:b.dataset.template,backgroundMode:'auto',vinylStyle:$('vinyl-style').value,
        fx:null,showProgress:false,lyricStyle:{},highlight:null};
      MellowRender.drawFrame(canvas.getContext('2d'),p,time,32,Array.from({length:146},(_,i)=>.35*Math.sin(i*.3-time*3)**2));
    }
  }
  $('cover').addEventListener('load',paintCards);
  for(const key of ['vinyl-style','classic-layout','use-style'])$(key).addEventListener(key==='use-style'?'click':'change',paintCards);
  // Setting history deliberately excludes media files and independent lyric edits.
  const controls=[...document.querySelectorAll('.settings input:not([type=file]),.settings select,#aspect-ratio')].filter(e=>e.id&&e.id!=='styles'&&e.id!=='quick-blur'&&!e.closest('#framing-panel'));
  const capture=()=>controls.map(e=>e.type==='checkbox'?e.checked:e.value);
  let index=0,history=[capture()],previousKey='',last=0;
  function buttons(){
    $('undo').disabled=index===0;$('redo').disabled=index===history.length-1;
  }
  function record(e){
    const values=capture();
    if(values.every((v,i)=>v===history[index][i]))return;
    const key=e.target.id,now=performance.now();
    const merge=index>0&&key===previousKey&&now-last<600&&(['text','range','color'].includes(e.target.type)||key==='framing'&&e.detail==='drag');
    history.splice(index+1);
    if(!merge)index++;
    history[index]=values;if(history.length>60){history.shift();index--}
    previousKey=key;last=now;buttons();
  }
  function move(delta){
    index+=delta;previousKey='';
    controls.forEach((e,i)=>{e[e.type==='checkbox'?'checked':'value']=history[index][i]});
    tools.retime();refresh();buttons();paintCards();
  }
  $('undo').onclick=()=>move(-1);$('redo').onclick=()=>move(1);
  document.addEventListener('input',e=>{if(controls.includes(e.target))record(e)});
  $('use-style').addEventListener('click',record);
  $('export-aspect-ratio').addEventListener('change',record);
  // Replacing a file may change tags outside the settings controls.
  for(const id of ['file-audio','file-lyric']){
    $(id).addEventListener('material-updated',()=>{
      history=[capture()];index=0;last=0;buttons();
    });
  }
  document.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z'||e.target.closest('input,textarea,dialog')||document.querySelector('dialog[open]'))return;
    e.preventDefault();$(e.shiftKey?'redo':'undo').click();
  });
  const selected=params.get('mode')||localStorage.mellowMode||'quick';
  mode(selected==='quick');
  window.mountDock({tools,params,mode});
};

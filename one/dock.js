'use strict';
window.mountDock=({tools,params,mode})=>{
  const $=id=>document.getElementById(id);
  const frame=$('resources'),drawer=$('resource-drawer'),picker=$('desk-import');
  const blank=()=>document.body.classList.contains('blank');
  const panels=()=>frame.contentWindow.MellowPanels;
  const current=()=>params.get('id');
  const busy=()=>!!panels()?.busy();
  const ratio=value=>{
    if(!blank()||!['16:9','9:16','4:3','3:4'].includes(value))return;
    $('aspect-ratio').value=value;
    $('aspect-ratio').dispatchEvent(new Event('change',{bubbles:true}));
  };
  const defaults=()=>{
    const settings=blank()?tools.defaults():{template:$('template').value,'aspect-ratio':$('aspect-ratio').value};
    if(settings['background-mode']==='image')settings['background-mode']='auto';
    return settings;
  };
  let loading;
  async function show(key){
    $('audio').pause();
    if(!loading)loading=new Promise(resolve=>{
      frame.onload=resolve;
      frame.src='../?panel=1#closed';
    });
    await Promise.all([loading,tools.save()]);
    if(!drawer.open)drawer.showModal();
    if(!panels()){
      drawer.close();
      loading=null;
      throw Error('资源面板加载失败，请刷新工作台。');
    }
    panels().navigate(key);
  }
  async function open(id){
    if(busy())return;
    if(id===current())return drawer.close();
    await tools.leave('?id='+encodeURIComponent(id));
  }
  window.MellowDock={show,open,close:()=>drawer.close(),current,defaults,busy,rename:tools.rename,
    mode:value=>mode(value==='quick'),ratio};
  drawer.addEventListener('close',()=>{
    panels()?.hide();
    if(location.hash)history.replaceState(null,'',location.pathname+location.search);
  });
  drawer.onclick=e=>{if(e.target===drawer)drawer.close()};
  document.querySelectorAll('[data-panel]').forEach(b=>b.onclick=()=>show(b.dataset.panel));
  $('nav-import').onclick=$('start-add').onclick=()=>picker.click();
  async function importFiles(files){
    if(!files.length)return;
    await show('library');
    await panels().ingest(files);
  }
  picker.onchange=()=>{importFiles([...picker.files]);picker.value=''};
  window.ondragover=e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();document.body.classList.add('dragging');
  };
  window.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('dragging')};
  window.ondrop=e=>{
    e.preventDefault();document.body.classList.remove('dragging');
    if(!document.querySelector('dialog[open]'))importFiles([...e.dataTransfer.files]);
  };
  if(blank()){
    ratio(localStorage.mellowRatio);
    $('save').disabled=$('export').disabled=true;
    $('start-demo').onclick=()=>{
      document.body.classList.remove('blank');
      params.delete('new');
      params.set('template',$('template').value);
      history.replaceState(null,'','?'+params);
      $('save').disabled=$('export').disabled=false;
      tools.assist();
      window.dispatchEvent(new Event('resize'));
    };
  }
  const key=location.hash.slice(1);
  if(['music','library','queue','settings'].includes(key)){
    show(key);
  }
};

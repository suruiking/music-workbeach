'use strict';
window.MellowFraming=(()=>{
  const $=id=>document.getElementById(id);
  const loop=()=>$('template').value==='loop';
  const key=()=> (loop()?'loop/':'bg/')+$('aspect-ratio').value;
  const specs={zoom:['背景缩放',25,300,'%'],x:['水平位置',-100,100,'%'],y:['垂直位置',-100,100,'%'],
    blur:['背景模糊',0,50,' px'],brightness:['背景亮度',0,100,'%'],power:['动画强度',0,100,'%']};
  const fits={cover:'铺满',contain:'完整',blur:'模糊填充'};
  function read(){
    try{
      const data=JSON.parse($('framing').value);
      if(data&&typeof data==='object'&&!Array.isArray(data))return data;
    }catch{}
    return {};
  }
  function defaults(){
    return {zoom:100,x:0,y:0,fit:'cover',base:'#27213b',motion:'auto',power:55,
      brightness:100-Number($('dark').value),blur:loop()?0:Number($('blur').value)};
  }
  function current(){
    if(!loop()&&$('background-mode').value==='solid'&&!mist())return null;
    const row=read()[key()];
    if(!row)return null;
    const f=defaults();
    for(const [name,[,min,max]] of Object.entries(specs)){
      if(Number.isFinite(row[name]))f[name]=Math.max(min,Math.min(max,row[name]));
    }
    if(typeof row.fit==='string'&&Object.hasOwn(fits,row.fit))f.fit=row.fit;
    if(typeof row.base==='string'&&/^#[a-f0-9]{6}$/i.test(row.base))f.base=row.base;
    if(['auto','still','in','out','breathe','beat'].includes(row.motion))f.motion=row.motion;
    // Preserve the template's native crop and tint when only blur was edited.
    f.blurOnly=!loop()&&!mist()&&Object.keys(row).length===1&&Number.isFinite(row.blur);
    return f;
  }
  const mist=()=>$('template').value==='vinyl'&&$('vinyl-style').value==='mist';
  function sync(){
    const panel=$('framing-panel'),f=current()||defaults();
    const slot=loop()&&$('pane-background').hidden?$('loop-framing'):$('background-framing');
    if(panel.parentElement!==slot)slot.append(panel);
    panel.hidden=!loop()&&!mist()&&$('background-mode').value==='solid';
    $('framing-status').textContent=fits[f.fit]+' · '+f.zoom+'%';
    for(const b of panel.querySelectorAll('[data-fit]'))b.setAttribute('aria-pressed',String(f.fit===b.dataset.fit));
    for(const [name,[,min,max,unit]] of Object.entries(specs)){
      const input=$('frame-'+name);
      input.value=f[name];
      input.style.setProperty('--fill',(f[name]-min)*100/(max-min)+'%');
      $('frame-'+name+'-out').value=f[name]+unit;
    }
    $('frame-blur-text').textContent=f.fit==='blur'?'边缘模糊':'背景模糊';
    $('quick-blur-row').hidden=panel.hidden||!document.body.classList.contains('simple')||(loop()&&panel.open);
    $('quick-blur-label').textContent=$('frame-blur-text').textContent;
    $('quick-blur').value=f.blur;
    $('quick-blur').style.setProperty('--fill',$('frame-blur').style.getPropertyValue('--fill'));
    $('quick-blur-value').value=$('frame-blur-out').value;
    $('frame-base-row').hidden=f.fit!=='contain';
    $('frame-base').value=f.base;
    $('frame-motion').value=f.motion;
    $('frame-motion-row').hidden=!loop();
    $('frame-power-row').hidden=!loop()||f.motion==='still'||(f.motion==='auto'&&f.fit!=='cover');
    $('preview').classList.toggle('adjust-frame',panel.open&&!panel.hidden&&!panel.closest('[hidden]'));
  }
  function init(refresh){
    const panel=$('framing-panel'),preview=$('preview');
    function change(patch,action='set'){
      const data=read(),field=$('framing');
      if(patch)data[key()]={...data[key()],...patch};
      else delete data[key()];
      const next=JSON.stringify(data);
      if(next===field.value)return;
      field.value=next;
      field.dispatchEvent(new CustomEvent('input',{bubbles:true,detail:action}));
      refresh();
    }
    for(const [name,[title,min,max]] of Object.entries(specs)){
      const id='frame-'+name;
      const container=name==='power'?$('frame-power-row'):$('frame-ranges');
      container.insertAdjacentHTML('beforeend','<label class="frame-slider"><span id="'+id+'-text">'+title+'</span><input id="'+id+'" class="range" type="range" min="'+min+'" max="'+max+'"><output id="'+id+'-out" for="'+id+'"></output></label>');
      $(id).oninput=e=>change({[name]:e.target.valueAsNumber},'drag');
    }
    for(const b of panel.querySelectorAll('[data-fit]'))b.onclick=()=>{
      const fit=b.dataset.fit;
      change({fit,x:0,y:0,zoom:100,blur:fit==='blur'?24:fit==='contain'?0:defaults().blur});
    };
    $('quick-blur').oninput=e=>change({blur:e.target.valueAsNumber},'drag');
    $('frame-motion').onchange=e=>change({motion:e.target.value});
    $('frame-reset').onclick=()=>change(null);
    $('frame-base').oninput=e=>change({base:e.target.value},'drag');
    panel.ontoggle=()=>{
      sync();
      if(panel.open&&window.innerWidth>840)panel.scrollIntoView({block:'nearest'});
    };
    const active=()=>preview.classList.contains('adjust-frame')&&!document.querySelector('dialog[open]');
    let drag;
    preview.addEventListener('pointerdown',e=>{
      if(!active()||e.button!==0||!e.isPrimary)return;
      const f=current()||defaults();
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:f.x,dy:f.y,box:preview.getBoundingClientRect()};
      preview.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    preview.addEventListener('pointermove',e=>{
      if(!drag||e.pointerId!==drag.id||!active())return;
      const pos=n=>Math.min(100,Math.max(-100,Math.round(n)));
      change({x:pos(drag.dx+(e.clientX-drag.x)*100/drag.box.width),
              y:pos(drag.dy+(e.clientY-drag.y)*100/drag.box.height)},'drag');
    });
    preview.addEventListener('lostpointercapture',()=>{drag=null});
    preview.addEventListener('dblclick',()=>{if(active())change(null)});
    preview.addEventListener('wheel',e=>{
      if(!active()||e.ctrlKey||!e.deltaY)return;
      e.preventDefault();
      change({zoom:Math.min(300,Math.max(25,(current()?.zoom||100)-Math.sign(e.deltaY)*5))},'drag');
    },{passive:false});
  }
  return {init,sync,current};
})();

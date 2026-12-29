'use strict';
window.MellowFX=(()=>{
  const $=id=>document.getElementById(id);
  const names='look power wave theme beat breathe light dust grain spin in out credit place'.split(' ');
  const fields=names.map(n=>'fx-'+n);
  const read=n=>{const e=$('fx-'+n);return e.type==='checkbox'?e.checked:e.value};
  const set=(n,v)=>{const e=$('fx-'+n);if(e.type==='checkbox')e.checked=v;else e.value=v};
  const presets={
    plain:['#fff3d2','#443560','default','none','',55,'none','none'],
    auto:['#ffe1b5','#6f3758','bars','glow','theme beat breathe light spin',52,'fade','fade'],
    ice:['#b4fbff','#163b64','line','blur','breathe light spin',58,'fade','fade'],
    dream:['#ffd4f1','#693a99','dots','spring','beat light dust breathe spin',68,'title','fade'],
    film:['#ffdc9f','#763b32','mirror','lift','breathe grain dust spin',61,'fade','title'],
    cinema:['#d5f3e7','#102d39','line','fade','beat light grain spin',48,'title','title']
  };
  function reset(){
    for(const key of fields){
      const e=$(key);
      if(e.type==='checkbox')e.checked=e.defaultChecked;
      else if(e.tagName==='SELECT')e.selectedIndex=0;
      else e.value=e.defaultValue;
    }
    set('look','plain');
  }
  function lookSettings(name){
    const [color,,wave,motion,flags,power,intro,outro]=presets[name];
    const result={'fx-look':name,'fx-power':String(power),'fx-wave':wave,'fx-in':intro,'fx-out':outro,
      'lyric-motion':motion,'lyric-color':color};
    for(const n of ['theme','beat','breathe','light','dust','grain','spin'])result['fx-'+n]=flags.split(' ').includes(n);
    if(name!=='plain'){result['show-wave']=true;result['show-karaoke']=true}
    return result;
  }
  function init(refresh){
    for(const button of document.querySelectorAll('[data-look]')){
      button.onclick=()=>{
        const name=button.dataset.look;
        for(const [key,value] of Object.entries(lookSettings(name))){
          if($(key).type==='checkbox')$(key).checked=value;else $(key).value=value;
        }
        $('fx-power').dispatchEvent(new Event('input',{bubbles:true}));
      };
    }
    for(const key of fields)$(key).addEventListener('input',refresh);
  }
  function update(){
    const name=read('look');
    for(const b of document.querySelectorAll('[data-look]')){
      b.setAttribute('aria-pressed',String(b.dataset.look===name));
      if(b.dataset.look===name)$('fx-name').textContent=b.textContent;
    }
    $('fx-level').textContent=read('power')+'%';
    $('fx-power').style.setProperty('--fill',read('power')+'%');
    $('spin-label').hidden=$('template').value!=='vinyl';
    return name!=='plain'||read('wave')!=='default'||read('in')!=='none'||read('out')!=='none'||
      read('credit').trim()||['theme','beat','light','grain','dust','breathe'].some(read);
  }

  // Quantize the cover, weighting chroma and midtones over white borders.
  let paletteKey='',palette;
  function sample(image){
    if(!image?.naturalWidth)return presets.auto;
    if(image.src===paletteKey&&palette)return palette;
    const canvas=document.createElement('canvas');canvas.width=canvas.height=36;
    const c=canvas.getContext('2d');c.drawImage(image,0,0,36,36);
    const data=c.getImageData(0,0,36,36).data,bins=new Map();
    for(let i=0;i<data.length;i+=4){
      if(data[i+3]<100)continue;
      const rgb=[data[i],data[i+1],data[i+2]],max=Math.max(...rgb),min=Math.min(...rgb);
      const id=rgb.map(v=>v>>6).join('');
      const bin=bins.get(id)||{rgb:[0,0,0],n:0,score:0};
      bin.n++;bin.score+=(12+max-min)*(1-Math.abs((max+min)/255-1)*.85);
      rgb.forEach((v,j)=>bin.rgb[j]+=v);bins.set(id,bin);
    }
    const top=[...bins.values()].sort((a,b)=>b.score-a.score)[0];
    if(!top)return presets.auto;
    const mix=(scale,bias)=>'#'+top.rgb.map(x=>Math.round(x/top.n*scale+bias).toString(16).padStart(2,'0')).join('');
    paletteKey=image.src;palette=[mix(.37,160),mix(.48,9)];
    const tile=document.querySelector('[data-look=auto]');
    tile.style.setProperty('--sky',palette[0]);tile.style.setProperty('--sea',palette[1]);
    return palette;
  }

  // Time-indexed Hann windows keep frequency bands and attack accents seekable.
  const analyses=new WeakMap();
  function analyse(buffer,time){
    if(!buffer)return {bands:Array(48).fill(0),pulse:0};
    let cache=analyses.get(buffer);
    if(!cache){cache=new Map();analyses.set(buffer,cache)}
    const frame=Math.round(time*60);
    if(cache.has(frame))return cache.get(frame);
    const rate=buffer.sampleRate,center=Math.round(frame*rate/60);
    const a=buffer.getChannelData(0),b=buffer.numberOfChannels>1?buffer.getChannelData(1):a;
    const N=Math.max(256,Math.round(rate*.055)),samples=new Float32Array(N);
    let attack=0,prior=0;
    for(let i=0;i<N;i++){
      const k=center+i-Math.round(N*.75);
      const sample=((a[k]||0)+(b[k]||0))*.5;
      samples[i]=sample*(.5-.5*Math.cos(2*Math.PI*i/N));
      attack+=Math.abs(sample);
      prior+=Math.abs(((a[k-N]||0)+(b[k-N]||0))*.5);
    }
    const bands=Array.from({length:48},(_,i)=>{
      const hz=42*Math.pow(Math.min(rate*.45,12500)/42,i/47);
      const c=2*Math.cos(2*Math.PI*hz/rate);
      let u=0,v=0;
      for(let j=0;j<N;j++){const z=samples[j]+c*u-v;v=u;u=z}
      const amp=4*Math.sqrt(Math.max(0,u*u+v*v-c*u*v))/N;
      return Math.min(1,Math.log1p(amp*(28+i*2.5))/2.8);
    });
    const pulse=Math.min(1,Math.max(0,(attack-prior)/(prior+N*.045))*.8+Math.max(...bands.slice(0,9))*.38);
    const result={bands,pulse};cache.set(frame,result);
    if(cache.size>360)cache.delete(cache.keys().next().value);
    return result;
  }
  function settings(cover,buffer,time,frameBeat=false){
    const fx=Object.fromEntries(names.map(n=>[n,read(n)]));
    const colors=fx.theme?sample(cover):presets[fx.look]||presets.plain;
    fx.color=fx.theme?colors[0]:$('lyric-color').value;
    fx.tint=colors[1];fx.power=Number(fx.power)/100;
    if(frameBeat||fx.beat||fx.wave!=='default'){
      const now=analyse(buffer,time),prev=analyse(buffer,time-1/30),tail=analyse(buffer,time-.1);
      fx.bands=now.bands.map((x,i)=>x*.55+prev.bands[i]*.3+tail.bands[i]*.15);
      fx.framePulse=Math.max(now.pulse,.78*prev.pulse,.37*tail.pulse);
      fx.pulse=fx.beat?fx.framePulse:0;
    }else fx.pulse=0;
    return fx;
  }
  const fract=x=>x-Math.floor(x);
  const seed=i=>fract(Math.sin(i*23.31+17.79)*43758.5453);
  let noise;
  function grain(ctx,w,h,t,alpha){
    if(!noise){
      noise=document.createElement('canvas');noise.width=noise.height=256;
      const c=noise.getContext('2d'),data=c.createImageData(256,256);
      for(let i=0;i<data.data.length;i+=4){
        const value=Math.floor(seed(i)*255);
        data.data.set([value,value,value,255],i);
      }
      c.putImageData(data,0,0);
    }
    ctx.save();ctx.translate(-Math.floor(t*24)*73%256,-Math.floor(t*24)*47%256);
    ctx.globalAlpha=alpha;ctx.fillStyle=ctx.createPattern(noise,'repeat');ctx.fillRect(0,0,w+256,h+256);ctx.restore();
  }
  function atmosphere(ctx,time){
    const f=ctx.fx;
    if(!f||!f.power)return;
    const {width:w,height:h}=ctx.canvas,u=Math.min(w,h),q=f.power;
    ctx.save();
    if(f.theme||f.look!=='plain'){
      ctx.globalAlpha=q*.54;ctx.fillStyle=f.tint;ctx.fillRect(0,0,w,h);
    }
    if(f.breathe){
      ctx.globalAlpha=q*(.09+.07*Math.cos(time*1.12));ctx.fillStyle='#090719';ctx.fillRect(0,0,w,h);
    }
    if(f.light||f.beat){
      const x=w*(.25+.22*Math.sin(time*.29)),y=h*(.38+.28*Math.cos(time*.42));
      const glow=ctx.createRadialGradient(x,y,0,x,y,w*.75);
      glow.addColorStop(0,f.color);glow.addColorStop(1,f.color+'00');
      ctx.globalAlpha=q*((f.light?.26:0)+.2*f.pulse);ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    }
    if(f.dust){
      ctx.fillStyle=f.color;
      for(let i=0;i<64;i++){
        const depth=seed(i+80),x=seed(i)*w+u*.025*Math.sin(i+time*.36);
        const y=h*fract(seed(i+31)-time*(.009+.018*depth));
        ctx.globalAlpha=q*(.26+.42*depth)*Math.sin(i+time*.95)**2;
        ctx.beginPath();ctx.arc(x,y,u*(.0009+.0024*depth)*(1+f.pulse*.55),0,Math.PI*2);ctx.fill();
      }
    }
    if(f.grain)grain(ctx,w,h,time,q*.1);
    ctx.restore();
  }

  function spectrum(ctx,x,y,w,h){
    const f=ctx.fx;
    if(!(h>0&&w>0))return true;
    if(!f||f.wave==='default'||!f.bands)return false;
    const count=Math.max(9,Math.min(48,Math.floor(w/8))),step=w/count;
    const mid=y+h/2;
    const levels=Array.from({length:count},(_,i)=>{
      const k=f.wave==='mirror'?Math.abs(2*i/(count-1)-1):i/(count-1);
      const index=Math.round(k*47);
      return Math.min(.96,.045+f.bands[index]*(.7+.46*f.power));
    });
    ctx.save();
    const gradient=ctx.createLinearGradient(x,y,x+w,y);
    gradient.addColorStop(0,f.color);gradient.addColorStop(.5,'#ffffff');gradient.addColorStop(1,f.color);
    ctx.fillStyle=ctx.strokeStyle=gradient;
    ctx.lineCap='round';ctx.lineJoin='round';
    if(f.wave==='line'){
      ctx.lineWidth=Math.max(1.6,h*.045);
      for(const sign of [-1,1]){
        ctx.beginPath();ctx.moveTo(x,mid);
        for(let i=0;i<count;i++){
          const z=mid+sign*h*.47*levels[i];
          ctx.quadraticCurveTo(x+(i+.5)*step,z,x+(i+1)*step,(z+mid+sign*h*.47*(levels[i+1]||0))/2);
        }
        ctx.stroke();ctx.lineTo(x+w,mid);ctx.closePath();ctx.globalAlpha=.17;ctx.fill();ctx.globalAlpha=1;
      }
    }else{
      ctx.beginPath();
      for(let i=0;i<count;i++){
        const cx=x+step*(i+.5),size=levels[i]*h;
        if(f.wave==='dots'){
          const d=Math.min(step*.71,h/7);
          for(let j=-Math.floor(size/(2*d));j<=Math.floor(size/(2*d));j++){
            ctx.moveTo(cx+d*.32,mid+d*j);ctx.arc(cx,mid+d*j,d*.32,0,Math.PI*2);
          }
        }else{
          const bw=step*.59;
          ctx.roundRect(cx-bw/2,mid-size/2,bw,size,Math.min(size,bw)/2);
        }
      }
      ctx.fill();
    }
    ctx.restore();return true;
  }
  const smooth=x=>x*x*(3-2*x);
  function finish(ctx,p,t,d){
    const f=p.fx;if(!f)return;
    const {width:w,height:h}=ctx.canvas,u=Math.min(w,h);
    ctx.save();
    ctx.textBaseline='middle';ctx.textAlign='center';
    if(f.credit.trim()&&f.place!=='off'){
      const right=f.place.endsWith('r'),bottom=f.place.startsWith('b');
      ctx.font='600 '+u*.019+'px "Microsoft YaHei",sans-serif';
      const width=Math.min(w*.36,ctx.measureText(f.credit).width+u*.04);
      const x=right?w*.96-width:w*.04,y=bottom?h-u*.048:u*.082;
      ctx.fillStyle='#100f2370';ctx.beginPath();ctx.roundRect(x,y-u*.018,width,u*.036,u*.018);ctx.fill();
      ctx.fillStyle='#ffffffe0';ctx.fillText(f.credit,x+width/2,y,width-u*.022);
    }
    const opening=t<d/2,mode=opening?f.in:f.out;
    const distance=Math.max(0,opening?t:d-t);
    const span=Math.min(d*.36,mode==='title'?1.85:.75);
    if(mode!=='none'&&span>0&&distance<span){
      const progress=distance/span;
      const opacity=1-smooth(Math.max(0,(progress-(mode==='title'?.46:0))/(mode==='title'?.54:1)));
      ctx.globalAlpha=opacity;
      ctx.fillStyle='#100f20';ctx.fillRect(0,0,w,h);
      if(mode==='title'){
        const glow=ctx.createRadialGradient(w*.5,h*.32,0,w*.5,h*.32,w*.68);
        glow.addColorStop(0,f.tint);glow.addColorStop(1,f.tint+'00');
        ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
        ctx.translate(w/2,h/2+(opening?1:-1)*u*.02*(1-progress)**3);
        ctx.fillStyle=f.color;ctx.fillRect(-u*.036,-u*.106,u*.072,3);
        ctx.font='600 '+u*.063+'px "Microsoft YaHei",sans-serif';
        ctx.fillStyle='white';ctx.fillText(opening?p.title:f.credit.trim()||p.artist||p.title,0,-u*.018,w*.82);
        ctx.font='500 '+u*.025+'px "Microsoft YaHei",sans-serif';
        ctx.fillStyle=f.color;ctx.fillText(opening?p.artist:p.title,0,u*.062,w*.78);
      }
    }
    ctx.restore();
  }
  // Integrate a linear speed ramp at both edges of the selected clip.
  function rotation(t,d){
    const ramp=Math.min(.85,d/3);
    if(!ramp)return t;
    const edge=x=>x<ramp?x*x/(2*ramp):x-ramp/2;
    return t<=d/2?edge(t):d-ramp-edge(Math.max(0,d-t));
  }
  return {lookSettings,fields,init,reset,update,sample,settings,atmosphere,spectrum,finish,rotation};
})();

'use strict';
// Use a deterministic edit list so seeking and offline export use identical cuts.
window.Montage=(()=>{
  function analyze(buffer,interval){
    const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
    const step=Math.round(buffer.sampleRate*.04),flux=[];
    let prev=0,mean=0;
    for(let i=0;i<buffer.length;i+=step){
      let sum=0;
      for(const samples of channels){
        for(let j=i;j<Math.min(i+step,buffer.length);j+=4)sum+=samples[j]**2;
      }
      const power=Math.sqrt(sum/step);
      flux.push(Math.max(0,power-prev)*power/(.001+mean));
      prev=power;mean=.9*mean+.1*power;
    }
    const points=[0],dt=step/buffer.sampleRate;
    while(points.at(-1)+interval<buffer.duration-.45){
      const target=points.at(-1)+interval,window=interval*.23;
      let next=target,best=0;
      for(let i=Math.ceil((target-window)/dt);i*dt<target+window&&i<flux.length;i++){
        const score=flux[i]*(1-.55*Math.abs(i*dt-target)/window);
        if(score>best){best=score;next=i*dt}
      }
      if(next>buffer.duration-.4)break;
      points.push(next);
    }
    return points;
  }
  async function decode(files){
    const slides=[];
    for(const file of files){
      const src=URL.createObjectURL(file);
      try{
        const image=new Image();image.src=src;
        await image.decode();
        const scale=Math.min(1,2048/Math.max(image.naturalWidth,image.naturalHeight));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
        canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
        canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
        slides.push(canvas);
      }finally{URL.revokeObjectURL(src)}
    }
    return slides;
  }
  function frame(slides,points,time,transition){
    const i=Math.max(0,points.findLastIndex(t=>t<=time));
    const age=time-points[i],length=(points[i+1]??points[i]+4)-points[i];
    const progress=Math.min(1,age/length);
    return {image:slides[i%slides.length],zoom:.065*(i%2?1-progress:progress),
      previous:i&&age<.36&&transition==='fade'?slides[(i-1)%slides.length]:null,
      previousZoom:i%2?.065:0,opacity:Math.min(1,age/.36)};
  }
  return {analyze,decode,frame};
})();

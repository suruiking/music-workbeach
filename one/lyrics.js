'use strict';
window.SmartLyrics=(()=>{
  function parseLrc(text) {
    const metadata = {};
    const entries = new Map();
    const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    let offset = 0;
    const offsetMatch = text.match(/\[offset:\s*([+-]?\d+)\]/i);
    if (offsetMatch) offset = Number(offsetMatch[1]) / 1000;
    for (const line of lines) {
      const meta = line.match(/^\[(ti|ar):\s*(.*?)\]\s*$/i);
      if (meta) { metadata[meta[1].toLowerCase()] = meta[2].trim(); continue; }
      const stamps = [...line.matchAll(/\[(\d{1,4}):([0-5]?\d)(?:[.:](\d{1,3}))?\]/g)];
      if (!stamps.length) continue;
      const raw = line.replace(/\[\d{1,4}:[0-5]?\d(?:[.:]\d{1,3})?\]/g, '');
      const wordPattern = /<(\d{1,4}):([0-5]?\d)(?:[.:](\d{1,3}))?>/g;
      const textContent = raw.replace(wordPattern,'').trim();
      if (!textContent) continue;
      const stampSeconds = stamp => Number(stamp[1]) * 60 + Number(stamp[2]) + Number('0.' + (stamp[3] || '0'));
      const baseTime = stampSeconds(stamps[0]);
      const wordCues = [...raw.matchAll(wordPattern)].map(mark => ({
        time:stampSeconds(mark),
        index:Math.min(Array.from(textContent).length,Array.from(raw.slice(0,mark.index).replace(wordPattern,'').trimStart()).length)
      }));
      for (const stamp of stamps) {
        const rawTime = stampSeconds(stamp);
        const time = Math.max(0,rawTime + offset);
        const key = Math.round(time * 1000);
        const existing = entries.get(key) || [];
        const cues = wordCues.map(cue => ({time:Math.max(0,cue.time + rawTime - baseTime + offset),index:cue.index}));
        const duplicate = existing.find(entry => entry.text === textContent);
        if (!duplicate) existing.push({text:textContent,cues});
        else if (!duplicate.cues.length && cues.length) duplicate.cues = cues;
        entries.set(key, existing);
      }
    }
    const lyrics = [...entries].sort((a, b) => a[0] - b[0]).map(([key, pair]) => ({
      time: key / 1000, original: pair[0].text, translation: pair.slice(1).map(entry=>entry.text).join(' / '), cues:pair[0].cues
    }));
    if (!lyrics.length) throw new Error('歌词中没有有效时间戳。请使用 [mm:ss.xx] 格式的 LRC。');
    return {lyrics, metadata};
  }

  const norm=s=>String(s||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
  function language(lines){
    const text=lines.map(l=>l.original).join('');
    if(/[\u3040-\u30ff]/u.test(text))return '日语';
    if(/[\uac00-\ud7af]/u.test(text))return '韩语';
    const han=(text.match(/\p{Script=Han}/gu)||[]).length;
    if(han&&han*2>=(text.match(/\p{L}/gu)||[]).length)return '中文';
    return /^[\x00-\x7F\s’“”…—]+$/.test(text)?'拉丁字母':'其他语言';
  }
  const missing=lines=>lines.filter(l=>!l.translation?.trim()&&/\p{L}/u.test(l.original));
  async function local(){
    try{
      const res=await fetch('/api/lyrics',{signal:AbortSignal.timeout(4000)});
      if(res.ok)return await res.json();
    }catch{}
    return {rows:[],configured:false};
  }
  async function match(p,localRows){
    const {artist,title}=p.settings;
    const valid=r=>r&&typeof r.lrc==='string'&&norm(artist)&&norm(r.artist)===norm(artist)
      &&norm(r.title?.split?.(' / ')[0])===norm(title?.split(' / ')[0])
      &&(!r.duration||!p.duration||Math.abs(r.duration-p.duration)<3);
    let candidates=localRows.filter(valid).map(r=>({lrc:r.lrc}));
    if(!candidates.length&&p.duration){
      const library=await Library.run('projects','getAll').catch(()=>[]);
      const prior=library.filter(x=>x.id!==p.id&&x.files.audio&&x.lyrics.length&&x.duration
        &&Math.abs(x.duration-p.duration)<.5&&valid({...x.settings,lrc:''}))
        .sort((a,b)=>missing(a.lyrics).length-missing(b.lyrics).length||b.updated-a.updated);
      if(prior.length&&prior.every(x=>x.lyrics.length===prior[0].lyrics.length&&x.lyrics.every((l,i)=>
        norm(l.original)===norm(prior[0].lyrics[i].original)&&Math.abs(l.time-prior[0].lyrics[i].time)<.35))){
        candidates=[{lines:prior[0].lyrics}];
      }
    }
    const source=localStorage.mellowAutoSource;
    if(!candidates.length&&source){
      const res=await fetch(source,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if(!res.ok)throw Error('授权目录暂时无法读取');
      candidates=(await res.json()).filter(valid).map(r=>({lrc:r.lrc}));
    }
    if(candidates.length!==1)return false;
    const lines=candidates[0].lines||parseLrc(candidates[0].lrc).lyrics;
    if(!p.lyrics.length){
      if(p.duration&&lines.at(-1).time>=p.duration)return false;
      p.lyrics=lines;
      p.lyricName='自动匹配 · '+title+'.lrc';
      return true;
    }
    let changed=false;
    p.lyrics=p.lyrics.map(l=>{
      if(l.translation)return l;
      const found=lines.filter(x=>x.translation&&norm(x.original)===norm(l.original)&&Math.abs(x.time-l.time)<.35);
      if(found.length!==1)return l;
      changed=true;
      return {...l,translation:found[0].translation};
    });
    return changed;
  }
  async function translate(lines,signal){
    const result=[];
    for(let i=0;i<lines.length;i+=40){
      const batch=lines.slice(i,i+40);
      const res=await fetch('/api/translate',{method:'POST',signal,
        headers:{'Content-Type':'application/json','X-Mellow-Translate':'1'},
        body:JSON.stringify({lines:batch})});
      if(!res.headers.get('Content-Type')?.includes('application/json'))throw Error('请用 MELLOW.cmd 启动本机翻译服务。');
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'翻译服务暂不可用');
      if(data.translations?.length!==batch.length||!data.translations.every(t=>typeof t==='string'&&t.trim()))throw Error('译文不完整，未应用。');
      result.push(...data.translations);
    }
    return result;
  }
  async function prepare(p,rows){
    if(p.files.lrc){
      const data=await p.files.lrc.arrayBuffer();
      let text=new TextDecoder().decode(data);
      if(text.includes('\uFFFD'))text=new TextDecoder('gb18030').decode(data);
      const parsed=parseLrc(text);
      p.lyrics=parsed.lyrics;p.lyricName=p.files.lrc.name;
      if(!p.settings.artist)p.settings.artist=parsed.metadata.ar||'';
      if(parsed.metadata.ti)p.settings.title=parsed.metadata.ti;
      delete p.files.lrc;
    }
    if(!p.lyrics.length||missing(p.lyrics).length)await match(p,rows);
  }
  return {parseLrc,local,prepare,match,translate,missing,language};
})();

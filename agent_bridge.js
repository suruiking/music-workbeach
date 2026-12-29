async ({options:o,roles,rows,source})=>{
  // A fresh, offline browser context is used for each job.
  localStorage.mellowAutoLyrics='off';
  const media=Object.fromEntries(roles.map(role=>[role,document.getElementById('asset-'+role).files[0]]));
  const imported=source||{};
  let p;
  if(media.project){
    p=await Library.unpack(media.project);
    if(!p.files.audio)throw Error('工程中没有可播放音频');
    if(media.cover)p.files.cover=media.cover;
    if(media.lrc){p.files.lrc=media.lrc;p.lyrics=[]}
  }else{
    const tags=await Library.metadata(media.audio);
    const title=o.title||imported.title||tags.title,artist=o.artist||imported.artist||tags.artist;
    p={id:Library.id(),name:title,updated:Date.now(),time:0,duration:tags.duration||imported.duration||0,
      settings:{title,artist,template:'classic','classic-layout':'clean','aspect-ratio':'16:9','export-fps':'30'},
      files:media,album:imported.album||tags.album,lyrics:[]};
    if(!media.cover)media.cover=tags.cover||await Library.sleeve(title,artist);
  }
  if(!media.project||media.lrc)await SmartLyrics.prepare(p,rows);
  const s=p.settings;
  if(o.look)Object.assign(s,MellowFX.lookSettings(o.look));
  const options={title:o.title,artist:o.artist,template:o.template,'aspect-ratio':o.ratio,
    'export-fps':o.fps&&String(o.fps),'lyric-motion':o.motion,'fx-credit':o.credit,
    'fx-wave':o.wave,'show-wave':o.wave?o.wave!=='off':null,'show-translation':o.translation,
    'show-karaoke':o.karaoke,'vinyl-style':o.vinyl_style,'fx-in':o.intro,'fx-out':o.outro};
  if(o.wave==='off')delete options['fx-wave'];
  for(const [k,v] of Object.entries(options))if(v!=null)s[k]=v;
  if(!Object.hasOwn(Library.templates,s.template)||!['16:9','9:16','4:3','3:4'].includes(s['aspect-ratio'])||
      !['24','30','60'].includes(String(s['export-fps']??30)))throw Error('工程渲染参数无效');
  if(media.background)s['background-mode']='image';
  if(media.project&&media.background)p.files.background=media.background;
  if(o.title)p.name=o.title;
  if(o.clip!=null){delete p.cut;p.autoLength=o.clip==='full'?'0':o.clip;}
  if(o.start!=null){delete p.autoLength;p.cut={start:o.start,end:o.end}}
  const result=await MellowEngine.prepare(p);
  Object.assign(p,result);delete p.autoLength;p.time=p.cut?.start||0;
  window.agentProject=p;
  return {title:s.title,artist:s.artist,template:s.template,ratio:s['aspect-ratio'],fps:Number(s['export-fps']||30),
    song_id:p.songId||null,language:p.lyrics.length?SmartLyrics.language(p.lyrics):null,
    first_time:p.lyrics[0]?.time??null,last_time:p.lyrics.at(-1)?.time??null,
    cover:p.files.cover?.name,lyrics:p.lyrics.length,translated:p.lyrics.filter(l=>l.translation).length,
    missing:SmartLyrics.missing(p.lyrics).length,...result};
}

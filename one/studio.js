(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const renderer = window.MellowRender;
  const audio = el('audio');
  const cover = el('cover');
  const preview = el('preview');
  const waveCanvas = el('wave');
  const timelineCanvas = el('timeline-wave');
  const demo = {
    audio: location.protocol === 'file:' ? window.MellowDemo.audio : '../media/demo.wav',
    cover: location.protocol === 'file:' ? window.MellowDemo.cover : '../media/projects/mellow-coast/cover.png',
    title: '夏の余韻 / Summer Echo',
    artist: 'NEON RADIO',
    lyrics: [
      {time:0, original:'Instrumental intro', translation:'前奏'},
      {time:4, original:'夕暮れの海を見ていた', translation:'注视着黄昏时的大海'},
      {time:8, original:'波の向こうに夢が光る', translation:'梦想在浪花另一端发光'},
      {time:12, original:'風がそっと名前を呼ぶ', translation:'海风轻轻唤着名字'},
      {time:16, original:'この夏を忘れないで', translation:'请不要忘记这个夏天'},
      {time:20, original:'夜空にきらめく記憶', translation:'记忆在夜空中闪烁'},
      {time:24, original:'また明日、ここで会おう', translation:'明天再在这里相见吧'},
      {time:28, original:'夏の余韻が消えない', translation:'夏日余韵仍未消散'}
    ]
  };
  const state = {
    duration: 32, lyrics: [...demo.lyrics], audioUrl: demo.audio, coverUrl: demo.cover,
    audioObjectUrl: null, coverObjectUrl: null, buffer: null, bufferPromise: null,
    audioVersion: 0, audioImportVersion: 0, coverVersion: 0, lyricVersion: 0, currentLyric: -2, changed: false,
    pendingTime: 12, exportJob: null
  };
  let frameHandle = 0;
  let scrub = null;
  let files = {}, cut = null, tools;

  let noticeTimer;
  function notify(message, error = false) {
    const notice = el('notice');
    notice.textContent = message;
    notice.dataset.error = String(error);
    notice.hidden = !message;
    clearTimeout(noticeTimer);
    if(message)noticeTimer=setTimeout(()=>notice.hidden=true,error?10000:4200);
  }
  function titleParts() {
    const value = el('title').value.trim();
    const parts = value.split(/\s+\/\s+/);
    return {title: parts[0] || '未命名歌曲', subtitle: parts.slice(1).join(' / '), artist: el('artist').value.trim() || '未知歌手'};
  }
  function updateInfo() {
    const {title, subtitle, artist} = titleParts();
    el('song-crumb').textContent=title;
    el('preview-title').textContent = title;
    el('preview-subtitle').textContent = subtitle;
    el('preview-subtitle').hidden = !subtitle;
    el('preview-artist').textContent = artist;
    el('album-artist').textContent = artist;
    const size = renderer.getSize(el('aspect-ratio').value);
    el('project-caption').textContent = '预览项目 · ' + title + '　　' + size.width + ' × ' + size.height + '　|　' + el('export-fps').value + ' FPS';
    drawRatioPreview(safeTime());
  }
  function updateAspect() {
    const ratio = el('aspect-ratio').value;
    el('export-aspect-ratio').value = ratio;
    const size = renderer.getSize(ratio);
    const canvas = el('ratio-preview');
    preview.parentElement.style.setProperty('--ratio',size.width/size.height);
    preview.style.aspectRatio = size.width + ' / ' + size.height;
    preview.style.setProperty('--preview-ratio',size.width / size.height);
    preview.parentElement.dataset.ratio = ratio;
    const mode = el('background-mode').value;
    const template = el('template').value;
    document.querySelectorAll('[data-template]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.template===template)));
    const vinyl = template === 'vinyl';
    const mist = vinyl && el('vinyl-style').value === 'mist';
    el('poster-settings').hidden = template !== 'poster';
    el('loop-settings').hidden = template !== 'loop';
    el('clear-visual-row').hidden = !(template === 'poster' && poster || template === 'loop' && (wallpaper || files.slide0));
    el('bg-help').hidden=!mist;

    if (template !== 'loop') wallpaper?.video.pause();
    el('classic-row').hidden=template!=='classic';
    el('vinyl-row').hidden = !vinyl;
    el('background-settings').hidden = mist || template === 'loop';
    el('color-row').hidden = mode !== 'solid';
    el('image-row').hidden = mode !== 'image';
    el('blur-row').hidden = true;
    el('dim-settings').hidden = mist || template==='loop' || mode!=='solid';
    MellowFraming.sync();
    canvas.hidden = !MellowFX.update() && !MellowFraming.current() && el('classic-layout').value==='original' && el('lyric-font').value==='default' && el('lyric-color').value==='#fff3d2' && el('lyric-motion').value==='none' && !cut && ratio === '16:9' && el('template').value === 'classic' && mode === 'auto';
    preview.dataset.layout = canvas.hidden ? 'landscape' : 'canvas';
    if (!canvas.hidden) {
      if(canvas.width!==size.width)canvas.width=size.width;
      if(canvas.height!==size.height)canvas.height=size.height;
    }
    el('stage-resolution').textContent = size.width + ' × ' + size.height;
    updateInfo();
    sync();
  }
  function rangePaint(input) {
    const min = Number(input.min) || 0, max = Number(input.max) || 1;
    input.style.setProperty('--fill', (100 * (Number(input.value) - min) / (max - min)) + '%');
  }
  function updateEffects() {
    const blur = Number(el('blur').value), dark = Number(el('dark').value);
    preview.style.setProperty('--blur-strength', (blur / 9.6) + 'cqw');
    preview.style.setProperty('--dim', dark / 100 * .72);
    el('blur-value').value = blur + ' px';
    el('dark-value').value = dark + '%';
    el('lyric-translation').hidden = !el('show-translation').checked;
    updateLyricTimingHint();
    waveCanvas.hidden = !el('show-wave').checked;
    el('preview-progress').hidden = !el('show-progress').checked;
    rangePaint(el('blur')); rangePaint(el('dark'));
  }
  function lyricIndex(time) {
    let lo = 0, hi = state.lyrics.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (state.lyrics[mid].time <= time + .001) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }
  function updateLyricTimingHint() {
    const hint = el('lyric-timing-hint');
    const timed = state.lyrics.filter(line => line.cues?.length).length;
    hint.textContent = timed === 0 ? '按句时间估算逐字进度' : timed === state.lyrics.length ? '使用歌词自带逐字时间戳' : '部分逐字时间戳，其余按句估算';
    hint.hidden = !el('show-karaoke').checked;
  }
  function karaokeProgress(index, time) {
    const line = state.lyrics[index];
    if (!line) return null;
    const length = Array.from(line.original).length;
    if (!length) return 1;
    const end = Math.max(line.time + .05, Math.min(state.duration, state.lyrics[index + 1]?.time ?? state.duration));
    let fromTime = line.time, fromIndex = 0;
    for (const cue of line.cues || []) {
      const cueTime = Math.max(line.time, Math.min(end, cue.time));
      const cueIndex = Math.min(length, cue.index);
      if (cueTime < fromTime || cueIndex < fromIndex) continue;
      if (time < cueTime) {
        const progress = Math.max(0,(time - fromTime) / Math.max(.001,cueTime - fromTime));
        return (fromIndex + (cueIndex - fromIndex) * progress) / length;
      }
      fromIndex = cueIndex;
      fromTime = cueTime;
    }
    const estimatedEnd = Math.min(end, fromTime + Math.max(.25,(length - fromIndex) * .36 + .45));
    const progress = Math.max(0,Math.min(1,(time - fromTime) / Math.max(.05,estimatedEnd - fromTime)));
    return (fromIndex + (length - fromIndex) * progress) / length;
  }
  function lyricsAt(time) {
    const index = lyricIndex(time);
    return {
      index, previous: state.lyrics[index - 1]?.original || '',
      current: state.lyrics[index]?.original || (state.lyrics.length ? '♪' : ''),
      translation: state.lyrics[index]?.translation || '', next: state.lyrics[index + 1]?.original || '',
      highlight: el('show-karaoke').checked ? karaokeProgress(index,time) : null
    };
  }
  function updateLyrics(time, force = false) {
    const line = lyricsAt(time);
    const text = el('lyric-current-text');
    text.classList.toggle('karaoke-active',line.highlight !== null);
    text.style.setProperty('--lyric-fill',((line.highlight ?? 1) * 100) + '%');
    if (!force && line.index === state.currentLyric) return;
    state.currentLyric = line.index;
    el('lyric-prev').textContent = line.previous;
    text.textContent = line.current;
    el('lyric-translation').textContent = line.translation;
    el('lyric-next').textContent = line.next;
    el('mobile-current').textContent = '当前歌词 · ' + line.current + (line.translation ? ' / ' + line.translation : '');
    [...el('markers').children].forEach(button => button.setAttribute('aria-current', String(Number(button.dataset.index) === line.index)));
  }
  function clockLabel(time) {
    const hundredths = Math.floor((Math.max(0, time) % 1) * 100 + .0001);
    return renderer.timeLabel(time) + '.' + String(hundredths).padStart(2, '0');
  }
  function safeTime() {
    return Math.min(state.duration, Math.max(0, Number(audio.currentTime) || 0));
  }
  function waveformAt(time, count = 146) {
    const buffer = state.buffer;
    if (!buffer) return Array(count).fill(.025);
    const channels = Array.from({length:buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i));
    const length = buffer.length;
    const rate = buffer.sampleRate;
    const span = 2.75;
    const start = Math.round((time - span / 2) * rate);
    const step = Math.max(6, Math.floor(span * rate / count));
    const values = [];
    for (let i = 0; i < count; i++) {
      const offset = start + i * step;
      let sum = 0, total = 0;
      for (let j = 0; j < step; j += 8) {
        const n = offset + j;
        if (n < 0 || n >= length) continue;
        for (const data of channels) {sum += data[n] * data[n]; total++;}
      }
      const rms = total ? Math.sqrt(sum / total) : 0;
      values.push(rms);
    }
    const smoothed = values.map((level, index) => (
      (values[Math.max(0, index - 2)] * .10) +
      (values[Math.max(0, index - 1)] * .23) + level * .34 +
      (values[Math.min(count - 1, index + 1)] * .23) +
      (values[Math.min(count - 1, index + 2)] * .10)
    ));
    const sorted = [...smoothed].sort((a, b) => a - b);
    const floor = sorted[Math.floor(count * .22)] || 0;
    const scale = Math.max(.035, sorted[Math.floor(count * .93)] - floor, floor * .62);
    return smoothed.map((level, index) => {
      const body = Math.min(1, Math.max(0, (level - floor) / scale));
      const detail = Math.min(1, Math.max(0, values[index] - level) / scale);
      return .024 + .39 * Math.pow(body, 1.55) + .10 * detail;
    });
  }
  function drawLiveWave(time) {
    if (waveCanvas.hidden) return;
    const ctx = waveCanvas.getContext('2d');
    ctx.clearRect(0, 0, waveCanvas.width, waveCanvas.height);
    renderer.drawSignalWave(ctx, waveformAt(time), 0, 5, waveCanvas.width, waveCanvas.height - 10);
  }
  function drawRatioPreview(time) {
    const canvas = el('ratio-preview');
    if (canvas.hidden) return;
    const project = exportProject(time);
    if(project.template==='vinyl'&&project.fx.spin)project.spinOffset=spinOffset;
    if (project.template === 'loop' && wallpaper) {
      const video = wallpaper.video;
      const target = Math.max(0,time - (cut?.start || 0)) % video.duration;
      if (!video.seeking && Math.abs(video.currentTime - target) > (audio.paused ? .002 : .10)) {
        video.currentTime = target;
      }
      if (audio.paused) video.pause();
      else if (video.paused) video.play().catch(() => {});
      if (video.readyState < 2) return;
      project.videoFrame = video;
    }
    renderer.drawFrame(canvas.getContext('2d',{alpha:false}),project,cut ? Math.max(0,time-cut.start) : time,cut ? cut.end-cut.start : state.duration,waveformAt(time));
  }
  function drawTimeline() {
    const ctx = timelineCanvas.getContext('2d');
    ctx.clearRect(0, 0, timelineCanvas.width, timelineCanvas.height);
    const buffer = state.buffer;
    if (!buffer) return;
    const channels = Array.from({length:buffer.numberOfChannels}, (_, i) => buffer.getChannelData(i));
    const count = 440, step = Math.max(1, Math.ceil(buffer.length / count));
    const values = [];
    for (let i = 0; i < count; i++) {
      const start = i * step, end = Math.min(buffer.length, start + step);
      let sum = 0, total = 0;
      for (let n = start; n < end; n += Math.max(1, Math.floor(step / 150))) {
        for (const data of channels) {sum += data[n] * data[n]; total++;}
      }
      values.push(total ? Math.max(.04, Math.min(.98, Math.sqrt(sum / total) * 3.5)) : .04);
    }
    renderer.drawWave(ctx, values, 4, 3, timelineCanvas.width - 8, timelineCanvas.height - 6, ['#9875ff','#7548ea','#9167fc']);
  }
  function rebuildTimeline() {
    const ruler = el('ruler');
    ruler.replaceChildren();
    for (let i = 0; i <= 8; i++) {
      const span = document.createElement('span');
      span.textContent = renderer.timeLabel(state.duration * i / 8);
      ruler.append(span);
    }
    const markers = el('markers');
    markers.replaceChildren();
    state.lyrics.forEach((line, i) => {
      if (line.time >= state.duration) return;
      const end = Math.min(state.duration, state.lyrics[i + 1]?.time ?? state.duration);
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.index = String(i);
      button.style.left = (line.time / state.duration * 100) + '%';
      button.style.width = Math.max(.25, (end - line.time) / state.duration * 100 - .15) + '%';
      button.textContent = line.original;
      button.title = renderer.timeLabel(line.time) + ' ' + line.original + (line.translation ? ' / ' + line.translation : '');
      button.setAttribute('aria-label', '跳至 ' + button.title);
      button.addEventListener('click', () => seek(line.time));
      markers.append(button);
    });
    state.currentLyric = -2;
    sync();
  }
  function sync() {
    const time = scrub?.time ?? safeTime();
    const duration = state.duration;
    const percent = duration ? Math.min(100, time / duration * 100) : 0;
    const label = renderer.timeLabel(time), total = renderer.timeLabel(duration);
    el('time').textContent = label; el('duration').textContent = total;
    el('video-time').textContent = label; el('video-duration').textContent = total;
    el('timeline-time').textContent = clockLabel(time) + '　/　' + clockLabel(duration);
    const slider = el('seek');
    slider.value = time;
    rangePaint(slider);
    el('video-progress-fill').style.width = percent + '%';
    el('playhead').style.left = percent + '%';
    timelineCanvas.style.setProperty('--position', percent + '%');
    updateLyrics(time);
    if (el('ratio-preview').hidden) drawLiveWave(time);
    else drawRatioPreview(time);
  }
  function tick() {
    if (cut && audio.loop && safeTime() < cut.start-.05) seek(cut.start);
    if (cut && safeTime() >= cut.end) {
      if (!audio.loop) audio.pause();
      seek(cut.start);
    }
    sync();
    frameHandle = audio.paused ? 0 : requestAnimationFrame(tick);
  }
  function seek(time) {
    if (!Number.isFinite(time)) return;
    time = Math.max(0, Math.min(state.duration, time));
    try { audio.currentTime = time; } catch { state.pendingTime = time; }
    sync();
  }
  let spinOffset=0,spinHandle=0;
  function easeDisc(){
    cancelAnimationFrame(spinHandle);
    if(el('template').value!=='vinyl'||!el('fx-spin').checked){spinOffset=0;return}
    const start=performance.now(),from=spinOffset,stopping=audio.paused;
    if(!stopping&&!spinOffset&&safeTime()-(cut?.start||0)<.1)return;
    const step=now=>{
      const x=Math.min(1,(now-start)/500);
      spinOffset=stopping?from+.25*(2*x-x*x):from*(1-x*x*(3-2*x))-.5*x*(1-x)**2;
      if(stopping)sync();
      if(x<1)spinHandle=requestAnimationFrame(step);
    };
    spinHandle=requestAnimationFrame(step);
  }
  audio.addEventListener('play',easeDisc);
  audio.addEventListener('pause',easeDisc);
  audio.addEventListener('seeking',()=>{cancelAnimationFrame(spinHandle);spinOffset=0});
  function updatePlaybackButton() {
    const button = el('play');
    const text = audio.paused ? '播放' : '暂停';
    button.textContent = audio.paused ? '▶' : 'Ⅱ';
    button.setAttribute('aria-label', text);
    button.title = text;
    if (!audio.paused && !frameHandle) tick();
    if (audio.paused && frameHandle) { cancelAnimationFrame(frameHandle); frameHandle = 0; sync(); }
  }
  async function togglePlay() {
    if (!audio.paused) { audio.pause(); return; }
    if (audio.ended || safeTime() >= (cut?.end ?? state.duration) - .03 || safeTime() < (cut?.start ?? 0)) seek(cut?.start || 0);
    try { await audio.play(); } catch { notify('无法播放音频，请重新选择本地音频文件。', true); }
  }
  function applyDuration(duration) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    state.duration = duration;
    el('seek').max = String(duration);
    el('audio-details').textContent = '音频 · ' + renderer.timeLabel(duration);
    rebuildTimeline();
  }
  function loadBuffer(source, version) {
    state.buffer = null;
    drawTimeline();
    drawLiveWave(safeTime());
    state.bufferPromise = (async () => {
      try {
        const bytes = source instanceof File ? await source.arrayBuffer() : await (await fetch(source)).arrayBuffer();
        const decodeContext = new OfflineAudioContext(1, 1, 44100);
        const buffer = await decodeContext.decodeAudioData(bytes);
        if (version !== state.audioVersion) return null;
        state.buffer = buffer;
        drawTimeline(); sync();
        return buffer;
      } catch {
        if (version === state.audioVersion) {
          notify('音频可以尝试播放，但离线波形分析未完成。请使用本地音频文件或本地 HTTP 预览。', true);
        }
        return null;
      }
    })();
    return state.bufferPromise;
  }
  const {parseLrc}=SmartLyrics;
  function filePicker(button, input, action) {
    el(button).addEventListener('click', () => el(input).click());
    el(input).addEventListener('change', async event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if(file){
        await action(file);
        tools?.dirty();
        el(input).dispatchEvent(new Event('material-updated'));
      }
    });
  }
  function probeAudio(url) {
    return new Promise((resolve, reject) => {
      const probe = new Audio();
      let timeout, done = false;
      function finish(error) {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        const duration = probe.duration;
        probe.removeAttribute('src');
        if (error) reject(error);
        else if (Number.isFinite(duration) && duration > 0) resolve(duration);
        else reject(new Error('无法读取音频时长。'));
      }
      probe.onloadedmetadata = () => finish();
      probe.onerror = () => finish(new Error('该文件不是可播放的音频。'));
      timeout = setTimeout(() => finish(new Error('读取音频超时。')), 15000);
      probe.preload = 'metadata';
      probe.src = url;
    });
  }
  async function importAudio(file) {
    const attempt = ++state.audioImportVersion;
    let url;
    try {
      let source = file, unlocked = null;
      if (/\.ncm$/i.test(file.name)) {
        notify('正在解密 NCM…');
        unlocked = await Library.ncm(file);
        if (attempt !== state.audioImportVersion) return null;
        source = unlocked.file;
      }
      url = URL.createObjectURL(source);
      const duration = await probeAudio(url);
      if (attempt !== state.audioImportVersion) { URL.revokeObjectURL(url); return null; }
      const version = ++state.audioVersion;
      audio.pause();
      if (state.audioObjectUrl) URL.revokeObjectURL(state.audioObjectUrl);
      state.songId='';state.checkedId='';state.lyricNotice='';
      files.audio = source;
      state.audioObjectUrl = url; state.audioUrl = url;
      state.pendingTime = 0;
      audio.src = url;
      audio.load();
      applyDuration(duration);
      el('audio-name').textContent = source.name;
      state.changed = true;
      notify('音频已替换，正在分析波形。');
      const buffer = await loadBuffer(source, version);
      if (buffer && version === state.audioVersion) notify('音频和波形已就绪。');
      return {file:source,unlocked};
    } catch (error) {
      if (url) URL.revokeObjectURL(url);
      if (attempt === state.audioImportVersion) notify(error.message, true);
      return null;
    }
  }
  async function importCover(file) {
    const version = ++state.coverVersion;
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (version !== state.coverVersion) { URL.revokeObjectURL(url); return; }
      if (state.coverObjectUrl) URL.revokeObjectURL(state.coverObjectUrl);
      files.cover = file;
      state.coverObjectUrl = url; state.coverUrl = url;
      setCover(url);
      el('cover-name').textContent = file.name;
      el('cover-details').textContent = '图片 · ' + image.naturalWidth + ' × ' + image.naturalHeight;
      state.changed = true;
      notify('封面已更新。');
    } catch {
      URL.revokeObjectURL(url);
      if (version === state.coverVersion) notify('无法打开这张图片，请选择 JPG、PNG 或 WebP 格式。', true);
    }
  }
  let backgroundImage = null;
  let poster = null;
  let wallpaper = null;
  const versions = {background:0, poster:0, loop:0};
  async function importImage(file, kind) {
    const version = ++versions[kind];
    const image = new Image();
    image.src = URL.createObjectURL(file);
    try {
      await image.decode();
      if (version !== versions[kind]) return;
      files[kind] = file;
      if (kind === 'poster') poster = image;
      else backgroundImage = image;
      el(kind + '-name').textContent = file.name;
      state.changed = true;
      updateAspect();
      notify(kind === 'poster' ? '海报已更新。' : '背景图片已更新。');
    } catch {
      if (version === versions[kind]) notify('无法打开图片，请选择 JPG、PNG 或 WebP 文件。', true);
    } finally {
      URL.revokeObjectURL(image.src);
    }
  }
  function releaseVideo(video) {
    if (!video) return;
    video.onseeked = null;
    video.pause();
    URL.revokeObjectURL(video.src);
    video.removeAttribute('src');
    video.load();
  }
  function clearVisual(kind) {
    versions[kind]++;
    delete files[kind];
    if (kind === 'loop') tools?.clearSlides();
    if (kind === 'loop') {
      releaseVideo(wallpaper?.video);
      wallpaper = null;
      el('loop-name').textContent = '封面动画';
    } else {
      poster = null;
      el('poster-name').textContent = '使用歌曲封面';
    }
  }
  async function importWallpaper(file) {
    const version = ++versions.loop;
    const video = document.createElement('video');
    video.loop = video.muted = video.playsInline = true;
    video.preload = 'auto';
    try {
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
        video.src = URL.createObjectURL(file);
      });
      if (version !== versions.loop) return;
      if (!Number.isFinite(video.duration) || !video.duration || !video.videoWidth) throw new Error();
      releaseVideo(wallpaper?.video);
      files.loop = file;
      tools?.clearSlides();
      wallpaper = {video, file};
      video.onseeked = () => { if (audio.paused && el('template').value === 'loop') sync(); };
      el('loop-name').textContent = file.name;
      state.changed = true;
      updateAspect();
      notify('视频背景已静音，将随歌曲循环播放。');
    } catch {
      if (version === versions.loop) notify('视频无法播放，请选择有效的 MP4 或 WebM 视频。', true);
    } finally {
      if (wallpaper?.video !== video) releaseVideo(video);
    }
  }

  // Decode in timestamp order, starting a fresh pass at each loop boundary.
  async function* wallpaperFrames({file, video}, count, fps) {
    const {Input, BlobSource, ALL_FORMATS, CanvasSink} = window.Mediabunny;
    const input = new Input({source:new BlobSource(file), formats:ALL_FORMATS});
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !await track.canDecode()) throw new Error('无法解码背景视频，请换用 H.264 MP4。');
      const sink = new CanvasSink(track, {poolSize:2});
      const duration = video.duration;
      const first = await track.getFirstTimestamp();
      let frame = 0;
      while (frame < count) {
        const start = Math.floor((frame / fps + 1e-8) / duration) * duration;
        const end = Math.min(count, Math.ceil((start + duration - 1e-8) * fps));
        const times = [];
        do {
          times.push(Math.max(first, frame / fps - start));
          frame++;
        } while (frame < end);
        for await (const sample of sink.canvasesAtTimestamps(times)) {
          if (!sample) throw new Error('背景视频缺少画面，请更换视频后重试。');
          yield sample.canvas;
        }
      }
    } finally {
      input.dispose();
    }
  }
  function setCover(url) {
    cover.src = url;
    document.documentElement.style.setProperty('--cover-art', 'url("' + url + '")');
  }
  async function importLyrics(file) {
    const version = ++state.lyricVersion;
    try {
      const bytes = await file.arrayBuffer();
      let text = new TextDecoder('utf-8').decode(bytes);
      if (text.includes('\uFFFD')) text = new TextDecoder('gb18030').decode(bytes);
      const result = parseLrc(text);
      if (version !== state.lyricVersion) return;
      delete files.lrc;
      state.lyrics = result.lyrics;
      state.songId=state.songId||result.metadata.songId;
      state.checkedId='';
      updateLyricTimingHint();
      if (result.metadata.ti) el('title').value = result.metadata.ti;
      if (result.metadata.ar) el('artist').value = result.metadata.ar;
      el('lyric-name').textContent = file.name;
      const bilingual = state.lyrics.some(line => line.translation);
      el('lyric-details').textContent = (bilingual ? '双语歌词' : '歌词') + ' · ' + state.lyrics.length + ' 句';
      updateInfo();
      rebuildTimeline();
      state.changed = true;
      notify(state.lyrics.some(line => line.time >= state.duration) ? '歌词已导入，部分时间戳超出当前音频时长。' : '歌词已导入并同步到时间轴。');
    } catch (error) {
      if (version === state.lyricVersion) notify(error.message || '无法读取该歌词文件。', true);
    }
  }
  function reset({confirmReset = true,legacyCover=false} = {}) {
    if (confirmReset && state.changed && !confirm('重新加载演示项目？当前编辑内容将被替换。')) return;
    files = {}; cut = null;
    state.audioVersion++; state.audioImportVersion++; state.coverVersion++; state.lyricVersion++;
    audio.pause();
    if (state.audioObjectUrl) URL.revokeObjectURL(state.audioObjectUrl);
    if (state.coverObjectUrl) URL.revokeObjectURL(state.coverObjectUrl);
    state.audioObjectUrl = state.coverObjectUrl = null;
    state.audioUrl = demo.audio; state.coverUrl = demo.cover;
    state.lyrics = [...demo.lyrics]; state.duration = 32; state.pendingTime = 12;
    audio.src = demo.audio;
    el('speed').value='3'; el('transition').value='fade';
    audio.loop = false; audio.volume = .72;
    el('loop').setAttribute('aria-pressed','false');
    el('volume').value = .72; rangePaint(el('volume'));
    el('title').value = demo.title; el('artist').value = demo.artist;
    el('export-fps').value = '30';
    el('aspect-ratio').value = '16:9';
    MellowFX.reset();
    el('lyric-font').value='default';el('lyric-color').value='#fff3d2';el('lyric-motion').value='none';
    el('classic-layout').value='clean';
    el('template').value = 'classic';
    el('vinyl-style').value = 'plain';
    versions.background++;
    clearVisual('poster');
    clearVisual('loop');
    el('series').value = '日推歌单';
    el('credits').value = '';
    backgroundImage = null;
    el('background-mode').value = 'auto';
    el('background-color').value = '#a487b1';
    el('background-name').textContent = '暂用封面';
    el('framing').value='{}';
    el('blur').value = 32; el('dark').value = 45;
    for (const id of ['show-translation','show-karaoke','show-wave','show-progress']) el(id).checked = true;
    el('audio-name').textContent = 'Summer Echo.wav';
    el('cover-name').textContent = 'cover.png'; el('cover-details').textContent = '示例封面';
    el('lyric-name').textContent = 'Summer Echo.lrc'; el('lyric-details').textContent = '双语歌词 · 8 句';
    if(legacyCover&&location.protocol!=='file:'){
      state.coverUrl='../media/cover.jpg';
      el('cover-name').textContent='cover.jpg';
    }
    setCover(state.coverUrl);
    updateAspect(); updateEffects(); applyDuration(32);
    state.changed = false;
    notify('');
    audio.load();
    loadBuffer(demo.audio, state.audioVersion);
  }

  async function loadLinkedProject() {
    const project = new URLSearchParams(location.search).get('project');
    if (!project) return;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(project)) {
      notify('项目链接无效。', true);
      return;
    }
    notify('正在读取项目素材…');
    const lockedControls = [...document.querySelectorAll('button, input')].filter(control => !control.disabled);
    lockedControls.forEach(control => { control.disabled = true; });
    try {
      const base = new URL('../media/projects/' + project + '/', location.href);
      const response = await fetch(new URL('project.json', base));
      if (!response.ok) throw new Error('未找到这个项目。');
      const manifest = await response.json();
      const [audioFile, coverFile, lyricFile] = await Promise.all(['audio', 'cover', 'lyrics'].map(async key => {
        const name = manifest[key];
        if (typeof name !== 'string' || !name || /[\\/]/.test(name) || name === '..') {
          throw new Error('项目素材名称无效。');
        }
        const asset = await fetch(new URL(encodeURIComponent(name), base));
        if (!asset.ok) throw new Error('无法读取项目素材：' + name);
        const blob = await asset.blob();
        return new File([blob], name, {type: blob.type});
      }));
      if (state.changed) return;
      const imported = await importAudio(audioFile);
      if (!imported || files.audio !== imported.file) throw new Error('项目音频无法打开。');
      await importCover(coverFile);
      await importLyrics(lyricFile);
      if (el('cover-name').textContent !== coverFile.name || el('lyric-name').textContent !== lyricFile.name) {
        throw new Error('部分项目素材无法打开。');
      }
      seek(state.lyrics[0]?.time || 0);
      state.changed = false;
      notify('项目已加载，可以直接试听或导出。');
    } catch (error) {
      notify(error.message || '项目加载失败。', true);
    } finally {
      lockedControls.forEach(control => { control.disabled = false; });
    }
  }

  function chooseFormat() {
    return window.Mediabunny && window.VideoEncoder && window.AudioEncoder ? {extension:'mp4'} : null;
  }
  function exportProject(time) {
    const line=state.lyrics[lyricIndex(time)];
    const framing=MellowFraming.current();
    const fx=MellowFX.settings(cover,state.buffer,time,framing?.motion==='beat'&&el('template').value==='loop');
    return {...titleParts(),framing,fx,lyricStyle:{font:el('lyric-font').value,color:fx.color,
      motion:el('lyric-motion').value,phase:line?Math.max(0,Math.min(1,(time-line.time)/(el('lyric-motion').value==='spring'?.55:.32))):1}, slide:tools?.slideAt(time), template:el('template').value, cover, blur:Number(el('blur').value), dark:Number(el('dark').value),
      classicLayout:el('classic-layout').value,vinylStyle:el('vinyl-style').value,
      poster, credits:el('credits').value.trim(), series:el('series').value.trim(),
      backgroundMode:el('background-mode').value, backgroundColor:el('background-color').value, backgroundImage,
      showTranslation:el('show-translation').checked, showWave:el('show-wave').checked,
      showProgress:el('show-progress').checked, ...lyricsAt(time)};
  }
  function downloadVideo(blob, extension) {
    const title = titleParts().title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 80) || 'music-video';
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url; link.download = title + '.' + extension;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function updateExportDescription(format) {
    const ratio = el('aspect-ratio').value;
    const size = renderer.getSize(ratio);
    const seconds=cut?cut.end-cut.start:state.duration;
    const budget=seconds*((Number(el('export-fps').value)===60?12000000:7000000)+192000)/8388608;
    el('export-description').textContent = '将当前画面与' + (cut ? el('segment').textContent : '整首音频') + '合成为 ' + size.width + ' × ' + size.height + '（' + ratio + '）、' + el('export-fps').value + ' FPS 的 ' + format.extension.toUpperCase() + '。按目标码率估算约 '+budget.toFixed(1)+' MB，实际大小取决于画面。';
  }
  function showExport() {
    if (state.exportJob) { notify('上一项导出正在结束，请稍后再试。'); return; }
    const format = chooseFormat();
    if (!format) { notify('当前浏览器不支持逐帧 MP4 编码，请使用最新版 Chrome 或 Edge。', true); return; }
    updateExportDescription(format);
    el('export-aspect-ratio').value = el('aspect-ratio').value;
    el('export-aspect-ratio').disabled = false;
    el('export-fps').disabled = false;
    el('export-progress').hidden = true;
    el('export-progress').value = 0;
    el('export-start').disabled = false;
    el('export-start').hidden = false;
    el('export-cancel').textContent = '取消';
    el('export-dialog').showModal();
  }
  async function startExport(task) {
    const queued = typeof task === 'function';
    const format = chooseFormat();
    if (!format || state.exportJob) {
      if (queued) throw Error('当前浏览器无法编码 MP4');
      return;
    }
    const fps = Number(el('export-fps').value);
    el('export-start').disabled = true;
    el('export-aspect-ratio').disabled = true;
    el('export-fps').disabled = true;
    el('export-progress').hidden = false;
    el('export-progress').value = 0;
    el('export-description').textContent = '正在准备歌曲与画面…';
    const job = {cancelled:false, output:null};
    state.exportJob = job;
    try {
      let buffer = state.buffer || await state.bufferPromise;
      const offset = cut?.start || 0;
      if (cut && buffer) {
        const start = Math.round(offset * buffer.sampleRate);
        const length = Math.min(buffer.length,Math.round(cut.end * buffer.sampleRate)) - start;
        const part = new AudioBuffer({length,sampleRate:buffer.sampleRate,numberOfChannels:buffer.numberOfChannels});
        for(let ch=0;ch<buffer.numberOfChannels;ch++) part.copyToChannel(buffer.getChannelData(ch).subarray(start,start+length),ch);
        buffer = part;
      }
      if (job.cancelled) return;
      if (!buffer) throw new Error('音频分析失败，无法导出。请重新导入音频。');
      if (!cover.complete || !cover.naturalWidth) await cover.decode();
      if (job.cancelled) return;
      audio.pause();

      const {AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output} = window.Mediabunny;
      const canvas = document.createElement('canvas');
      const size = renderer.getSize(el('aspect-ratio').value);
      canvas.width = size.width;
      canvas.height = size.height;
      const drawing = canvas.getContext('2d', {alpha:false});
      const duration = buffer.duration;
      const frameCount = Math.ceil(duration * fps);
      if (el('template').value === 'loop' && wallpaper) {
        job.frames = wallpaperFrames(wallpaper, frameCount, fps);
      }
      const target = new BufferTarget();
      const output = new Output({
        format: new Mp4OutputFormat({fastStart:'in-memory'}),
        target
      });
      job.output = output;
      let encodedFrames = 0, encodedBytes = 0;
      const videoSource = new CanvasSource(canvas, {
        codec:'avc',
        bitrate:fps === 60 ? 12000000 : 7000000,
        fullCodecString:fps === 60 ? 'avc1.42002a' : 'avc1.420028',
        latencyMode:'quality',
        keyFrameInterval:2,
        onEncodedPacket:packet => {encodedFrames++;encodedBytes+=packet.data.byteLength;}
      });
      output.addVideoTrack(videoSource, {frameRate:fps});
      const audioSource = new AudioBufferSource({
        codec:'aac',
        bitrate:192000,
        transform:{numberOfChannels:Math.min(2, buffer.numberOfChannels)}
      });
      output.addAudioTrack(audioSource);
      await output.start();

      el('export-description').textContent = '正在编码完整音轨…';
      await audioSource.add(buffer);
      audioSource.close();
      const encodeStart=performance.now();
      for (let frame = 0; frame < frameCount; frame++) {
        if (job.cancelled) return;
        const time = frame / fps;
        const project = exportProject(time + offset);
        if (job.frames) {
          const result = await job.frames.next();
          if (job.cancelled) return;
          if (result.done) throw new Error('背景视频解码提前结束。');
          project.videoFrame = result.value;
        }
        renderer.drawFrame(drawing, project, time, duration, waveformAt(time + offset));
        await videoSource.add(time, 1 / fps, {keyFrame: frame % (fps * 2) === 0});
        if (frame % 8 === 0 || frame === frameCount - 1) {
          el('export-progress').value = (frame + 1) / frameCount;
          el('export-description').textContent = '逐帧编码 ' + (frame + 1) + ' / ' + frameCount + ' 帧 · ' + renderer.timeLabel(time) + ' / ' + renderer.timeLabel(duration);
          const elapsed=(performance.now()-encodeStart)/1000;
          if(elapsed>.5&&encodedFrames>0){
            const rate=encodedFrames/elapsed;
            const mb=(encodedBytes*frameCount/encodedFrames+duration*24000)/1048576;
            el('export-description').textContent+=' · '+rate.toFixed(1)+' 帧/秒 · 剩余约 '+renderer.timeLabel(Math.ceil((frameCount-encodedFrames)/rate))+' · 预计 '+mb.toFixed(1)+' MB';
          }
          if (queued) task(el('export-description').textContent);
          if (globalThis.scheduler?.yield) await scheduler.yield();
          else await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      if (job.cancelled) return;
      videoSource.close();
      el('export-description').textContent = '正在封装并校验 MP4…';
      await output.finalize();
      if (job.cancelled) return;
      if (encodedFrames !== frameCount) throw new Error('导出未生成完整的视频帧，请重新导出。');
      if (!target.buffer?.byteLength) throw new Error('导出没有产生有效的视频文件。');

      const blob = new Blob([target.buffer], {type:'video/mp4'});
      if (queued) return blob;
      downloadVideo(blob, 'mp4');
      el('export-progress').value = 1;
      el('export-description').textContent = 'MP4 已生成 · ' + fps + ' FPS · ' + encodedFrames + ' 帧（' + (blob.size / 1048576).toFixed(1) + ' MB）';
      el('export-start').hidden = true;
      el('export-cancel').textContent = '关闭';
      notify('音乐视频已导出。');
    } catch (error) {
      if (queued && !job.cancelled) throw error;
      if (!job.cancelled && el('export-dialog').open) {
        el('export-description').textContent = error.message || '视频编码失败，请重新导出。';
        el('export-cancel').textContent = '关闭';
      }
    } finally {
      await job.frames?.return().catch(()=>{});
      if (job.output && !['finalized','canceled'].includes(job.output.state)) {
        await job.output.cancel().catch(() => {});
      }
      if (state.exportJob === job) {
        state.exportJob = null;
        el('export-start').disabled = false;
        el('export-aspect-ratio').disabled = false;
        el('export-fps').disabled = false;
      }
    }
  }
  function cancelExport() {
    const job = state.exportJob;
    if (job) {
      job.cancelled = true;
      if (job.output && !['finalized','canceled'].includes(job.output.state)) {
        job.output.cancel().catch(() => {});
      }
    }
    el('export-dialog').close();
  }

  filePicker('choose-audio', 'file-audio', async file => {
    const imported = await importAudio(file);
    if (!imported || files.audio !== imported.file) return;
    cut = null;
    tools.segment();
    tools.retime();
    const ncm = imported.unlocked || {};
    const tags = await Library.metadata(imported.file).catch(()=>null);
    if (files.audio !== imported.file) return;
    state.songId=SmartLyrics.savedId(imported.file)||tags?.songId||SmartLyrics.detectId(file.name);
    if (tags || ncm.title || ncm.cover) {
      const title = ncm.title || tags?.title || el('title').value;
      const artist = ncm.artist || tags?.artist || el('artist').value;
      el('title').value = title;
      el('artist').value = artist;
      tools.album = ncm.album || tags?.album || '';
      const cover = ncm.cover || tags?.cover;
      if (cover || !files.cover || files.cover.name === "自动封面.jpg") await importCover(cover || await Library.sleeve(title,artist));
    }
    if(!state.lyrics.length||el('lyric-name').textContent==='Summer Echo.lrc'||confirm('替换歌曲时，是否清除当前歌词并自动匹配新歌？取消可保留当前歌词。')){
      delete files.lrc;
      tools.setLyrics([]);
      if(tags || ncm.title) tools.assist(true);
    }
    updateInfo();
  });
  filePicker('choose-cover', 'file-cover', importCover);
  for (const kind of ['background','poster']) {
    filePicker('choose-' + kind, 'file-' + kind, file => importImage(file, kind));
  }
  filePicker('choose-loop', 'file-loop', importWallpaper);
  el('clear-visual').addEventListener('click', () => {
    clearVisual(el('template').value);
    state.changed = true;
    updateAspect();
  });
  el('background-mode').addEventListener('change', () => {state.changed = true; updateAspect();});
  el('background-color').addEventListener('input', () => {state.changed = true; sync();});
  filePicker('choose-lyric', 'file-lyric', async file=>{
    const old=state.lyrics;
    await importLyrics(file);
    if(state.lyrics!==old)tools.assist(true);
  });
  for (const id of ['title','artist','credits','series']) el(id).addEventListener('input', () => {state.changed = true; updateInfo();});
  for (const id of ['blur','dark','show-translation','show-karaoke','show-wave','show-progress']) el(id).addEventListener('input', () => {state.changed = true; updateEffects(); sync();});
  el('play').addEventListener('click', togglePlay);
  el('seek').addEventListener('input', event => seek(Number(event.target.value)));
  el('previous').addEventListener('click', () => {
    const index = lyricIndex(Math.max(0, safeTime() - .3));
    seek(index >= 0 ? state.lyrics[index].time : 0);
  });
  el('next').addEventListener('click', () => {
    const index = lyricIndex(safeTime());
    seek(Math.min(state.duration, state.lyrics[index + 1]?.time ?? state.duration));
  });
  // Preview without seeking the decoder or saving the project on every pointer move.
  const timeline = timelineCanvas.closest('.timeline');
  const head = el('playhead');
  function scrubTime(x) {
    const box = timelineCanvas.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - box.left - scrub.offset) / box.width)) * state.duration;
  }
  timeline.addEventListener('pointerdown', event => {
    if (scrub || !event.isPrimary || event.button !== 0 || !state.duration ||
        !event.target.closest('.timeline-track,#ruler')) return;
    event.preventDefault();
    timeline.setPointerCapture(event.pointerId);
    const marker = event.target.closest('#markers button');
    const delta = event.clientX - head.getBoundingClientRect().left;
    const offset = event.target === head || (marker && Math.abs(delta) <= 10) ? delta : 0;
    scrub = {id:event.pointerId, offset, resume:!audio.paused, version:state.audioVersion,
      marker, startX:event.clientX, moved:false};
    scrub.time = marker ? safeTime() : scrubTime(event.clientX);
    audio.pause();
    timeline.classList.add('scrubbing');
    sync();
  });
  timeline.addEventListener('pointermove', event => {
    if (event.pointerId !== scrub?.id) return;
    if (scrub.marker && !scrub.moved && Math.abs(event.clientX - scrub.startX) < 4) return;
    scrub.moved = true;
    scrub.time = scrubTime(event.clientX);
    if (!scrub.frame) scrub.frame = requestAnimationFrame(() => {
      scrub.frame = 0;
      sync();
    });
  });
  function finishScrub(event) {
    if (!scrub || (event.pointerId != null && event.pointerId !== scrub.id)) return;
    const {resume, version, frame, marker, moved, startX} = scrub;
    // Capture routes pointer clicks to the timeline. Keep keyboard clicks on the buttons.
    const tap = marker && !moved && Math.abs(event.clientX - startX) < 4;
    const target = event.type === 'pointerup' ? scrubTime(event.clientX) : null;
    cancelAnimationFrame(frame);
    scrub = null;
    timeline.classList.remove('scrubbing');
    if (version !== state.audioVersion) { sync(); return; }
    if (target !== null && tap) marker.click();
    else if (target !== null) seek(target);
    else sync();
    if (resume && audio.paused && (target === null || target < state.duration)) togglePlay();
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) timeline.addEventListener(type,finishScrub);
  window.addEventListener('blur',finishScrub);
  el('volume').addEventListener('input', event => {audio.volume = Number(event.target.value); rangePaint(event.target);});
  el('loop').addEventListener('click', () => { audio.loop = !audio.loop; el('loop').setAttribute('aria-pressed',String(audio.loop)); });
  el('fullscreen').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await preview.requestFullscreen();
    } catch { notify('当前浏览器未允许全屏预览。',true); }
  });
  el('reset').addEventListener('click', () => tools.leave('./?demo=1'));
  el('export-aspect-ratio').replaceChildren(...Array.from(el('aspect-ratio').options, option => option.cloneNode(true)));
  el('aspect-ratio').addEventListener('change', () => {state.changed = true; updateAspect();});
  el('lyric-color').addEventListener('input',()=>{el('fx-theme').checked=false});
  for(const id of ['lyric-font','lyric-motion','lyric-color'])el(id).addEventListener('input',updateAspect);
  for (const id of ['template', 'vinyl-style','classic-layout']) {
    el(id).addEventListener('change', () => {state.changed = true; updateAspect();});
  }
  el('export').addEventListener('click', showExport);
  el('export-aspect-ratio').addEventListener('change', () => {
    el('aspect-ratio').value = el('export-aspect-ratio').value;
    state.changed = true;
    updateAspect();
    const format = chooseFormat();
    if (format && !state.exportJob) updateExportDescription(format);
  });
  el('export-fps').addEventListener('change', () => {
    updateInfo();
    const format = chooseFormat();
    if (format && !state.exportJob) updateExportDescription(format);
  });
  el('export-start').addEventListener('click', startExport);
  el('export-cancel').addEventListener('click', cancelExport);
  el('export-dialog').addEventListener('cancel', event => {event.preventDefault(); cancelExport();});

  audio.addEventListener('loadedmetadata', () => {
    applyDuration(audio.duration);
    if (state.pendingTime !== null) {
      const time = state.pendingTime;
      state.pendingTime = null;
      seek(time);
    }
  });
  audio.addEventListener('error', () => notify('无法读取当前音频，请替换为可播放的音乐文件。', true));
  MellowFraming.init(()=>{state.changed=true;updateAspect()});
  MellowFX.init(()=>{state.changed=true;updateEffects();updateAspect()});
  cover.addEventListener('load',()=>{MellowFX.sample(cover);sync()});
  for (const event of ['play','pause','ended']) audio.addEventListener(event, updatePlaybackButton);
  for (const event of ['timeupdate','seeked']) audio.addEventListener(event, sync);
  reset({confirmReset:false});
  const params = new URLSearchParams(location.search);
  if (['vinyl','poster','loop'].includes(params.get('template'))) {
    el('template').value = params.get('template');
    if (params.get('style') === 'mist') el('vinyl-style').value = 'mist';
    updateAspect();
  }
  if(!params.has('id')&&!params.has('engine')&&params.has('look')){
    const tile=[...document.querySelectorAll('[data-look]')].find(b=>b.dataset.look===params.get('look'));
    tile?.click();
  }
  tools = window.createEditor({el,state,params,reset,loadLinkedProject,importAudio,importCover,importLyrics,importImage,importWallpaper,clearVisual,
    seek,safeTime,togglePlay,updateAspect,updateEffects,rebuildTimeline,clockLabel,parseLrc,notify,titleParts,exportProject,waveformAt,startExport,cancelExport,
    get files(){return files}, get cut(){return cut}, set cut(value){cut=value}, get video(){return wallpaper?.video}});
  tools.init().then(()=>{
    if(!params.has('engine'))window.mountWorkspace({state,params,exportProject,safeTime,seek,tools,
      refresh(){state.changed=true;updateEffects();updateAspect();tools.dirty()}});
  });
})();


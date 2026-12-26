(() => {
  'use strict';
  const W = 1920;
  const H = 1080;
  const sizes = {
    '16:9':{width:1920,height:1080},
    '9:16':{width:1080,height:1920},
    '4:3':{width:1440,height:1080},
    '3:4':{width:1080,height:1440}
  };
  function getSize(ratio) { return sizes[ratio] || sizes['16:9']; }
  const font = '"Yu Gothic","Microsoft YaHei","Segoe UI",sans-serif';

  function coverImage(ctx, image, x, y, width, height) {
    const sourceWidth = image.naturalWidth || image.videoWidth || image.width;
    const sourceHeight = image.naturalHeight || image.videoHeight || image.height;
    const ratio = Math.max(width / sourceWidth, height / sourceHeight);
    const iw = sourceWidth * ratio;
    const ih = sourceHeight * ratio;
    ctx.drawImage(image, x + (width - iw) / 2, y + (height - ih) / 2, iw, ih);
  }

  function pathRound(ctx, x, y, w, h, radius) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
  }

  function fitText(ctx, text, x, y, maxWidth) {
    let fit = text || '';
    if (ctx.measureText(fit).width > maxWidth) {
      const chars = Array.from(fit);
      while (chars.length && ctx.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
      fit = chars.join('') + '…';
    }
    ctx.fillText(fit, x, y, maxWidth);
    return fit;
  }

  function drawHighlightedText(ctx, text, x, y, maxWidth, progress) {
    ctx.fillStyle = progress == null ? '#fff' : '#ffffff8c';
    const fit = fitText(ctx,text,x,y,maxWidth);
    if (progress == null || progress <= 0 || !fit) return;
    const chars = Array.from(fit);
    const count = Array.from(text).length;
    const position = Math.min(chars.length,progress * count);
    const complete = Math.floor(position);
    const prefix = chars.slice(0,complete).join('');
    const totalWidth = ctx.measureText(fit).width;
    const filledWidth = Math.min(totalWidth,ctx.measureText(prefix).width + (position - complete) * ctx.measureText(chars[complete] || '').width);
    const left = ctx.textAlign === 'center' ? x - totalWidth / 2 : x;
    ctx.save();
    ctx.beginPath(); ctx.rect(left,y - ctx.canvas.height,filledWidth,ctx.canvas.height * 2); ctx.clip();
    ctx.fillStyle = '#fff3d2';
    ctx.fillText(fit,x,y,maxWidth);
    ctx.restore();
  }

  function drawWave(ctx, values, x, y, width, height, colors = ['#fff4ef', '#e3b4ec', '#b7d8ff']) {
    const gap = width / values.length;
    const barWidth = Math.max(1.4, gap * 0.58);
    const gradient = ctx.createLinearGradient(0, y, 0, y + height);
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(.54, colors[1]);
    gradient.addColorStop(1, colors[2]);
    ctx.fillStyle = gradient;
    for (let i = 0; i < values.length; i++) {
      const size = Math.max(2, Math.min(height, values[i] * height));
      pathRound(ctx, x + i * gap + (gap - barWidth) / 2, y + (height - size) / 2, barWidth, size, barWidth / 2);
      ctx.fill();
    }
  }

  function drawSignalWave(ctx, values, x, y, width, height) {
    ctx.save();
    const gap = width / values.length;
    const lineWidth = Math.max(1, gap * .28);
    const center = y + height / 2;
    for (let i = 0; i < values.length; i++) {
      const value = Math.min(1, Math.max(0, values[i]));
      const size = Math.max(height * .018, value * height);
      ctx.fillStyle = `rgba(249,248,255,${Math.min(.96, .55 + value * 1.15)})`;
      pathRound(ctx, x + i * gap + (gap - lineWidth) / 2, center - size / 2, lineWidth, size, lineWidth / 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function timeLabel(seconds) {
    seconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const t = Math.floor(seconds);
    const m = Math.floor(t / 60);
    const s = t % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  const background = {cover:null, ready:false, blur:null, dark:null, canvas:null};
  function getBackground(project, width, height) {
    const {backgroundMode, backgroundImage, backgroundColor, blur, dark} = project;
    const cover = backgroundMode === 'image' && backgroundImage ? backgroundImage : project.cover;
    const style = backgroundMode === 'solid' ? backgroundColor : backgroundMode;
    const ready = !!(cover?.complete && cover.naturalWidth);
    if (background.canvas && background.style === style && background.cover === cover?.src && background.ready === ready && background.blur === blur && background.dark === dark && background.canvas.width === width && background.canvas.height === height) return background.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const back = canvas.getContext('2d', {alpha:false});
    back.fillStyle = backgroundMode === 'solid' ? backgroundColor : '#292b54';
    back.fillRect(0, 0, width, height);
    if (ready && backgroundMode !== 'solid') {
      back.save();
      const radius = blur * width / 960;
      back.filter = 'blur(' + radius + 'px)';
      if (backgroundMode === 'auto') {
        coverImage(back, cover, -width * .2, -height * .22, width * 1.4, height * 1.44);
      } else {
        const pad = 2 * radius;
        coverImage(back, cover, -pad, -pad, width + pad * 2, height + pad * 2);
      }
      back.restore();
    }
    if (backgroundMode === 'auto') {
      const shade = back.createLinearGradient(0, 0, width, height);
      shade.addColorStop(0, 'rgba(26,35,89,.27)');
      shade.addColorStop(.4, 'rgba(52,43,92,.27)');
      shade.addColorStop(1, 'rgba(22,43,88,.53)');
      back.fillStyle = shade;
      back.fillRect(0, 0, width, height);
    }
    back.fillStyle = 'rgba(11,12,32,' + dark / 100 * .72 + ')';
    back.fillRect(0, 0, width, height);
    Object.assign(background, {cover:cover?.src, style, ready, blur, dark, canvas});
    return canvas;
  }

  function drawAlbum(ctx, cover, x, y, size, radius) {
    ctx.save();
    ctx.shadowColor = '#12163aaa'; ctx.shadowBlur = size * .058; ctx.shadowOffsetY = size * .036;
    ctx.fillStyle = '#bcb8dc';
    pathRound(ctx, x, y, size, size, radius); ctx.fill();
    ctx.shadowColor = 'transparent';
    pathRound(ctx, x, y, size, size, radius); ctx.clip();
    if (cover?.complete && cover.naturalWidth) coverImage(ctx, cover, x, y, size, size);
    ctx.restore();
    ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff77';
    pathRound(ctx, x, y, size, size, radius); ctx.stroke();
  }

  function drawStackedFrame(ctx, project, time, duration, values) {
    const {cover, title, subtitle, artist, blur, dark, showTranslation, showWave, showProgress, previous, current, translation, next, highlight} = project;
    const width = ctx.canvas.width, height = ctx.canvas.height;
    const center = width / 2, margin = width * .083, textWidth = width - 2 * margin;
    ctx.save();
    ctx.drawImage(getBackground(project, width, height), 0, 0);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f4eafbb0';
    ctx.font = '500 ' + Math.round(width * .018) + 'px Arial,sans-serif';
    ctx.fillStyle = '#f9b7db';
    ctx.beginPath(); ctx.arc(margin + 5,height * .04,5,0,Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f4eafbb0';
    ctx.fillText('NOW PLAYING',margin + 21,height * .04);
    ctx.textAlign = 'right';
    ctx.fillText('STEREO   /   MUSIC VIDEO',width - margin,height * .04);

    const artSize = Math.min(width * .70,height * .40);
    const artY = height * .082;
    drawAlbum(ctx,cover,center - artSize / 2,artY,artSize,Math.max(12,width * .018));

    ctx.textAlign = 'center';
    let y = artY + artSize + height * .047;
    const titleSize = Math.min(width * .068,height * .05);
    const subtitleSize = Math.min(width * .041,height * .03);
    const artistSize = Math.min(width * .027,height * .022);
    ctx.fillStyle = '#fff'; ctx.font = '750 ' + titleSize + 'px ' + font;
    fitText(ctx,title,center,y,textWidth); y += titleSize * .88;
    if (subtitle) {
      ctx.fillStyle = '#f2e6f6'; ctx.font = '650 ' + subtitleSize + 'px Arial,sans-serif';
      fitText(ctx,subtitle,center,y,textWidth); y += subtitleSize * 1.10;
    }
    ctx.fillStyle = '#f8eafaad'; ctx.font = '600 ' + artistSize + 'px ' + font;
    fitText(ctx,artist,center,y,textWidth); y += height * .034;

    const neighborSize = Math.min(width * .026,height * .021);
    const currentSize = Math.min(width * .05,height * .036);
    const translationSize = Math.min(width * .033,height * .026);
    ctx.fillStyle = '#f5effa7a'; ctx.font = neighborSize + 'px ' + font;
    fitText(ctx,previous,center,y,textWidth); y += currentSize * .98;
    ctx.font = '650 ' + currentSize + 'px ' + font;
    drawHighlightedText(ctx,current,center,y,textWidth,highlight); y += currentSize * .88;
    if (showTranslation) {
      ctx.fillStyle = '#f9d4e9'; ctx.font = translationSize + 'px ' + font;
      fitText(ctx,translation,center,y,textWidth); y += translationSize * 1.22;
    }
    ctx.fillStyle = '#f5effa7a'; ctx.font = neighborSize + 'px ' + font;
    fitText(ctx,next,center,y,textWidth);

    const progressY = height * (height / width > 1.5 ? .865 : .895);
    const waveHeight = Math.min(width * .079,height * .072);
    if (showWave) {
      const waveY = Math.max(y + neighborSize * 1.05, progressY - waveHeight - height * .025);
      drawSignalWave(ctx,values,margin,waveY,textWidth,Math.min(waveHeight,progressY - waveY - height * .012));
    }
    if (showProgress) {
      const position = duration ? Math.min(1,Math.max(0,time / duration)) : 0;
      const barHeight = Math.max(4,width * .005);
      ctx.fillStyle = '#ebdcfa55'; pathRound(ctx,margin,progressY,textWidth,barHeight,barHeight / 2); ctx.fill();
      if (position > 0) {ctx.fillStyle = '#fff2f7'; pathRound(ctx,margin,progressY,textWidth * position,barHeight,barHeight / 2); ctx.fill();}
      ctx.fillStyle = '#f5effcdf'; ctx.font = '500 ' + Math.round(width * .020) + 'px Arial,sans-serif';
      ctx.textAlign = 'left'; ctx.fillText(timeLabel(time),margin,progressY + height * .024);
      ctx.textAlign = 'right'; ctx.fillText(timeLabel(duration),width-margin,progressY + height * .024);
    }
    ctx.restore();
  }

  function circle(ctx, x, y, radius, color) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawTurntable(ctx, cover, x, y, radius, time) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(radius / 200, radius / 200);
    circle(ctx, 0, 5, 201, '#17132338');
    circle(ctx, 0, 0, 200, '#110f17');
    circle(ctx, 0, 0, 193, '#514954');
    ctx.save();
    ctx.clip();
    // Derive rotation from song time so seeking and offline encoding agree.
    ctx.rotate(time * Math.PI / 6);
    if (cover.complete && cover.naturalWidth) coverImage(ctx, cover, -193, -193, 386, 386);
    ctx.restore();
    circle(ctx, 0, 0, 8, '#17151b');
    circle(ctx, -1, -1, 5, '#ded9e1');

    // Fixed chrome arm, with a counterweight and perforated headshell.
    ctx.save();
    ctx.translate(219, -179);
    ctx.rotate(.74);
    const metal = ctx.createLinearGradient(-27, 0, 27, 0);
    ['#16141b','#9996a0','#fff','#66616c','#16141b'].forEach((color, i) => metal.addColorStop(i / 4, color));
    ctx.fillStyle = metal;
    ctx.fillRect(-14, -61, 28, 67);
    circle(ctx, 0, 0, 34, '#17141d');
    circle(ctx, 0, 0, 30, metal);
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(219, -179);
    ctx.bezierCurveTo(139, -112, 179, -8, 71, 10);
    for (const [width, color] of [[14,'#19161f'],[10,'#78727e'],[5,'#fffaf7']]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
    circle(ctx, 219, -179, 12, '#211f26');
    circle(ctx, 216, -182, 5, '#e8e6ee');
    ctx.translate(52, 15);
    ctx.rotate(-.28);
    ctx.fillStyle = '#17151d';
    pathRound(ctx, -31, -13, 63, 28, 5);
    ctx.fill();
    ctx.fillStyle = '#9f9ba3';
    ctx.fillRect(-30, -11, 9, 24);
    for (let i = -14; i <= 24; i += 7) {
      for (const row of [-6, 1, 8]) circle(ctx, i, row, 1.8, '#625e69');
    }
    ctx.restore();
  }

  function vinylControls(ctx, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 40, 0, Math.PI * 2);
    ctx.stroke();
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.scale(sign, 1);
      pathRound(ctx, 5, -18, 10, 36, 3);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(89, -14);
      ctx.lineTo(112, 0);
      ctx.lineTo(89, 14);
      ctx.fill();
      ctx.fillRect(112, -14, 3, 28);
      ctx.restore();
    }
    ctx.restore();
  }

  let vinylBackdrop;
  function drawVinyl(ctx, project, time, duration, values) {
    const {width, height} = ctx.canvas;
    const {cover, dark, title, subtitle, artist, current, translation, highlight} = project;
    const mist = project.vinylStyle === 'mist';
    const portrait = height > width;
    const center = width * (portrait ? .5 : .715);
    const column = width * (portrait ? .86 : .445);
    const unit = Math.min(height / 1080, column / 800);
    const wideMist = mist && !portrait;
    const discY = height * (wideMist ? .527 : .465);
    const radius = wideMist ? Math.min(height * .232, width * .136)
      : Math.min(height * (portrait ? .16 : .184), column * .30);
    const base = mist ? null : getBackground(project, width, height);
    // Reuse the tinted cover and sleeve until artwork or effects change.
    if (vinylBackdrop?.base !== base || vinylBackdrop.cover !== cover.src || vinylBackdrop.ready !== cover.complete ||
        vinylBackdrop.canvas.width !== width || vinylBackdrop.canvas.height !== height ||
        vinylBackdrop.showProgress !== project.showProgress) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const back = canvas.getContext('2d');
      if (mist) {
        back.fillStyle = '#ccbac5';
        back.fillRect(0, 0, width, height);
        if (cover.complete && cover.naturalWidth) {
          back.globalAlpha = .29;
          coverImage(back, cover, 0, 0, width, height);
          back.globalAlpha = 1;
        }
        const wash = back.createLinearGradient(0, 0, 0, height);
        wash.addColorStop(0, '#70516442');
        wash.addColorStop(.45, '#ffe1e954');
        wash.addColorStop(1, '#54364f66');
        back.fillStyle = wash;
        back.fillRect(0, 0, width, height);
      } else if (project.backgroundMode === 'auto') {
        back.drawImage(base, 0, 0, 1, 1);
        back.drawImage(canvas, 0, 0, 1, 1, 0, 0, width, height);
        back.globalAlpha = .24;
        back.drawImage(base, 0, 0);
        back.globalAlpha = 1;
        back.fillStyle = 'rgba(209,171,208,' + (.42 - dark * .003) + ')';
        back.fillRect(0, 0, width, height);
      } else {
        back.drawImage(base, 0, 0);
      }
      if (!portrait && cover.naturalWidth) {
        const maxHeight = mist && project.showProgress ? .70 : .87;
        const scale = Math.min(width * .39 / cover.naturalWidth, height * maxHeight / cover.naturalHeight);
        const w = cover.naturalWidth * scale, h = cover.naturalHeight * scale;
        back.shadowColor = '#24122966';
        back.shadowBlur = mist ? 0 : 25;
        back.shadowOffsetX = mist ? 9 : 0;
        back.shadowOffsetY = mist ? 11 : 16;
        const sleeveY = mist && project.showProgress ? .465 : .5;
        back.drawImage(cover, width * (mist ? .236 : .254) - w / 2, height * sleeveY - h / 2, w, h);
      }
      vinylBackdrop = {base, canvas, cover:cover.src, ready:cover.complete, showProgress:project.showProgress};
    }
    ctx.save();
    ctx.drawImage(vinylBackdrop.canvas, 0, 0);
    drawTurntable(ctx, cover, center, discY, radius, time);
    if (mist) {
      ctx.shadowColor = '#44293b99';
      ctx.shadowBlur = 7;
      ctx.shadowOffsetY = 2;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    const heading = subtitle ? title + ' / ' + subtitle : title;
    ctx.font = (mist ? 'normal ' : 'bold ') + 79 * unit + 'px Georgia, "Yu Mincho", serif';
    ctx.fillText(heading, center, height * (wideMist ? .092 : .109), column);
    ctx.font = 'bold ' + 44 * unit + 'px Georgia, ' + font;
    ctx.fillText(artist, center, height * .19, column);
    if (project.showWave) {
      const middle = Math.floor(values.length / 2);
      const bars = Array.from({length:13}, (_, i) => {
        const level = values[middle + i - 6];
        return Math.min(1, .24 + Math.sqrt(level) * 1.35) * (1 - Math.abs(i - 6) / 7);
      });
      const waveX = wideMist ? width * .497 : center;
      const waveY = height * (wideMist ? .61 : .249);
      const waveWidth = wideMist ? width * .073 : 76 * unit;
      const waveHeight = wideMist ? height * .096 : 44 * unit;
      drawWave(ctx, bars, waveX - waveWidth / 2, waveY - waveHeight / 2, waveWidth, waveHeight, ['white','white','white']);
    }
    ctx.textAlign = mist ? 'center' : 'left';
    const left = center - column / 2;
    const lyricsX = mist ? center : left;
    const lyricsY = height * (wideMist ? .835 : portrait ? .704 : .696);
    function lyricFont(text, size) {
      ctx.font = 'bold ' + size * unit + 'px ' + font;
      const factor = Math.min(1, column / Math.max(1, ctx.measureText(text).width));
      ctx.font = 'bold ' + size * unit * factor + 'px ' + font;
    }
    lyricFont(current, mist ? 49 : 39);
    drawHighlightedText(ctx, current, lyricsX, lyricsY, column, highlight);
    if (project.showTranslation) {
      lyricFont(translation, mist ? 39 : 33);
      ctx.fillStyle = '#fffafa';
      ctx.fillText(translation, lyricsX, lyricsY + height * .059, column);
    }
    if (project.showProgress) {
      const y = height * (wideMist ? .861 : .825);
      const barWidth = wideMist ? width * .39 : column;
      const barX = wideMist ? width * .041 : left;
      const played = barWidth * Math.min(1, time / (duration || 1));
      ctx.fillStyle = '#ffffff55';
      ctx.fillRect(barX, y, barWidth, 5);
      ctx.fillStyle = '#fff';
      ctx.fillRect(barX, y, played, 5);
      circle(ctx, barX + played, y + 2, 9 * unit, '#fff');
      vinylControls(ctx, barX + barWidth / 2, height * (wideMist ? .93 : .902), unit);
    }
    ctx.restore();
  }

  function lyricLine(ctx, text, x, y, width, size, progress) {
    ctx.font = 'bold ' + size + 'px ' + font;
    const fit = Math.min(1, width / (ctx.measureText(text).width || 1));
    ctx.font = 'bold ' + size * fit + 'px ' + font;
    drawHighlightedText(ctx, text, x, y, width + 1, progress);
  }

  function drawPoster(ctx, project, time, duration, values) {
    const {width:w, height:h} = ctx.canvas;
    const vertical = h > w;
    const art = project.poster || project.cover;
    const unit = Math.min(w, h);
    const cardH = vertical ? Math.min(.49 * h, .87 * w) : .84 * h;
    const cardW = Math.min(.71 * cardH, w * (vertical ? .68 : .36));
    const x = vertical ? (w - cardW) / 2 : .92 * w - cardW;
    const y = vertical ? .058 * h : .08 * h;
    const left = .083 * w;
    const textW = vertical ? w - 2 * left : x - left - .045 * w;
    ctx.save();
    ctx.drawImage(getBackground({...project,cover:art},w,h),0,0);
    ctx.shadowColor = '#10142866';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 13;
    pathRound(ctx,x,y,cardW,cardH,unit * .019);
    ctx.fillStyle = '#35334d';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.shadowColor = 'transparent';
    if (art.complete && art.naturalWidth) coverImage(ctx,art,x,y,cardW,cardH);
    const shade = ctx.createLinearGradient(0,y + cardH * .64,0,y + cardH);
    shade.addColorStop(0,'#15112800');
    shade.addColorStop(1,'#151128ac');
    ctx.fillStyle = shade;
    ctx.fillRect(x,y,cardW,cardH);
    if (project.showWave) drawSignalWave(ctx,values,x + .13 * cardW,y + .783 * cardH,.74 * cardW,.085 * cardH);
    if (project.showProgress) {
      const bar = cardW * .58;
      const start = x + (cardW - bar) / 2;
      const pos = bar * Math.min(1,time / (duration || 1));
      ctx.fillStyle = '#ffffff66';
      ctx.fillRect(start,y + .886 * cardH,bar,3);
      ctx.fillStyle = '#fff';
      ctx.fillRect(start,y + .886 * cardH,pos,3);
      vinylControls(ctx,x + cardW / 2,y + .94 * cardH,cardH / 1800);
    }
    ctx.restore();
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.textBaseline = 'middle';
    const titleY = vertical ? y + cardH + .092 * h : h * .48;
    if (project.showWave) {
      ctx.save();
      ctx.translate(left + .012 * unit, titleY - .099 * unit);
      ctx.rotate(-Math.PI / 2);
      drawSignalWave(ctx,values,0,-.024 * unit,vertical ? .25 * h : .29 * h,.048 * unit);
      ctx.restore();
    }
    ctx.fillStyle = '#fff';
    ctx.font = .031 * unit + 'px Georgia';
    ctx.fillText(timeLabel(time),left,titleY - .071 * unit);
    ctx.font = '500 ' + .068 * unit + 'px Georgia,"Yu Mincho","SimSun",serif';
    ctx.fillText(project.title,left,titleY,textW);
    const artistY = titleY + .077 * unit;
    ctx.font = .043 * unit + 'px ' + font;
    ctx.fillStyle = '#dc98c4aa';
    ctx.fillRect(left,artistY - .027 * unit,Math.min(textW,ctx.measureText(project.artist).width + .03 * unit),.055 * unit);
    ctx.fillStyle = '#fff';
    ctx.fillText(project.artist,left + .014 * unit,artistY,textW - .03 * unit);
    ctx.font = .024 * unit + 'px ' + font;
    const details = [project.subtitle,project.credits].filter(Boolean).join('   ·   ');
    ctx.fillText(details,left,artistY + .058 * unit,textW);
    const bilingual = project.showTranslation && project.translation;
    if (bilingual) lyricLine(ctx,project.translation,left,h * .84,textW,.043 * unit,null);
    lyricLine(ctx,project.current,left,h * .897,textW,(bilingual ? .031 : .045) * unit,project.highlight);
    ctx.restore();
  }

  function drawLoop(ctx, project, time, duration, values) {
    const {width:w, height:h} = ctx.canvas;
    const unit = Math.min(w,h);
    const source = project.videoFrame || project.cover;
    ctx.save();
    ctx.fillStyle = '#27213b';
    ctx.fillRect(0,0,w,h);
    if (project.slide) {
      const {image,previous,previousZoom,opacity,zoom} = project.slide;
      const draw = (img,z) => coverImage(ctx,img,-w*z,-h*z,w*(1+2*z),h*(1+2*z));
      if (previous) {
        draw(previous,previousZoom);
        ctx.globalAlpha = opacity;
      }
      draw(image,zoom);
      ctx.globalAlpha = 1;
    } else if (project.videoFrame || source.naturalWidth) {
      const zoom = project.videoFrame ? 0 : .035 * (1 - Math.cos(time * Math.PI / 8));
      coverImage(ctx,source,-w * zoom,-h * zoom,w * (1 + 2 * zoom),h * (1 + 2 * zoom));
    }
    ctx.fillStyle = 'rgba(12,10,29,' + project.dark / 150 + ')';
    ctx.fillRect(0,0,w,h);
    const shade = ctx.createLinearGradient(0,0,0,h);
    shade.addColorStop(0,'#100e2e66');
    shade.addColorStop(.42,'#100e2e00');
    shade.addColorStop(.68,'#100e2e00');
    shade.addColorStop(1,'#090a20ad');
    ctx.fillStyle = shade;
    ctx.fillRect(0,0,w,h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#100d29aa';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = '#fff';
    ctx.font = 'bold ' + unit * .054 + 'px "SimSun",serif';
    if (project.series) ctx.fillText('『' + project.series + '』',w / 2,h * .098,w * .83);
    ctx.font = 'italic 900 ' + unit * .165 + 'px "Arial Black",' + font;
    ctx.fillText(project.title,w / 2,h * (project.series ? .235 : .15),w * .85);
    if (project.subtitle) {
      ctx.font = 'bold ' + unit * .041 + 'px ' + font;
      ctx.fillText(project.subtitle,w / 2,h * (project.series ? .365 : .28),w * .84);
    }
    const bilingual = project.showTranslation && project.translation;
    const baseline = h * .918;
    lyricLine(ctx,project.current,w / 2,bilingual ? baseline - unit * .066 : baseline,w * .89,unit * .052,project.highlight);
    if (bilingual) lyricLine(ctx,project.translation,w / 2,baseline,w * .89,unit * .045,null);
    if (project.showWave) drawSignalWave(ctx,values,w * .42,baseline - .15 * unit,w * .16,.036 * unit);
    if (project.showProgress) {
      ctx.fillStyle = '#ffffff45';
      ctx.fillRect(0,h - 5,w,5);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,h - 5,w * Math.min(1,time / (duration || 1)),5);
    }
    ctx.restore();
  }

  function drawFrame(ctx, project, time, duration, values) {
    if (project.template === 'poster') return drawPoster(ctx, project, time, duration, values);
    if (project.template === 'loop') return drawLoop(ctx, project, time, duration, values);
    if (project.template === 'vinyl') {
      drawVinyl(ctx, project, time, duration, values);
      return;
    }
    const width = ctx.canvas.width, height = ctx.canvas.height;
    if (width < height) {
      drawStackedFrame(ctx, project, time, duration, values);
      return;
    }
    const {cover, title, subtitle, artist, blur, dark, showTranslation, showWave, showProgress, previous, current, translation, next, highlight} = project;
    const scale = width / W;
    const layoutHeight = height / scale;
    ctx.save();
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(getBackground(project, width, height), 0, 0);
    ctx.scale(scale, scale);

    ctx.textBaseline = 'middle';
    const left = W * .06, right = W * .94;
    ctx.fillStyle = '#f9b7db';
    ctx.beginPath(); ctx.arc(left + 6, layoutHeight * .043, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f4eafbaf';
    ctx.font = '500 20px Arial,sans-serif';
    ctx.fillText('NOW PLAYING', left + 22, layoutHeight * .043);
    ctx.textAlign = 'right';
    ctx.fillText('STEREO   /   MUSIC VIDEO', right, layoutHeight * .043);
    ctx.textAlign = 'left';

    const artSize = W * .36, artX = left, artY = (layoutHeight - artSize) / 2 - 19;
    drawAlbum(ctx, cover, artX, artY, artSize, 20);
    ctx.fillStyle = '#fbf3fdcc'; ctx.font = '500 20px Arial,sans-serif';
    fitText(ctx, artist, artX, artY + artSize + 37, artSize - 45);
    ctx.textAlign = 'right'; ctx.fillText('✧', artX + artSize, artY + artSize + 37); ctx.textAlign = 'left';

    const x = W * .474, contentWidth = W * .466;
    const blockHeight = 615 + (subtitle ? 66 : 0) + (showTranslation ? 60 : 0) + (showWave ? 86 : 0) + (showProgress ? 45 : 0);
    let y = Math.max(145, (layoutHeight - blockHeight) / 2 + 26);
    ctx.fillStyle = '#efe3ffbb'; ctx.font = '600 20px Arial,sans-serif';
    ctx.fillText('♫    MELLOW SESSION', x, y); y += 68;
    ctx.fillStyle = '#fff'; ctx.font = '750 92px ' + font;
    fitText(ctx, title, x, y, contentWidth); y += 76;
    if (subtitle) {
      ctx.fillStyle = '#f2e6f6'; ctx.font = '650 60px Arial,sans-serif';
      fitText(ctx, subtitle, x, y, contentWidth); y += 62;
    }
    ctx.fillStyle = '#f8eafaad'; ctx.font = '600 24px Arial,sans-serif';
    fitText(ctx, artist, x, y, contentWidth); y += 76;
    const lyricTop = y - 25, lyricX = x + 30;
    const lyricHeight = showTranslation ? 184 : 130;
    ctx.strokeStyle = '#fbd4f0aa'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, lyricTop); ctx.lineTo(x, lyricTop + lyricHeight); ctx.stroke();
    ctx.fillStyle = '#f5effa7a'; ctx.font = '24px ' + font;
    fitText(ctx, previous, lyricX, y, contentWidth - 30); y += 55;
    ctx.font = '650 46px ' + font;
    drawHighlightedText(ctx,current,lyricX,y,contentWidth - 30,highlight); y += 51;
    if (showTranslation) {
      ctx.fillStyle = '#f9d4e9'; ctx.font = '30px ' + font;
      fitText(ctx, translation, lyricX, y, contentWidth - 30); y += 55;
    }
    ctx.fillStyle = '#f5effa7a'; ctx.font = '24px ' + font;
    fitText(ctx, next, lyricX, y, contentWidth - 30); y += 50;
    if (showWave) {
      drawSignalWave(ctx, values, x, y, contentWidth, 78); y += 90;
    }
    if (showProgress) {
      const position = duration ? Math.min(1, Math.max(0, time / duration)) : 0;
      ctx.fillStyle = '#ebdcfa55';
      pathRound(ctx, x, y, contentWidth, 6, 3); ctx.fill();
      if (position > 0) { ctx.fillStyle = '#fff2f7'; pathRound(ctx, x, y, contentWidth * position, 6, 3); ctx.fill(); }
      y += 30;
      ctx.fillStyle = '#f5effcdf'; ctx.font = '20px Arial,sans-serif';
      ctx.fillText(timeLabel(time), x, y); ctx.textAlign = 'right'; ctx.fillText(timeLabel(duration), x + contentWidth, y);
    }
    ctx.restore();
  }

  window.MellowRender = { drawFrame, drawWave, drawSignalWave, timeLabel, getSize, width: W, height: H };
})();


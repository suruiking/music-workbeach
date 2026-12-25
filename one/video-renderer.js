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
    const ratio = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const iw = image.naturalWidth * ratio;
    const ih = image.naturalHeight * ratio;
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
  function getBackground(cover, blur, dark, width, height) {
    const ready = !!(cover?.complete && cover.naturalWidth);
    if (background.canvas && background.cover === cover?.src && background.ready === ready && background.blur === blur && background.dark === dark && background.canvas.width === width && background.canvas.height === height) return background.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const back = canvas.getContext('2d', {alpha:false});
    back.fillStyle = '#292b54';
    back.fillRect(0, 0, width, height);
    if (ready) {
      back.save();
      back.filter = 'blur(' + blur * width / 960 + 'px)';
      coverImage(back, cover, -width * .2, -height * .22, width * 1.4, height * 1.44);
      back.restore();
    }
    const shade = back.createLinearGradient(0, 0, width, height);
    shade.addColorStop(0, 'rgba(26,35,89,.27)');
    shade.addColorStop(.4, 'rgba(52,43,92,.27)');
    shade.addColorStop(1, 'rgba(22,43,88,.53)');
    back.fillStyle = shade;
    back.fillRect(0, 0, width, height);
    back.fillStyle = 'rgba(11,12,32,' + dark / 100 * .72 + ')';
    back.fillRect(0, 0, width, height);
    Object.assign(background, {cover:cover?.src, ready, blur, dark, canvas});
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
    ctx.drawImage(getBackground(cover, blur, dark, width, height), 0, 0);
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

  function drawFrame(ctx, project, time, duration, values) {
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
    ctx.drawImage(getBackground(cover, blur, dark, width, height), 0, 0);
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


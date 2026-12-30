"""Shared offline MELLOW operations for the CLI and the stdio MCP server."""
import hashlib
import json
import subprocess
import os
import re
import shutil
import tempfile
import time
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.async_api import async_playwright
from pydantic import BaseModel, ConfigDict, Field, model_validator

import local_music
import project_store
import lyrics_service
try:
    import ncmdump
except ModuleNotFoundError as error:
    if error.name != 'ncmdump':
        raise
    ncmdump = None

ROOT = Path(__file__).resolve().parent
AUDIO = {'.mp3', '.flac', '.wav', '.m4a', '.aac', '.ogg', '.opus'}
SOURCE_AUDIO = AUDIO if ncmdump is None else AUDIO | {'.ncm'}
IMAGE = {'.jpeg', '.jpg', '.png', '.webp'}
NCM_COVER = {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp'}
ORIGIN = 'http://127.0.0.1:53033'
IMPORT_ROOT = ROOT / 'exports' / 'agent-imports'


class Job(BaseModel):
    """Choose exactly one source. Local paths are preferred over ambiguous names."""
    model_config = ConfigDict(extra='forbid', allow_inf_nan=False)
    audio: str | None = Field(None, description='Local audio, including .ncm; NCM is decrypted locally')
    song: str | None = Field(None, description='Unique title or ID in local music')
    folder: str | None = None
    project: str | None = Field(None, description='Portable .mellow file')
    demo: bool = False
    cover: str | None = Field(None, description='Local JPG, PNG or WebP, including agent-generated artwork')
    background: str | None = None
    lyrics: str | None = Field(None, description='Local timed LRC, matched automatically if omitted')
    title: str | None = Field(None, max_length=120)
    artist: str | None = Field(None, max_length=100)
    template: Literal['classic','vinyl','poster','loop'] | None = None
    look: Literal['plain','auto','ice','dream','film','cinema'] | None = None
    ratio: Literal['16:9','9:16','4:3','3:4'] | None = None
    fps: Literal[24,30,60] | None = None
    motion: Literal['none','fade','lift','spring','blur','glow'] | None = None
    wave: Literal['default','bars','dots','line','mirror','off'] | None = None
    vinyl_style: Literal['plain','mist'] | None = None
    karaoke: bool | None = None
    translation: bool | None = None
    credit: str | None = Field(None, max_length=36)
    intro: Literal['none','fade','title'] | None = None
    outro: Literal['none','fade','title'] | None = None
    clip: Literal['full','15','30','60','chorus'] | None = None
    start: float | None = Field(None, ge=0)
    end: float | None = Field(None, gt=0)
    at: float | None = Field(None, ge=0, description='Preview time in seconds relative to clip start')
    output: str | None = None
    save_project: bool = False

    @model_validator(mode='after')
    def validate_job(self):
        if sum(map(bool,(self.audio,self.song,self.project,self.demo))) != 1:
            raise ValueError('请选择一个来源 audio / song / project / demo')
        if self.folder and not self.song:
            raise ValueError('folder 仅用于按歌曲搜索')
        if (self.start is None) != (self.end is None):
            raise ValueError('start 和 end 必须成对提供')
        if self.start is not None and (self.end-self.start < .1 or self.clip):
            raise ValueError('选段至少 0.1 秒，不能同时使用 clip')
        return self


def local_path(value):
    if value.startswith(('\\\\','//')) or '://' in value:
        raise ValueError('仅接受本地路径')
    path=Path(value).expanduser().resolve()
    if str(path).startswith(('\\\\','//')):
        raise ValueError('仅接受本地路径')
    return path


def media_path(value, extensions):
    path=local_path(value)
    if path.suffix.lower() not in extensions or not path.is_file() or not path.stat().st_size:
        raise ValueError(f'素材不可用或格式不支持，{path.name}')
    return path


def projects(query='', folder=None, limit=30):
    return project_store.projects(query, local_path(folder) if folder else None, limit)


def lyric_status(path):
    if not path:
        return 'absent', 0
    try:
        with path.open('rb') as f:
            data=f.read(2_000_001)
        if len(data)>2_000_000:
            return 'too_large', None
        text=data.decode('utf-16' if data.startswith((b'\xff\xfe',b'\xfe\xff')) else 'utf-8-sig',errors='replace')
        stamp=re.compile(r'^(?:\[\d{1,3}:\d{2}(?:[.:]\d+)?\]\s*)+')
        lines=[line for line in text.splitlines() if stamp.match(line.strip()) and stamp.sub('',line.strip()).strip()]
        return ('timed' if lines else 'no_timed_lines'),len(lines)
    except OSError:
        return 'unreadable', None


def ncm_container(path):
    """Cheaply recognize an NCM container without decrypting the song."""
    try:
        with path.open('rb') as handle:
            return handle.read(len(ncmdump.MAGIC))==ncmdump.MAGIC
    except OSError:
        return False


def search(query='', folder=None, limit=30):
    """Discover local tracks. supported means the audio can be imported and rendered."""
    data=local_music.scan_directory(local_path(folder)) if folder else local_music.auto_scan()
    matches=[]
    for t in data['tracks']:
        info=t.get('catalog',{})
        path=Path(data['root'])/t['folder']/t['name']
        artist,sep,name=path.stem.partition(' - ')
        title=info.get('title') or (name if sep else path.stem)
        fields=[t['name'],title,info.get('artist',''),info.get('songId','')]
        if query.strip().casefold() not in ' '.join(fields).casefold():
            continue
        suffix=path.suffix.lower()
        supported=t['size']>0 and (suffix in AUDIO or
                (ncmdump is not None and suffix=='.ncm' and t['size']<=ncmdump.MAX_FILE_BYTES and ncm_container(path)))
        if not supported and 'duration' in info:
            info=dict(info)
            info['catalog_duration_unverified']=info.pop('duration')
        if sep and title.casefold()==path.stem.casefold():
            title=name
        sidecars={e['kind']:str(path.parent/e['name']) for e in t['extras']}
        matches.append(dict(path=str(path),**{**info,'title':title,'artist':info.get('artist') or (artist if sep else '')},
                            format=t['format'],modified=t['modified'],size=t['size'],supported=supported,
                            has_lyrics=t['hasLyrics'],lyrics_path=sidecars.get('lyrics'),cover_path=sidecars.get('image'),
                            status='supported' if supported else 'needs_project_or_audio'))
    for item in matches[:limit]:
        lrc=item['lyrics_path']
        item['lyrics_status'],item['timed_lines']=lyric_status(Path(lrc) if lrc else None)
    return dict(root=data['root'],matches=matches[:limit],total=len(matches),truncated=data.get('truncated',False) or len(matches)>limit)


def unpack_ncm(path, scratch):
    """Decrypt an NCM into *scratch* and return the playable path and source hints."""
    try:
        if path.stat().st_size>ncmdump.MAX_FILE_BYTES:
            raise ValueError('NCM 文件超过 512 MB 上限。')
        data=path.read_bytes()
    except OSError as error:
        raise ValueError(f'无法读取 NCM 文件：{path.name}') from error
    try:
        decoded=ncmdump.decrypt(data)
    except ncmdump.NcmError as error:
        raise ValueError(f'NCM 音频导入失败：{error}') from error
    suffix='.'+str(decoded.get('format') or '').lower()
    if suffix not in AUDIO:
        raise ValueError(f'NCM 中的音频格式不受支持：{decoded.get("format") or "未知"}')
    target=scratch/(path.stem+suffix)
    target.write_bytes(decoded['audio'])
    hints={key:decoded[key] for key in ('title','artist','album','duration') if decoded.get(key)}
    cover=None
    if decoded.get('cover'):
        extension=NCM_COVER.get(decoded.get('cover_mime'))
        if extension:
            cover=scratch/(path.stem+' 封面'+extension)
            cover.write_bytes(decoded['cover'])
    return target,hints,cover


def sources(job, scratch=None):
    hints={}
    ncm_cover=None
    if job.project:
        files={'project':media_path(job.project,{'.mellow'})}
    else:
        audio=job.audio
        if job.song:
            found=search(job.song,job.folder,2000)['matches']
            exact=[x for x in found if job.song.strip().casefold() in
                   (x['title'].casefold(),Path(x['path']).stem.casefold(),x.get('songId'))]
            pool=exact or found
            candidates=[item for item in pool if item['supported']]
            if pool and not candidates:
                raise ValueError('找到歌曲，但缺少可直接导入的音频。请查询 projects 或提供可播放音频。')
            if len(candidates)!=1:
                raise ValueError(f'本地匹配到 {len(candidates)} 首，请用 search 确认后指定 audio 路径')
            audio=candidates[0]['path']
        original=path=media_path(str(ROOT/'media/demo.wav') if job.demo else audio,SOURCE_AUDIO)
        if path.suffix.lower()=='.ncm':
            if scratch is None:
                raise ValueError('无法为 NCM 创建临时解码目录。')
            path,hints,ncm_cover=unpack_ncm(path,scratch)
        files={'audio':path}
        if job.demo:
            files['cover']=ROOT/'media/projects/mellow-coast/cover.png'
        for ext,role in [('.lrc','lrc'),('.jpg','cover'),('.jpeg','cover'),('.png','cover'),('.webp','cover')]:
            sibling=original.with_suffix(ext)
            if role not in files and sibling.is_file():
                files[role]=sibling
        if ncm_cover and 'cover' not in files:
            files['cover']=ncm_cover
    for role,value,types in [('cover',job.cover,IMAGE),('background',job.background,IMAGE),('lrc',job.lyrics,{'.lrc'})]:
        if value:
            files[role]=media_path(value,types)
    return files,hints


def _safe_import_stem(value):
    value=re.sub(r'[\x00-\x1f<>:"/\\|?*]','_',value).strip(' .')
    return value[:120].rstrip(' .') or 'audio'


def _import_dir(source):
    stat=source.stat()
    identity=f'{os.path.normcase(os.path.abspath(source))}\0{stat.st_size}\0{stat.st_mtime_ns}'
    digest=hashlib.sha256(identity.encode('utf-8','surrogatepass')).hexdigest()[:16]
    return IMPORT_ROOT/digest


def _persist_import(source,destination):
    if destination.is_file() and destination.stat().st_size==source.stat().st_size:
        return destination
    destination.parent.mkdir(parents=True,exist_ok=True)
    temporary=destination.with_name(destination.name+'.'+uuid4().hex+'.part')
    try:
        shutil.copyfile(source,temporary)
        os.replace(temporary,destination)
    finally:
        if temporary.exists():
            temporary.unlink()
    return destination


def import_audio(value):
    """Prepare one local song for rendering, decrypting NCM into a reusable file."""
    source=media_path(value,SOURCE_AUDIO)
    ncm=source.suffix.lower()=='.ncm'
    with tempfile.TemporaryDirectory(prefix='mellow-import-') as folder:
        scratch=Path(folder)
        files,hints=sources(Job(audio=str(source)),scratch)
        cache_dir=_import_dir(source) if ncm else None
        if cache_dir:
            cache_dir.mkdir(parents=True,exist_ok=True)
            stem=_safe_import_stem(source.stem)
            for role,path in list(files.items()):
                path=Path(path)
                if not path.resolve().is_relative_to(scratch.resolve()):
                    continue
                suffix=path.suffix.lower()
                if role=='audio':
                    name=stem+suffix
                elif role=='cover':
                    name=stem+' 封面'+suffix
                else:
                    name=f'{stem} - {role}{suffix}'
                files[role]=_persist_import(path,cache_dir/name)
    audio=files['audio']
    lyrics=files.get('lrc')
    status,count=lyric_status(Path(lyrics)) if lyrics else ('absent',0)
    result={
        'source':str(source),
        'audio':str(audio),
        'format':source.suffix.lower().lstrip('.'),
        'audio_format':audio.suffix.lower().lstrip('.'),
        'supported':True,
        'imported':True,
        'ncm':ncm,
        'title':hints.get('title') or None,
        'artist':hints.get('artist') or None,
        'album':hints.get('album') or None,
        'duration':hints.get('duration') or None,
        'cover':str(files['cover']) if files.get('cover') else None,
        'lyrics':str(lyrics) if lyrics else None,
        'lyrics_status':status,
        'timed_lines':count,
        'cache_dir':str(cache_dir) if cache_dir else None,
    }
    job={'audio':str(audio)}
    for key in ('title','artist'):
        if result[key]:
            job[key]=result[key]
    if result['cover']:
        job['cover']=result['cover']
    if result['lyrics']:
        job['lyrics']=result['lyrics']
    result['job']=job
    return result


def import_local_audio(audio: str) -> dict:
    """Inspect playable media, decrypting classic NCM locally for reuse."""
    source = media_path(audio, SOURCE_AUDIO)
    ncm = source.suffix.lower()=='.ncm'
    result = import_audio(str(source))
    playable = Path(result['audio'])
    inputs = ['-v', 'error', '-protocol_whitelist', 'file',
              '-format_whitelist', 'mp3,flac,wav,mov,mp4,m4a,3gp,3g2,mj2,aac,ogg', '-i', str(playable)]
    warnings = []
    info = {}
    if shutil.which('ffprobe'):
        try:
            probe = subprocess.run(['ffprobe', *inputs, '-show_entries',
                'format=duration:format_tags=title,artist,album:stream=index,codec_type,codec_name:'
                'stream_tags=title,artist,album:stream_disposition=attached_pic', '-of', 'json'],
                capture_output=True, check=True, timeout=20)
            info = json.loads(probe.stdout)
        except (OSError, subprocess.SubprocessError, ValueError) as exc:
            raise ValueError(f'无法读取音频，请检查文件格式和完整性：{source.name}') from exc
    else:
        warnings.append('未找到 ffprobe，仅检查文件和扩展名，未验证音轨。')
    streams = info.get('streams', [])
    track = next((s for s in streams if s.get('codec_type') == 'audio'), None)
    if info and not track:
        raise ValueError('未找到音轨')
    folder = _import_dir(source)
    result.update(import_id=folder.name, warnings=warnings, codec=(track or {}).get('codec_name'))
    fmt = info.get('format', {})
    if fmt.get('duration'):
        result['duration'] = float(fmt['duration'])
    tags = {k.lower(): v.strip() for src in (track or {}, fmt)
            for k, v in src.get('tags', {}).items() if v.strip()}
    artist, sep, title = source.stem.partition(' - ')
    if ncm:
        result.update(
            title=result.get('title') or tags.get('title') or (title if sep else source.stem),
            artist=result.get('artist') or tags.get('artist') or (artist if sep else None),
            album=result.get('album') or tags.get('album'))
    else:
        result.update(title=tags.get('title') or (title if sep else source.stem),
                      artist=tags.get('artist') or (artist if sep else None), album=tags.get('album'))
    for key, limit in [('title', 120), ('artist', 100)]:
        if result[key]:
            result['job'][key] = result[key][:limit]
    pic = next((s for s in streams if s.get('disposition', {}).get('attached_pic')), None)
    if pic and not result['cover']:
        try:
            with tempfile.TemporaryDirectory(prefix='mellow-art-') as tmp:
                image = Path(tmp) / 'cover.jpg'
                subprocess.run(['ffmpeg', '-nostdin', *inputs, '-map', f"0:{pic['index']}",
                                '-frames:v', '1', '-q:v', '2', str(image)],
                               capture_output=True, check=True, timeout=20)
                result['job']['cover'] = result['cover'] = str(_persist_import(image, folder / image.name))
                result['cache_dir'] = str(folder)
        except (OSError, subprocess.SubprocessError):
            warnings.append('未能提取内嵌封面，请检查 ffmpeg 或另传封面。')
    return result


async def offline(route):
    """Virtual local origin for WebCodecs. No requests leave the browser."""
    url=urlsplit(route.request.url)
    name=url.path.lstrip('/')
    if name=='one/':
        name='one/index.html'
    path=(ROOT/name).resolve()
    if (url.scheme+'://'+url.netloc==ORIGIN and path.is_relative_to(ROOT) and path.is_file()
            and ((name.startswith('one/') and path.suffix in ('.js','.html','.css'))
                 or name in ('media/demo.wav','media/cover.jpg','media/projects/mellow-coast/cover.png'))):
        await route.fulfill(path=path)
    else:
        await route.abort()


def _discard_owned(dst, identity):
    # A later export may already have replaced this path.
    try:
        if os.path.samestat(identity, dst.stat(follow_symlinks=False)):
            dst.unlink()
    except FileNotFoundError:
        pass


def publish(src, dst):
    # Staging is on the destination filesystem. Never overwrite an existing file.
    identity = src.stat()
    try:
        os.link(src, dst)
    except FileExistsError:
        raise
    except OSError:
        created = None
        try:
            with src.open('rb') as data, dst.open('xb') as target:
                created = os.fstat(target.fileno())
                shutil.copyfileobj(data, target)
            return created
        except BaseException:
            if created is not None:
                _discard_owned(dst, created)
            raise
    return identity


def publish_outputs(pairs):
    """Roll back this export if any companion file cannot be saved."""
    for src, dst in pairs:
        if not src.is_file() or not src.stat().st_size:
            raise ValueError(f'导出文件为空或不存在，请重新导出 {dst.name}')
        if dst.exists():
            raise FileExistsError(f'输出已存在，请换一个文件名 {dst.name}')
    saved = []
    try:
        for src, dst in pairs:
            saved.append((dst, publish(src, dst)))
    except BaseException as error:
        for dst, identity in reversed(saved):
            try:
                _discard_owned(dst, identity)
            except OSError as cleanup:
                raise OSError(f'导出未完成，无法清理 {dst}，请检查后重试 ({cleanup})') from error
        raise


async def run_job(job,preview=False,report=lambda message:None):
    with tempfile.TemporaryDirectory(prefix='mellow-source-') as source_folder:
        files,hints=sources(job,Path(source_folder))
        ext='.png' if preview else '.mp4'
        stem=re.sub(r'[^\w -]','_',next(iter(files.values())).stem)[:75]
        out=local_path(job.output) if job.output else ROOT/'exports'/f'{stem}-{uuid4().hex[:8]}{ext}'
        if out.suffix.lower()!=ext:
            raise ValueError('输出扩展名应为 '+ext)
        pack=out.with_suffix('.mellow')
        if out.exists() or (job.save_project and pack.exists()):
            raise FileExistsError('输出已存在，请换一个文件名')
        out.parent.mkdir(parents=True,exist_ok=True)
        started=time.monotonic()
        report('正在准备本地素材')
        with tempfile.TemporaryDirectory(dir=out.parent,prefix='.mellow-') as folder:
            temp=Path(folder)
            async with async_playwright() as pw:
                for channel in dict.fromkeys([os.getenv('MELLOW_BROWSER','chrome'),'msedge',None]):
                    try:
                        browser=await pw.chromium.launch(channel=channel,headless=True)
                        break
                    except Exception:
                        if channel is None:
                            raise RuntimeError('无法启动 Chrome 或 Edge，请检查浏览器与 Playwright')
                try:
                    page=await browser.new_page(accept_downloads=True,service_workers='block')
                    await page.route('**/*',offline)
                    await page.goto(ORIGIN+'/one/?engine=1')
                    await page.wait_for_function('!!window.MellowEngine',timeout=15000)
                    for role,path in files.items():
                        await page.evaluate("""role=>{
                          const f=document.createElement('input');f.type='file';f.id='asset-'+role;
                          document.body.append(f)
                        }""",role)
                        await page.set_input_files('#asset-'+role,str(path))
                    info=await page.evaluate((ROOT/'agent_bridge.js').read_text('utf8'),
                        dict(options=job.model_dump(),roles=list(files),rows=lyrics_service.catalogue(),source=hints))
                    await page.expose_function('onFrame',report)
                    if job.save_project:
                        async with page.expect_download() as dl:
                            await page.evaluate('Library.backup(agentProject)')
                        await (await dl.value).save_as(temp/pack.name)
                    await page.evaluate("""async ({preview,at})=>{
                          let last=-Infinity;
                          const report=text=>{
                            if(performance.now()-last>=800){last=performance.now();window.onFrame(text)}
                          };
                          const blob=preview?await MellowEngine.still(at):await MellowEngine.encode(report);
                          if(!blob?.size)throw Error('没有生成文件');
                          window.agentOutput=blob;
                        }""",dict(preview=preview,at=job.at))
                    async with page.expect_download() as dl:
                        await page.evaluate("ext=>Library.download(agentOutput,'render'+ext)",ext)
                    await (await dl.value).save_as(temp/out.name)
                finally:
                    await browser.close()
            outputs = [(temp / out.name, out)]
            if job.save_project:
                outputs.append((temp / pack.name, pack))
                info['project']=str(pack)
            publish_outputs(outputs)
        return dict(output=str(out),bytes=out.stat().st_size,elapsed=round(time.monotonic()-started,2),**info)


async def batch(jobs,report=lambda message:None,results=None):
    if results is None:
        results=[]
    for i,job in enumerate(jobs,1):
        try:
            result=await run_job(job,report=lambda t:report(f'{i}/{len(jobs)} · {t}'))
            results.append(result)
        except Exception as exc:
            results.append(dict(error=str(exc),index=i))
    return dict(results=results,failed=sum('error' in item for item in results))

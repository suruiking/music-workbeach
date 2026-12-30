"""MELLOW stdio tools. Background jobs live for the lifetime of one MCP session."""
import asyncio
from uuid import uuid4
import json
import os
from pathlib import Path
import shutil
import subprocess
import lyrics_link
from mcp.server.fastmcp import FastMCP
from mellow_agent import Job, batch, run_job, search, projects, media_path, import_local_audio

server=FastMCP('MELLOW')
jobs={}
tasks={}
slot=asyncio.Semaphore(1)


@server.tool()
def mellow_search(query:str='',folder:str|None=None,limit:int=30)->dict:
    """List local tracks and sidecars. supported includes classic NCM, which is decrypted locally for import."""
    return search(query,folder,max(1,min(limit,200)))


@server.tool()
def mellow_import(audio: str) -> dict:
    """Import one local song by path. MP3, FLAC, WAV, M4A, AAC, OGG, OPUS and classic NCM are
    all supported. Classic .ncm is a valid, locally authorized source: decrypt it locally and
    import it directly, do not ask the user to convert or replace it. Return metadata, cover,
    LRC status and a reusable job for mellow_preview or mellow_create_video.
    """
    return import_local_audio(audio)


@server.tool()
def mellow_projects(query:str='',folder:str|None=None,limit:int=30)->dict:
    """Find synced studio backups and portable projects. Use returned project path for preview or export."""
    return projects(query,folder,max(1,min(limit,200)))


@server.tool()
def mellow_netease_search(title:str,artist:str='',album:str='',duration:float|None=None,
                          limit:int=8,local_lrc:str|None=None)->dict:
    """搜索网易云歌曲。传实际时长（秒）或留空。可选本地 LRC 路径，按原文和时间戳核对前 3 个精确候选，返回可提取歌词的 songId。"""
    reference=None
    if local_lrc:
        path=media_path(local_lrc,{'.lrc'})
        if path.stat().st_size>2_000_000:
            raise ValueError('本地歌词超过 2 MB')
        raw=path.read_bytes()
        try:
            reference=raw.decode('utf-16' if raw.startswith((b'\xff\xfe',b'\xfe\xff')) else 'utf-8-sig')
        except UnicodeError:
            reference=raw.decode('gb18030',errors='replace')
    try:
        result=lyrics_link.search_songs(title,artist,album,duration,limit)
    except lyrics_link.LyricLinkError as exc:
        raise ValueError(exc.message) from exc
    result['selection']='metadata' if result['songId'] else 'unresolved'
    if reference is not None:
        result.update(songId=None,selection='unresolved')
        for row in [r for r in result['matches'] if r['exact']][:3]:
            try:
                payload=lyrics_link.fetch(row['songId'])
                stats=_parse_lyrics({**payload,'reference':reference})
            except (lyrics_link.LyricLinkError,ValueError) as exc:
                row['warning']=str(exc)
                continue
            row['comparison']=stats['comparison']
            row['chinese_lines']=stats['chinese_lines']
            if stats['comparison']['identical'] and stats['chinese_lines']==stats['lyrics']:
                result.update(songId=row['songId'],selection='matched_bilingual_lrc')
                break
    return result


def _parse_lyrics(data):
    root=Path(__file__).resolve().parent
    node=shutil.which('node')
    if not node:
        import playwright
        node=Path(playwright.__file__).parent/'driver'/('node.exe' if os.name=='nt' else 'node')
        if not node.is_file():
            raise ValueError('未找到 Node.js 或 Playwright 自带的 Node 运行时')
    proc=subprocess.run([node,str(root/'agent_lyrics.cjs')],input=json.dumps(data).encode(),
                        capture_output=True,timeout=15,check=False)
    if proc.returncode:
        raise ValueError('歌词时间轴解析失败，请检查返回的 LRC 格式。')
    return json.loads(proc.stdout)


@server.tool()
def mellow_extract_lyrics(link:str|int)->dict:
    """提取歌词。输入网易云单曲链接、分享文案或歌曲 ID。仅保存本地 LRC，已有译文按时间合并。将 lyrics_path 传入 job.lyrics。"""
    root=Path(__file__).resolve().parent
    try:
        data=lyrics_link.fetch(str(link))
    except lyrics_link.LyricLinkError as exc:
        raise ValueError(exc.message) from exc
    result=_parse_lyrics(data)
    folder=root/'exports'/'lyrics'
    folder.mkdir(parents=True,exist_ok=True)
    path=folder/f"netease-{int(data['songId'])}-{uuid4().hex[:10]}.lrc"
    with path.open('xb') as out:
        out.write(result.pop('text').encode('utf-8'))
    return {**{k:data.get(k) for k in ('songId','title','artist','album','warning')},
            **result,'lyrics_path':str(path)}


@server.tool()
def mellow_options()->dict:
    """Get available templates, styles, output options and valid parameter values."""
    return Job.model_json_schema()


async def dispatch(operation,background,partial=None):
    if not background:
        async with slot:
            return await operation(lambda _:None)
    if len(tasks)>=16:
        raise ValueError('已有 16 个任务，请稍后提交')
    key=uuid4().hex
    state=jobs[key]=dict(id=key,status='queued')
    if partial:
        state['result']=partial()
    def report(text):
        state['progress']=text
        if partial:
            state['result']=partial()
    async def worker():
        try:
            async with slot:
                state['status']='rendering'
                result=await operation(report)
                state.update(status='partial' if result.get('failed') else 'done',result=result)
        except asyncio.CancelledError:
            state['status']='cancelled'
            if partial:
                state['result']=partial()
            raise
        except Exception as error:
            state.update(status='failed',error=str(error))
        finally:
            tasks.pop(key,None)
    tasks[key]=asyncio.create_task(worker())
    for old in list(jobs):
        if len(jobs)<=100:break
        if old not in tasks:jobs.pop(old)
    return state.copy()


@server.tool()
async def mellow_preview(job:Job)->dict:
    """Render a PNG at job.at seconds relative to the clip. Optionally save an editable .mellow."""
    return await dispatch(lambda report:run_job(job,True,report),False)


@server.tool()
async def mellow_create_video(job:Job,background:bool=True)->dict:
    """Render MP4 from local assets. Poll mellow_status until done before closing the session."""
    return await dispatch(lambda report:run_job(job,False,report),background)


@server.tool()
async def mellow_batch(items:list[Job],background:bool=True)->dict:
    """Render sequentially. On cancellation, result retains completed items and a remaining count."""
    if not items:raise ValueError('任务不能为空')
    completed=[]
    def partial():
        return dict(results=completed.copy(),failed=sum('error' in row for row in completed),
                    remaining=len(items)-len(completed))
    return await dispatch(lambda report:batch(items,report,completed),background,partial)


@server.tool()
def mellow_status(id:str)->dict:
    """Read a background task's progress, errors and final paths."""
    if id not in jobs:raise ValueError('任务不存在或所属会话已关闭')
    return jobs[id].copy()


@server.tool()
async def mellow_cancel(id:str)->dict:
    """Cancel a queued or running task. Already completed files are retained."""
    task=tasks.get(id)
    if task:
        task.cancel()
        await asyncio.gather(task,return_exceptions=True)
        if tasks.pop(id,None):jobs[id]['status']='cancelled'
    return mellow_status(id)
